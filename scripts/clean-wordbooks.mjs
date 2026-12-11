/**
 * 词库规范化清洗脚本：
 * 剔除「说法不统一」的口语造句、社死长句与硬凑职业/动作拼接句，
 * 保留/提纯为「一比就懂、说法唯一」的标准词条。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORDS_DIR = path.resolve(__dirname, '../src/packages/charades/data/words');

function loadWords(name) {
  const file = path.join(WORDS_DIR, `${name}.ts`);
  const txt = fs.readFileSync(file, 'utf8');
  const m = txt.match(/=\s*(\[[\s\S]*?\]);/);
  if (!m) throw new Error(`Cannot parse ${name}.ts`);
  return JSON.parse(m[1]);
}

function saveWords(name, title, words) {
  const rows = [];
  for (let i = 0; i < words.length; i += 8) {
    rows.push('  ' + words.slice(i, i + 8).map((w) => JSON.stringify(w)).join(', '));
  }
  const content = [
    '/**',
    ` * ${title}词库（共 ${words.length} 个词条）`,
    ' */',
    'const words: string[] = [',
    rows.join(',\n'),
    '];',
    '',
    'export default words;',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(WORDS_DIR, `${name}.ts`), content, 'utf8');
}

// 1. entertainment 明确删除的非标准动作造句（保留用户认可的柯南踢球/尔康伸手/大白抱抱/胖虎唱歌/海王三叉戟/高启强卖鱼/张东升爬山/红太狼平底锅/钟馗钩人等）
const ENT_REMOVE = new Set([
  '牛顿被苹果砸',
  '爱因斯坦吐舌',
  '超人撕衬衫',
  '下腰躲子弹',
  '四十五度倾斜',
  '杰克船长醉步',
  '卓别林企鹅步',
  '李小龙双节棍',
  '蚁人变小',
  '美少女变身',
  '狼人变身',
  '火影结印'
]);

// 2. nature 状态拼接词 -> 还原为标准固定名词（若原库已有则自动去重）
const NAT_REPLACE = new Map([
  ['河豚鼓气', '河豚'],
  ['壁虎断尾', '壁虎'],
  ['樱花飘落', '樱花'],
  ['玫瑰带刺', '玫瑰'],
  ['冰川融化', '冰川'],
  ['火山爆发', '火山'],
  ['陨石坠落', '陨石'],
  ['蛇蜕皮', null],
  ['动物大迁徙', '动物迁徙'],
  ['动物冬眠', '冬眠']
]);

