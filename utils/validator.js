/**
 * 自定义词条解析、清洗与校验
 */

const MAX_WORD_LENGTH = 16;
const MAX_DECK_TITLE_LENGTH = 14;
const MIN_WORDS_PER_DECK = 3;
const MAX_WORDS_PER_DECK = 500;

/**
 * 将粘贴的多行/逗号分隔文本解析为去重后的词条数组
 * @param {string} rawText
 * @returns {{ words: string[], duplicateCount: number, truncatedCount: number }}
 */
function parseBatchWords(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { words: [], duplicateCount: 0, truncatedCount: 0 };
  }

  const lines = rawText.split(/\r?\n/);
  const tokens = [];
  for (let i = 0; i < lines.length; i++) {
    const strippedLine = lines[i].trim().replace(/^(\d+[.、)）]\s*|[-*•]\s*)/, '');
    if (!strippedLine) continue;
    const parts = strippedLine.split(/[,，、;；\t]+/);
    for (let j = 0; j < parts.length; j++) {
      tokens.push(parts[j]);
    }
  }

  const seen = new Set();
  const words = [];
  let duplicateCount = 0;
  let truncatedCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    let clean = tokens[i]
      .trim()
      .replace(/^(\d+[.、)）]\s*|[-*•]\s*)/, '')
      .trim();

    if (!clean) continue;

    if (clean.length > MAX_WORD_LENGTH) {
      clean = clean.slice(0, MAX_WORD_LENGTH);
      truncatedCount += 1;
    }

    if (seen.has(clean)) {
      duplicateCount += 1;
      continue;
    }

    seen.add(clean);
    words.push(clean);
  }

  return { words, duplicateCount, truncatedCount };
}

/**
 * 校验自定义词包表单
 * @param {string} title
 * @param {string[]} words
 * @returns {{ valid: boolean, message: string }}
 */
function validateDeckInput(title, words) {
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) {
    return { valid: false, message: '请给词包起一个名字' };
  }
  if (cleanTitle.length > MAX_DECK_TITLE_LENGTH) {
    return { valid: false, message: `词包名称不超过 ${MAX_DECK_TITLE_LENGTH} 个字` };
  }
  if (!Array.isArray(words) || words.length < MIN_WORDS_PER_DECK) {
    return { valid: false, message: `至少需要 ${MIN_WORDS_PER_DECK} 个不重复词条才能开玩` };
  }
  if (words.length > MAX_WORDS_PER_DECK) {
    return { valid: false, message: `单个词包最多支持 ${MAX_WORDS_PER_DECK} 个词条` };
  }
  return { valid: true, message: '' };
}

module.exports = {
  MAX_WORD_LENGTH,
  MAX_DECK_TITLE_LENGTH,
  MIN_WORDS_PER_DECK,
  MAX_WORDS_PER_DECK,
  parseBatchWords,
  validateDeckInput
};
