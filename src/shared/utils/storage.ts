/**
 * 统一命名空间本地存储封装（uni.getStorageSync / setStorageSync）
 * 在 Node.js / Vitest 单元测试环境下自动降级到内存 Map。
 */

const memoryFallback = new Map<string, unknown>();

function hasUniStorage(): boolean {
  return typeof uni !== 'undefined' && typeof uni.getStorageSync === 'function';
}

export function readStorage<T>(key: string, fallback: T): T {
  try {
    if (hasUniStorage()) {
      const val = uni.getStorageSync(key);
      return val === '' || val === undefined || val === null ? fallback : (val as T);
    }
    return memoryFallback.has(key) ? (memoryFallback.get(key) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorage<T>(key: string, value: T): void {
  try {
    if (hasUniStorage()) {
      uni.setStorageSync(key, value);
    } else {
      memoryFallback.set(key, value);
    }
  } catch {
    // 忽略存储超限等极端错误，避免打断游戏流程
  }
}

export function removeStorage(key: string): void {
  try {
    if (hasUniStorage()) {
      uni.removeStorageSync(key);
    } else {
      memoryFallback.delete(key);
    }
  } catch {
    // ignore
  }
}

export function clearMemoryStorage(): void {
  memoryFallback.clear();
}
