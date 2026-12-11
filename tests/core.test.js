const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { BUILTIN_DECKS } = require('../data/wordbooks');
const validator = require('../utils/validator');
const storage = require('../utils/storage');
const deckUtil = require('../utils/deck');
const motion = require('../utils/motion');

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('内置词库数据完整性与全局无重复校验', () => {
  assert.strictEqual(BUILTIN_DECKS.length, 4);
  let total = 0;
  const globalSeen = new Map();
  const duplicates = [];

  for (const d of BUILTIN_DECKS) {
    assert.ok(d.id && d.title && d.color && d.emoji);
    assert.ok(d.words.length >= 1500, `${d.id} 词量不足 1500: ${d.words.length}`);
    const unique = new Set(d.words.map((w) => w.trim()).filter(Boolean));
    assert.strictEqual(unique.size, d.words.length, `${d.id} 存在内部重复或空词条`);
    for (const w of d.words) {
      if (globalSeen.has(w)) {
        duplicates.push(`${w} (${globalSeen.get(w)} & ${d.id})`);
      } else {
        globalSeen.set(w, d.id);
      }
    }
    total += d.words.length;
  }

  assert.strictEqual(duplicates.length, 0, `存在跨词库重复词条: ${duplicates.join(', ')}`);
  const mix = deckUtil.getMixAllDeck();
  assert.strictEqual(mix.words.length, total);
  assert.ok(total >= 5000, `总词量应 >= 5000，实际 ${total}`);
});

test('自定义词条批量解析、清洗、去重与截断', () => {
  const res = validator.parseBatchWords(
    '1. 老板画大饼\n2、带薪摸鱼，带薪摸鱼\n- 准点下班；  \n超长测试词条超过十六个字符应该被自动截断处理'
  );
  assert.deepStrictEqual(res.words, [
    '老板画大饼',
    '带薪摸鱼',
    '准点下班',
    '超长测试词条超过十六个字符应该被'
  ]);
  assert.strictEqual(res.duplicateCount, 1);
  assert.strictEqual(res.truncatedCount, 1);

  assert.strictEqual(validator.validateDeckInput('', res.words).valid, false);
  assert.strictEqual(validator.validateDeckInput('团建', ['一', '二']).valid, false);
  assert.strictEqual(validator.validateDeckInput('团建', res.words).valid, true);
});

test('不重复抽题队列与跨轮衔接防重复', () => {
  const words = ['甲', '乙', '丙', '丁'];
  const id = 'test_deck_nonrepeat';
  storage.clearDeckProgress(id);

  const firstRound = [];
  for (let i = 0; i < words.length; i++) {
    const out = deckUtil.drawNextWord(id, words);
    firstRound.push(out.word);
  }
  assert.strictEqual(new Set(firstRound).size, 4, '单轮内不应重复');

  // 新一轮第一词不应紧接着上一轮最后一词
  const nextFirst = deckUtil.drawNextWord(id, words);
  assert.strictEqual(nextFirst.reshuffled, true);
  assert.notStrictEqual(nextFirst.word, firstRound[firstRound.length - 1]);
});

test('自定义词库本地存储 CRUD', () => {
  const created = storage.upsertCustomDeck({
    title: '测试内部梗',
    words: ['梗一', '梗二', '梗三']
  });
  assert.ok(created.id.startsWith('custom_'));
  assert.strictEqual(deckUtil.getDeckById(created.id).title, '测试内部梗');

  storage.upsertCustomDeck({
    id: created.id,
    title: '测试内部梗V2',
    words: ['梗一', '梗二', '梗三', '梗四']
  });
  assert.strictEqual(deckUtil.getDeckById(created.id).words.length, 4);

  storage.deleteCustomDeck(created.id);
  assert.strictEqual(deckUtil.getDeckById(created.id), null);
});

