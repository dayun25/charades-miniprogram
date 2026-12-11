/**
 * 微信云开发（WeChat CloudBase）实时同步适配器
 *
 * 优势：
 * 1. 免备案、免配置任何小程序合法域名，走微信官方内置通道
 * 2. 无需编写云函数：只需在云开发控制台建 1 张集合 `score_rooms` 并开启读写安全规则
 * 3. 原生 `db.collection('score_rooms').where({ _id }).watch()` 毫秒级实时推送 + 断线自动降级轮询
 * 4. 300ms 写入防抖合包 + 原子 `db.command.push()` 追加，并发多人记分不互相覆盖且省调用次数
 */

import { generateRoomCode, normalizeRoomCode } from '@/shared/utils/id';
import { getCloudSyncConfig } from '@/shared/utils/cloudConfig';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import type { ScoreEvent, ScorePlayer, ScoreSession } from '../types';
import type { CloudRoomMeta, RoomSubscribeHandlers, RoomSyncAdapter } from './types';

export const WXCLOUD_COLLECTION = 'score_rooms';
const WXCLOUD_CLEANUP_TS_KEY = 'playbox_wxcloud_cleanup_ts_v1';
const WXCLOUD_CLEANUP_THROTTLE_MS = 6 * 60 * 60 * 1000;
export const WXCLOUD_ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 云端 7 天未活动自动清理

interface WxCloudRoomDoc {
  _id: string;
  room_code?: string;
  title?: string;
  initial_score?: number;
  quick_steps?: number[];
  players?: ScorePlayer[];
  host_client_id?: string;
  updated_at?: number;
  created_at?: number;
  last_event_at?: number;
  last_active_at?: number;
  events?: ScoreEvent[];
}

interface WxCloudWatcher {
  close: () => Promise<void> | void;
}

interface WxCloudQuery {
  limit: (n: number) => WxCloudQuery;
  get: () => Promise<{ data: WxCloudRoomDoc[] }>;
  watch: (opts: {
    onChange: (snapshot: { type?: string; docs?: WxCloudRoomDoc[] }) => void;
    onError: (err: unknown) => void;
  }) => WxCloudWatcher;
}

interface WxCloudCollection {
  doc: (id: string) => {
    update: (opts: { data: Record<string, unknown> }) => Promise<unknown>;
    remove?: () => Promise<unknown>;
  };
  where: (cond: Record<string, unknown>) => WxCloudQuery;
  add: (opts: { data: WxCloudRoomDoc }) => Promise<unknown>;
  limit: (n: number) => WxCloudQuery;
}

interface WxCloudDb {
  collection: (name: string) => WxCloudCollection;
  command: {
    push: (values: unknown) => unknown;
    lt?: (value: number) => unknown;
  };
}

interface WxCloudApi {
  init: (opts?: { env?: string; traceUser?: boolean }) => void;
  database: (opts?: { env?: string }) => WxCloudDb;
}

let initializedEnvId: string | null = null;

function getWxCloudApi(): WxCloudApi | null {
  const g = globalThis as unknown as {
    wx?: { cloud?: WxCloudApi };
  };
  const api = g.wx?.cloud;
  if (!api || typeof api.init !== 'function' || typeof api.database !== 'function') {
    return null;
  }
  return api;
}

export function isWxCloudRuntimeAvailable(): boolean {
  return getWxCloudApi() !== null;
}

function getDb(envId: string): WxCloudDb {
  const api = getWxCloudApi();
  if (!api) {
    throw new Error('当前环境不支持微信云开发（请在微信小程序中运行，基础库 >= 2.2.3）');
  }
  const cleanEnv = envId.trim();
  if (!cleanEnv) {
    throw new Error('尚未填写微信云开发环境 ID');
  }
  if (initializedEnvId !== cleanEnv) {
    api.init({ env: cleanEnv, traceUser: true });
    initializedEnvId = cleanEnv;
  }
  return api.database({ env: cleanEnv });
}

function docToMeta(doc: WxCloudRoomDoc): CloudRoomMeta {
  return {
    roomCode: doc.room_code || doc._id,
    title: doc.title || '朋友聚会计分',
    initialScore: Number(doc.initial_score) || 0,
    quickSteps: Array.isArray(doc.quick_steps) && doc.quick_steps.length ? doc.quick_steps : [1, 5, 10],
    players: Array.isArray(doc.players) ? doc.players : [],
    hostClientId: doc.host_client_id || '',
    updatedAt: Number(doc.updated_at) || Date.now()
  };
}

function docToEvents(doc: WxCloudRoomDoc): ScoreEvent[] {
  if (!Array.isArray(doc.events)) return [];
  return doc.events.filter((ev): ev is ScoreEvent => Boolean(ev && typeof ev.id === 'string' && ev.id));
}

function friendlyWxCloudError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('collection not exists') || raw.includes('-502005')) {
    return `云开发数据库缺少集合「${WXCLOUD_COLLECTION}」，请先在云开发控制台创建`;
  }
  if (raw.includes('permission') || raw.includes('-502003')) {
    return `集合「${WXCLOUD_COLLECTION}」权限不足，请把安全规则设为 {"read": true, "write": true}`;
  }
  if (raw.includes('env') || raw.includes('-501000')) {
    return '云开发环境 ID 无效或未开通云开发，请检查环境 ID';
  }
  return raw || '微信云开发请求失败';
}

