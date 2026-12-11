<template>
  <view class="hub-page">
    <!-- 顶部品牌栏（避让状态栏） -->
    <view class="hub-header">
      <view class="brand-wrap">
        <view class="brand-badge">DAYUN PLAYBOX</view>
        <text class="brand-name">大云的百宝箱</text>
        <text class="brand-desc">朋友线下聚会神器 · 零门槛开局即玩</text>
      </view>
      <view
        v-if="!isCharadesOnly"
        class="cloud-pill"
        hover-class="ink-btn-hover"
        @tap="openCloudModal"
      >
        <view class="dot" :class="cloudConfigured ? 'dot-on' : 'dot-off'"></view>
        <text class="cloud-pill-txt">{{ cloudPillText }}</text>
      </view>
    </view>

    <!-- 快速续局横幅（存在最近计分对局时展示） -->
    <view
      v-if="!isCharadesOnly && latestSession"
      class="ink-box resume-card"
      hover-class="ink-btn-hover"
      @tap="onResumeLatest"
    >
      <view class="resume-left">
        <view class="resume-tag">继续进行中的计分</view>
        <text class="resume-title">{{ latestSession.title }}</text>
        <text class="resume-meta">
          {{ activePlayerCount(latestSession) }} 人参与
          {{ latestSession.roomCode ? ` · 房间 ${latestSession.roomCode}` : ' · 本地存档' }}
        </text>
      </view>
      <view class="resume-go">继续 →</view>
    </view>

    <!-- 核心工具卡片列表（由 src/config/tools.ts 插件化驱动） -->
    <view class="section-head">
      <text class="section-title">聚会工具</text>
      <text class="section-sub">点击即可开始</text>
    </view>

    <view class="tool-list">
      <view
        v-for="tool in tools"
        :key="tool.id"
        class="tool-card"
        :style="{ backgroundColor: tool.accentColor }"
        hover-class="ink-btn-hover"
        @tap="onOpenTool(tool.entryPath)"
      >
        <view class="tool-top">
          <view class="tool-icon-box">{{ tool.emoji }}</view>
          <view v-if="tool.badge" class="tool-badge">{{ tool.badge }}</view>
        </view>
        <text class="tool-name">{{ tool.name }}</text>
        <text class="tool-tagline">{{ tool.tagline }}</text>
        <text class="tool-desc">{{ tool.description }}</text>
      </view>
    </view>

    <!-- 未来可扩展槽位 -->
    <view v-if="!isCharadesOnly" class="coming-box">
      <text class="coming-title">✨ 更多聚会小工具持续扩充中</text>
      <text class="coming-sub">摇骰子 · 抽签分组 · 谁是卧底 · 炸弹计时器…</text>
    </view>

    <!-- 全局偏好设置条 -->
    <view class="ink-box prefs-card">
      <block v-if="!isCharadesOnly">
        <view class="profile-row">
          <button
            class="wx-avatar-btn"
            open-type="chooseAvatar"
            @chooseavatar="onChooseMyAvatar"
          >
            <image
              v-if="appStore.avatarUrl"
              class="wx-avatar-img"
              :src="appStore.avatarUrl"
              mode="aspectFill"
            />
            <view v-else class="wx-avatar-placeholder">👤</view>
            <view class="wx-avatar-badge">换</view>
          </button>
          <view class="profile-info">
            <text class="prefs-label">我的微信名片（计分头像与署名）</text>
            <input
              class="nick-input-full"
              type="nickname"
              :value="appStore.nickname === '我' ? '' : appStore.nickname"
              :maxlength="12"
              placeholder="点此获取微信昵称"
              @blur="onNicknameBlur"
              @change="onNicknameBlur"
            />
          </view>
        </view>
        <view class="prefs-divider"></view>
      </block>
      <view class="prefs-toggles">
        <view
          class="pref-chip"
          :class="{ 'pref-chip-on': appStore.soundEnabled }"
          @tap="onToggleSound"
        >
          🔊 音效 {{ appStore.soundEnabled ? '开' : '关' }}
        </view>
        <view
          class="pref-chip"
          :class="{ 'pref-chip-on': appStore.vibrateEnabled }"
          @tap="onToggleVibrate"
        >
          📳 震动 {{ appStore.vibrateEnabled ? '开' : '关' }}
        </view>
      </view>
    </view>

    <!-- 跨网云同步配置弹窗（支持 uniCloud 支付宝云免费版 & MemFire/Supabase） -->
    <view v-if="showCloudModal" class="modal-mask" @tap="showCloudModal = false">
      <view class="ink-box modal-card" @tap.stop>
        <text class="modal-title">跨网云同步配置</text>
        <text class="modal-desc">
          面对面同 Wi-Fi 聚会可直接使用计分板内的「局域网联机」（免配置 ¥0）。如需跨 4G/5G 联机，推荐配置免费的支付宝云。
        </text>

        <!-- 服务商切换 -->
        <view class="provider-tabs">
          <view
            class="provider-tab"
            :class="{ 'provider-tab-on': cloudForm.provider === 'unicloud' }"
            @tap="cloudForm.provider = 'unicloud'"
          >
            支付宝云（免费推荐）
          </view>
          <view
            class="provider-tab"
            :class="{ 'provider-tab-on': cloudForm.provider === 'memfire' }"
            @tap="cloudForm.provider = 'memfire'"
          >
            MemFire / Supabase
          </view>
        </view>

        <!-- 支付宝云配置 -->
        <block v-if="cloudForm.provider === 'unicloud'">
          <view class="field-group">
            <text class="field-label">云函数 URL（URL化地址，需配进小程序合法域名）</text>
            <input
              v-model="cloudForm.unicloudEndpoint"
              class="field-input"
              placeholder="https://xxx.api-hz.cloudbasefunction.cn/score-sync"
            />
          </view>
          <view class="field-group">
            <text class="field-label">同步口令（可选，与云函数一致防被刷额度）</text>
            <input
              v-model="cloudForm.unicloudToken"
              class="field-input"
              placeholder="未设置口令可留空"
            />
          </view>
          <view class="field-group">
            <text class="field-label">省额度同步策略（写入即时同步 + 闲置自动降频）</text>
            <view class="poll-chips">
              <view
                v-for="opt in POLL_PRESETS"
                :key="opt.sec"
                class="poll-chip"
                :class="{ 'poll-chip-on': cloudForm.pollIntervalSec === opt.sec }"
                @tap="cloudForm.pollIntervalSec = opt.sec"
              >
                {{ opt.label }}
              </view>
            </view>
          </view>
        </block>

        <!-- MemFire / Supabase 配置 -->
        <block v-else>
          <view class="field-group">
            <text class="field-label">项目 URL（MemFire 或 Supabase 地址）</text>
            <input
              v-model="cloudForm.memfireUrl"
              class="field-input"
              placeholder="https://xxxxx.memfiredb.com"
            />
          </view>
          <view class="field-group">
            <text class="field-label">Anon Key（公钥）</text>
            <textarea
              v-model="cloudForm.memfireAnonKey"
              class="field-textarea"
              placeholder="粘贴控制台的 anon public key"
              :maxlength="512"
            />
          </view>
        </block>

        <view class="modal-actions">
          <view
            v-if="cloudForm.provider === 'unicloud'"
            class="ink-btn modal-btn"
            hover-class="ink-btn-hover"
            @tap="onTestUniCloud"
          >
            {{ testingCloud ? '测试中…' : '测试连接' }}
          </view>
          <view v-else class="ink-btn modal-btn" hover-class="ink-btn-hover" @tap="showCloudModal = false">
            取消
          </view>
          <view class="ink-btn ink-btn-primary modal-btn-ok" hover-class="ink-btn-hover" @tap="onSaveCloudConfig">
            保存配置
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShareAppMessage, onShow } from '@dcloudio/uni-app';
import { IS_CHARADES_ONLY_RELEASE, TOOL_REGISTRY } from '@/config/tools';
import { useAppStore } from '@/shared/stores/app';
import { playSound, triggerVibrate } from '@/shared/utils/audio';
import { lockScreenOrientation } from '@/shared/utils/platform';
import { processWechatAvatar } from '@/shared/utils/wechatProfile';
import { readStorage } from '@/shared/utils/storage';
import {
  getActiveCloudProviderLabel,
  getCloudSyncConfig,
  isCloudSyncConfigured,
  saveCloudSyncConfig,
  type CloudProvider
} from '@/shared/utils/cloudConfig';
import { testUniCloudEndpoint } from '@/packages/scoreboard/sync/unicloud';
import type { ScoreSession } from '@/packages/scoreboard/types';

