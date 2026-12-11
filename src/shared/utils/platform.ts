/**
 * 跨端平台能力统一封装
 * 同时兼容：微信小程序 (MP-WEIXIN)、原生 Android APK 壳 (window.__DAYUN_ANDROID__)、
 * HBuilderX App (APP-PLUS)、以及浏览器 H5。
 */

export type ScreenOrientationMode = 'portrait' | 'landscape';
export type AccelCallback = (res: { x: number; y: number; z: number }) => void;

export interface DayunAndroidBridge {
  setOrientation: (mode: ScreenOrientationMode) => void;
  setKeepScreenOn: (enabled: boolean) => void;
  vibrate: (kind: string) => void;
  startAccelerometer: () => void;
  stopAccelerometer: () => void;
  shareText: (text: string) => void;
}

interface DayunWindow extends Window {
  __DAYUN_ANDROID__?: DayunAndroidBridge;
  __onDayunAccel?: (x: number, y: number, z: number) => void;
}

export function getAndroidBridge(): DayunAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as DayunWindow).__DAYUN_ANDROID__;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function lockScreenOrientation(mode: ScreenOrientationMode): void {
  const android = getAndroidBridge();
  if (android && typeof android.setOrientation === 'function') {
    try {
      android.setOrientation(mode);
      return;
    } catch {
      // ignore
    }
  }

  // #ifdef APP-PLUS
  try {
    const target = mode === 'landscape' ? 'landscape-primary' : 'portrait-primary';
    if (typeof plus !== 'undefined' && plus.screen && typeof plus.screen.lockOrientation === 'function') {
      plus.screen.lockOrientation(target);
    }
  } catch {
    // ignore
  }
  // #endif
}

export function setKeepScreenOnSafe(enabled: boolean): void {
  const android = getAndroidBridge();
  if (android && typeof android.setKeepScreenOn === 'function') {
    try {
      android.setKeepScreenOn(enabled);
      return;
    } catch {
      // ignore
    }
  }
  if (typeof uni !== 'undefined' && typeof uni.setKeepScreenOn === 'function') {
    uni.setKeepScreenOn({ keepScreenOn: enabled, fail() {} });
  }
}

export function startAccelerometerSafe(handler: AccelCallback): boolean {
  const android = getAndroidBridge();
  if (android && typeof android.startAccelerometer === 'function') {
    try {
      (window as DayunWindow).__onDayunAccel = (x: number, y: number, z: number) => {
        handler({ x, y, z });
      };
      android.startAccelerometer();
      return true;
    } catch {
      return false;
    }
  }

  if (typeof uni !== 'undefined' && typeof uni.startAccelerometer === 'function') {
    uni.onAccelerometerChange(handler);
    uni.startAccelerometer({
      interval: 'game',
      fail() {
        // 模拟器或无传感器设备保持触屏可用
      }
    });
    return true;
  }
  return false;
}

export function stopAccelerometerSafe(handler: AccelCallback | null): void {
  const android = getAndroidBridge();
  if (android && typeof android.stopAccelerometer === 'function') {
    try {
      android.stopAccelerometer();
      (window as DayunWindow).__onDayunAccel = undefined;
    } catch {
      // ignore
    }
    return;
  }

  if (handler) {
    try {
      // #ifdef MP-WEIXIN
      const w =
        typeof wx !== 'undefined'
          ? (wx as unknown as { offAccelerometerChange?: (cb: unknown) => void })
          : null;
      if (w && typeof w.offAccelerometerChange === 'function') {
        w.offAccelerometerChange(handler);
      }
      // #endif
      // #ifndef MP-WEIXIN
      const u = uni as unknown as { offAccelerometerChange?: (cb: unknown) => void };
      if (typeof u.offAccelerometerChange === 'function') {
        u.offAccelerometerChange(handler);
      }
      // #endif
    } catch {
      // ignore
    }
  }

  if (typeof uni !== 'undefined' && typeof uni.stopAccelerometer === 'function') {
    uni.stopAccelerometer({ fail() {} });
  }
}

export function shareTextNative(payload: { title?: string; summary: string }): void {
  const text = payload.summary.trim();
  if (!text) return;

  const android = getAndroidBridge();
  if (android && typeof android.shareText === 'function') {
    try {
      android.shareText(text);
      return;
    } catch {
      // fallback to clipboard
    }
  }

  const fallbackCopy = () => {
    uni.setClipboardData({
      data: text,
      success() {
        uni.showToast({ title: '已复制战绩，可直接发给好友', icon: 'none' });
      }
    });
  };

  // #ifdef APP-PLUS
  if (typeof uni.shareWithSystem === 'function') {
    uni.shareWithSystem({
      type: 'text',
      summary: text,
      fail: fallbackCopy
    });
    return;
  }
  // #endif

  fallbackCopy();
}
