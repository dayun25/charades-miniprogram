/**
 * 内置词库聚合入口（纯本地，零网络依赖）
 * 4 大融合型经典分类按模块拆存于 data/words/*.js，合计 8323 个全局不重复词条。
 *
 * @typedef {Object} BuiltinDeck
 * @property {string} id 词库唯一标识
 * @property {string} title 词库标题
 * @property {string} subtitle 简短副标题
 * @property {string} emoji 封面图标
 * @property {string} color 卡片主背景色
 * @property {string[]} words 词条列表
 */

const lifeWords = require('./words/life');
const idiomWords = require('./words/idioms');
const entertainmentWords = require('./words/entertainment');
const natureWords = require('./words/nature');

/** @type {BuiltinDeck[]} */
const BUILTIN_DECKS = [
  {
    id: 'life',
    title: '生活百科',
    subtitle: '动作 · 职业 · 运动 · 吃喝器物',
    emoji: '🏠',
    color: '#FFD644',
    words: lifeWords
  },
  {
    id: 'idioms',
    title: '经典成语',
    subtitle: '强画面感 · 默契比划',
    emoji: '📜',
    color: '#FF8787',
    words: idiomWords
  },
  {
    id: 'entertainment',
    title: '影视文娱',
    subtitle: '影视 · 动漫 · 经典角色桥段',
    emoji: '🎬',
    color: '#7CC4FF',
    words: entertainmentWords
  },
  {
    id: 'nature',
    title: '自然万象',
    subtitle: '动物 · 植物 · 天象 · 地标奇观',
    emoji: '🌍',
    color: '#5EEAD4',
    words: natureWords
  }
];

const MIX_ALL_META = {
  id: 'mix_all',
  title: '全部大乱斗',
  subtitle: '4 大分类全部随机混洗',
  emoji: '🎲',
  color: '#FF9EBB'
};

module.exports = {
  BUILTIN_DECKS,
  MIX_ALL_META
};
