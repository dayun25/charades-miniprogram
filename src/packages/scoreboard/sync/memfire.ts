/**
 * MemFire Cloud（国内合规版 Supabase）实时同步适配器
 *
 * 设计亮点：
 * 1. 纯微信小程序原生 API（uni.request + uni.connectSocket），零浏览器 polyfill 隐患，极轻体积
 * 2. 使用 MemFire 自带已备案 HTTPS/WSS 域名（*.memfiredb.com）直连 PostgREST + Phoenix Realtime
 * 3. WebSocket 实时推送为主 + 断线/切后台自动增量轮询兜底，保证不丢任何一笔记分
 */

import { generateRoomCode, normalizeRoomCode } from '@/shared/utils/id';
import {
  getMemfireConfig,
  saveMemfireConfigOverride,
  type MemfireConfig
} from '@/shared/utils/memfireConfig';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import type { ScoreEvent, ScorePlayer, ScoreSession } from '../types';
import type { CloudRoomMeta, RoomSubscribeHandlers, RoomSyncAdapter } from './types';

export { getMemfireConfig, saveMemfireConfigOverride, type MemfireConfig };

const MEMFIRE_CLEANUP_TS_KEY = 'playbox_memfire_cleanup_ts_v1';
const CLEANUP_THROTTLE_MS = 6 * 60 * 60 * 1000; // 每台设备最多 6 小时触发一次云端过期清理
const CLOUD_ROOM_TTL_DAYS = 7;

interface RoomDbRow {
  room_code: string;
  title: string;
  initial_score: number;
  quick_steps: number[];
  players: ScorePlayer[];
  host_client_id: string;
  updated_at: number;
}

interface EventDbRow {
  id: string;
  room_code: string;
  payload: ScoreEvent;
  created_at: number;
}

