/**
 * 微信小程序头像处理工具（对接 open-type="chooseAvatar"）
 *
 * 处理流程：
 * 1. 若已是 https:// 或 data:，直接返回
 * 2. 尝试压缩临时头像并转成轻量 data:image/jpeg;base64（<= 24KB），
 *    既能在本地重启后永久保留，也能随云同步自动展示给其他手机的好友
 * 3. 若压缩/转码超限或失败，退回 saveFile 持久化本地路径或原临时路径
 */

const MAX_INLINE_DATA_URI_LEN = 24_000;

function compressLocalImage(src: string): Promise<string> {
  return new Promise((resolve) => {
    if (typeof uni === 'undefined' || typeof uni.compressImage !== 'function') {
      resolve(src);
      return;
    }
    uni.compressImage({
      src,
      quality: 35,
      compressedWidth: 120,
      success(res) {
        resolve(res.tempFilePath || src);
      },
      fail() {
        resolve(src);
      }
    });
  });
}

function readAsBase64(filePath: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof uni === 'undefined' || typeof uni.getFileSystemManager !== 'function') {
      resolve(null);
      return;
    }
    try {
      const fs = uni.getFileSystemManager();
      fs.readFile({
        filePath,
        encoding: 'base64',
        success(res) {
          if (typeof res.data === 'string' && res.data.length > 0) {
            resolve(res.data);
          } else {
            resolve(null);
          }
        },
        fail() {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

function saveToPersistentLocalFile(tempFilePath: string): Promise<string> {
  return new Promise((resolve) => {
    if (typeof uni === 'undefined' || typeof uni.getFileSystemManager !== 'function') {
      resolve(tempFilePath);
      return;
    }
    try {
      const fs = uni.getFileSystemManager();
      fs.saveFile({
        tempFilePath,
        success(res) {
          resolve(res.savedFilePath || tempFilePath);
        },
        fail() {
          resolve(tempFilePath);
        }
      });
    } catch {
      resolve(tempFilePath);
    }
  });
}

export async function processWechatAvatar(rawUrl: string): Promise<string> {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean) && !/^http:\/\/tmp\//i.test(clean)) {
    return clean;
  }
  if (/^data:image\//i.test(clean)) {
    return clean;
  }

  const compressedPath = await compressLocalImage(clean);
  const b64 = await readAsBase64(compressedPath);
  if (b64) {
    const dataUri = `data:image/jpeg;base64,${b64}`;
    if (dataUri.length <= MAX_INLINE_DATA_URI_LEN) {
      return dataUri;
    }
  }

  return saveToPersistentLocalFile(compressedPath);
}
