import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, buildPredictions, powerTable, withWithout, watchScore, starList, buildStats, projectSeason, IDS } from '../stats.js';

const completed = { id: 101, home: 'BOS', away: 'NYK', hs: 112, as: 105, final: true };
const pending = { id: 102, home: 'BOS', away: 'NYK', final: false };
const postponed = { id: 103, home: 'BOS', away: 'NYK', postponed: true };

const find = (id) => new Map([
  [completed.id, completed],
  [pending.id, pending],
  [postponed.id, postponed],
]).get(id);

test('settle pays the winning selection using the game lookup callback', () => {
  assert.equal(settle({ game: 101, team: 'BOS', odds: 1.8, stake: 100 }, find), 180);
});

test('settle returns zero for a losing selection', () => {
  assert.equal(settle({ game: 101, team: 'NYK', odds: 2.1, stake: 100 }, find), 0);
});

test('settle returns null while a game is not final', () => {
  assert.equal(settle({ game: 102, team: 'BOS', odds: 1.8, stake: 100 }, find), null);
});

test('settle refunds the stake when a game is postponed', () => {
  assert.equal(settle({ game: 103, team: 'BOS', odds: 1.8, stake: 100 }, find), 100);
});

test('settle returns null when the game cannot be found', () => {
  assert.equal(settle({ game: 999, team: 'BOS', odds: 1.8, stake: 100 }, find), null);
});

test('實力分走勢：每隊每場一筆，最後一筆就是目前分數，贏球的隊分數上升', () => {
  const g = (id, day, home, away, hs, as) => ({ id, time: `2026-11-${day}T10:00:00Z`, home, away, hs, as, final: true });
  const pred = buildPredictions([g(1, '01', 'BOS', 'NYK', 120, 90), g(2, '03', 'NYK', 'BOS', 90, 110), { ...g(3, '05', 'BOS', 'NYK'), final: false }]);
  assert.equal(pred.track.BOS.length, 2);
  assert.equal(pred.track.BOS.at(-1).r, pred.rating.BOS);
  const rows = powerTable(pred.track, 1), bos = rows.find((t) => t.id === 'BOS'), nyk = rows.find((t) => t.id === 'NYK');
  assert.equal(rows[0].id, 'BOS');
  assert.equal(bos.rank, 1);
  assert.equal(nyk.rank, 30);
  assert.ok(Math.abs(bos.change + nyk.change) < 1e-9 && bos.change > 0 && bos.change < bos.now - 1500);
});

test('賽季末預估算得出來：每隊都有結果，每次模擬剛好 16 隊進季後賽', () => {
  const games = IDS.map((home, i) => ({ id: i, time: `2027-01-${String(i % 28 + 1).padStart(2, '0')}T10:00:00Z`, home, away: IDS[(i + 7) % 30], final: false, counts: true }));
  const out = projectSeason(games, buildStats(games), buildPredictions(games), 50);
  assert.equal(Object.keys(out).length, 30);
  assert.ok(Math.abs(Object.values(out).reduce((n, t) => n + t.playoffs, 0) - 16) < 1e-9);
});

test('缺陣影響：換隊前、第一次上場前、數據還沒到的比賽都不算缺陣', () => {
  const g = (id, day, home, away, hs, as, more) => ({ id, time: `2026-11-${day}T10:00:00Z`, home, away, hs, as, final: true, counts: true, ab: [1], aq: [0, 0, 0, 0], hq: [0, 0, 0, 0], ...more });
  const games = [
    g(1, '01', 'LAL', 'NYK', 90, 80), // 他還在 BOS，不算湖人缺陣
    g(2, '02', 'BOS', 'NYK', 90, 80),
    g(3, '05', 'LAL', 'NYK', 100, 90), // 有打 +10
    g(4, '07', 'NYK', 'LAL', 100, 94), // 沒打 −6
    g(5, '09', 'LAL', 'BOS', 104, 100), // 有打 +4
    g(6, '11', 'LAL', 'BOS', 80, 100, { ab: undefined }), // 數據還沒到
    g(7, '12', 'LAL', 'BOS', 80, 100, { counts: false }),
  ];
  const row = (i, team) => ({ g: games[i], team });
  const x = withWithout(games, buildStats(games), 'LAL', [row(1, 'BOS'), row(2, 'LAL'), row(4, 'LAL')]);
  assert.deepEqual([x.on.w, x.on.l, x.on.diff], [2, 0, 7]);
  assert.deepEqual([x.off.w, x.off.l, x.off.diff], [0, 1, -6]);
  assert.equal(x.gap, 13);
  assert.equal(x.few, true);
  assert.equal(withWithout(games, buildStats(games), 'NYK', [row(2, 'LAL')]), null);
});

test('看球推薦：五五波、強隊、四位球星是滿分；一面倒又沒有球星是 0 分，主客對調分數不變', () => {
  assert.equal(watchScore(0.5, [1650, 1700], 5).total, 100);
  assert.equal(watchScore(0.9, [1400, 1350], 0).total, 0);
  assert.equal(watchScore(0.3, [1500, 1600], 2).total, watchScore(0.7, [1600, 1500], 2).total);
});

test('球星名單只取場均最高的人，出賽不到 5 場不算', () => {
  const p = (id, gp, pts) => ({ id, gp, pts, reb: 0, ast: 0 });
  const list = starList([p(1, 4, 400), ...Array.from({ length: 40 }, (_, i) => p(i + 2, 10, 100 + i))]);
  assert.equal(list.length, 30);
  assert.equal(list[0].id, 41);
  assert.ok(!list.some((x) => x.id === 1));
});
