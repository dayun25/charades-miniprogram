/**
 * 本地持久化封装（wx.getStorageSync / wx.setStorageSync）
 * 在 Node.js 单元测试环境下自动降级到内存 Map。
 */

const STORAGE_KEYS = {
  SETTINGS: 'charades_settings_v1',
  CUSTOM_DECKS: 'charades_custom_decks_v1',
  DECK_PROGRESS: 'charades_deck_progress_v1'
};

/**
 * @typedef {Object} GameSettings
 * @property {number} duration 每局时长（秒）：60 | 90 | 120
 * @property {'tilt' | 'touch'} controlMode 控制模式
 * @property {boolean} soundEnabled 是否开启音效
 * @property {boolean} vibrateEnabled 是否开启震动
 * @property {boolean} invertTilt 是否反转前倾/后仰方向（部分安卓机型适配）
 */

/**
 * @typedef {Object} CustomDeck
 * @property {string} id
 * @property {string} title
 * @property {string} color
 * @property {string} emoji
 * @property {string[]} words
 * @property {number} updatedAt
 */

/** @type {GameSettings} */
const DEFAULT_SETTINGS = {
  duration: 90,
  controlMode: 'tilt',
  soundEnabled: true,
  vibrateEnabled: true,
  invertTilt: false
};

const memoryFallback = new Map();

function hasWxStorage() {
  return typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function';
}

/**
 * @param {string} key
 * @param {*} fallback
 */
function readStorage(key, fallback) {
  try {
    if (hasWxStorage()) {
      const val = wx.getStorageSync(key);
      return val === '' || val === undefined || val === null ? fallback : val;
    }
    return memoryFallback.has(key) ? memoryFallback.get(key) : fallback;
  } catch (_err) {
    return fallback;
  }
}

/**
 * @param {string} key
 * @param {*} value
 */
function writeStorage(key, value) {
  try {
    if (hasWxStorage()) {
      wx.setStorageSync(key, value);
    } else {
      memoryFallback.set(key, value);
    }
  } catch (_err) {
    // 忽略存储超限等极端错误，避免打断游戏流程
  }
}

const MIN_DURATION_SEC = 15;
const MAX_DURATION_SEC = 600;

/**
 * 约束每局时长到合法区间（15秒 ~ 10分钟）
 * @param {number} sec
 * @returns {number}
 */
function clampDuration(sec) {
  const num = Math.round(Number(sec));
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.duration;
  return Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, num));
}

/**
 * @returns {GameSettings}
 */
function getSettings() {
  const saved = readStorage(STORAGE_KEYS.SETTINGS, null);
  const merged = Object.assign({}, DEFAULT_SETTINGS, saved || {});
  merged.duration = clampDuration(merged.duration);
  return merged;
}

/**
 * @param {Partial<GameSettings>} patch
 * @returns {GameSettings}
 */
function saveSettings(patch) {
  const next = Object.assign({}, getSettings(), patch);
  next.duration = clampDuration(next.duration);
  writeStorage(STORAGE_KEYS.SETTINGS, next);
  return next;
}

/**
 * @returns {CustomDeck[]}
 */
function getCustomDecks() {
  const list = readStorage(STORAGE_KEYS.CUSTOM_DECKS, []);
  return Array.isArray(list) ? list : [];
}

/**
 * @param {CustomDeck[]} decks
 */
function saveCustomDecks(decks) {
  writeStorage(STORAGE_KEYS.CUSTOM_DECKS, decks);
}

/**
 * 新增或更新自定义词库
 * @param {{ id?: string, title: string, color?: string, emoji?: string, words: string[] }} input
 * @returns {CustomDeck}
 */
function upsertCustomDeck(input) {
  const list = getCustomDecks();
  const now = Date.now();
  const id = input.id || `custom_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const deck = {
    id,
    title: input.title,
    color: input.color || '#A7F3D0',
    emoji: input.emoji || '✨',
    words: input.words,
    updatedAt: now
  };
  const idx = list.findIndex((item) => item.id === id);
  if (idx >= 0) {
    list[idx] = deck;
  } else {
    list.unshift(deck);
  }
  saveCustomDecks(list);
  return deck;
}

/**
 * 删除自定义词库
 * @param {string} id
 */
function deleteCustomDeck(id) {
  const list = getCustomDecks().filter((item) => item.id !== id);
  saveCustomDecks(list);
  clearDeckProgress(id);
}

/**
 * @returns {Record<string, { order: number[], cursor: number, wordCount: number, lastWord?: string }>}
 */
function getAllDeckProgress() {
  const map = readStorage(STORAGE_KEYS.DECK_PROGRESS, {});
  return map && typeof map === 'object' ? map : {};
}

/**
 * @param {string} deckId
 * @param {{ order: number[], cursor: number, wordCount: number, lastWord?: string }} progress
 */
function saveDeckProgress(deckId, progress) {
  const all = getAllDeckProgress();
  all[deckId] = progress;
  writeStorage(STORAGE_KEYS.DECK_PROGRESS, all);
}

/**
 * @param {string} deckId
 */
function clearDeckProgress(deckId) {
  const all = getAllDeckProgress();
  if (all[deckId]) {
    delete all[deckId];
    writeStorage(STORAGE_KEYS.DECK_PROGRESS, all);
  }
}

module.exports = {
  DEFAULT_SETTINGS,
  MIN_DURATION_SEC,
  MAX_DURATION_SEC,
  STORAGE_KEYS,
  clampDuration,
  getSettings,
  saveSettings,
  getCustomDecks,
  saveCustomDecks,
  upsertCustomDeck,
  deleteCustomDeck,
  getAllDeckProgress,
  saveDeckProgress,
  clearDeckProgress
};
