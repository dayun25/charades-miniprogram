/**
 * 基于加速度计 z 轴的四态防误触翻转检测器
 */

export const STATES = {
  READY: 'READY',
  TRIGGER_PENDING: 'TRIGGER_PENDING',
  FEEDBACK: 'FEEDBACK',
  WAIT_RETURN: 'WAIT_RETURN'
} as const;

export type TiltState = (typeof STATES)[keyof typeof STATES];
export type TiltEvent = 'correct' | 'skip' | null;

export interface TiltDetectorOptions {
  triggerThreshold?: number;
  returnThreshold?: number;
  holdMs?: number;
  feedbackMs?: number;
  smoothingAlpha?: number;
  invertTilt?: boolean;
}

export interface TiltFeedResult {
  state: TiltState;
  event: TiltEvent;
  zSmooth: number;
  isUpright: boolean;
}

export interface TiltDetector {
  STATES: typeof STATES;
  feed: (rawZ: number, nowMs: number) => TiltFeedResult;
  reset: (requireReturn?: boolean) => void;
  lockForFeedback: (nowMs: number) => void;
  completeFeedback: () => TiltState;
  getState: () => TiltState;
}

export function createTiltDetector(options?: TiltDetectorOptions): TiltDetector {
  const cfg = {
    triggerThreshold: 0.7,
    returnThreshold: 0.35,
    holdMs: 120,
    feedbackMs: 800,
    smoothingAlpha: 0.35,
    invertTilt: false,
    ...(options || {})
  };

  let state: TiltState = STATES.READY;
  let zSmooth = 0;
  let hasSample = false;
  let pendingDir: TiltEvent = null;
  let pendingSince = 0;
  let feedbackUntil = 0;

  function reset(requireReturn = false): void {
    state = requireReturn ? STATES.WAIT_RETURN : STATES.READY;
    zSmooth = 0;
    hasSample = false;
    pendingDir = null;
    pendingSince = 0;
    feedbackUntil = 0;
  }

  function lockForFeedback(nowMs: number): void {
    state = STATES.FEEDBACK;
    pendingDir = null;
    pendingSince = 0;
    feedbackUntil = nowMs + cfg.feedbackMs;
  }

  function feed(rawZ: number, nowMs: number): TiltFeedResult {
    const normalizedZ = cfg.invertTilt ? -rawZ : rawZ;
    if (!hasSample) {
      zSmooth = normalizedZ;
      hasSample = true;
    } else {
      zSmooth = (1 - cfg.smoothingAlpha) * zSmooth + cfg.smoothingAlpha * normalizedZ;
    }

    const absZ = Math.abs(zSmooth);
    const isUpright = absZ <= cfg.returnThreshold;
    let event: TiltEvent = null;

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

    let dir: TiltEvent = null;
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

  function completeFeedback(): TiltState {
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