test('体感翻转四态机：防抖、防连跳、回正解锁与方向反转', () => {
  const det = motion.createTiltDetector({
    triggerThreshold: 0.7,
    returnThreshold: 0.35,
    holdMs: 120,
    feedbackMs: 750,
    smoothingAlpha: 1.0, // 测试时关闭平滑以便精确断言阈值
    invertTilt: false
  });

  // 1. 短暂抖动 60ms 不应触发
  assert.strictEqual(det.feed(0.85, 100).event, null);
  assert.strictEqual(det.feed(0.85, 160).event, null);
  assert.strictEqual(det.feed(0.1, 180).state, motion.STATES.READY);

  // 2. 持续前倾 >= 120ms 触发 correct
  assert.strictEqual(det.feed(0.85, 200).event, null);
  const trigger = det.feed(0.85, 330);
  assert.strictEqual(trigger.event, 'correct');
  assert.strictEqual(trigger.state, motion.STATES.FEEDBACK);

  // 3. 反馈结束时仍保持低头 -> WAIT_RETURN，继续低头绝不重复触发
  assert.strictEqual(det.completeFeedback(), motion.STATES.WAIT_RETURN);
  assert.strictEqual(det.feed(0.9, 1200).event, null);
  assert.strictEqual(det.feed(0.9, 1500).state, motion.STATES.WAIT_RETURN);

  // 4. 手机回正 -> READY
  assert.strictEqual(det.feed(0.15, 1600).state, motion.STATES.READY);

  // 5. 后仰抬头 >= 120ms 触发 skip
  assert.strictEqual(det.feed(-0.85, 1700).event, null);
  assert.strictEqual(det.feed(-0.85, 1830).event, 'skip');

  // 6. 方向反转测试
  const inv = motion.createTiltDetector({ smoothingAlpha: 1.0, holdMs: 100, invertTilt: true });
  inv.feed(-0.85, 0);
  assert.strictEqual(inv.feed(-0.85, 120).event, 'correct');
});

test('自定义时长约束（15秒 ~ 10分钟）与倒计时格式化', () => {
  assert.strictEqual(storage.clampDuration(5), 15);
  assert.strictEqual(storage.clampDuration(600), 600);
  assert.strictEqual(storage.clampDuration(999), 600);
  assert.strictEqual(storage.clampDuration(NaN), 90);

  const saved = storage.saveSettings({ duration: 720 });
  assert.strictEqual(saved.duration, 600);
  assert.strictEqual(storage.getSettings().duration, 600);

  assert.strictEqual(deckUtil.formatTimerDisplay(9), '9s');
  assert.strictEqual(deckUtil.formatTimerDisplay(59), '59s');
  assert.strictEqual(deckUtil.formatTimerDisplay(60), '01:00');
  assert.strictEqual(deckUtil.formatTimerDisplay(90), '01:30');
  assert.strictEqual(deckUtil.formatTimerDisplay(600), '10:00');

  assert.strictEqual(deckUtil.formatDurationLabel(45), '45秒');
  assert.strictEqual(deckUtil.formatDurationLabel(120), '2分钟');
  assert.strictEqual(deckUtil.formatDurationLabel(90), '1分30秒');
  assert.strictEqual(deckUtil.formatDurationLabel(600), '10分钟');
});

test('本地 5 个 WAV 音效文件存在且格式头合法', () => {
  const audioDir = path.join(__dirname, '..', 'assets', 'audio');
  const files = ['countdown.wav', 'correct.wav', 'skip.wav', 'tick.wav', 'finish.wav'];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(audioDir, f));
    assert.strictEqual(buf.slice(0, 4).toString('ascii'), 'RIFF', `${f} 缺少 RIFF 头`);
    assert.strictEqual(buf.slice(8, 12).toString('ascii'), 'WAVE', `${f} 缺少 WAVE 头`);
    assert.ok(buf.length > 1000 && buf.length < 100 * 1024, `${f} 大小异常: ${buf.length}`);
  }
});

console.log(`\n全部 ${passed} 项核心校验通过！`);
