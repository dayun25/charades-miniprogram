<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app';
import { lockScreenOrientation } from '@/shared/utils/platform';

onLaunch(() => {
  // App 端默认以竖屏大厅启动
  lockScreenOrientation('portrait');

  // #ifdef MP-WEIXIN
  // 允许在静音开关开启时依然能播放游戏提示音效
  if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
    wx.setInnerAudioOption({
      obeyMuteSwitch: false,
      fail() {
        // 低版本基础库或模拟器静默降级
      }
    });
  }
  // #endif
});
</script>

<style>
@import './shared/styles/tokens.css';
</style>
