const deckUtil = require('../../utils/deck');
const storage = require('../../utils/storage');
const audio = require('../../utils/audio');

Page({
  data: {
    deckId: 'daily',
    deckTitle: '日常生活',
    records: [],
    correctCount: 0,
    skipCount: 0,
    totalCount: 0,
    accuracy: 0,
    badgeTitle: '',
    badgeDesc: ''
  },

  onLoad() {
    const app = getApp();
    const round = app && app.globalData ? app.globalData.lastRound : null;
    if (!round) {
      this.recompute([], 'daily', '比划词卡');
      return;
    }
    this.recompute(round.records || [], round.deckId || 'daily', round.deckTitle || '比划词卡');
  },

  /**
   * @param {Array<{ word: string, correct: boolean }>} records
   * @param {string} deckId
   * @param {string} deckTitle
   */
  recompute(records, deckId, deckTitle) {
    const totalCount = records.length;
    const correctCount = records.filter((r) => r.correct).length;
    const skipCount = totalCount - correctCount;
    const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const badge = deckUtil.getScoreBadge(correctCount, totalCount);

    this.setData({
      deckId,
      deckTitle,
      records,
      correctCount,
      skipCount,
      totalCount,
      accuracy,
      badgeTitle: badge.title,
      badgeDesc: badge.desc
    });
  },

  onToggleRecord(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const next = this.data.records.slice();
    if (!next[idx]) return;
    next[idx] = {
      word: next[idx].word,
      correct: !next[idx].correct
    };
    const settings = storage.getSettings();
    audio.triggerVibrate('tap', settings.vibrateEnabled);
    this.recompute(next, this.data.deckId, this.data.deckTitle);
  },

  onPlayAgain() {
    wx.redirectTo({
      url: `/pages/game/game?deckId=${encodeURIComponent(this.data.deckId)}`
    });
  },

  onBackHome() {
    wx.reLaunch({
      url: '/pages/home/home'
    });
  },

  onShareAppMessage() {
    const { deckTitle, correctCount, totalCount } = this.data;
    const title =
      totalCount > 0
        ? `我们在「比划词卡」${deckTitle} 答对了 ${correctCount} 题，敢来挑战吗？`
        : '聚会破冰神器「比划词卡」，手机举头顶来一局！';
    return {
      title,
      path: '/pages/home/home'
    };
  }
});
