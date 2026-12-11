/**
 * 局域网 UDP 实时同步适配器（同 Wi-Fi / 手机热点，零服务器、零域名、零费用、毫秒级同步）
 *
 * 工作原理：
 * 1. 基于微信小程序原生 wx.createUDPSocket()，无需任何服务器或 ICP 备案域名
 * 2. 优先绑定固定局域网端口 41234（若被占用自动退回随机端口），向 255.255.255.255:41234 广播 + 向已发现同桌设备直连单播双通道发送
 * 3. 大事件列表自动按 15 条/包切片发送，避免超过路由器 UDP MTU 丢包；前端 mergeEvents 按 id 幂等去重
 * 4. 支持大厅自动扫描附近同 Wi-Fi 的局域网房间，一键进房，无需手输房间号
 */

import { generateRoomCode, getOrCreateClientId, normalizeRoomCode } from '@/shared/utils/id';
import type { ScoreEvent, ScoreSession } from '../types';
import type {
  CloudRoomMeta,
  DiscoveredLanRoom,
  RoomSubscribeHandlers,
  RoomSyncAdapter
} from './types';

export const LAN_UDP_PORT = 41234;
const BROADCAST_ADDR = '255.255.255.255';
const EVENT_CHUNK_SIZE = 15;
const PEER_TTL_MS = 22_000;
const HEARTBEAT_INTERVAL_MS = 5_000;

interface UdpRemoteInfo {
  address: string;
  port: number;
}

interface UdpSocketLike {
  bind: (port?: number) => number;
  send: (options: { address: string; port: number; message: string | ArrayBuffer }) => void;
  close: () => void;
  onMessage: (cb: (res: { message: ArrayBuffer | string; remoteInfo: UdpRemoteInfo }) => void) => void;
  onError?: (cb: (err: unknown) => void) => void;
  onClose?: (cb: () => void) => void;
}

type LanPacket =
  | {
      t: 'hello';
      room: string;
      cid: string;
      needState?: boolean;
      eventCount?: number;
    }
  | {
      t: 'ev';
      room: string;
      cid: string;
      events: ScoreEvent[];
    }
  | {
      t: 'meta';
      room: string;
      cid: string;
      meta: CloudRoomMeta;
    }
  | {
      t: 'discover';
      cid: string;
    }
  | {
      t: 'announce';
      room: string;
      cid: string;
      title: string;
      playerCount: number;
    };

/** 纯 JS UTF-8 解码，兼容所有微信小程序基础库（无需依赖 TextDecoder） */
export function decodeUdpMessage(message: ArrayBuffer | string): string {
  if (typeof message === 'string') return message;
  const bytes = new Uint8Array(message);
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 0x80) {
      out += String.fromCharCode(c);
    } else if (c >= 0xc0 && c < 0xe0 && i < bytes.length) {
      const c2 = bytes[i++];
      out += String.fromCharCode(((c & 0x1f) << 6) | (c2 & 0x3f));
    } else if (c >= 0xe0 && c < 0xf0 && i + 1 < bytes.length) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode(((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f));
    } else if (c >= 0xf0 && i + 2 < bytes.length) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp = ((c & 0x07) << 18) | ((c2 & 0x3f) << 12) | ((c3 & 0x3f) << 6) | (c4 & 0x3f);
      const offset = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
    }
  }
  return out;
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function getUdpCreator(): (() => UdpSocketLike) | null {
  const g = globalThis as unknown as {
    wx?: { createUDPSocket?: () => UdpSocketLike };
    uni?: { createUDPSocket?: () => UdpSocketLike };
  };
  if (typeof g.wx?.createUDPSocket === 'function') {
    return () => g.wx!.createUDPSocket!();
  }
  if (typeof g.uni?.createUDPSocket === 'function') {
    return () => g.uni!.createUDPSocket!();
  }
  return null;
}

export function isLanUdpSupported(): boolean {
  return getUdpCreator() !== null;
}

function createBoundSocket(preferFixedPort: boolean): { socket: UdpSocketLike; localPort: number } {
  const creator = getUdpCreator();
  if (!creator) {
    throw new Error('当前运行环境不支持局域网 UDP（请在微信小程序真机中使用）');
  }
  const socket = creator();
  let localPort = 0;
  if (preferFixedPort) {
    try {
      localPort = socket.bind(LAN_UDP_PORT);
    } catch {
      localPort = socket.bind();
    }
  } else {
    localPort = socket.bind();
  }
  return { socket, localPort };
}

