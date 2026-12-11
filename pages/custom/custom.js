const storage = require('../../utils/storage');
const validator = require('../../utils/validator');

const COLOR_OPTIONS = ['#A7F3D0', '#FDE68A', '#FBCFE8', '#BFDBFE', '#FED7AA', '#DDD6FE'];
const EMOJI_OPTIONS = ['✨', '🎉', '🔥', '🍻', '🎤', '🎯'];

Page({
  data: {
    decks: [],
    colorOptions: COLOR_OPTIONS,
    emojiOptions: EMOJI_OPTIONS,
    form: {
      id: '',
      title: '',
      color: COLOR_OPTIONS[0],
      emoji: EMOJI_OPTIONS[0],
      rawWords: ''
    },
    parsedCount: 0,
    duplicateCount: 0
  },

  onShow() {
    this.loadDecks(true);
  },

  /**
   * @param {boolean} [autoSelectFirst=false]
   */
  loadDecks(autoSelectFirst) {
    const decks = storage.getCustomDecks();
    this.setData({ decks });

    if (autoSelectFirst && !this.data.form.id && decks.length > 0) {
      this.fillFormFromDeck(decks[0]);
    }
  },

  /**
   * @param {ReturnType<typeof storage.getCustomDecks>[number]} deck
   */
  fillFormFromDeck(deck) {
    const rawWords = deck.words.join('\n');
    const parsed = validator.parseBatchWords(rawWords);
    this.setData({
      form: {
        id: deck.id,
        title: deck.title,
        color: deck.color || COLOR_OPTIONS[0],
        emoji: deck.emoji || EMOJI_OPTIONS[0],
        rawWords
      },
      parsedCount: parsed.words.length,
      duplicateCount: parsed.duplicateCount
    });
  },

  onBackHome() {
    wx.navigateBack({
      fail() {
        wx.reLaunch({ url: '/pages/home/home' });
      }
    });
  },

  onStartCreate() {
    this.setData({
      form: {
        id: '',
        title: '',
        color: COLOR_OPTIONS[Math.floor(Math.random() * COLOR_OPTIONS.length)],
        emoji: EMOJI_OPTIONS[Math.floor(Math.random() * EMOJI_OPTIONS.length)],
        rawWords: ''
      },
      parsedCount: 0,
      duplicateCount: 0
    });
  },

  onCreateDemo() {
    const created = storage.upsertCustomDeck({
      title: '好友聚会专场',
      color: '#FDE68A',
      emoji: '🍻',
      words: ['迟到王', '抢麦麦霸', '拍照闭眼', '点菜困难症', 'AA制', '喝断片', '深夜放毒', '下次一定']
    });
    this.loadDecks(false);
    this.fillFormFromDeck(created);
    wx.showToast({ title: '已生成示例词包', icon: 'success' });
  },

  onSelectDeck(e) {
    const id = e.currentTarget.dataset.id;
    const target = storage.getCustomDecks().find((d) => d.id === id);
    if (target) {
      this.fillFormFromDeck(target);
    }
  },

  onCycleStyle() {
    const nextColorIdx = (COLOR_OPTIONS.indexOf(this.data.form.color) + 1) % COLOR_OPTIONS.length;
    const nextEmojiIdx = (EMOJI_OPTIONS.indexOf(this.data.form.emoji) + 1) % EMOJI_OPTIONS.length;
    this.setData({
      'form.color': COLOR_OPTIONS[nextColorIdx],
      'form.emoji': EMOJI_OPTIONS[nextEmojiIdx]
    });
  },

  onPickEmoji(e) {
    this.setData({ 'form.emoji': e.currentTarget.dataset.emoji });
  },

  onPickColor(e) {
    this.setData({ 'form.color': e.currentTarget.dataset.color });
  },

  onTitleInput(e) {
    this.setData({ 'form.title': e.detail.value });
  },

  onWordsInput(e) {
    const rawWords = e.detail.value;
    const parsed = validator.parseBatchWords(rawWords);
    this.setData({
      'form.rawWords': rawWords,
      parsedCount: parsed.words.length,
      duplicateCount: parsed.duplicateCount
    });
  },

  /**
   * 校验并保存当前表单
   * @returns {ReturnType<typeof storage.upsertCustomDeck> | null}
   */
  persistCurrentForm() {
    const { id, title, color, emoji, rawWords } = this.data.form;
    const parsed = validator.parseBatchWords(rawWords);
    const check = validator.validateDeckInput(title, parsed.words);

    if (!check.valid) {
      wx.showToast({ title: check.message, icon: 'none' });
      return null;
    }

    const saved = storage.upsertCustomDeck({
      id: id || undefined,
      title: title.trim(),
      color,
      emoji,
      words: parsed.words
    });
    this.loadDecks(false);
    this.fillFormFromDeck(saved);
    return saved;
  },

  onSaveDeck() {
    const saved = this.persistCurrentForm();
    if (saved) {
      wx.showToast({ title: '词包已保存', icon: 'success' });
    }
  },

  onSaveAndPlay() {
    const saved = this.persistCurrentForm();
    if (!saved) return;
    wx.navigateTo({
      url: `/pages/game/game?deckId=${encodeURIComponent(saved.id)}`
    });
  },

  onDeleteCurrent() {
    const id = this.data.form.id;
    if (!id) return;
    wx.showModal({
      title: '删除词包',
      content: '删除后无法恢复，确认删除当前词包吗？',
      confirmColor: '#BE123C',
      success: (res) => {
        if (res.confirm) {
          storage.deleteCustomDeck(id);
          const remaining = storage.getCustomDecks();
          this.setData({ decks: remaining });
          if (remaining.length > 0) {
            this.fillFormFromDeck(remaining[0]);
          } else {
            this.onStartCreate();
          }
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      }
    });
  }
});
