/**
 * 浏览器 / 非微信端通用轻量萌趣头像（SVG Data URI，约 350 字节，跨端通过 Supabase 同步无压力）
 */

export const PRESET_AVATARS = [
  { emoji: '🦊', bg: '#FFD233' },
  { emoji: '🐼', bg: '#E2E8F0' },
  { emoji: '🦁', bg: '#FDBA74' },
  { emoji: '🐸', bg: '#6EE7B7' },
  { emoji: '🐙', bg: '#F9A8D4' },
  { emoji: '🦄', bg: '#C4B5FD' },
  { emoji: '🐧', bg: '#93C5FD' },
  { emoji: '🐱', bg: '#FDE68A' }
] as const;

export function makeAvatarDataUri(emoji: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="42">${emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

let avatarCursor = 0;

export function nextPresetAvatarUri(): string {
  const item = PRESET_AVATARS[avatarCursor % PRESET_AVATARS.length];
  avatarCursor += 1;
  return makeAvatarDataUri(item.emoji, item.bg);
}