function sanitizeMetaForUdp(meta: CloudRoomMeta): CloudRoomMeta {
  return {
    ...meta,
    players: meta.players.map((p) => {
      // 局域网 UDP 单包建议 < 1200B，超过 600 字符的本地 base64 头像不经 UDP 广播以免分片丢包
      if (p.avatarUrl && p.avatarUrl.length > 600) {
        const copy = { ...p };
        delete copy.avatarUrl;
        return copy;
      }
      return p;
    })
  };
}

function safeSend(socket: UdpSocketLike, address: string, port: number, packet: LanPacket) {
  try {
    const payload =
      packet.t === 'meta' ? { ...packet, meta: sanitizeMetaForUdp(packet.meta) } : packet;
    socket.send({
      address,
      port,
      message: JSON.stringify(payload)
    });
  } catch {
    // 局域网广播偶发失败不影响主流程，心跳与单播会兜底
  }
}

/**
 * 在大厅扫描同一 Wi-Fi / 热点下已经开启的局域网房间
 * 返回停止扫描函数
 */
export function startLanRoomDiscovery(
  onRoomsChange: (rooms: DiscoveredLanRoom[]) => void
): () => void {
  if (!isLanUdpSupported()) {
    onRoomsChange([]);
    return () => {};
  }

  let closed = false;
  let socket: UdpSocketLike | null = null;
  let scanTimer: ReturnType<typeof setInterval> | null = null;
  const selfCid = getOrCreateClientId();
  const roomMap = new Map<string, DiscoveredLanRoom>();

  function emitRooms() {
    const now = Date.now();
    for (const [key, item] of roomMap.entries()) {
      if (now - item.lastSeenAt > 12_000) {
        roomMap.delete(key);
      }
    }
    const sorted = Array.from(roomMap.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
    onRoomsChange(sorted);
  }

  try {
    const bound = createBoundSocket(false);
    socket = bound.socket;
  } catch {
    onRoomsChange([]);
    return () => {};
  }

  socket.onMessage((res) => {
    if (closed) return;
    try {
      const text = decodeUdpMessage(res.message);
      const pkt = JSON.parse(text) as LanPacket;
      if (pkt.t !== 'announce' || pkt.cid === selfCid) return;
      const code = normalizeRoomCode(pkt.room);
      if (!code) return;
      roomMap.set(code, {
        roomCode: code,
        title: pkt.title || '朋友聚会计分',
        playerCount: Number(pkt.playerCount) || 2,
        hostAddress: res.remoteInfo?.address || '',
        hostPort: res.remoteInfo?.port || LAN_UDP_PORT,
        lastSeenAt: Date.now()
      });
      emitRooms();
    } catch {
      // ignore malformed packets
    }
  });

  const sendDiscover = () => {
    if (closed || !socket) return;
    safeSend(socket, BROADCAST_ADDR, LAN_UDP_PORT, {
      t: 'discover',
      cid: selfCid
    });
    emitRooms();
  };

  sendDiscover();
  scanTimer = setInterval(sendDiscover, 3_000);

  return () => {
    closed = true;
    if (scanTimer) {
      clearInterval(scanTimer);
      scanTimer = null;
    }
    if (socket) {
      try {
        socket.close();
      } catch {
        // ignore
      }
      socket = null;
    }
  };
}

export function createLanUdpAdapter(): RoomSyncAdapter {
  const selfCid = getOrCreateClientId();

  let activeRoomCode: string | null = null;
  let activeBroadcastFn: ((packet: LanPacket) => void) | null = null;
  let activeRequestSyncFn: (() => void) | null = null;

  async function createRoom(session: ScoreSession): Promise<CloudRoomMeta> {
    if (!isLanUdpSupported()) {
      throw new Error('当前环境不支持局域网 UDP，请在微信小程序真机中使用');
    }
    const roomCode = session.roomCode ? normalizeRoomCode(session.roomCode) : generateRoomCode(6);
    return {
      roomCode,
      title: session.title,
      initialScore: session.initialScore,
      quickSteps: session.quickSteps,
      players: session.players,
      hostClientId: session.hostClientId,
      updatedAt: Date.now()
    };
  }

  async function fetchRoom(
    rawCode: string
  ): Promise<{ meta: CloudRoomMeta; events: ScoreEvent[] } | null> {
    if (!isLanUdpSupported()) {
      throw new Error('当前环境不支持局域网 UDP，请在微信小程序真机中使用');
    }
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;

    return new Promise((resolve) => {
      let settled = false;
      let foundMeta: CloudRoomMeta | null = null;
      const collectedEvents = new Map<string, ScoreEvent>();
      let socket: UdpSocketLike | null = null;
      let retryTimer: ReturnType<typeof setInterval> | null = null;
      let settleGraceTimer: ReturnType<typeof setTimeout> | null = null;
      let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

      function finish(result: { meta: CloudRoomMeta; events: ScoreEvent[] } | null) {
        if (settled) return;
        settled = true;
        if (retryTimer) clearInterval(retryTimer);
        if (settleGraceTimer) clearTimeout(settleGraceTimer);
        if (hardTimeoutTimer) clearTimeout(hardTimeoutTimer);
        if (socket) {
          try {
            socket.close();
          } catch {
            // ignore
          }
          socket = null;
        }
        resolve(result);
      }

      try {
        socket = createBoundSocket(false).socket;
      } catch {
        finish(null);
        return;
      }

      socket.onMessage((res) => {
        if (settled) return;
        try {
          const pkt = JSON.parse(decodeUdpMessage(res.message)) as LanPacket;
          if (pkt.cid === selfCid) return;
          if ('room' in pkt && normalizeRoomCode(pkt.room) !== code) return;

          if (pkt.t === 'meta' && pkt.meta) {
            foundMeta = pkt.meta;
          } else if (pkt.t === 'ev' && Array.isArray(pkt.events)) {
            for (const ev of pkt.events) {
              if (ev && ev.id) collectedEvents.set(ev.id, ev);
            }
          }

          if (foundMeta) {
            // 收到房间元信息后再等 450ms 收齐其余分片事件包
            if (settleGraceTimer) clearTimeout(settleGraceTimer);
            settleGraceTimer = setTimeout(() => {
              finish({
                meta: foundMeta!,
                events: Array.from(collectedEvents.values())
              });
            }, 450);
          }
        } catch {
          // ignore
        }
      });

      const sendHello = () => {
        if (!socket || settled) return;
        safeSend(socket, BROADCAST_ADDR, LAN_UDP_PORT, {
          t: 'hello',
          room: code,
          cid: selfCid,
          needState: true,
          eventCount: 0
        });
      };

      sendHello();
      retryTimer = setInterval(sendHello, 800);
      hardTimeoutTimer = setTimeout(() => {
        if (foundMeta) {
          finish({
            meta: foundMeta,
            events: Array.from(collectedEvents.values())
          });
        } else {
          finish(null);
        }
      }, 4000);
    });
  }

  async function pushEvents(rawCode: string, events: ScoreEvent[]): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (!code || events.length === 0 || activeRoomCode !== code || !activeBroadcastFn) return;
    const chunks = chunkArray(events, EVENT_CHUNK_SIZE);
    for (const chunk of chunks) {
      activeBroadcastFn({
        t: 'ev',
        room: code,
        cid: selfCid,
        events: chunk
      });
    }
  }

  async function updateRoomMeta(rawCode: string, meta: CloudRoomMeta): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (!code || activeRoomCode !== code || !activeBroadcastFn) return;
    activeBroadcastFn({
      t: 'meta',
      room: code,
      cid: selfCid,
      meta
    });
  }

  function subscribe(rawCode: string, handlers: RoomSubscribeHandlers): () => void {
    const code = normalizeRoomCode(rawCode);
    if (!code || !isLanUdpSupported()) {
      handlers.onStatusChange('offline');
      return () => {};
    }

    let closed = false;
    let socket: UdpSocketLike | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    const peers = new Map<string, { address: string; port: number; lastSeen: number }>();

    try {
      socket = createBoundSocket(true).socket;
    } catch {
      handlers.onStatusChange('offline');
      return () => {};
    }

    function prunePeersAndNotify() {
      const now = Date.now();
      for (const [k, peer] of peers.entries()) {
        if (now - peer.lastSeen > PEER_TTL_MS) {
          peers.delete(k);
        }
      }
      const count = peers.size;
      handlers.onPeerCountChange?.(count);
      handlers.onStatusChange(count > 0 ? 'lan-live' : 'lan-searching');
    }

    function sendToTarget(address: string, port: number, packet: LanPacket) {
      if (!socket || closed) return;
      safeSend(socket, address, port, packet);
    }

    function broadcastAndUnicast(packet: LanPacket) {
      if (!socket || closed) return;
      safeSend(socket, BROADCAST_ADDR, LAN_UDP_PORT, packet);
      for (const peer of peers.values()) {
        safeSend(socket, peer.address, peer.port, packet);
      }
    }

    function sendFullSnapshotTo(address: string, port: number) {
      const snap = handlers.getSessionSnapshot?.();
      if (!snap) return;
      sendToTarget(address, port, {
        t: 'meta',
        room: code,
        cid: selfCid,
        meta: snap.meta
      });
      const chunks = chunkArray(snap.events, EVENT_CHUNK_SIZE);
      for (const chunk of chunks) {
        sendToTarget(address, port, {
          t: 'ev',
          room: code,
          cid: selfCid,
          events: chunk
        });
      }
    }

    socket.onMessage((res) => {
      if (closed) return;
      try {
        const pkt = JSON.parse(decodeUdpMessage(res.message)) as LanPacket;
        if (pkt.cid === selfCid) return;

        const remoteAddr = res.remoteInfo?.address;
        const remotePort = res.remoteInfo?.port || LAN_UDP_PORT;

        if (pkt.t === 'discover') {
          const snap = handlers.getSessionSnapshot?.();
          if (snap && remoteAddr) {
            sendToTarget(remoteAddr, remotePort, {
              t: 'announce',
              room: code,
              cid: selfCid,
              title: snap.meta.title,
              playerCount: snap.meta.players.filter((p) => p.active).length
            });
          }
          return;
        }

        if (!('room' in pkt) || normalizeRoomCode(pkt.room) !== code) return;

        if (remoteAddr) {
          peers.set(pkt.cid, {
            address: remoteAddr,
            port: remotePort,
            lastSeen: Date.now()
          });
          prunePeersAndNotify();
        }

        if (pkt.t === 'hello') {
          const snap = handlers.getSessionSnapshot?.();
          const localCount = snap?.events.length || 0;
          if (remoteAddr && (pkt.needState || (pkt.eventCount !== undefined && pkt.eventCount < localCount))) {
            sendFullSnapshotTo(remoteAddr, remotePort);
          } else if (remoteAddr) {
            // 仅回应 hello 保持在线状态
            sendToTarget(remoteAddr, remotePort, {
              t: 'hello',
              room: code,
              cid: selfCid,
              needState: false,
              eventCount: localCount
            });
          }
        } else if (pkt.t === 'ev' && Array.isArray(pkt.events) && pkt.events.length > 0) {
          handlers.onEvents(pkt.events);
        } else if (pkt.t === 'meta' && pkt.meta) {
          handlers.onMetaUpdate(pkt.meta);
        }
      } catch {
        // ignore
      }
    });

    socket.onError?.(() => {
      if (!closed) {
        handlers.onStatusChange('offline');
      }
    });

    activeRoomCode = code;
    activeBroadcastFn = broadcastAndUnicast;
    activeRequestSyncFn = () => {
      const snap = handlers.getSessionSnapshot?.();
      broadcastAndUnicast({
        t: 'hello',
        room: code,
        cid: selfCid,
        needState: true,
        eventCount: snap?.events.length || 0
      });
    };

    handlers.onStatusChange('lan-searching');
    handlers.onPeerCountChange?.(0);

    // 立即广播上线 + 请求同步
    activeRequestSyncFn();

    heartbeatTimer = setInterval(() => {
      if (closed) return;
      prunePeersAndNotify();
      const snap = handlers.getSessionSnapshot?.();
      broadcastAndUnicast({
        t: 'hello',
        room: code,
        cid: selfCid,
        needState: false,
        eventCount: snap?.events.length || 0
      });
    }, HEARTBEAT_INTERVAL_MS);

    return () => {
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (activeRoomCode === code) {
        activeRoomCode = null;
        activeBroadcastFn = null;
        activeRequestSyncFn = null;
      }
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore
        }
        socket = null;
      }
    };
  }

  return {
    name: 'lan-udp',
    isConfigured: () => isLanUdpSupported(),
    createRoom,
    fetchRoom,
    pushEvents,
    updateRoomMeta,
    subscribe,
    triggerManualSync: async () => {
      activeRequestSyncFn?.();
    }
  };
}
