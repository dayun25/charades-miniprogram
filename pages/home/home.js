const storage = require('../../utils/storage');
const deckUtil = require('../../utils/deck');
const audio = require('../../utils/audio');

const PRESET_DURATIONS = [
  { sec: 60, label: '60秒' },
  { sec: 90, label: '90秒' },
  { sec: 120, label: '2分钟' }
];

const CUSTOM_QUICK_PRESETS = [
  { sec: 30, label: '30秒' },
  { sec: 180, label: '3分钟' },
  { sec: 300, label: '5分钟' },
  { sec: 480, label: '8分钟' },
  { sec: 600, label: '10分钟' }
];

Page({
  data: {
    presetDurations: PRESET_DURATIONS,
    customQuickPresets: CUSTOM_QUICK_PRESETS,
    settings: storage.DEFAULT_SETTINGS,
    durationLabel: '1分30秒',
    isCustomDuration: false,
    mixDeck: deckUtil.getMixAllDeck(),
    builtinDecks: deckUtil.getBuiltinDecks(),
    customDecks: [],
    showRules: false,
    showCustomDuration: false,
    draftDuration: 300,
    draftTimerDisplay: '05:00',
    draftDurationLabel: '5分钟'
  },

  onShow() {
    this.syncSettings(storage.getSettings());
    this.setData({
      customDecks: storage.getCustomDecks()
    });
  },

  /**
   * @param {ReturnType<typeof storage.getSettings>} settings
   */
  syncSettings(settings) {
    const isPreset = PRESET_DURATIONS.some((item) => item.sec === settings.duration);
    this.setData({
      settings,
      isCustomDuration: !isPreset,
      durationLabel: deckUtil.formatDurationLabel(settings.duration)
    });
  },

  /**
   * @param {number} sec
   */
  setDraftDuration(sec) {
    const clamped = storage.clampDuration(sec);
    this.setData({
      draftDuration: clamped,
      draftTimerDisplay: deckUtil.formatTimerDisplay(clamped),
      draftDurationLabel: deckUtil.formatDurationLabel(clamped)
    });
  },

  onSelectDuration(e) {
    const duration = Number(e.currentTarget.dataset.sec);
    const settings = storage.saveSettings({ duration });
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.syncSettings(settings);
  },

  onOpenCustomDuration() {
    const cur = this.data.settings.duration;
    this.setDraftDuration(cur);
    this.setData({ showCustomDuration: true });
  },

  onCloseCustomDuration() {
    this.setData({ showCustomDuration: false });
  },

  onStepMinus() {
    this.setDraftDuration(this.data.draftDuration - 15);
  },

  onStepPlus() {
    this.setDraftDuration(this.data.draftDuration + 15);
  },

  onDurationSlider(e) {
    this.setDraftDuration(Number(e.detail.value));
  },

  onPickDraftPreset(e) {
    this.setDraftDuration(Number(e.currentTarget.dataset.sec));
  },

  onConfirmCustomDuration() {
    const settings = storage.saveSettings({ duration: this.data.draftDuration });
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.syncSettings(settings);
    this.setData({ showCustomDuration: false });
  },

  onSelectMode(e) {
    const controlMode = e.currentTarget.dataset.mode;
    const settings = storage.saveSettings({ controlMode });
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.syncSettings(settings);
  },

  onToggleSound() {
    const next = !this.data.settings.soundEnabled;
    const settings = storage.saveSettings({ soundEnabled: next });
    this.syncSettings(settings);
    if (next) {
      audio.playSound('countdown', true);
    }
  },

  onToggleVibrate() {
    const next = !this.data.settings.vibrateEnabled;
    const settings = storage.saveSettings({ vibrateEnabled: next });
    this.syncSettings(settings);
    audio.triggerVibrate('tap', next);
  },

  onToggleInvert() {
    const next = !this.data.settings.invertTilt;
    const settings = storage.saveSettings({ invertTilt: next });
    this.syncSettings(settings);
    wx.showToast({
      title: next ? '已反转前倾/后仰方向' : '已恢复默认体感方向',
      icon: 'none'
    });
  },

  onStartDeck(e) {
    const deckId = e.currentTarget.dataset.id;
    const deck = deckUtil.getDeckById(deckId);
    if (!deck || !deck.words || deck.words.length === 0) {
      wx.showToast({ title: '该词库暂无词条', icon: 'none' });
      return;
    }
    audio.triggerVibrate('tap', this.data.settings.vibrateEnabled);
    wx.navigateTo({
      url: `/pages/game/game?deckId=${encodeURIComponent(deckId)}`
    });
  },

  onOpenCustom() {
    wx.navigateTo({
      url: '/pages/custom/custom'
    });
  },

  openRules() {
    this.setData({ showRules: true });
  },

  closeRules() {
    this.setData({ showRules: false });
  },

  noop() {},

  onShareAppMessage() {
    return {
      title: '聚会破冰神器「比划词卡」，手机举头顶来一局！',
      path: '/pages/home/home'
    };
  }
});