const POLL_PRESETS = [
  { sec: 12, label: '12秒·推荐' },
  { sec: 6, label: '6秒·灵敏' },
  { sec: 20, label: '20秒·超省' },
  { sec: 0, label: '仅手动' }
];

const appStore = useAppStore();
const isCharadesOnly = IS_CHARADES_ONLY_RELEASE;
const tools = TOOL_REGISTRY.filter((t) => t.enabled);

const latestSession = ref<ScoreSession | null>(null);
const cloudConfigured = ref(false);
const cloudPillText = ref('云同步配置');
const showCloudModal = ref(false);
const testingCloud = ref(false);
const cloudForm = reactive<{
  provider: CloudProvider;
  unicloudEndpoint: string;
  unicloudToken: string;
  pollIntervalSec: number;
  memfireUrl: string;
  memfireAnonKey: string;
}>({
  provider: 'unicloud',
  unicloudEndpoint: '',
  unicloudToken: '',
  pollIntervalSec: 12,
  memfireUrl: '',
  memfireAnonKey: ''
});

function refreshState() {
  const sessions = readStorage<ScoreSession[]>('playbox_score_sessions_v1', []);
  if (Array.isArray(sessions) && sessions.length > 0) {
    latestSession.value = sessions.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0];
  } else {
    latestSession.value = null;
  }
  const cfg = getCloudSyncConfig();
  cloudConfigured.value = isCloudSyncConfigured(cfg);
  cloudPillText.value = cloudConfigured.value ? getActiveCloudProviderLabel(cfg) : '云同步配置';
}

