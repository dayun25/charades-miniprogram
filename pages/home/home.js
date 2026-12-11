const storage = require('../../utils/storage');
const deckUtil = require('../../utils/deck');
const audio = require('../../utils/audio');

Page({
  data: {
    durationOptions: [60, 90, 120],
    settings: storage.DEFAULT_SETTINGS,
    mixDeck: deckUtil.getMixAllDeck(),
    builtinDecks: deckUtil.getBuiltinDecks(),
    customDecks: [],
    showRules: false
  },

  onShow() {
    this.setData({
      settings: storage.getSettings(),
      customDecks: storage.getCustomDecks()
    });
  },

  onSelectDuration(e) {
    const duration = Number(e.currentTarget.dataset.sec);
    const settings = storage.saveSettings({ duration });
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.setData({ settings });
  },

  onSelectMode(e) {
    const controlMode = e.currentTarget.dataset.mode;
    const settings = storage.saveSettings({ controlMode });
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.setData({ settings });
  },

  onToggleSound() {
    const next = !this.data.settings.soundEnabled;
    const settings = storage.saveSettings({ soundEnabled: next });
    this.setData({ settings });
    if (next) {
      audio.playSound('countdown', true);
    }
  },

  onToggleVibrate() {
    const next = !this.data.settings.vibrateEnabled;
    const settings = storage.saveSettings({ vibrateEnabled: next });
    this.setData({ settings });
    audio.triggerVibrate('tap', next);
  },

  onToggleInvert() {
    const next = !this.data.settings.invertTilt;
    const settings = storage.saveSettings({ invertTilt: next });
    this.setData({ settings });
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
