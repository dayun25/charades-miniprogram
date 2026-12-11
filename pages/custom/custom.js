const storage = require('../../utils/storage');
const validator = require('../../utils/validator');

const COLOR_OPTIONS = ['#A7F3D0', '#FDE68A', '#FBCFE8', '#BFDBFE', '#FED7AA', '#DDD6FE'];
const EMOJI_OPTIONS = ['✨', '🎉', '🔥', '🍻', '🎤', '🎯'];

Page({
  data: {
    decks: [],
    editing: false,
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
    this.loadDecks();
  },

  loadDecks() {
    const raw = storage.getCustomDecks();
    const decks = raw.map((d) =>
      Object.assign({}, d, {
        previewText:
          d.words.slice(0, 6).join(' · ') + (d.words.length > 6 ? ` 等 ${d.words.length} 词` : '')
      })
    );
    this.setData({ decks });
  },

  onStartCreate() {
    this.setData({
      editing: true,
      form: {
        id: '',
        title: '',
        color: COLOR_OPTIONS[0],
        emoji: EMOJI_OPTIONS[0],
        rawWords: ''
      },
      parsedCount: 0,
      duplicateCount: 0
    });
  },

  onCreateDemo() {
    storage.upsertCustomDeck({
      title: '好友聚会专场',
      color: '#FDE68A',
      emoji: '🍻',
      words: ['迟到王', '抢麦麦霸', '拍照闭眼', '点菜困难症', 'AA制', '喝断片', '深夜放毒', '下次一定']
    });
    this.loadDecks();
    wx.showToast({ title: '已创建示例词包', icon: 'success' });
  },

  onEditDeck(e) {
    const id = e.currentTarget.dataset.id;
    const target = storage.getCustomDecks().find((d) => d.id === id);
    if (!target) return;
    const rawWords = target.words.join('\n');
    const parsed = validator.parseBatchWords(rawWords);
    this.setData({
      editing: true,
      form: {
        id: target.id,
        title: target.title,
        color: target.color || COLOR_OPTIONS[0],
        emoji: target.emoji || EMOJI_OPTIONS[0],
        rawWords
      },
      parsedCount: parsed.words.length,
      duplicateCount: parsed.duplicateCount
    });
  },

  onDeleteDeck(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除词包',
      content: '删除后无法恢复，确认删除这个自定义词包吗？',
      confirmColor: '#BE123C',
      success: (res) => {
        if (res.confirm) {
          storage.deleteCustomDeck(id);
          this.loadDecks();
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      }
    });
  },

  onPlayDeck(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({
      url: `/pages/game/game?deckId=${encodeURIComponent(id)}`
    });
  },

  onTitleInput(e) {
    this.setData({ 'form.title': e.detail.value });
  },

  onPickEmoji(e) {
    this.setData({ 'form.emoji': e.currentTarget.dataset.emoji });
  },

  onPickColor(e) {
    this.setData({ 'form.color': e.currentTarget.dataset.color });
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

  onCancelEdit() {
    this.setData({ editing: false });
  },

  onSaveDeck() {
    const { id, title, color, emoji, rawWords } = this.data.form;
    const parsed = validator.parseBatchWords(rawWords);
    const check = validator.validateDeckInput(title, parsed.words);

    if (!check.valid) {
      wx.showToast({ title: check.message, icon: 'none' });
      return;
    }

    storage.upsertCustomDeck({
      id: id || undefined,
      title: title.trim(),
      color,
      emoji,
      words: parsed.words
    });

    this.setData({ editing: false });
    this.loadDecks();
    wx.showToast({ title: '词包已保存', icon: 'success' });
  }
});