onShow(() => {
  lockScreenOrientation('portrait');
  refreshState();
});

const activePlayerCount = computed(() => (s: ScoreSession) => s.players.filter((p) => p.active).length);

function onOpenTool(path: string) {
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.navigateTo({ url: path });
}

function onResumeLatest() {
  if (!latestSession.value) return;
  triggerVibrate('tap', appStore.vibrateEnabled);
  uni.navigateTo({
    url: `/packages/scoreboard/pages/board/index?id=${encodeURIComponent(latestSession.value.id)}`
  });
}

function onNicknameBlur(e: { detail: { value: string } }) {
  const val = (e.detail?.value || '').trim();
  if (val) {
    appStore.setNickname(val);
  }
}

async function onChooseMyAvatar(e: { detail?: { avatarUrl?: string } }) {
  const raw = e?.detail?.avatarUrl;
  if (!raw) return;
  const saved = await processWechatAvatar(raw);
  if (saved) {
    appStore.setAvatarUrl(saved);
    uni.showToast({ title: '已同步微信头像', icon: 'success' });
  }
}

function onToggleSound() {
  const next = !appStore.soundEnabled;
  appStore.setSoundEnabled(next);
  if (next) playSound('countdown', true);
}

function onToggleVibrate() {
  const next = !appStore.vibrateEnabled;
  appStore.setVibrateEnabled(next);
  triggerVibrate('tap', next);
}

function openCloudModal() {
  const cfg = getCloudSyncConfig();
  cloudForm.provider = cfg.provider;
  cloudForm.unicloudEndpoint = cfg.unicloudEndpoint;
  cloudForm.unicloudToken = cfg.unicloudToken;
  cloudForm.pollIntervalSec = cfg.pollIntervalSec;
  cloudForm.memfireUrl = cfg.memfireUrl;
  cloudForm.memfireAnonKey = cfg.memfireAnonKey;
  showCloudModal.value = true;
}

