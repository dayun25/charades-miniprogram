'use strict';

/**
 * 聚玩工具箱 · 全能计分板 — uniCloud（支付宝云免费版）省额度同步云函数
 *
 * 部署步骤：
 * 1. 在 uniCloud 支付宝云控制台创建一个数据表（Collection）：score_rooms
 * 2. 创建云函数 score-sync，把本文件内容粘贴到 index.js 并上传部署
 * 3. 在云函数详情页开启「URL 化」，路径填 /score-sync，复制完整 URL 填入小程序即可
 *
 * 省额度核心设计：
 * - 单表 score_rooms（每个房间 1 条文档），每次请求仅 1~2 次数据库操作
 * - 写入顺带拉取（push_events / update_meta 在同一次调用里直接返回别人新记的分）
 * - 增量拉取（仅返回 createdAt >= sinceTs 的新事件，以及有变化时的房间元信息）
 * - 可选安全口令校验（防陌生人刷爆每月 1.5 万次免费调用额度）
 */

const db = uniCloud.database();
const dbCmd = db.command;
const COLLECTION = 'score_rooms';
const MAX_EVENTS_PER_ROOM = 1500;
const ROOM_TTL_DAYS = 7;
const ROOM_TTL_MS = ROOM_TTL_DAYS * 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 同实例每小时最多顺带清理一次，零额外云函数调用
let lastCleanupAt = 0;

// 可选：如想防止别人刷你的免费云函数，填一个自定义口令（或在控制台配置环境变量 PLAYBOX_TOKEN）
// 留空字符串 '' 表示不校验口令
const HARDCODED_TOKEN = '';

function getExpectedToken() {
  return String((process.env && process.env.PLAYBOX_TOKEN) || HARDCODED_TOKEN || '').trim();
}

function makeResponse(statusCode, body) {
  return {
    mpserverlessComposedResponse: true,
    isBase64Encoded: false,
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, x-playbox-token',
      'access-control-allow-methods': 'GET, POST, OPTIONS'
    },
    body: JSON.stringify(body)
  };
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      return String(headers[key] || '');
    }
  }
  return '';
}

function parseRequestBody(event) {
  if (!event) return {};
  if (typeof event.body === 'string') {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    if (!raw.trim()) return {};
    return JSON.parse(raw);
  }
  if (event.body && typeof event.body === 'object') {
    return event.body;
  }
  // 兼容直接 invoke（非 URL 化）
  if (event.action) return event;
  return {};
}

function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function isValidRoomCode(code) {
  return /^[A-Z0-9]{4,12}$/.test(code);
}

function sanitizeEvent(ev) {
  if (!ev || typeof ev !== 'object' || typeof ev.id !== 'string' || !ev.id) return null;
  if (typeof ev.type !== 'string') return null;
  const createdAt = Number(ev.createdAt) || Date.now();
  return Object.assign({}, ev, { createdAt });
}

function dedupeAndSortEvents(events) {
  const map = new Map();
  for (const ev of events || []) {
    const clean = sanitizeEvent(ev);
    if (clean && !map.has(clean.id)) {
      map.set(clean.id, clean);
    }
  }
  const list = Array.from(map.values()).sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
  return list.length > MAX_EVENTS_PER_ROOM ? list.slice(-MAX_EVENTS_PER_ROOM) : list;
}

function mergePlayersById(existingPlayers, incomingPlayers) {
  const existingList = Array.isArray(existingPlayers) ? existingPlayers : [];
  const incomingList = Array.isArray(incomingPlayers) ? incomingPlayers : [];
  if (incomingList.length === 0) return existingList;
  if (existingList.length === 0) return incomingList;

  const existingById = new Map();
  for (const p of existingList) {
    if (p && p.id) existingById.set(p.id, p);
  }

  const merged = [];
  const seen = new Set();
  for (const p of incomingList) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    const prev = existingById.get(p.id);
    merged.push(
      prev
        ? Object.assign({}, prev, p, {
            avatarUrl: p.avatarUrl || prev.avatarUrl,
            clientId: p.clientId || prev.clientId
          })
        : p
    );
  }
  for (const p of existingList) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    merged.push(p);
  }
  return merged;
}

