export const MAX_WORD_LENGTH = 16;
export const MAX_DECK_TITLE_LENGTH = 14;
export const MIN_WORDS_PER_DECK = 3;
export const MAX_WORDS_PER_DECK = 500;

export function parseBatchWords(rawText: string): {
  words: string[];
  duplicateCount: number;
  truncatedCount: number;
} {
  if (!rawText || typeof rawText !== 'string') {
    return { words: [], duplicateCount: 0, truncatedCount: 0 };
  }

  const lines = rawText.split(/\r?\n/);
  const tokens: string[] = [];
  for (const line of lines) {
    const strippedLine = line.trim().replace(/^(\d+[.、)）]\s*|[-*•]\s*)/, '');
    if (!strippedLine) continue;
    const parts = strippedLine.split(/[,，、;；\t]+/);
    for (const part of parts) {
      tokens.push(part);
    }
  }

  const seen = new Set<string>();
  const words: string[] = [];
  let duplicateCount = 0;
  let truncatedCount = 0;

  for (const token of tokens) {
    let clean = token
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

export function validateDeckInput(title: string, words: string[]): { valid: boolean; message: string } {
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
