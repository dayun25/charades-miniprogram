/**
 * 本地短音效与震动反馈工具
 */

const SOUND_FILES = {
  countdown: '/assets/audio/countdown.wav',
  correct: '/assets/audio/correct.wav',
  skip: '/assets/audio/skip.wav',
  tick: '/assets/audio/tick.wav',
  finish: '/assets/audio/finish.wav'
};

/** @type {Record<string, any>} */
const pool = {};

/**
 * 播放内置短音效
 * @param {'countdown' | 'correct' | 'skip' | 'tick' | 'finish'} name
 * @param {boolean} enabled
 */
function playSound(name, enabled) {
  if (!enabled) return;
  if (typeof wx === 'undefined' || typeof wx.createInnerAudioContext !== 'function') return;

  const src = SOUND_FILES[name];
  if (!src) return;

  try {
    let ctx = pool[name];
    if (!ctx) {
      ctx = wx.createInnerAudioContext();
      ctx.src = src;
      ctx.onError(() => {
        // 忽略个别模拟器音频解码错误，保证不阻塞游戏
      });
      pool[name] = ctx;
    }
    ctx.stop();
    ctx.seek(0);
    ctx.play();
  } catch (_err) {
    // 静默降级
  }
}

/**
 * 销毁音频上下文缓存（页面卸载时可选调用）
 */
function destroySounds() {
  Object.keys(pool).forEach((key) => {
    try {
      pool[key].destroy();
    } catch (_err) {
      // ignore
    }
    delete pool[key];
  });
}

/**
 * 触觉震动反馈
 * @param {'correct' | 'skip' | 'finish' | 'tap'} kind
 * @param {boolean} enabled
 */
function triggerVibrate(kind, enabled) {
  if (!enabled || typeof wx === 'undefined') return;
  try {
    if (kind === 'finish') {
      if (typeof wx.vibrateLong === 'function') {
        wx.vibrateLong({ fail() {} });
      }
      return;
    }
    if (typeof wx.vibrateShort === 'function') {
      const type = kind === 'correct' ? 'medium' : 'light';
      wx.vibrateShort({ type, fail() {} });
    }
  } catch (_err) {
    // 静默降级
  }
}

module.exports = {
  SOUND_FILES,
  playSound,
  destroySounds,
  triggerVibrate
};