async function onTestUniCloud() {
  if (testingCloud.value) return;
  testingCloud.value = true;
  const res = await testUniCloudEndpoint(cloudForm.unicloudEndpoint, cloudForm.unicloudToken);
  testingCloud.value = false;
  uni.showToast({
    title: res.message,
    icon: res.ok ? 'success' : 'none',
    duration: 2400
  });
}

function onSaveCloudConfig() {
  saveCloudSyncConfig({
    provider: cloudForm.provider,
    unicloudEndpoint: cloudForm.unicloudEndpoint,
    unicloudToken: cloudForm.unicloudToken,
    pollIntervalSec: cloudForm.pollIntervalSec,
    memfireUrl: cloudForm.memfireUrl,
    memfireAnonKey: cloudForm.memfireAnonKey
  });
  refreshState();
  showCloudModal.value = false;
  uni.showToast({
    title: cloudConfigured.value
      ? `已启用${cloudForm.provider === 'unicloud' ? '支付宝云省额度同步' : 'MemFire/Supabase 同步'}`
      : '已切换为纯本地 / 局域网模式',
    icon: 'none'
  });
}

onShareAppMessage(() => ({
  title: isCharadesOnly
    ? '大云的百宝箱 · 聚会破冰神器「比划词卡」，手机举头顶来一局！'
    : '大云的百宝箱 — 朋友线下聚会记分 + 比划词卡神器！',
  path: '/pages/hub/index'
}));
</script>

<style scoped>
.hub-page {
  min-height: 100vh;
  padding: calc(env(safe-area-inset-top) + 44px) 18px calc(env(safe-area-inset-bottom) + 28px);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.hub-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.brand-wrap {
  display: flex;
  flex-direction: column;
}

.brand-badge {
  align-self: flex-start;
  background-color: #1A1A2E;
  color: #FFD233;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  padding: 2px 8px;
  border-radius: 999px;
  margin-bottom: 6px;
}

.brand-name {
  font-size: 28px;
  font-weight: 900;
  line-height: 1.1;
  color: #1A1A2E;
}

.brand-desc {
  margin-top: 4px;
  font-size: 12.5px;
  font-weight: 700;
  color: #5C5E74;
}

.cloud-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border: 2px solid #1A1A2E;
  border-radius: 999px;
  background-color: #FFFFFF;
  box-shadow: 0 2px 0 #1A1A2E;
  flex-shrink: 0;
  margin-top: 24px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid #1A1A2E;
}

.dot-on {
  background-color: #12B872;
}

.dot-off {
  background-color: #CBD5E1;
}

.cloud-pill-txt {
  font-size: 11px;
  font-weight: 800;
}

.resume-card {
  padding: 14px 16px;
  background-color: #1A1A2E;
  color: #FFFBF0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.resume-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.resume-tag {
  font-size: 10.5px;
  font-weight: 900;
  color: #FFD233;
}

.resume-title {
  font-size: 16px;
  font-weight: 900;
  color: #FFFFFF;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resume-meta {
  font-size: 11.5px;
  font-weight: 600;
  color: rgba(255, 251, 240, 0.78);
}

.resume-go {
  background-color: #FFD233;
  color: #1A1A2E;
  font-size: 12.5px;
  font-weight: 900;
  padding: 7px 14px;
  border-radius: 999px;
  flex-shrink: 0;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 2px;
}

.section-title {
  font-size: 16px;
  font-weight: 900;
}

.section-sub {
  font-size: 11.5px;
  font-weight: 700;
  color: #5C5E74;
}