// 3. life 职业+动词硬拼 -> 精准提纯为标准固定职业名/标准短词
const LIFE_REWRITE = new Map([
  ['医生听诊', '医生'],
  ['外科主刀', '外科医生'],
  ['牙医看牙', '牙医'],
  ['护士配药', '护士'],
  ['药师抓中药', '药师'],
  ['中医把脉', '把脉'],
  ['急救员抬担架', '急救员'],
  ['兽医给狗打针', '兽医'],
  ['理发师剪头', '理发师'],
  ['理发师吹头', null],
  ['理发师洗头按摩', null],
  ['厨师颠勺', '厨师'],
  ['厨师拉面', '拉面'],
  ['厨师片烤鸭', '片烤鸭'],
  ['面点师擀皮', '面点师'],
  ['西点师裱花', '西点师'],
  ['咖啡师拉花', '咖啡师'],
  ['调酒师摇酒', '调酒师'],
  ['服务员端盘', '服务员'],
  ['服务员点菜', null],
  ['传菜员上菜', '传菜员'],
  ['收银员扫码', '收银员'],
  ['导购叠衣服', '导购员'],
  ['柜姐试妆', '柜姐'],
  ['快递员派件', '快递员'],
  ['外卖员送餐', '外卖员'],
  ['货车司机装货', '货车司机'],
  ['叉车搬运', '叉车'],
  ['公交司机开车', '公交司机'],
  ['出租车司机找零', '出租车司机'],
  ['网约车看导航', '网约车司机'],
  ['飞行员驾驶', '飞行员'],
  ['空姐演示安全带', '空姐'],
  ['空姐推餐车', null],
  ['列车员检票', '列车员'],
  ['乘务员报站', '乘务员'],
  ['船长掌舵', '船长'],
  ['水手拉帆', '水手'],
  ['交警指挥', '交警'],
  ['特警破门', '特警'],
  ['警察敬礼', '警察'],
  ['法医勘查', '法医'],
  ['消防员灭火', '消防员'],
  ['消防员抱水枪', null],
  ['消防员爬云梯', null],
  ['拆弹剪线', '拆弹'],
  ['保安巡逻', '保安'],
  ['保安登记', null],
  ['安检员拿探测仪', '安检员'],
  ['救生员吹哨', '救生员'],
  ['老师写板书', '老师'],
  ['老师点名', null],
  ['老师批改作业', '批改作业'],
  ['老师擦黑板', '擦黑板'],
  ['体育老师吹哨', '体育老师'],
  ['幼师领舞', '幼师'],
  ['教授讲课', '教授'],
  ['图书管理员摆书', '图书管理员'],
  ['摄影师拍照', '摄影师'],
  ['摄像师扛机器', '摄像师'],
  ['导演喊卡', '导演'],
  ['场记打板', '场记'],
  ['主持人报幕', '主持人'],
  ['记者采访举麦', '记者'],
  ['天气预报指地图', '天气预报'],
  ['配音员配音', '配音员'],
  ['主播喊上链接', '带货主播'],
  ['美妆博主试色', '美妆博主'],
  ['吃播炫饭', '吃播'],
  ['街头艺人卖唱', '街头艺人'],
  ['魔术师变鸽子', '魔术师'],
  ['魔术师锯人', null],
  ['小丑抛球', '小丑'],
  ['杂技演员顶碗', '杂技演员'],
  ['驯兽师钻火圈', '驯兽师'],
  ['乐手调音', '调音'],
  ['调音师推推子', '调音师'],
  ['化妆师化特效妆', '化妆师'],
  ['裁缝量尺寸', '裁缝'],
  ['服装设计师画图', '服装设计师'],
  ['T台定点转身', '走秀'],
  ['足疗师按脚', '足疗师'],
  ['美甲师画花', '美甲师'],
  ['美容师敷泥膜', '美容师'],
  ['纹身师纹身', '纹身师'],
  ['保洁阿姨拖地', '保洁阿姨'],
  ['月嫂抱娃', '月嫂'],
  ['保姆买菜', '保姆'],
  ['园丁修草坪', '园丁'],
  ['环卫工扫大街', '环卫工'],
  ['建筑工人砌砖', '建筑工人'],
  ['焊工电焊', '电焊工'],
  ['电工爬电线杆', '电工'],
  ['水管工修管子', '水管工'],
  ['木工刨木花', '木工'],
  ['油漆工喷漆', '油漆工'],
  ['搬运工扛冰箱', '搬运工'],
  ['汽修工钻车底', '汽修工'],
  ['洗车工冲水枪', '洗车工'],
  ['加油员加油', '加油员'],
  ['锁匠开锁', '锁匠'],
  ['钟表匠修手表', '钟表匠'],
  ['修鞋匠钉鞋跟', '修鞋匠'],
  ['渔民撒网', '渔民'],
  ['农民插秧', '插秧'],
  ['农民割稻子', '割稻子'],
  ['果农摘苹果', '果农'],
  ['茶农采茶', '采茶'],
  ['牧民放羊', '放羊'],
  ['挤奶工挤牛奶', '挤牛奶'],
  ['养蜂人摇蜂蜜', '养蜂人'],
  ['伐木工锯树', '伐木工'],
  ['矿工挖煤', '矿工'],
  ['地质学家敲石头', '地质学家'],
  ['考古学家刷土', '考古学家'],
  ['科学家摇试管', '科学家'],
  ['实验员看显微镜', '实验员'],
  ['程序员敲代码', '程序员'],
  ['设计师改稿', '设计师'],
  ['建筑师画图纸', '建筑师'],
  ['会计打算盘', '会计'],
  ['银行柜员点钞', '银行柜员'],
  ['律师辩护', '律师'],
  ['法官敲法槌', '法官'],
  ['拍卖师落槌', '拍卖师'],
  ['中介带看房', '房产中介'],
  ['房产销售指沙盘', '房产销售'],
  ['售票员撕票', '售票员'],
  ['导游举小旗', '导游'],
  ['宇航员漫步', '宇航员'],
  ['潜水员焊船', '潜水员'],
  // 常见 5+ 字口语短语精简为标准固定词
  ['骑共享单车', '共享单车'],
  ['坐绿皮火车', '绿皮火车'],
  ['查酒驾吹气', '查酒驾'],
  ['脱外套过安检', '过安检'],
  ['坐旋转木马', '旋转木马'],
  ['玩激流勇进', '激流勇进'],
  ['看露天电影', '露天电影'],
  ['做眼保健操', '眼保健操'],
  ['体测坐位体前屈', '坐位体前屈'],
  ['军训踢正步', '踢正步'],
  ['吃旋转寿司', '旋转寿司'],
  ['卷意大利面', '意大利面'],
  ['啃冰糖葫芦', '冰糖葫芦'],
  ['吸珍珠奶茶', '珍珠奶茶'],
  ['吃拔丝地瓜', '拔丝地瓜'],
  ['甩水银体温计', '水银体温计'],
  ['额温枪测温', '额温枪'],
  ['贴双眼皮贴', '双眼皮贴'],
  ['弹尤克里里', '尤克里里'],
  ['拉低音提琴', '低音提琴'],
  ['藏族锅庄舞', '锅庄舞'],
  ['做陶艺拉坯', '拉坯'],
  ['景泰蓝点蓝', '景泰蓝'],
  ['补瓷器锔瓷', '锔瓷'],
  ['抽积木叠叠乐', '叠叠乐'],
  ['打扑克洗牌', '洗牌'],
  ['摸牌搓麻将', '搓麻将'],
  ['热气球升空', '热气球'],
  ['飞盘飞扑', '飞盘'],
  ['漂流划桨', '漂流'],
  ['咬到舌头', '咬舌头'],
  ['喝水呛到', '呛水'],
  ['穿高跟鞋崴脚', '崴脚'],
  ['踩香蕉皮打滑', '踩香蕉皮'],
  ['打嗝不停', '打嗝'],
  ['小腿抽筋', '抽筋'],
  ['开会打瞌睡', '打瞌睡'],
  ['午休流口水', '流口水'],
  ['被静电电到', '静电'],
  ['语音外放社死', '社死']
]);

