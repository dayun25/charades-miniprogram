/**
 * 词库聚合、Fisher-Yates 洗牌与跨局不重复抽题
 */

const { BUILTIN_DECKS, MIX_ALL_META } = require('../data/wordbooks');
const storage = require('./storage');

/**
 * Fisher-Yates 洗牌，返回新数组
 * @param {number[]} indices
 * @param {() => number} [rng]
 * @returns {number[]}
 */
function shuffleIndices(indices, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const arr = indices.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * 获取动态聚合的“随机大乱斗”词库
 */
function getMixAllDeck() {
  const seen = new Set();
  const allWords = [];
  for (let i = 0; i < BUILTIN_DECKS.length; i++) {
    const words = BUILTIN_DECKS[i].words;
    for (let j = 0; j < words.length; j++) {
      if (!seen.has(words[j])) {
        seen.add(words[j]);
        allWords.push(words[j]);
      }
    }
  }
  return Object.assign({}, MIX_ALL_META, {
    words: allWords,
    isBuiltin: true,
    isMix: true
  });
}

/**
 * 获取全部内置词库（不含随机大乱斗）
 */
function getBuiltinDecks() {
  return BUILTIN_DECKS.map((d) => Object.assign({}, d, { isBuiltin: true }));
}

/**
 * 按 ID 查找词库（内置 / 随机大乱斗 / 自定义）
 * @param {string} deckId
 */
function getDeckById(deckId) {
  if (deckId === MIX_ALL_META.id) {
    return getMixAllDeck();
  }
  const builtin = BUILTIN_DECKS.find((d) => d.id === deckId);
  if (builtin) {
    return Object.assign({}, builtin, { isBuiltin: true });
  }
  const custom = storage.getCustomDecks().find((d) => d.id === deckId);
  if (custom) {
    return Object.assign({}, custom, {
      subtitle: `自定义词包 · ${custom.words.length} 词`,
      isBuiltin: false
    });
  }
  return null;
}

/**
 * 从指定词库抽取下一个不重复词条（自动持久化进度，抽完后无缝重新洗牌）
 * @param {string} deckId
 * @param {string[]} words
 * @param {() => number} [rng]
 * @returns {{ word: string, remaining: number, total: number, reshuffled: boolean }}
 */
function drawNextWord(deckId, words, rng) {
  if (!Array.isArray(words) || words.length === 0) {
    return { word: '词库为空', remaining: 0, total: 0, reshuffled: false };
  }

  const allProgress = storage.getAllDeckProgress();
  let state = allProgress[deckId];
  let reshuffled = false;

  const needsReset =
    !state ||
    !Array.isArray(state.order) ||
    state.wordCount !== words.length ||
    state.cursor >= state.order.length;

  if (needsReset) {
    const base = Array.from({ length: words.length }, (_, idx) => idx);
    const prevLastWord = state ? state.lastWord : undefined;
    const order = shuffleIndices(base, rng);

    // 若新轮第一词恰好等于上一轮最后一词，将其交换到末尾避免连续重复
    if (words.length > 1 && prevLastWord && words[order[0]] === prevLastWord) {
      const lastIdx = order.length - 1;
      const tmp = order[0];
      order[0] = order[lastIdx];
      order[lastIdx] = tmp;
    }

    state = {
      order,
      cursor: 0,
      wordCount: words.length,
      lastWord: prevLastWord
    };
    reshuffled = true;
  }

  const pickedWord = words[state.order[state.cursor]];
  state.cursor += 1;
  state.lastWord = pickedWord;
  storage.saveDeckProgress(deckId, state);

  return {
    word: pickedWord,
    remaining: Math.max(0, state.order.length - state.cursor),
    total: words.length,
    reshuffled
  };
}

/**
 * 根据词条长度返回横屏大字阶梯字号（rpx）
 * @param {string} word
 * @returns {number}
 */
function getWordFontSizeRpx(word) {
  const len = (word || '').length;
  if (len <= 3) return 140;
  if (len === 4) return 122;
  if (len <= 6) return 96;
  if (len <= 8) return 76;
  return 62;
}

/**
 * 根据词条长度返回横屏大字阶梯字号（vh，避免横屏 rpx 高度溢出）
 * @param {string} word
 * @returns {number}
 */
function getWordFontSizeVh(word) {
  const len = (word || '').length;
  if (len <= 3) return 26;
  if (len === 4) return 22;
  if (len <= 6) return 17;
  if (len <= 8) return 13.5;
  return 11;
}

/**
 * 格式化游戏页倒计时展示（>= 60秒显示 MM:SS，< 60秒显示 XXs）
 * @param {number} sec
 * @returns {string}
 */
function formatTimerDisplay(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(min).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * 格式化设置页与准备页的时长标签（如 45秒 / 2分钟 / 1分30秒 / 10分钟）
 * @param {number} sec
 * @returns {string}
 */
function formatDurationLabel(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return `${s}秒`;
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${min}分钟` : `${min}分${rem}秒`;
}

/**
 * 根据得分返回聚会称号评语
 * @param {number} correctCount
 * @param {number} totalCount
 * @returns {{ title: string, desc: string }}
 */
function getScoreBadge(correctCount, totalCount) {
  if (totalCount === 0) {
    return { title: '热身完毕', desc: '还没来得及出题，再来一局试试吧！' };
  }
  const rate = correctCount / totalCount;
  if (correctCount >= 12 || (correctCount >= 8 && rate >= 0.85)) {
    return { title: '默契天花板', desc: '眼神一秒读懂，全场最佳拍档！' };
  }
  if (correctCount >= 6 || rate >= 0.65) {
    return { title: '灵魂搭档', desc: '配合相当丝滑，继续保持节奏！' };
  }
  if (correctCount >= 3) {
    return { title: '喜剧人本色', desc: '虽然偶尔卡壳，但节目效果拉满！' };
  }
  return { title: '气氛担当', desc: '答对不重要，大家笑开心就值了！' };
}

module.exports = {
  shuffleIndices,
  getMixAllDeck,
  getBuiltinDecks,
  getDeckById,
  drawNextWord,
  getWordFontSizeRpx,
  getWordFontSizeVh,
  formatTimerDisplay,
  formatDurationLabel,
  getScoreBadge
};