function toRoomMeta(doc) {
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

function buildDeltaPayload(doc, sinceTs, sinceMetaTs) {
  const allEvents = Array.isArray(doc.events) ? doc.events : [];
  const since = Number(sinceTs) || 0;
  // 放宽 2 秒边界窗口，避免客户端时钟轻微偏差漏事件（前端 mergeEvents 按 id 幂等去重）
  const safeCutoff = since > 2000 ? since - 2000 : 0;
  const deltaEvents = safeCutoff > 0
    ? allEvents.filter((ev) => (Number(ev.createdAt) || 0) >= safeCutoff)
    : allEvents;

  const metaUpdatedAt = Number(doc.updated_at) || 0;
  const metaChanged = !sinceMetaTs || metaUpdatedAt > Number(sinceMetaTs);

  return {
    ok: true,
    meta: metaChanged ? toRoomMeta(doc) : null,
    metaUpdatedAt,
    events: deltaEvents
  };
}

async function getRoomDoc(roomCode) {
  const res = await db.collection(COLLECTION).doc(roomCode).get();
  if (!res || !Array.isArray(res.data) || res.data.length === 0) {
    return null;
  }
  return res.data[0];
}

async function cleanupExpiredRooms(force) {
  const now = Date.now();
  if (!force && now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return 0;
  }
  lastCleanupAt = now;
  const cutoff = now - ROOM_TTL_MS;
  let removed = 0;
  try {
    // 兼容新版（有 last_active_at）与旧版（仅有 updated_at）文档，单批最多清 20 条避免超时
    const res = await db
      .collection(COLLECTION)
      .where(
        dbCmd.or([
          { last_active_at: dbCmd.lt(cutoff) },
          { last_active_at: dbCmd.exists(false), updated_at: dbCmd.lt(cutoff) }
        ])
      )
      .limit(20)
      .get();

    const expiredDocs = Array.isArray(res && res.data) ? res.data : [];
    for (const doc of expiredDocs) {
      if (doc && doc._id) {
        await db.collection(COLLECTION).doc(doc._id).remove();
        removed += 1;
      }
    }
  } catch (err) {
    // 清理异常不影响主流程
  }
  return removed;
}

exports.main = async (event) => {
  // 支持在 uniCloud 控制台直接配置定时触发器（如每日凌晨自动清理过期房间）
  if (event && (event.Type === 'Timer' || event.timingTriggerConfig)) {
    const deleted = await cleanupExpiredRooms(true);
    return { ok: true, deleted, ttlDays: ROOM_TTL_DAYS };
  }

  const method = String(event.httpMethod || 'POST').toUpperCase();
  if (method === 'OPTIONS') {
    return makeResponse(200, { ok: true });
  }

  const expectedToken = getExpectedToken();
  if (expectedToken) {
    const incomingToken = getHeader(event.headers, 'x-playbox-token').trim();
    if (incomingToken !== expectedToken) {
      return makeResponse(401, { ok: false, message: '同步口令不正确，请检查云同步配置' });
    }
  }

  if (method === 'GET') {
    return makeResponse(200, {
      ok: true,
      service: 'playbox-score-sync',
      provider: 'unicloud-alipay',
      ts: Date.now()
    });
  }

  let body;
  try {
    body = parseRequestBody(event);
  } catch (err) {
    return makeResponse(400, { ok: false, message: '请求体 JSON 格式错误' });
  }

  const action = String(body.action || '').trim();

  if (action === 'ping') {
    return makeResponse(200, {
      ok: true,
      service: 'playbox-score-sync',
      provider: 'unicloud-alipay',
      ttlDays: ROOM_TTL_DAYS,
      ts: Date.now()
    });
  }

  if (action === 'cleanup') {
    const deleted = await cleanupExpiredRooms(true);
    return makeResponse(200, { ok: true, deleted, ttlDays: ROOM_TTL_DAYS });
  }

  const roomCode = normalizeRoomCode(body.roomCode);
  if (!isValidRoomCode(roomCode)) {
    return makeResponse(400, { ok: false, message: '无效的房间号（需为 4~12 位字母数字）' });
  }

  try {
    if (action === 'create_room') {
      const now = Date.now();
      const inputMeta = body.meta || {};
      const inputEvents = dedupeAndSortEvents(body.events || []);
      const existing = await getRoomDoc(roomCode);

      if (existing) {
        const mergedEvents = dedupeAndSortEvents((existing.events || []).concat(inputEvents));
        const patch = {
          room_code: roomCode,
          title: String(inputMeta.title || existing.title || '朋友聚会计分').slice(0, 24),
          initial_score: Number(inputMeta.initialScore ?? existing.initial_score) || 0,
          quick_steps: Array.isArray(inputMeta.quickSteps) && inputMeta.quickSteps.length
            ? inputMeta.quickSteps
            : (existing.quick_steps || [1, 5, 10]),
          players: mergePlayersById(existing.players, inputMeta.players),
          host_client_id: String(inputMeta.hostClientId || existing.host_client_id || ''),
          updated_at: now,
          last_active_at: now,
          events: mergedEvents
        };
        await db.collection(COLLECTION).doc(roomCode).update(patch);
        await cleanupExpiredRooms(false);
        return makeResponse(200, {
          ok: true,
          meta: toRoomMeta(Object.assign({ _id: roomCode }, patch)),
          events: mergedEvents
        });
      }

      const newDoc = {
        _id: roomCode,
        room_code: roomCode,
        title: String(inputMeta.title || '朋友聚会计分').slice(0, 24),
        initial_score: Number(inputMeta.initialScore) || 0,
        quick_steps: Array.isArray(inputMeta.quickSteps) && inputMeta.quickSteps.length
          ? inputMeta.quickSteps
          : [1, 5, 10],
        players: Array.isArray(inputMeta.players) ? inputMeta.players : [],
        host_client_id: String(inputMeta.hostClientId || ''),
        created_at: now,
        updated_at: now,
        last_active_at: now,
        events: inputEvents
      };
      await db.collection(COLLECTION).add(newDoc);
      await cleanupExpiredRooms(false);
      return makeResponse(200, {
        ok: true,
        meta: toRoomMeta(newDoc),
        events: inputEvents
      });
    }

    if (action === 'pull') {
      const doc = await getRoomDoc(roomCode);
      if (!doc) {
        return makeResponse(404, { ok: false, message: `未找到房间 ${roomCode}` });
      }
      return makeResponse(200, buildDeltaPayload(doc, body.sinceTs, body.sinceMetaTs));
    }

    if (action === 'push_events') {
      const doc = await getRoomDoc(roomCode);
      if (!doc) {
        return makeResponse(404, { ok: false, message: `房间 ${roomCode} 不存在` });
      }
      const incoming = dedupeAndSortEvents(body.events || []);
      const existingEvents = Array.isArray(doc.events) ? doc.events : [];
      const existingIdSet = new Set(existingEvents.map((e) => e && e.id));
      const trulyNew = incoming.filter((e) => !existingIdSet.has(e.id));

      let latestEvents = existingEvents;
      if (trulyNew.length > 0) {
        const now = Date.now();
        if (existingEvents.length + trulyNew.length <= MAX_EVENTS_PER_ROOM) {
          // 原子 push 追加，避免双端并发记分互相覆盖
          await db.collection(COLLECTION).doc(roomCode).update({
            events: dbCmd.push(trulyNew),
            last_event_at: now,
            last_active_at: now
          });
          latestEvents = existingEvents.concat(trulyNew);
        } else {
          latestEvents = dedupeAndSortEvents(existingEvents.concat(trulyNew));
          await db.collection(COLLECTION).doc(roomCode).update({
            events: latestEvents,
            last_event_at: now,
            last_active_at: now
          });
        }
      }

      const virtualDoc = Object.assign({}, doc, { events: latestEvents });
      return makeResponse(200, buildDeltaPayload(virtualDoc, body.sinceTs, body.sinceMetaTs));
    }

    if (action === 'update_meta') {
      const doc = await getRoomDoc(roomCode);
      if (!doc) {
        return makeResponse(404, { ok: false, message: `房间 ${roomCode} 不存在` });
      }
      const inputMeta = body.meta || {};
      const now = Date.now();
      const patch = {
        title: String(inputMeta.title || doc.title || '朋友聚会计分').slice(0, 24),
        initial_score: Number(inputMeta.initialScore ?? doc.initial_score) || 0,
        quick_steps: Array.isArray(inputMeta.quickSteps) && inputMeta.quickSteps.length
          ? inputMeta.quickSteps
          : (doc.quick_steps || [1, 5, 10]),
        players: mergePlayersById(doc.players, inputMeta.players),
        host_client_id: String(inputMeta.hostClientId || doc.host_client_id || ''),
        updated_at: now,
        last_active_at: now
      };
      await db.collection(COLLECTION).doc(roomCode).update(patch);

      const virtualDoc = Object.assign({}, doc, patch);
      return makeResponse(200, buildDeltaPayload(virtualDoc, body.sinceTs, 0));
    }

    return makeResponse(400, { ok: false, message: `不支持的操作: ${action}` });
  } catch (err) {
    return makeResponse(500, {
      ok: false,
      message: err && err.message ? String(err.message) : '云端处理异常'
    });
  }
};