// 4. life 中白名单保留的 5 字及以上标准固定词（专有名词/固定运动招式/固定菜名/固定器物/传统游戏）
const LIFE_LONG_ALLOWLIST = new Set([
  '戴隐形眼镜',
  '疏通下水道',
  '守门员扑救',
  '挥棒本垒打',
  '橄榄球达阵',
  '背越式跳高',
  '单杠大回环',
  '场地自行车',
  '柔道过肩摔',
  '跆拳道旋风踢',
  '保加利亚蹲',
  '蝴蝶机夹胸',
  '泡沫轴放松',
  '筋膜枪按摩',
  '咏春木人桩',
  '陆地冲浪板',
  '盲人按摩师',
  '胸口碎大石',
  '武汉热干面',
  '柳州螺蛳粉',
  '云南过桥米线',
  '陕西肉夹馍',
  '山东大煎饼',
  '梅干菜扣肉饼',
  '三文鱼刺身',
  '章鱼小丸子',
  '圣代冰淇淋',
  '大白兔奶糖',
  '鸭血粉丝汤',
  '皮蛋瘦肉粥',
  '小鸡炖蘑菇',
  '电动剃须刀',
  '扫地机器人',
  '空气净化器',
  '头戴式耳机',
  '笔记本电脑',
  '游戏机手柄',
  '电子书阅读器',
  '端午赛龙舟',
  '冬至吃饺子',
  '二月二剃龙头',
  '跨年倒计时',
  '老鹰捉小鸡',
  '一二三木头人',
  '石头剪刀布',
  '你比划我猜',
  '真心话大冒险',
  '海姆立克急救',
  '抽真空压缩袋',
  '喷空气清新剂',
  '洗抽油烟机',
  '折东南西北'
]);

// 5. life 中 4 字及以下也要清理的非统一口语描述词
const LIFE_SHORT_REMOVE = new Set([
  '踩到乐高',
  '电梯放屁',
  '拉链没拉',
  '裤子蹲裂',
  '踩裤脚',
  '平地摔跤',
  '踩进水坑',
  '踩到狗屎',
  '雨伞吹翻',
  '手机没电',
  '忘记密码',
  '找胶带头',
  '刘海剪秃',
  '衣服穿反',
  '标签忘剪',
  '手滑点赞',
  '相亲尬聊',
  '握手握空',
  '击掌拍空',
  '倒车刮蹭',
  '找车找不到',
  '脚底痒',
  '困到点头',
  '指甲劈了',
  '踢到床脚',
  '撞到门框',
  '瘫在沙发',
  '起夜摸黑',
  '拍脸清醒',
  '冷水冲脸',
  '踮脚偷看',
  '贴墙偷听',
  '闭眼捂嘴',
  '摸下巴思考',
  '托腮发呆',
  '扶额叹气',
  '捂脸害羞',
  '猫眼张望',
  '找遥控器',
  '找钥匙',
  '找手机',
  '听歌摇头',
  '手机静音',
  '拉风箱',
  '修电脑重启',
  '老板来了切屏',
  '卡点打卡',
  '群面抢话',
  '谈薪资',
  '发年终奖',
  '递辞职信',
  '堵车暴躁'
]);

