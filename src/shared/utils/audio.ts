/**
 * 全局短音效与触觉震动反馈封装（兼容微信小程序 / 原生 Android APK / H5）
 */

import { getAndroidBridge } from './platform';

export type SoundName = 'countdown' | 'correct' | 'skip' | 'tick' | 'finish';
export type VibrateKind = 'correct' | 'skip' | 'finish' | 'tap';

function getAudioBase(): string {
  // #ifdef H5
  return './static/audio/';
  // #endif
  // #ifndef H5
  return '/static/audio/';
  // #endif
}

const SOUND_FILES: Record<SoundName, string> = {
  countdown: `${getAudioBase()}countdown.wav`,
  correct: `${getAudioBase()}correct.wav`,
  skip: `${getAudioBase()}skip.wav`,
  tick: `${getAudioBase()}tick.wav`,
  finish: `${getAudioBase()}finish.wav`
};

const pool: Partial<Record<SoundName, UniApp.InnerAudioContext>> = {};

export function playSound(name: SoundName, enabled: boolean): void {
  if (!enabled) return;
  if (typeof uni === 'undefined' || typeof uni.createInnerAudioContext !== 'function') return;

  const src = SOUND_FILES[name];
  if (!src) return;

  try {
    let ctx = pool[name];
    if (!ctx) {
      ctx = uni.createInnerAudioContext();
      ctx.src = src;
      ctx.onError(() => {
        // 忽略模拟器音频解码差异，确保不打断交互
      });
      pool[name] = ctx;
    }
    ctx.stop();
    ctx.seek(0);
    ctx.play();
  } catch {
    // 静默降级
  }
}

export function destroySounds(): void {
  (Object.keys(pool) as SoundName[]).forEach((key) => {
    try {
      pool[key]?.destroy();
    } catch {
      // ignore
    }
    delete pool[key];
  });
}

export function triggerVibrate(kind: VibrateKind, enabled: boolean): void {
  if (!enabled) return;
  const android = getAndroidBridge();
  if (android && typeof android.vibrate === 'function') {
    try {
      android.vibrate(kind);
      return;
    } catch {
      // ignore
    }
  }
  if (typeof uni === 'undefined') return;
  try {
    if (kind === 'finish') {
      if (typeof uni.vibrateLong === 'function') {
        uni.vibrateLong({ fail() {} });
      }
      return;
    }
    if (typeof uni.vibrateShort === 'function') {
      uni.vibrateShort({
        type: kind === 'correct' ? 'medium' : 'light',
        fail() {}
      } as UniApp.VibrateShortOptions);
    }
  } catch {
    // 静默降级
  }
}
