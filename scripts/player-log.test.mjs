import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLogs } from './player-log.mjs';

const game = (id, time, away, home, more) => ({ id, time, away, home, final: true, counts: true, ...more });
const games = [game(1, '2026-10-21', 'BOS', 'NYK'), game(2, '2026-10-23', 'LAL', 'BOS'), game(3, '2026-10-25', 'BOS', 'LAL', { counts: false })];
const boxes = [
  { 2: { LAL: [['A', 600, 5]], BOS: [['Same', 700, 8]] } }, // 故意先放較晚的比賽
  { 1: { BOS: [['A', 1200, 20]], NYK: [['Same', 900, 9]] } },
  { 3: { LAL: [['A', 1200, 99]], BOS: [] } },
];

test('換過隊的人整季放在目前球隊，依時間排序，不算錦標賽冠軍戰', () => {
  const logs = buildLogs(games, boxes, [{ id: 7, name: 'A', team: 'LAL' }]);
  assert.deepEqual(logs, { LAL: { 7: [[1, 0, 1200, 20], [2, 0, 600, 5]] } });
});

test('同名球員只取自己球隊的比賽', () => {
  const logs = buildLogs(games, boxes, [{ id: 1, name: 'Same', team: 'BOS' }, { id: 2, name: 'Same', team: 'NYK' }]);
  assert.deepEqual(logs, { BOS: { 1: [[2, 1, 700, 8]] }, NYK: { 2: [[1, 1, 900, 9]] } });
});
