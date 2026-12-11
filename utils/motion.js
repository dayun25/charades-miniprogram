/**
 * 基于加速度计 z 轴的四态防误触翻转检测器
 *
 * 物理原理：
 * - 手机横屏立在额头（屏幕垂直地面朝向队友）时，重力主要在 X/Y 轴，z ≈ 0。
 * - 向前低头（屏幕朝向地面）时，z -> +1.0（默认触发 'correct'）。
 * - 向后仰头（屏幕朝向天空）时，z -> -1.0（默认触发 'skip'）。
 * - 若个别设备 z 轴极性相反，可通过 invertTilt: true 反转判定方向。
 *
 * 状态流转：
 *   READY -> TRIGGER_PENDING (|z| >= triggerThreshold 持续 holdMs) -> FEEDBACK (锁定 feedbackMs)
 *   -> WAIT_RETURN (等待回正 |z| <= returnThreshold) -> READY
 */

const STATES = {
  READY: 'READY',
  TRIGGER_PENDING: 'TRIGGER_PENDING',
  FEEDBACK: 'FEEDBACK',
  WAIT_RETURN: 'WAIT_RETURN'
};

/**
 * @typedef {Object} TiltDetectorOptions
 * @property {number} [triggerThreshold=0.70] 触发翻转的 |z| 阈值
 * @property {number} [returnThreshold=0.35] 判定回正的 |z| 阈值（迟滞区间防抖动）
 * @property {number} [holdMs=120] 需持续超过阈值的时间（毫秒）
 * @property {number} [feedbackMs=800] 触发后的反馈锁定时长（毫秒）
 * @property {number} [smoothingAlpha=0.35] 一阶低通滤波权重（越大越灵敏）
 * @property {boolean} [invertTilt=false] 是否反转前倾/后仰方向
 */

/**
 * 创建独立的体感翻转检测器（纯函数逻辑，便于单元测试与多局复用）
 * @param {TiltDetectorOptions} [options]
 */
function createTiltDetector(options) {
  const cfg = Object.assign(
    {
      triggerThreshold: 0.70,
      returnThreshold: 0.35,
      holdMs: 120,
      feedbackMs: 800,
      smoothingAlpha: 0.35,
      invertTilt: false
    },
    options || {}
  );

  let state = STATES.READY;
  let zSmooth = 0;
  let hasSample = false;
  /** @type {'correct' | 'skip' | null} */
  let pendingDir = null;
  let pendingSince = 0;
  let feedbackUntil = 0;

  /**
   * 重置内部状态（新开局或暂停恢复时调用）
   * @param {boolean} [requireReturn=false] 是否要求先回正再允许触发
   */
  function reset(requireReturn) {
    state = requireReturn ? STATES.WAIT_RETURN : STATES.READY;
    zSmooth = 0;
    hasSample = false;
    pendingDir = null;
    pendingSince = 0;
    feedbackUntil = 0;
  }

  /**
   * 主动进入反馈锁定态（例如玩家点击触屏答对/跳过时同步暂停体感误判）
   * @param {number} nowMs
   */
  function lockForFeedback(nowMs) {
    state = STATES.FEEDBACK;
    pendingDir = null;
    pendingSince = 0;
    feedbackUntil = nowMs + cfg.feedbackMs;
  }

  /**
   * 输入一帧加速度计 z 轴采样
   * @param {number} rawZ 加速度计 z 轴值（范围约 -1 ~ +1）
   * @param {number} nowMs 当前时间戳（毫秒）
   * @returns {{
   *   state: string,
   *   event: 'correct' | 'skip' | null,
   *   zSmooth: number,
   *   isUpright: boolean
   * }}
   */
  function feed(rawZ, nowMs) {
    const normalizedZ = cfg.invertTilt ? -rawZ : rawZ;
    if (!hasSample) {
      zSmooth = normalizedZ;
      hasSample = true;
    } else {
      zSmooth = (1 - cfg.smoothingAlpha) * zSmooth + cfg.smoothingAlpha * normalizedZ;
    }

    const absZ = Math.abs(zSmooth);
    const isUpright = absZ <= cfg.returnThreshold;
    /** @type {'correct' | 'skip' | null} */
    let event = null;

    if (state === STATES.FEEDBACK) {
      if (nowMs >= feedbackUntil) {
        state = isUpright ? STATES.READY : STATES.WAIT_RETURN;
      }
      return { state, event, zSmooth, isUpright };
    }

    if (state === STATES.WAIT_RETURN) {
      if (isUpright) {
        state = STATES.READY;
      }
      return { state, event, zSmooth, isUpright };
    }

    // 判定当前瞬时方向
    /** @type {'correct' | 'skip' | null} */
    let dir = null;
    if (zSmooth >= cfg.triggerThreshold) {
      dir = 'correct';
    } else if (zSmooth <= -cfg.triggerThreshold) {
      dir = 'skip';
    }

    if (state === STATES.READY) {
      if (dir) {
        state = STATES.TRIGGER_PENDING;
        pendingDir = dir;
        pendingSince = nowMs;
      }
      return { state, event, zSmooth, isUpright };
    }

    if (state === STATES.TRIGGER_PENDING) {
      if (!dir || dir !== pendingDir) {
        // 抖动回落或方向切换，取消待触发
        state = STATES.READY;
        pendingDir = null;
        pendingSince = 0;
      } else if (nowMs - pendingSince >= cfg.holdMs) {
        event = pendingDir;
        state = STATES.FEEDBACK;
        pendingDir = null;
        pendingSince = 0;
        feedbackUntil = nowMs + cfg.feedbackMs;
      }
      return { state, event, zSmooth, isUpright };
    }

    return { state, event, zSmooth, isUpright };
  }

  /**
   * 反馈展示结束时由调用方触发，避免定时器与采样时钟竞态
   * 若手机已回正则进入 READY，否则进入 WAIT_RETURN 防止连跳
   * @returns {string}
   */
  function completeFeedback() {
    if (state === STATES.FEEDBACK) {
      const isUpright = Math.abs(zSmooth) <= cfg.returnThreshold;
      state = isUpright ? STATES.READY : STATES.WAIT_RETURN;
    }
    return state;
  }

  return {
    STATES,
    feed,
    reset,
    lockForFeedback,
    completeFeedback,
    getState: () => state
  };
}

module.exports = {
  STATES,
  createTiltDetector
};
