App({
  /**
   * 全局共享状态（仅用于页面间临时传递当局限额数据，不替代持久化存储）
   * @type {{
   *   lastRound: {
   *     deckId: string,
   *     deckTitle: string,
   *     duration: number,
   *     records: Array<{ word: string, correct: boolean }>
   *   } | null
   * }}
   */
  globalData: {
    lastRound: null
  },

  onLaunch() {
    if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
      wx.setInnerAudioOption({
        obeyMuteSwitch: false,
        fail() {
          // 低版本基础库或模拟器静默降级
        }
      });
    }
  }
});