function buildHeaders(anonKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: anonKey,
    'Content-Type': 'application/json',
    ...(extra || {})
  };
  // 新版 Supabase Publishable Key (sb_publishable_*) 只需 apikey 头；旧版 JWT / MemFire 兼容 Bearer 头
  if (!anonKey.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${anonKey}`;
  }
  return headers;
}

function uniRequest<T>(options: {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  header: Record<string, string>;
  data?: unknown;
}): Promise<T> {
  return new Promise((resolve, reject) => {
    uni.request({
      url: options.url,
      method: options.method,
      header: options.header,
      data: options.data as string | Record<string, unknown>,
      timeout: 10000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T);
        } else {
          const msg =
            typeof res.data === 'object' && res.data && 'message' in res.data
              ? String((res.data as { message?: string }).message)
              : `HTTP ${res.statusCode}`;
          reject(new Error(msg));
        }
      },
      fail(err) {
        reject(new Error(err?.errMsg || '网络请求失败'));
      }
    });
  });
}

function rowToMeta(row: RoomDbRow): CloudRoomMeta {
  return {
    roomCode: row.room_code,
    title: row.title,
    initialScore: Number(row.initial_score) || 0,
    quickSteps: Array.isArray(row.quick_steps) ? row.quick_steps : [1, 5, 10],
    players: Array.isArray(row.players) ? row.players : [],
    hostClientId: row.host_client_id || '',
    updatedAt: Number(row.updated_at) || Date.now()
  };
}

export function toRealtimeWsUrl(baseUrl: string, anonKey: string): string {
  const wsBase = baseUrl.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
}

/**
 * 测试 Supabase / MemFire Cloud 项目 URL、Anon Key 及 rooms 数据表是否连通就绪
 */
export async function testMemfireConnection(
  rawUrl: string,
  rawAnonKey: string
): Promise<{ ok: boolean; message: string }> {
  const url = (rawUrl || '').trim().replace(/\/+$/, '');
  const anonKey = (rawAnonKey || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, message: '请先填写正确的项目 URL（https://...）' };
  }
  if (!anonKey) {
    return { ok: false, message: '请先填写 Anon Key 公钥' };
  }
  try {
    await uniRequest<RoomDbRow[]>({
      url: `${url}/rest/v1/rooms?select=room_code&limit=1`,
      method: 'GET',
      header: buildHeaders(anonKey)
    });
    return { ok: true, message: '连接成功！Supabase / MemFire 实时同步已就绪' };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const lower = raw.toLowerCase();
    if (lower.includes('401') || lower.includes('403') || lower.includes('jwt') || lower.includes('apikey')) {
      return { ok: false, message: '鉴权失败：请检查 Anon Key 或表 RLS 权限' };
    }
    if (lower.includes('404') || lower.includes('does not exist') || lower.includes('could not find the table')) {
      return { ok: false, message: '项目可连通，但尚未创建 rooms 表（请先跑建表 SQL）' };
    }
    return { ok: false, message: `连接失败：${raw}` };
  }
}

export function createMemfireAdapter(): RoomSyncAdapter {
  function requireConfig(): MemfireConfig {
    const cfg = getMemfireConfig();
    if (!cfg.url || !cfg.anonKey) {
      throw new Error('未配置 MemFire Cloud 参数');
    }
    return cfg;
  }

  async function createRoom(session: ScoreSession): Promise<CloudRoomMeta> {
    const cfg = requireConfig();
    const roomCode = session.roomCode ? normalizeRoomCode(session.roomCode) : generateRoomCode(6);
    const now = Date.now();
    const row: RoomDbRow = {
      room_code: roomCode,
      title: session.title,
      initial_score: session.initialScore,
      quick_steps: session.quickSteps,
      players: session.players,
      host_client_id: session.hostClientId,
      updated_at: now
    };

    await uniRequest<unknown>({
      url: `${cfg.url}/rest/v1/rooms`,
      method: 'POST',
      header: buildHeaders(cfg.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      data: row
    });

    if (session.events.length > 0) {
      await pushEvents(roomCode, session.events);
    }

    // 节流触发一次云端过期房间清理（清理 7 天未活动的旧房间；老库未部署 RPC 时静默忽略）
    maybeCleanupExpiredRooms(cfg);

    return rowToMeta(row);
  }

  function maybeCleanupExpiredRooms(cfg: MemfireConfig) {
    const now = Date.now();
    const lastTs = readStorage<number>(MEMFIRE_CLEANUP_TS_KEY, 0);
    if (now - lastTs < CLEANUP_THROTTLE_MS) return;
    writeStorage(MEMFIRE_CLEANUP_TS_KEY, now);
    void uniRequest<unknown>({
      url: `${cfg.url}/rest/v1/rpc/cleanup_expired_rooms`,
      method: 'POST',
      header: buildHeaders(cfg.anonKey),
      data: { ttl_days: CLOUD_ROOM_TTL_DAYS }
    }).catch(() => {
      // 未执行新版 SQL 时不影响建房流程
    });
  }

  async function fetchRoom(
    rawCode: string
  ): Promise<{ meta: CloudRoomMeta; events: ScoreEvent[] } | null> {
    const cfg = requireConfig();
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;

    const rooms = await uniRequest<RoomDbRow[]>({
      url: `${cfg.url}/rest/v1/rooms?room_code=eq.${encodeURIComponent(code)}&select=*&limit=1`,
      method: 'GET',
      header: buildHeaders(cfg.anonKey)
    });

    if (!Array.isArray(rooms) || rooms.length === 0) {
      return null;
    }

    const eventRows = await uniRequest<EventDbRow[]>({
      url: `${cfg.url}/rest/v1/score_events?room_code=eq.${encodeURIComponent(
        code
      )}&select=id,room_code,payload,created_at&order=created_at.asc&limit=1000`,
      method: 'GET',
      header: buildHeaders(cfg.anonKey)
    });

    const events = Array.isArray(eventRows)
      ? eventRows.map((r) => r.payload).filter((p): p is ScoreEvent => Boolean(p && p.id))
      : [];

    return {
      meta: rowToMeta(rooms[0]),
      events
    };
  }

  async function pushEvents(rawCode: string, events: ScoreEvent[]): Promise<void> {
    if (events.length === 0) return;
    const cfg = requireConfig();
    const code = normalizeRoomCode(rawCode);

    const rows: EventDbRow[] = events.map((ev) => ({
      id: ev.id,
      room_code: code,
      payload: ev,
      created_at: ev.createdAt
    }));

    await uniRequest<unknown>({
      url: `${cfg.url}/rest/v1/score_events`,
      method: 'POST',
      header: buildHeaders(cfg.anonKey, { Prefer: 'resolution=ignore-duplicates,return=minimal' }),
      data: rows
    });
  }

  async function updateRoomMeta(rawCode: string, meta: CloudRoomMeta): Promise<void> {
    const cfg = requireConfig();
    const code = normalizeRoomCode(rawCode);
    const body: RoomDbRow = {
      room_code: code,
      title: meta.title,
      initial_score: meta.initialScore,
      quick_steps: meta.quickSteps,
      players: meta.players,
      host_client_id: meta.hostClientId,
      updated_at: Date.now()
    };

    // 微信小程序 wx.request 不兼容 PATCH，使用 PostgREST POST upsert 保证全机型兼容
    await uniRequest<unknown>({
      url: `${cfg.url}/rest/v1/rooms`,
      method: 'POST',
      header: buildHeaders(cfg.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      data: body
    });
  }

  function subscribe(rawCode: string, handlers: RoomSubscribeHandlers): () => void {
    const cfg = getMemfireConfig();
    const code = normalizeRoomCode(rawCode);
    if (!cfg.url || !cfg.anonKey || !code) {
      handlers.onStatusChange('local');
      return () => {};
    }

    let closed = false;
    let socketTask: UniApp.SocketTask | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let refCounter = 1;
    let lastEventTs = 0;

    async function pullDelta() {
      if (closed) return;
      try {
        const res = await fetchRoom(code);
        if (!res || closed) return;
        handlers.onMetaUpdate(res.meta);
        if (res.events.length > 0) {
          const newest = res.events[res.events.length - 1].createdAt;
          if (newest >= lastEventTs) {
            lastEventTs = newest;
            handlers.onEvents(res.events);
          }
        }
      } catch {
        if (!closed) {
          handlers.onStatusChange('offline');
        }
      }
    }

    function startPolling() {
      if (pollTimer || closed) return;
      handlers.onStatusChange('polling');
      pollTimer = setInterval(() => {
        void pullDelta();
      }, 3000);
    }

    function stopPolling() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function stopHeartbeat() {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    }

    function sendJson(payload: Record<string, unknown>) {
      if (!socketTask || closed) return;
      try {
        socketTask.send({ data: JSON.stringify(payload) });
      } catch {
        // ignore send errors, reconnect/polling handles it
      }
    }

    function connectSocket() {
      if (closed || typeof uni.connectSocket !== 'function') {
        startPolling();
        return;
      }

      handlers.onStatusChange('connecting');
      const wsUrl = toRealtimeWsUrl(cfg.url, cfg.anonKey);

      try {
        socketTask = uni.connectSocket({
          url: wsUrl,
          complete() {}
        });
      } catch {
        startPolling();
        return;
      }

      socketTask.onOpen(() => {
        if (closed) return;
        stopPolling();
        handlers.onStatusChange('live');

        // 订阅 score_events INSERT + rooms UPDATE
        sendJson({
          topic: `realtime:room_${code}`,
          event: 'phx_join',
          payload: {
            config: {
              postgres_changes: [
                {
                  event: 'INSERT',
                  schema: 'public',
                  table: 'score_events',
                  filter: `room_code=eq.${code}`
                },
                {
                  event: 'UPDATE',
                  schema: 'public',
                  table: 'rooms',
                  filter: `room_code=eq.${code}`
                }
              ]
            }
          },
          ref: String(refCounter++)
        });

        // 建连后立刻做一次追平拉取，防止断线期间漏事件
        void pullDelta();

        stopHeartbeat();
        heartbeatTimer = setInterval(() => {
          sendJson({
            topic: 'phoenix',
            event: 'heartbeat',
            payload: {},
            ref: String(refCounter++)
          });
        }, 25000);
      });

      socketTask.onMessage((msg) => {
        if (closed || typeof msg.data !== 'string') return;
        try {
          const frame = JSON.parse(msg.data) as {
            event?: string;
            payload?: {
              data?: {
                table?: string;
                record?: Record<string, unknown>;
              };
            };
          };
          if (frame.event !== 'postgres_changes') return;
          const change = frame.payload?.data;
          if (!change?.record) return;

          if (change.table === 'score_events') {
            const ev = (change.record as unknown as EventDbRow).payload;
            if (ev && ev.id) {
              lastEventTs = Math.max(lastEventTs, ev.createdAt || 0);
              handlers.onEvents([ev]);
            }
          } else if (change.table === 'rooms') {
            const meta = rowToMeta(change.record as unknown as RoomDbRow);
            if (meta.roomCode === code) {
              handlers.onMetaUpdate(meta);
            }
          }
        } catch {
          // 忽略非 JSON 心跳帧
        }
      });

      socketTask.onError(() => {
        if (closed) return;
        stopHeartbeat();
        startPolling();
      });

      socketTask.onClose(() => {
        if (closed) return;
        stopHeartbeat();
        startPolling();
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (!closed) connectSocket();
          }, 8000);
        }
      });
    }

    connectSocket();

    return () => {
      closed = true;
      stopHeartbeat();
      stopPolling();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (socketTask) {
        try {
          socketTask.close({});
        } catch {
          // ignore
        }
        socketTask = null;
      }
    };
  }

  return {
    name: 'memfire-cloud',
    isConfigured: () => {
      const cfg = getMemfireConfig();
      return Boolean(cfg.url && cfg.anonKey);
    },
    createRoom,
    fetchRoom,
    pushEvents,
    updateRoomMeta,
    subscribe
  };
}
