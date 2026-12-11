import { readStorage, writeStorage } from '@/shared/utils/storage';

export const STORAGE_KEYS = {
  SETTINGS: 'charades_settings_v1',
  CUSTOM_DECKS: 'charades_custom_decks_v1',
  DECK_PROGRESS: 'charades_deck_progress_v2',
  COOLDOWN_STATE: 'charades_cooldown_v1'
} as const;

export interface CharadesSettings {
  duration: number;
  controlMode: 'tilt' | 'touch';
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  invertTilt: boolean;
}

export interface CustomDeck {
  id: string;
  title: string;
  color: string;
  emoji: string;
  words: string[];
  updatedAt: number;
}

export interface DeckProgress {
  usedWords: string[];
  wordCount: number;
  lastWord?: string;
}

export interface CooldownState {
  roundSeq: number;
  subLastRound: Record<number, number>;
  tokenLastRound: Record<string, number>;
}

export const DEFAULT_SETTINGS: CharadesSettings = {
  duration: 90,
  controlMode: 'tilt',
  soundEnabled: true,
  vibrateEnabled: true,
  invertTilt: false
};

export const MIN_DURATION_SEC = 15;
export const MAX_DURATION_SEC = 600;

export function clampDuration(sec: number): number {
  const num = Math.round(Number(sec));
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.duration;
  return Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, num));
}

export function getSettings(): CharadesSettings {
  const saved = readStorage<Partial<CharadesSettings> | null>(STORAGE_KEYS.SETTINGS, null);
  const merged: CharadesSettings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  merged.duration = clampDuration(merged.duration);
  return merged;
}

export function saveSettings(patch: Partial<CharadesSettings>): CharadesSettings {
  const next: CharadesSettings = { ...getSettings(), ...patch };
  next.duration = clampDuration(next.duration);
  writeStorage(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export function getCustomDecks(): CustomDeck[] {
  const list = readStorage<CustomDeck[]>(STORAGE_KEYS.CUSTOM_DECKS, []);
  return Array.isArray(list) ? list : [];
}

export function saveCustomDecks(decks: CustomDeck[]): void {
  writeStorage(STORAGE_KEYS.CUSTOM_DECKS, decks);
}

export function upsertCustomDeck(input: {
  id?: string;
  title: string;
  color?: string;
  emoji?: string;
  words: string[];
}): CustomDeck {
  const list = getCustomDecks();
  const now = Date.now();
  const id = input.id || `custom_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const deck: CustomDeck = {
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

export function deleteCustomDeck(id: string): void {
  const list = getCustomDecks().filter((item) => item.id !== id);
  saveCustomDecks(list);
  clearDeckProgress(id);
}

export function getAllDeckProgress(): Record<string, DeckProgress> {
  const map = readStorage<Record<string, DeckProgress>>(STORAGE_KEYS.DECK_PROGRESS, {});
  return map && typeof map === 'object' ? map : {};
}

export function saveDeckProgress(deckId: string, progress: DeckProgress): void {
  const all = getAllDeckProgress();
  all[deckId] = progress;
  writeStorage(STORAGE_KEYS.DECK_PROGRESS, all);
}

export function clearDeckProgress(deckId: string): void {
  const all = getAllDeckProgress();
  if (all[deckId]) {
    delete all[deckId];
    writeStorage(STORAGE_KEYS.DECK_PROGRESS, all);
  }
}

export function getCooldownState(): CooldownState {
  const saved = readStorage<Partial<CooldownState> | null>(STORAGE_KEYS.COOLDOWN_STATE, null);
  return {
    roundSeq: typeof saved?.roundSeq === 'number' && Number.isFinite(saved.roundSeq) ? saved.roundSeq : 0,
    subLastRound: saved?.subLastRound && typeof saved.subLastRound === 'object' ? { ...saved.subLastRound } : {},
    tokenLastRound:
      saved?.tokenLastRound && typeof saved.tokenLastRound === 'object' ? { ...saved.tokenLastRound } : {}
  };
}

export function saveCooldownState(state: CooldownState): void {
  // 自动裁剪超过 12 局的过期冷却记录，保持本地缓存极轻
  const cutoff = state.roundSeq - 12;
  const prunedSub: Record<number, number> = {};
  for (const [k, v] of Object.entries(state.subLastRound)) {
    if (v >= cutoff) prunedSub[Number(k)] = v;
  }
  const prunedToken: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.tokenLastRound)) {
    if (v >= cutoff) prunedToken[k] = v;
  }
  writeStorage<CooldownState>(STORAGE_KEYS.COOLDOWN_STATE, {
    roundSeq: state.roundSeq,
    subLastRound: prunedSub,
    tokenLastRound: prunedToken
  });
}

export function clearCooldownState(): void {
  writeStorage<CooldownState>(STORAGE_KEYS.COOLDOWN_STATE, {
    roundSeq: 0,
    subLastRound: {},
    tokenLastRound: {}
  });
}
