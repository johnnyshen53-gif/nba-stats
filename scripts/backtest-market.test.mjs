import test from 'node:test';
import assert from 'node:assert/strict';
import { fairHome, joinMarket, betsAt, settle, walkForwardThreshold, interval } from './backtest-market.mjs';
import { decimal, matchHistory, parseCsv } from './fetch-odds.mjs';
import { keepPregame } from './odds.mjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} 應等於 ${b}`);
const row = (id, season, p, market, homeWin, a = 2, h = 2) => ({ id, season, date: `${season}-12-${String(1 + id % 28).padStart(2, '0')}`, p, market, homeWin, a, h });

test('市場勝率先扣掉抽水，兩隊加起來剛好 100%', () => {
  near(fairHome(1.9, 1.9), 0.5);
  near(fairHome(4, 1.25) + fairHome(1.25, 4), 1);
});

test('Edge 只買模型比市場更看好的那一隊，未達門檻不下注', () => {
  const rows = [row(1, 2024, 0.6, 0.5, true, 2.1, 1.8), row(2, 2024, 0.4, 0.5, false, 2.1, 1.8), row(3, 2024, 0.52, 0.5, true)];
  const bets = betsAt(rows, 0.05);
  assert.deepEqual(bets.map((b) => b.id), [1, 2]);
  near(bets[0].profit, 0.8); // 買主隊，賠率 1.8
  near(bets[1].profit, 1.1); // 買客隊，賠率 2.1
});

test('ROI、Yield、最大回撤：+1 −1 −1 +1', () => {
  const bets = [1, -1, -1, 1].map((profit, i) => ({ id: i, date: `2025-01-0${i + 1}`, won: profit > 0, profit }));
  const r = settle(bets);
  near(r.profit, 0); near(r.yield, 0); near(r.roi, 0); near(r.maxDrawdown, 2);
  const lost = settle([{ id: 1, date: '2025-01-01', won: false, profit: -1 }]); // 一開始就輸也算回撤
  near(lost.maxDrawdown, 1); near(lost.yield, -1); near(lost.roi, -0.01);
});

test('門檻只用之前的賽季挑：改掉驗證賽季的勝負，挑到的門檻不會變', () => {
  const make = (flip) => [...Array.from({ length: 120 }, (_, i) => row(i, 2024, i % 2 ? 0.7 : 0.55, 0.5, i % 2 === 1)),
    ...Array.from({ length: 120 }, (_, i) => row(1000 + i, 2025, i % 2 ? 0.7 : 0.55, 0.5, (i % 2 === 1) !== flip))];
  const [a] = walkForwardThreshold(make(false)), [b] = walkForwardThreshold(make(true));
  assert.equal(a.threshold, b.threshold);
  assert.deepEqual(a.train, [2024]); assert.equal(a.test, 2025);
  near(a.result.yield, 1); near(b.result.yield, -1);
  assert.deepEqual(walkForwardThreshold(make(false).slice(0, 120)), []);
});

test('沒有盤口或賠率不合理的比賽不納入', () => {
  const quotes = new Map([[1, { p: 0.5, a: 2, h: 2 }], [2, { p: 0.5, a: 1, h: 2 }]]);
  assert.deepEqual(joinMarket([1, 2, 3].map((id) => ({ id, p: 0.5 })), quotes).map((r) => r.id), [1]);
  assert.equal(interval([1, 2]), null);
});

test('只保存開賽前的賠率，延期和開打後才抓的都不算', () => {
  const now = Date.parse('2026-12-31T05:00:00Z'), last = { a: 2, h: 1.8, p: 0.52, n: 20 };
  const game = (id, time, extra = {}) => ({ id, time, ...extra });
  const old = { odds: { updated: '2026-12-31T02:00:00.000Z', list: { 1: last, 2: last, 3: last, 4: last } }, games: [{ id: 5, o: { ...last, at: '2026-12-30T00:00:00.000Z' } }] };
  const games = [game(1, '2026-12-31T03:00:00.000Z'), game(2, '2026-12-31T01:00:00.000Z'), game(3, '2026-12-31T09:00:00.000Z'), game(4, '2026-12-31T03:00:00.000Z', { postponed: true }), game(5, '2026-12-30T01:00:00.000Z')];
  keepPregame(games, old, now);
  assert.deepEqual(games.map((g) => g.o?.at), ['2026-12-31T02:00:00.000Z', undefined, undefined, undefined, '2026-12-30T00:00:00.000Z']);
});

test('歷史賠率：美式賠率換算、逗號欄位、日期與勝負都要對上', () => {
  near(decimal(150), 2.5); near(decimal(-200), 1.5); assert.ok(Number.isNaN(decimal(0)));
  const csv = 'game_date,away_team,home_team,pregame_odds,money_away_odds,money_home_odds,money_home_won\n2024-12-25-10:00,Boston,LA Lakers,"-3, O/U 220",150,-180,True\n2024-12-26-10:00,Boston,LA Lakers,"x",150,-180,False\n';
  const game = (id, time) => ({ id, time, away: 'BOS', home: 'LAL', final: true, as: 90, hs: 100 });
  const { list, skipped } = matchHistory(parseCsv(csv), [game(1, '2024-12-26T01:00:00.000Z'), game(2, '2024-12-27T01:00:00.000Z'), game(3, '2024-12-29T01:00:00.000Z')]);
  assert.deepEqual(list.map((x) => x[0]), [1]); // 美東 12/25 晚上是世界時間 12/26
  assert.deepEqual(skipped, { price: 0, winner: 1 });
  near(list[0][2], 2.5);
});