function cleanLife(rawWords, otherDeckSet) {
  const seen = new Set(otherDeckSet);
  const kept = [];
  const removed = [];
  const rewritten = [];

  for (const w of rawWords) {
    // 1. 优先应用精准改写表
    if (LIFE_REWRITE.has(w)) {
      const next = LIFE_REWRITE.get(w);
      if (!next) {
        removed.push(w);
      } else if (!seen.has(next)) {
        seen.add(next);
        kept.push(next);
        rewritten.push(`${w} → ${next}`);
      } else {
        removed.push(`${w} (改写为${next}已存在)`);
      }
      continue;
    }

    // 2. 清理显式不规范短句
    if (LIFE_SHORT_REMOVE.has(w)) {
      removed.push(w);
      continue;
    }

    // 3. 所有 >= 5 字的词，仅保留白名单里的标准固定词，其余全部作为非统一描述句删除
    if (w.length >= 5 && !LIFE_LONG_ALLOWLIST.has(w)) {
      removed.push(w);
      continue;
    }

    // 4. 其余保留（去重）
    if (!seen.has(w)) {
      seen.add(w);
      kept.push(w);
    } else {
      removed.push(`${w} (重复)`);
    }
  }

  return { kept, removed, rewritten };
}

function main() {
  const idioms = loadWords('idioms');
  const entRaw = loadWords('entertainment');
  const natRaw = loadWords('nature');
  const lifeRaw = loadWords('life');

  const globalSeen = new Set(idioms);

  // Clean entertainment
  const entKept = [];
  const entRemoved = [];
  for (const w of entRaw) {
    if (ENT_REMOVE.has(w)) {
      entRemoved.push(w);
      continue;
    }
    if (!globalSeen.has(w)) {
      globalSeen.add(w);
      entKept.push(w);
    }
  }

  // Clean nature
  const natKept = [];
  const natRemoved = [];
  const natRewritten = [];
  for (const w of natRaw) {
    if (NAT_REPLACE.has(w)) {
      const next = NAT_REPLACE.get(w);
      if (!next) {
        natRemoved.push(w);
      } else if (!globalSeen.has(next)) {
        globalSeen.add(next);
        natKept.push(next);
        natRewritten.push(`${w} → ${next}`);
      } else {
        natRemoved.push(`${w} (已有${next})`);
      }
      continue;
    }
    if (!globalSeen.has(w)) {
      globalSeen.add(w);
      natKept.push(w);
    }
  }

  // Clean life
  const lifeRes = cleanLife(lifeRaw, globalSeen);

  saveWords('entertainment', '影视文娱', entKept);
  saveWords('nature', '自然万象', natKept);
  saveWords('life', '生活百科', lifeRes.kept);

  console.log('=== 词库清洗完成汇总 ===');
  console.table([
    { 词库: '生活百科', 清洗前: lifeRaw.length, 清洗后: lifeRes.kept.length, 删除: lifeRes.removed.length, 提纯改写: lifeRes.rewritten.length },
    { 词库: '经典成语', 清洗前: idioms.length, 清洗后: idioms.length, 删除: 0, 提纯改写: 0 },
    { 词库: '影视文娱', 清洗前: entRaw.length, 清洗后: entKept.length, 删除: entRemoved.length, 提纯改写: 0 },
    { 词库: '自然万象', 清洗前: natRaw.length, 清洗后: natKept.length, 删除: natRemoved.length, 提纯改写: natRewritten.length }
  ]);
  console.log('\n影视文娱删除:', entRemoved.join(' / '));
  console.log('自然万象调整:', [...natRewritten, ...natRemoved].join(' / '));
  console.log('生活百科提纯示例:', lifeRes.rewritten.slice(0, 20).join(' | '));
  console.log('生活百科删除示例:', lifeRes.removed.slice(0, 25).join(' / '));
}

main();
