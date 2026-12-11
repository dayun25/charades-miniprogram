const storage = require('../../utils/storage');
const deckUtil = require('../../utils/deck');
const motion = require('../../utils/motion');
const audio = require('../../utils/audio');

const FEEDBACK_MS = 750;

Page({
  data: {
    deckId: '',
    deckTitle: '',
    duration: 90,
    durationLabel: '1分30秒',
    controlMode: 'tilt',
    phase: 'ready', // ready | countdown | playing | paused
    countdownValue: 3,
    timeLeft: 90,
    timeDisplay: '01:30',
    currentWord: '',
    wordFontSizeVh: 22,
    wordFontSizeVw: 16,
    correctCount: 0,
    feedbackType: '', // '' | 'correct' | 'skip'
    waitingReturn: false,
    isUpright: true
  },

  /** @type {string[]} */
  deckWords: [],
  /** @type {Array<{ word: string, correct: boolean }>} */
  records: [],
  /** @type {ReturnType<typeof storage.getSettings>} */
  settings: storage.DEFAULT_SETTINGS,
  /** @type {ReturnType<typeof motion.createTiltDetector> | null} */
  detector: null,
  countdownTimer: null,
  roundTimer: null,
  feedbackTimer: null,
  accelHandler: null,
  accelRunning: false,
  pendingNextAfterReturn: false,

  onLoad(options) {
    const deckId = decodeURIComponent(options.deckId || 'daily');
    const deck = deckUtil.getDeckById(deckId);
    if (!deck || !deck.words || deck.words.length === 0) {
      wx.showToast({ title: '词库不存在或为空', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 800);
      return;
    }

    this.settings = storage.getSettings();
    this.deckWords = deck.words;
    this.records = [];
    this.detector = motion.createTiltDetector({
      feedbackMs: FEEDBACK_MS,
      invertTilt: this.settings.invertTilt
    });

    this.setData({
      deckId: deck.id,
      deckTitle: deck.title,
      duration: this.settings.duration,
      durationLabel: deckUtil.formatDurationLabel(this.settings.duration),
      timeLeft: this.settings.duration,
      timeDisplay: deckUtil.formatTimerDisplay(this.settings.duration),
      controlMode: this.settings.controlMode
    });

    wx.setKeepScreenOn({ keepScreenOn: true, fail() {} });
    this.startAccelerometer();
  },

  onHide() {
    if (this.data.phase === 'playing') {
      this.onPause();
    } else if (this.data.phase === 'countdown') {
      this.clearAllTimers();
      this.setData({ phase: 'ready' });
    }
    this.stopAccelerometer();
  },

  onShow() {
    if (this.deckWords.length > 0 && !this.accelRunning) {
      this.startAccelerometer();
    }
  },

  onUnload() {
    this.clearAllTimers();
    this.stopAccelerometer();
    wx.setKeepScreenOn({ keepScreenOn: false, fail() {} });
  },

  clearAllTimers() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.roundTimer) {
      clearInterval(this.roundTimer);
      this.roundTimer = null;
    }
    if (this.feedbackTimer) {
      clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
  },

  startAccelerometer() {
    if (this.settings.controlMode !== 'tilt' || this.accelRunning) return;
    if (typeof wx.startAccelerometer !== 'function') return;

    this.accelHandler = (res) => {
      if (!this.detector) return;
      const now = Date.now();
      const out = this.detector.feed(res.z, now);

      if (this.data.phase === 'ready') {
        if (out.isUpright !== this.data.isUpright) {
          this.setData({ isUpright: out.isUpright });
        }
        return;
      }

      if (this.data.phase !== 'playing') return;

      // 若正在等待手机回正切下一题
      if (this.pendingNextAfterReturn && out.state === motion.STATES.READY) {
        this.pendingNextAfterReturn = false;
        this.advanceToNextWord();
        return;
      }

      if (out.event === 'correct') {
        this.handleAnswer(true, true);
      } else if (out.event === 'skip') {
        this.handleAnswer(false, true);
      }
    };

    wx.onAccelerometerChange(this.accelHandler);
    wx.startAccelerometer({
      interval: 'game',
      success: () => {
        this.accelRunning = true;
      },
      fail: () => {
        // 模拟器或无传感器设备自动保持触屏可用
        this.accelRunning = false;
      }
    });
  },

  stopAccelerometer() {
    if (this.accelHandler && typeof wx.offAccelerometerChange === 'function') {
      wx.offAccelerometerChange(this.accelHandler);
    }
    if (this.accelRunning && typeof wx.stopAccelerometer === 'function') {
      wx.stopAccelerometer({ fail() {} });
    }
    this.accelRunning = false;
  },

  onStartCountdown() {
    if (this.data.phase !== 'ready') return;
    this.clearAllTimers();
    this.setData({ phase: 'countdown', countdownValue: 3 });
    audio.playSound('countdown', this.settings.soundEnabled);
    audio.triggerVibrate('tap', this.settings.vibrateEnabled);

    let left = 3;
    this.countdownTimer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        this.setData({ countdownValue: left });
        audio.playSound('countdown', this.settings.soundEnabled);
        audio.triggerVibrate('tap', this.settings.vibrateEnabled);
      } else {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.beginRound();
      }
    }, 900);
  },

  beginRound() {
    this.records = [];
    this.pendingNextAfterReturn = false;
    if (this.detector) {
      this.detector.reset(false);
    }
    this.setData({
      phase: 'playing',
      timeLeft: this.settings.duration,
      timeDisplay: deckUtil.formatTimerDisplay(this.settings.duration),
      correctCount: 0,
      feedbackType: '',
      waitingReturn: false
    });
    this.drawAndShowWord();
    this.startRoundTimer();
  },

  startRoundTimer() {
    if (this.roundTimer) clearInterval(this.roundTimer);
    this.roundTimer = setInterval(() => {
      if (this.data.phase !== 'playing') return;
      const nextTime = this.data.timeLeft - 1;
      if (nextTime <= 0) {
        this.setData({ timeLeft: 0, timeDisplay: '0s' });
        this.finishRound();
        return;
      }
      this.setData({
        timeLeft: nextTime,
        timeDisplay: deckUtil.formatTimerDisplay(nextTime)
      });
      if (nextTime <= 10) {
        audio.playSound('tick', this.settings.soundEnabled);
      }
    }, 1000);
  },

  drawAndShowWord() {
    const picked = deckUtil.drawNextWord(this.data.deckId, this.deckWords);
    const len = Math.max(2, (picked.word || '').length);
    const wordFontSizeVw = Math.min(20, Math.floor(78 / len));
    this.setData({
      currentWord: picked.word,
      wordFontSizeVh: deckUtil.getWordFontSizeVh(picked.word),
      wordFontSizeVw,
      feedbackType: '',
      waitingReturn: false
    });
  },

  advanceToNextWord() {
    if (this.data.phase !== 'playing') return;
    this.drawAndShowWord();
  },

  /**
   * 判定当前词条答对或跳过
   * @param {boolean} isCorrect
   * @param {boolean} fromTilt
   */
  handleAnswer(isCorrect, fromTilt) {
    if (this.data.phase !== 'playing' || this.data.feedbackType) return;

    const word = this.data.currentWord;
    if (word) {
      this.records.push({ word, correct: isCorrect });
    }

    if (!fromTilt && this.detector) {
      this.detector.lockForFeedback(Date.now());
    }

    audio.playSound(isCorrect ? 'correct' : 'skip', this.settings.soundEnabled);
    audio.triggerVibrate(isCorrect ? 'correct' : 'skip', this.settings.vibrateEnabled);

    const nextScore = this.data.correctCount + (isCorrect ? 1 : 0);
    this.setData({
      correctCount: nextScore,
      feedbackType: isCorrect ? 'correct' : 'skip',
      waitingReturn: false
    });

    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      this.feedbackTimer = null;
      if (this.data.phase !== 'playing') return;

      // 体感模式下如果玩家还低着头/仰着头，等待回正后再切题，防止连跳
      if (fromTilt && this.settings.controlMode === 'tilt' && this.detector) {
        const nextState = this.detector.completeFeedback();
        if (nextState === motion.STATES.WAIT_RETURN) {
          this.pendingNextAfterReturn = true;
          this.setData({ waitingReturn: true });
          return;
        }
      } else if (this.detector) {
        this.detector.completeFeedback();
      }
      this.advanceToNextWord();
    }, FEEDBACK_MS);
  },

  onTouchSkip() {
    this.handleAnswer(false, false);
  },

  onTouchCorrect() {
    this.handleAnswer(true, false);
  },

  onPause() {
    if (this.data.phase !== 'playing') return;
    if (this.roundTimer) {
      clearInterval(this.roundTimer);
      this.roundTimer = null;
    }
    this.setData({ phase: 'paused' });
  },

  onResume() {
    if (this.data.phase !== 'paused') return;
    if (this.detector) {
      this.detector.reset(false);
    }
    this.pendingNextAfterReturn = false;
    this.setData({
      phase: 'playing',
      feedbackType: '',
      waitingReturn: false
    });
    this.startRoundTimer();
  },

  onRestart() {
    this.clearAllTimers();
    this.setData({
      phase: 'ready',
      timeLeft: this.settings.duration,
      timeDisplay: deckUtil.formatTimerDisplay(this.settings.duration),
      correctCount: 0,
      feedbackType: '',
      waitingReturn: false
    });
    this.onStartCountdown();
  },

  onFinishEarly() {
    this.finishRound();
  },

  finishRound() {
    this.clearAllTimers();
    this.stopAccelerometer();
    audio.playSound('finish', this.settings.soundEnabled);
    audio.triggerVibrate('finish', this.settings.vibrateEnabled);

    const app = getApp();
    if (app && app.globalData) {
      app.globalData.lastRound = {
        deckId: this.data.deckId,
        deckTitle: this.data.deckTitle,
        duration: this.data.duration,
        records: this.records.slice()
      };
    }

    wx.redirectTo({
      url: '/pages/result/result'
    });
  },

  onExitGame() {
    wx.navigateBack();
  },

  noop() {}
});
