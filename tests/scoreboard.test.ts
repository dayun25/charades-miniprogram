import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeBoardState,
  createSession,
  decodeSessionSnapshot,
  encodeSessionSnapshot,
  mergeEvents
} from '@/packages/scoreboard/engine';
import type { ScoreEvent } from '@/packages/scoreboard/types';
import { clearMemoryStorage } from '@/shared/utils/storage';

describe('全能通用计分引擎', () => {
  beforeEach(() => {
    clearMemoryStorage();
  });

  it('支持独立加减、1对1与多对1划账、以及零和账目校验', () => {
    const session = createSession({
      title: '周五牌局',
      playerNames: ['张三', '李四', '王五', '赵六'],
      initialScore: 100,
      hostClientId: 'dev_1'
    });
    const [p1, p2, p3, p4] = session.players;

    // 3家自摸给张三每人 10 分
    session.events.push({
      id: 'ev1',
      type: 'transfer',
      fromPlayerIds: [p2.id, p3.id, p4.id],
      toPlayerId: p1.id,
      amountPerFrom: 10,
      actor: '张三',
      createdAt: 1000
    });

    // 王五单给李四 25 分
    session.events.push({
      id: 'ev2',
      type: 'transfer',
      fromPlayerIds: [p3.id],
      toPlayerId: p2.id,
      amountPerFrom: 25,
      actor: '李四',
      createdAt: 2000
    });

    const board = computeBoardState(session);
    expect(board.scoreMap[p1.id]).toBe(130); // +30
    expect(board.scoreMap[p2.id]).toBe(115); // +15
    expect(board.scoreMap[p3.id]).toBe(65); // -35
    expect(board.scoreMap[p4.id]).toBe(90); // -10
    expect(board.isZeroSum).toBe(true);
    expect(board.activeEventCount).toBe(2);

    // 最少转账结算验证：王五(-35), 赵六(-10) -> 张三(+30), 李四(+15)
    const netByPlayer: Record<string, number> = {};
    for (const tr of board.settlement) {
      netByPlayer[tr.fromId] = (netByPlayer[tr.fromId] || 0) - tr.amount;
      netByPlayer[tr.toId] = (netByPlayer[tr.toId] || 0) + tr.amount;
    }
    expect(netByPlayer[p1.id]).toBe(30);
    expect(netByPlayer[p2.id]).toBe(15);
    expect(netByPlayer[p3.id]).toBe(-35);
    expect(netByPlayer[p4.id]).toBe(-10);
    expect(board.settlement.length).toBeLessThanOrEqual(3);
  });

  it('支持精准撤销与清零重开（撤销清零可找回上一轮分数）', () => {
    const session = createSession({
      title: '台球单挑',
      playerNames: ['A', 'B'],
      initialScore: 0,
      hostClientId: 'dev_1'
    });
    const [pA, pB] = session.players;

    session.events.push(
      { id: 'e1', type: 'delta', playerId: pA.id, amount: 3, actor: '我', createdAt: 100 },
      { id: 'e2', type: 'delta', playerId: pB.id, amount: 2, actor: '我', createdAt: 200 },
      { id: 'e3', type: 'undo', targetEventId: 'e2', actor: '我', createdAt: 300 }
    );

    let board = computeBoardState(session);
    expect(board.scoreMap[pA.id]).toBe(3);
    expect(board.scoreMap[pB.id]).toBe(0);
    expect(board.activeEventCount).toBe(1);

    // 清零
    session.events.push({ id: 'e4', type: 'reset', actor: '我', createdAt: 400 });
    board = computeBoardState(session);
    expect(board.scoreMap[pA.id]).toBe(0);
    expect(board.lastUndoableEventId).toBe('e4');

    // 撤销清零，恢复 3:0
    session.events.push({ id: 'e5', type: 'undo', targetEventId: 'e4', actor: '我', createdAt: 500 });
    board = computeBoardState(session);
    expect(board.scoreMap[pA.id]).toBe(3);
    expect(board.scoreMap[pB.id]).toBe(0);
  });

  it('多端并发事件流幂等合并且顺序确定', () => {
    const evA: ScoreEvent = { id: 'ev_b', type: 'delta', playerId: 'p1', amount: 5, actor: 'A', createdAt: 200 };
    const evB: ScoreEvent = { id: 'ev_a', type: 'delta', playerId: 'p2', amount: 3, actor: 'B', createdAt: 100 };
    const merged1 = mergeEvents([evA], [evB, evA]);
    const merged2 = mergeEvents([evB], [evA]);
    expect(merged1.map((e) => e.id)).toEqual(['ev_a', 'ev_b']);
    expect(merged2.map((e) => e.id)).toEqual(['ev_a', 'ev_b']);
  });

  it('本地分享快照编解码无损还原比分', () => {
    const session = createSession({
      title: '桌游战绩',
      playerNames: ['甲', '乙', '丙'],
      initialScore: 50,
      quickSteps: [1, 5, 10],
      hostClientId: 'dev_1'
    });
    const [p1, p2] = session.players;
    session.events.push({
      id: 'e1',
      type: 'transfer',
      fromPlayerIds: [p2.id],
      toPlayerId: p1.id,
      amountPerFrom: 20,
      actor: '甲',
      createdAt: 1000
    });

    const encoded = encodeSessionSnapshot(session);
    const restored = decodeSessionSnapshot(encoded, 'dev_2');
    expect(restored).not.toBeNull();
    const board = computeBoardState(restored!);
    expect(board.scoreMap[p1.id]).toBe(70);
    expect(board.scoreMap[p2.id]).toBe(30);
    expect(board.isZeroSum).toBe(true);
  });

  it('不限制人数（支持 1 人到 20+ 人）并保留玩家微信头像', () => {
    const solo = createSession({
      title: '单人计数',
      playerCount: 1,
      playerNames: ['小明'],
      playerAvatars: ['https://thirdwx.qlogo.cn/mmopen/demo.jpg'],
      hostClientId: 'dev_1'
    });
    expect(solo.players.length).toBe(1);
    expect(solo.players[0].avatarUrl).toBe('https://thirdwx.qlogo.cn/mmopen/demo.jpg');

    const bigParty = createSession({
      title: '20人团建大局',
      playerCount: 20,
      hostClientId: 'dev_1'
    });
    expect(bigParty.players.length).toBe(20);
    expect(bigParty.players[19].name).toBe('玩家20');
  });
});
