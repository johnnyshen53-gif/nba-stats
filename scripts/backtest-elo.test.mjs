import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMetrics, fitPlatt, applyPlatt, collectPredictions } from './backtest-elo.mjs';

test('calculateMetrics returns stable classification and probability metrics', () => {
  const rows = [
    { p: 0.8, homeWin: true },
    { p: 0.2, homeWin: false },
    { p: 0.6, homeWin: false },
    { p: 0.4, homeWin: true },
  ];
  const m = calculateMetrics(rows);
  assert.equal(m.n, 4);
  assert.equal(m.accuracy, 0.5);
  assert.ok(m.brier > 0 && m.brier < 1);
  assert.ok(m.logLoss > 0 && Number.isFinite(m.logLoss));
  assert.equal(calculateMetrics([]).n, 0);
});

test('Platt calibration produces valid probabilities', () => {
  const rows = Array.from({ length: 100 }, (_, i) => {
    const p = 0.2 + i * 0.006;
    return { p, homeWin: i >= 58 };
  });
  const model = fitPlatt(rows);
  assert.equal(model.fitted, true);
  const calibrated = applyPlatt(0.7, model);
  assert.ok(calibrated > 0 && calibrated < 1);
  assert.ok(Number.isFinite(calibrated));
});

test('collectPredictions applies the pre-game warmup threshold', () => {
  const games = [];
  for (let i = 0; i < 22; i++) {
    games.push({
      id: i + 1,
      time: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
      away: 'BOS', home: 'NYK', final: true, postponed: false,
      as: i % 2 ? 90 : 100, hs: i % 2 ? 100 : 90,
    });
  }
  const rows = collectPredictions(games, { k: 20, home: 40, b2b: 25, warmup: 10 });
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => Number.isFinite(r.p) && r.p > 0 && r.p < 1));
});