export async function testWxCloudConnection(
  envId: string
): Promise<{ ok: boolean; message: string }> {
  const cleanEnv = envId.trim();
  if (!cleanEnv) {
    return { ok: false, message: '请先填写微信云开发环境 ID' };
  }
  try {
    const db = getDb(cleanEnv);
    await db.collection(WXCLOUD_COLLECTION).limit(1).get();
    return { ok: true, message: '连接成功！微信云开发实时数据库已就绪' };
  } catch (err: unknown) {
    return { ok: false, message: friendlyWxCloudError(err) };
  }
}

export function createWxCloudAdapter(): RoomSyncAdapter {
  let activeManualSync: (() => Promise<void>) | null = null;

  // 300ms 防抖合包：连点多次 +1 合并成 1 次原子 _.push 更新，节省云开发调用次数
  const pendingByRoom = new Map<
    string,
    {
      events: ScoreEvent[];
      timer: ReturnType<typeof setTimeout> | null;
      waiters: Array<{ resolve: () => void; reject: (err: Error) => void }>;
    }
  >();

  function requireDb(): WxCloudDb {
    const cfg = getCloudSyncConfig();
    return getDb(cfg.wxcloudEnvId);
  }

  async function flushRoomEvents(roomCode: string): Promise<void> {
    const bucket = pendingByRoom.get(roomCode);
    if (!bucket) return;
    pendingByRoom.delete(roomCode);

    const eventsToSend = bucket.events;
    const waiters = bucket.waiters;
    if (eventsToSend.length === 0) {
      waiters.forEach((w) => w.resolve());
      return;
    }

    try {
      const db = requireDb();
      const _ = db.command;
      const now = Date.now();
      await db.collection(WXCLOUD_COLLECTION).doc(roomCode).update({
        data: {
          events: _.push(eventsToSend),
          last_event_at: now,
          last_active_at: now
        }
      });
      waiters.forEach((w) => w.resolve());
    } catch (err: unknown) {
      const error = new Error(friendlyWxCloudError(err));
      waiters.forEach((w) => w.reject(error));
    }
  }

  async function createRoom(session: ScoreSession): Promise<CloudRoomMeta> {
    const db = requireDb();
    const roomCode = session.roomCode ? normalizeRoomCode(session.roomCode) : generateRoomCode(6);
    const now = Date.now();

    try {
      const existedRes = await db
        .collection(WXCLOUD_COLLECTION)
        .where({ _id: roomCode })
        .limit(1)
        .get();

      const existed = existedRes.data?.[0];
      if (existed) {
        const existingEvents = docToEvents(existed);
        const existingIdSet = new Set(existingEvents.map((e) => e.id));
        const extraEvents = session.events.filter((e) => !existingIdSet.has(e.id));
        const updateData: Record<string, unknown> = {
          room_code: roomCode,
          title: session.title,
          initial_score: session.initialScore,
          quick_steps: session.quickSteps,
          players: session.players,
          host_client_id: session.hostClientId,
          updated_at: now,
          last_active_at: now
        };
        if (extraEvents.length > 0) {
          updateData.events = db.command.push(extraEvents);
        }
        await db.collection(WXCLOUD_COLLECTION).doc(roomCode).update({ data: updateData });
      } else {
        const doc: WxCloudRoomDoc = {
          _id: roomCode,
          room_code: roomCode,
          title: session.title,
          initial_score: session.initialScore,
          quick_steps: session.quickSteps,
          players: session.players,
          host_client_id: session.hostClientId,
          created_at: now,
          updated_at: now,
          last_event_at: now,
          last_active_at: now,
          events: session.events
        };
        await db.collection(WXCLOUD_COLLECTION).add({ data: doc });
      }
      // 6 小时节流静默清理 7 天前无活动的旧房间
      maybeCleanupExpiredWxRooms(db, now);
    } catch (err: unknown) {
      throw new Error(friendlyWxCloudError(err));
    }

    return {
      roomCode,
      title: session.title,
      initialScore: session.initialScore,
      quickSteps: session.quickSteps,
      players: session.players,
      hostClientId: session.hostClientId,
      updatedAt: now
    };
  }

  function maybeCleanupExpiredWxRooms(db: WxCloudDb, now: number) {
    if (typeof db.command.lt !== 'function') return;
    const lastTs = readStorage<number>(WXCLOUD_CLEANUP_TS_KEY, 0);
    if (now - lastTs < WXCLOUD_CLEANUP_THROTTLE_MS) return;
    writeStorage(WXCLOUD_CLEANUP_TS_KEY, now);

    const cutoff = now - WXCLOUD_ROOM_TTL_MS;
    void db
      .collection(WXCLOUD_COLLECTION)
      .where({ last_active_at: db.command.lt(cutoff) })
      .limit(10)
      .get()
      .then(async (res) => {
        const docs = Array.isArray(res?.data) ? res.data : [];
        for (const doc of docs) {
          if (doc && doc._id) {
            const docRef = db.collection(WXCLOUD_COLLECTION).doc(doc._id);
            if (typeof docRef.remove === 'function') {
              await docRef.remove();
            }
          }
        }
      })
      .catch(() => {
        // 清理失败不影响主流程
      });
  }

  async function fetchRoom(
    rawCode: string
  ): Promise<{ meta: CloudRoomMeta; events: ScoreEvent[] } | null> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    try {
      const db = requireDb();
      const res = await db.collection(WXCLOUD_COLLECTION).where({ _id: code }).limit(1).get();
      const doc = res.data?.[0];
      if (!doc) return null;
      return {
        meta: docToMeta(doc),
        events: docToEvents(doc)
      };
    } catch (err: unknown) {
      throw new Error(friendlyWxCloudError(err));
    }
  }

  function pushEvents(rawCode: string, events: ScoreEvent[]): Promise<void> {
    if (events.length === 0) return Promise.resolve();
    const code = normalizeRoomCode(rawCode);
    if (!code) return Promise.resolve();

    return new Promise((resolve, reject) => {
      let bucket = pendingByRoom.get(code);
      if (!bucket) {
        bucket = { events: [], timer: null, waiters: [] };
        pendingByRoom.set(code, bucket);
      }

      const existingIds = new Set(bucket.events.map((e) => e.id));
      for (const ev of events) {
        if (!existingIds.has(ev.id)) {
          bucket.events.push(ev);
          existingIds.add(ev.id);
        }
      }
      bucket.waiters.push({ resolve, reject });

      if (bucket.timer) {
        clearTimeout(bucket.timer);
      }
      bucket.timer = setTimeout(() => {
        void flushRoomEvents(code);
      }, 300);
    });
  }

  async function updateRoomMeta(rawCode: string, meta: CloudRoomMeta): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return;
    try {
      const db = requireDb();
      const now = Date.now();
      await db.collection(WXCLOUD_COLLECTION).doc(code).update({
        data: {
          title: meta.title,
          initial_score: meta.initialScore,
          quick_steps: meta.quickSteps,
          players: meta.players,
          host_client_id: meta.hostClientId,
          updated_at: now,
          last_active_at: now
        }
      });
    } catch (err: unknown) {
      throw new Error(friendlyWxCloudError(err));
    }
  }

  function subscribe(rawCode: string, handlers: RoomSubscribeHandlers): () => void {
    const cfg = getCloudSyncConfig();
    const code = normalizeRoomCode(rawCode);
    if (!cfg.wxcloudEnvId || !code || !isWxCloudRuntimeAvailable()) {
      handlers.onStatusChange('local');
      return () => {};
    }

    let closed = false;
    let watcher: WxCloudWatcher | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function stopPolling() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function closeWatcher() {
      if (watcher) {
        try {
          void watcher.close();
        } catch {
          // ignore
        }
        watcher = null;
      }
    }

    function applyDoc(doc: WxCloudRoomDoc) {
      if (closed) return;
      handlers.onMetaUpdate(docToMeta(doc));
      const events = docToEvents(doc);
      if (events.length > 0) {
        handlers.onEvents(events);
      }
    }

    async function pullOnce() {
      if (closed) return;
      try {
        const res = await fetchRoom(code);
        if (!res || closed) return;
        handlers.onMetaUpdate(res.meta);
        if (res.events.length > 0) {
          handlers.onEvents(res.events);
        }
      } catch {
        if (!closed) {
          handlers.onStatusChange('offline');
        }
      }
    }

    function startFallbackPolling() {
      if (pollTimer || closed) return;
      handlers.onStatusChange('polling');
      pollTimer = setInterval(() => {
        void pullOnce();
      }, 10_000);
    }

    function startWatch() {
      if (closed) return;
      closeWatcher();
      handlers.onStatusChange('connecting');
      try {
        const db = requireDb();
        watcher = db
          .collection(WXCLOUD_COLLECTION)
          .where({ _id: code })
          .watch({
            onChange(snapshot) {
              if (closed) return;
              stopPolling();
              handlers.onStatusChange('live');
              const doc = snapshot.docs?.[0];
              if (doc) {
                applyDoc(doc);
              }
            },
            onError() {
              if (closed) return;
              closeWatcher();
              startFallbackPolling();
              if (!reconnectTimer) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null;
                  if (!closed) startWatch();
                }, 10_000);
              }
            }
          });
      } catch {
        startFallbackPolling();
      }
    }

    activeManualSync = async () => {
      await pullOnce();
    };

    startWatch();

    return () => {
      closed = true;
      stopPolling();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      closeWatcher();
      activeManualSync = null;
    };
  }

  return {
    name: 'wxcloud',
    isConfigured: () => Boolean(getCloudSyncConfig().wxcloudEnvId) && isWxCloudRuntimeAvailable(),
    createRoom,
    fetchRoom,
    pushEvents,
    updateRoomMeta,
    subscribe,
    triggerManualSync: async () => {
      if (activeManualSync) {
        await activeManualSync();
      }
    }
  };
}
