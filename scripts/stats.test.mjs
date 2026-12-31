import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, buildPredictions, powerTable, buildStats, projectSeason, IDS } from '../stats.js';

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
