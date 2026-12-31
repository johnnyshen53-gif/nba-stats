import test from 'node:test';
import assert from 'node:assert/strict';
import { inferSeason, groupGamesBySeason, runMultiSeasonBacktest } from './backtest-elo-multiseason.mjs';

test('inferSeason maps NBA season start year from UTC game date', () => {
  assert.equal(inferSeason('2024-10-22T23:00:00.000Z'), 2024);
  assert.equal(inferSeason('2025-03-01T00:00:00.000Z'), 2024);
});

test('groupGamesBySeason orders seasons and preserves season labels', () => {
  const groups = groupGamesBySeason([
    { id: 2, time: '2025-01-01T00:00:00.000Z', season: 2024 },
    { id: 1, time: '2024-10-01T00:00:00.000Z', season: 2024 },
    { id: 3, time: '2025-10-01T00:00:00.000Z', season: 2025 },
  ]);
  assert.deepEqual([...groups.keys()], [2024, 2025]);
  assert.deepEqual(groups.get(2024).map((g) => g.id), [1, 2]);
});

test('multi-season backtest trains only on prior seasons and tests the next season', async () => {
  const makeSeason = (season, startId) => Array.from({ length: 12 }, (_, i) => ({
    id: startId + i,
    season,
    time: new Date(Date.UTC(season + 1, 0, i + 1)).toISOString(),
    away: 'BOS',
    home: 'NYK',
    final: true,
    postponed: false,
    as: i % 2 ? 90 : 100,
    hs: i % 2 ? 100 : 90,
  }));
  const result = await runMultiSeasonBacktest([...makeSeason(2023, 1), ...makeSeason(2024, 101)]);
  assert.equal(result.singleSeason, false);
  assert.equal(result.folds.length, 1);
  assert.deepEqual(result.folds[0].trainSeasons, [2023]);
  assert.equal(result.folds[0].testSeason, 2024);
  assert.equal(result.testCount, 2);
});

test('single-season fallback awaits the existing 70/30 backtest', async () => {
  const games = Array.from({ length: 80 }, (_, i) => ({
    id: 1000 + i,
    season: 2025,
    time: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    away: 'BOS',
    home: 'NYK',
    final: true,
    postponed: false,
    as: i % 2 ? 90 : 100,
    hs: i % 2 ? 100 : 90,
  }));
  const result = await runMultiSeasonBacktest(games);
  assert.equal(result.singleSeason, true);
  assert.equal(result.legacy.rows.length, 70);
  assert.equal(result.legacy.train.length, 49);
  assert.equal(result.legacy.test.length, 21);
});
