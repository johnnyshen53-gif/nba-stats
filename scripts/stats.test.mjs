import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle } from '../stats.js';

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