.tool-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.tool-card {
  border: 2.5px solid #1A1A2E;
  border-radius: 20px;
  box-shadow: 0 4px 0 #1A1A2E;
  padding: 18px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tool-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.tool-icon-box {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  background-color: rgba(255, 255, 255, 0.85);
  border: 2px solid #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 25px;
}

.tool-badge {
  background-color: #1A1A2E;
  color: #FFFBF0;
  font-size: 11px;
  font-weight: 900;
  padding: 4px 11px;
  border-radius: 999px;
}

.tool-name {
  font-size: 20px;
  font-weight: 900;
  color: #1A1A2E;
}

.tool-tagline {
  font-size: 12.5px;
  font-weight: 800;
  color: rgba(26, 26, 46, 0.82);
}

.tool-desc {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
  color: rgba(26, 26, 46, 0.72);
}

.coming-box {
  border: 2px dashed #C7C2B4;
  border-radius: 16px;
  padding: 14px 16px;
  background-color: rgba(255, 255, 255, 0.55);
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: center;
}

.coming-title {
  font-size: 13px;
  font-weight: 900;
  color: #5C5E74;
}

.coming-sub {
  font-size: 11.5px;
  font-weight: 600;
  color: #82849A;
}

.prefs-card {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.profile-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.wx-avatar-btn {
  position: relative;
  width: 50px;
  height: 50px;
  padding: 0;
  margin: 0;
  border-radius: 50%;
  border: 2px solid #1A1A2E;
  background-color: #FFFBF0;
  overflow: visible;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1;
}

.wx-avatar-btn::after {
  border: none;
}

.wx-avatar-img {
  width: 46px;
  height: 46px;
  border-radius: 50%;
}

.wx-avatar-placeholder {
  font-size: 22px;
}

.wx-avatar-badge {
  position: absolute;
  right: -3px;
  bottom: -2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background-color: #FFD233;
  border: 1.5px solid #1A1A2E;
  font-size: 9.5px;
  font-weight: 900;
  color: #1A1A2E;
  display: flex;
  align-items: center;
  justify-content: center;
}

.profile-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.prefs-label {
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.nick-input-full {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  background-color: #FFFBF0;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 800;
}

.prefs-divider {
  height: 1px;
  background-color: #ECE7DA;
}

.prefs-toggles {
  display: flex;
  gap: 10px;
}

.pref-chip {
  flex: 1;
  text-align: center;
  padding: 8px 6px;
  border-radius: 10px;
  border: 2px solid #1A1A2E;
  background-color: #F4F1E8;
  color: #5C5E74;
  font-size: 12.5px;
  font-weight: 800;
}

.pref-chip-on {
  background-color: #D1FAE5;
  color: #065F46;
}

.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 99;
  background-color: rgba(26, 26, 46, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.modal-card {
  width: 100%;
  max-width: 360px;
  background-color: #FFFBF0;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.modal-title {
  font-size: 17px;
  font-weight: 900;
}

.modal-desc {
  font-size: 12px;
  line-height: 1.5;
  color: #5C5E74;
  font-weight: 600;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 800;
  color: #1A1A2E;
}

.field-input {
  height: 38px;
  padding: 0 10px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #FFFFFF;
  font-size: 12.5px;
}

.field-textarea {
  width: 100%;
  height: 76px;
  padding: 8px 10px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #FFFFFF;
  font-size: 12px;
}

.provider-tabs {
  display: flex;
  gap: 8px;
}

.provider-tab {
  flex: 1;
  text-align: center;
  padding: 8px 6px;
  border: 2px solid #1A1A2E;
  border-radius: 10px;
  background-color: #F4F1E8;
  font-size: 12px;
  font-weight: 800;
  color: #5C5E74;
}

.provider-tab-on {
  background-color: #FFD233;
  color: #1A1A2E;
}

.poll-chips {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.poll-chip {
  text-align: center;
  padding: 7px 6px;
  border: 1.5px solid #1A1A2E;
  border-radius: 9px;
  background-color: #FFFFFF;
  font-size: 11.5px;
  font-weight: 800;
  color: #5C5E74;
}

.poll-chip-on {
  background-color: #5EEAD4;
  color: #1A1A2E;
}

.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.modal-btn {
  flex: 1;
  height: 40px;
  font-size: 13.5px;
}

.modal-btn-ok {
  flex: 1.4;
  height: 40px;
  font-size: 13.5px;
}
</style>
