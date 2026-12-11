import { defineConfig, type Plugin } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';
import fs from 'node:fs';
import path from 'node:path';

/**
 * uni-app 的 Vite 插件默认会屏蔽根 publicDir；
 * 仅在 H5 构建时将 public/ 下的 PWA 清单、Service Worker 与图标复制到输出根目录，
 * 同时保持微信小程序分包零多余文件。
 */
function copyH5PwaAssets(): Plugin {
  let outDir = '';
  let isH5 = false;
  return {
    name: 'copy-h5-pwa-assets',
    configResolved(config) {
      outDir = config.build.outDir;
      const platform = (process.env.UNI_PLATFORM || 'h5').toLowerCase();
      isH5 = platform === 'h5';
    },
    closeBundle() {
      if (!isH5 || !outDir) return;
      const srcDir = path.resolve(__dirname, 'public');
      if (!fs.existsSync(srcDir)) return;
      fs.cpSync(srcDir, path.resolve(__dirname, outDir), { recursive: true, force: true });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [uni(), copyH5PwaAssets()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src')
    }
  }
});
