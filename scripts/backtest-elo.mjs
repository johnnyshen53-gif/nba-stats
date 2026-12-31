import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPredictions, ELO } from '../stats.js';

const ROOT = resolve(import.meta.dirname, '..');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const logit = (p) => Math.log(clamp(p, 1e-8, 1 - 1e-8) / (1 - clamp(p, 1e-8, 1 - 1e-8)));
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -30, 30)));

export function calculateMetrics(rows) {
  if (!rows.length) return { n: 0, accuracy: null, brier: null, logLoss: null, meanPredicted: null, actualRate: null };
  let correct = 0, brier = 0, logLoss = 0, predicted = 0, actual = 0;
  for (const row of rows) {
    const y = row.homeWin ? 1 : 0, p = clamp(row.p, 1e-8, 1 - 1e-8);
    if ((p >= 0.5) === row.homeWin) correct++;
    brier += (p - y) ** 2;
    logLoss -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
    predicted += p; actual += y;
  }
  const n = rows.length;
  return { n, accuracy: correct / n, brier: brier / n, logLoss: logLoss / n, meanPredicted: predicted / n, actualRate: actual / n };
}

export function fitPlatt(rows, iterations = 100) {
  if (rows.length < 20) return { intercept: 0, slope: 1, fitted: false };
  const xs = rows.map((r) => logit(r.p)), ys = rows.map((r) => r.homeWin ? 1 : 0);
  let a = 0, b = 1;
  for (let step = 0; step < iterations; step++) {
    let g0 = 0, g1 = 0, h00 = 1e-6, h01 = 0, h11 = 1e-4;
    for (let i = 0; i < xs.length; i++) {
      const p = sigmoid(a + b * xs[i]), w = p * (1 - p), e = ys[i] - p;
      g0 += e; g1 += e * xs[i]; h00 += w; h01 += w * xs[i]; h11 += w * xs[i] ** 2;
    }
    const det = h00 * h11 - h01 * h01;
    if (det < 1e-12) break;
    const da = (g0 * h11 - g1 * h01) / det, db = (g1 * h00 - g0 * h01) / det;
    a += clamp(da, -2, 2); b += clamp(db, -1, 1);
    if (Math.abs(da) + Math.abs(db) < 1e-7) break;
  }
  return { intercept: a, slope: b, fitted: true };
}

export function applyPlatt(p, model) {
  return sigmoid(model.intercept + model.slope * logit(p));
}

export function collectPredictions(games, params = ELO) {
  const prediction = buildPredictions(games, params);
  const played = Object.create(null), rows = [];
  for (const g of games) {
    if (g.postponed || !g.home || !g.away || !g.final) continue;
    const p = prediction.home.get(g.id);
    if (Number.isFinite(p) && Math.min(played[g.home] || 0, played[g.away] || 0) >= params.warmup) {
      rows.push({ id: g.id, date: g.time, p, homeWin: g.hs > g.as });
    }
    played[g.home] = (played[g.home] || 0) + 1;
    played[g.away] = (played[g.away] || 0) + 1;
  }
  return rows;
}

const fmt = (v, digits = 3) => v == null ? '—' : v.toFixed(digits);
const pct = (v) => v == null ? '—' : (v * 100).toFixed(1) + '%';
const metricRow = (name, m) => '| ' + name + ' | ' + m.n + ' | ' + pct(m.accuracy) + ' | ' + fmt(m.brier, 4) + ' | ' + fmt(m.logLoss, 4) + ' | ' + pct(m.meanPredicted) + ' | ' + pct(m.actualRate) + ' |';

async function loadGames() {
  const data = JSON.parse(await readFile(resolve(ROOT, 'data/games.json'), 'utf8'));
  const old = await Promise.all((data.archive || []).map(async (month) =>
    JSON.parse(await readFile(resolve(ROOT, 'data/archive', 'games-' + month + '.json'), 'utf8'))));
  const unique = new Map();
  for (const g of [...old.flat(), ...(data.games || [])]) unique.set(g.id, g);
  return [...unique.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
}

export async function runBacktest(games) {
  const currentRows = collectPredictions(games, ELO);
  if (currentRows.length < 60) throw new Error('有效歷史預測不足 60 場：' + currentRows.length);
  const split = Math.floor(currentRows.length * 0.7);
  const train = currentRows.slice(0, split), test = currentRows.slice(split);
  const candidates = [];
  for (const k of [16, 20, 24]) for (const home of [20, 30, 40, 50]) for (const b2b of [0, 15, 25, 35]) {
    const params = { k, home, b2b, warmup: ELO.warmup };
    const rows = collectPredictions(games, params);
    candidates.push({ params, metrics: calculateMetrics(rows.slice(0, split)) });
  }
  candidates.sort((a, b) => a.metrics.logLoss - b.metrics.logLoss || a.metrics.brier - b.metrics.brier);
  const best = candidates[0], selectedRows = collectPredictions(games, best.params);
  const selectedTrain = selectedRows.slice(0, split), selectedTest = selectedRows.slice(split);
  const calibrator = fitPlatt(selectedTrain);
  const calibratedTest = selectedTest.map((r) => ({ ...r, p: applyPlatt(r.p, calibrator) }));
  const homeRate = selectedTrain.filter((r) => r.homeWin).length / selectedTrain.length;
  const homeBaseline = selectedTest.map((r) => ({ ...r, p: homeRate }));
  const bins = [];
  for (let i = 0; i < 5; i++) {
    const group = calibratedTest.filter((r) => r.p >= i * 0.2 && (r.p < (i + 1) * 0.2 || i === 4));
    bins.push({ range: (i * 20) + '–' + ((i + 1) * 20) + '%', n: group.length,
      predicted: group.length ? group.reduce((s, r) => s + r.p, 0) / group.length : null,
      actual: group.length ? group.filter((r) => r.homeWin).length / group.length : null });
  }
  return {
    rows: currentRows, split, train, test,
    currentAll: calculateMetrics(currentRows),
    currentTestMetrics: calculateMetrics(currentRows.slice(split)),
    best, rawTestMetrics: calculateMetrics(selectedTest),
    calibratedMetrics: calculateMetrics(calibratedTest),
    baselineMetrics: calculateMetrics(homeBaseline), calibrator, bins,
  };
}

export function renderReport(result) {
  const lines = [
    '# NBA Elo Walk-forward Backtest',
    '',
    '> 本報告由 node scripts/backtest-elo.mjs 產生。這是歷史回測，不代表未來績效或投注獲利保證。',
    '',
    '## 資料與切分',
    '',
    '- 有效預測：' + result.rows.length + ' 場；依賽事時間排序。',
    '- 訓練集：前 70%（' + result.train.length + ' 場，' + result.train[0]?.date.slice(0, 10) + ' 至 ' + result.train.at(-1)?.date.slice(0, 10) + '）。',
    '- 測試集：後 30%（' + result.test.length + ' 場，' + result.test[0]?.date.slice(0, 10) + ' 至 ' + result.test.at(-1)?.date.slice(0, 10) + '）。',
    '- 每場預測均在該場結果加入 Elo 前產生；每隊至少完成 ' + ELO.warmup + ' 場才納入評估。',
    '- 歷史資料按封存月份與主資料合併，依比賽時間排序並以 game ID 去重。',
    '',
    '## 現行參數表現',
    '',
    '| 區間 | 場數 | Accuracy | Brier | Log Loss | 平均預測主勝率 | 實際主勝率 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    metricRow('全體有效樣本', result.currentAll),
    metricRow('時間外測試集', result.currentTestMetrics),
    '',
    '## 訓練集選參數後的測試結果',
    '',
    '- 搜尋範圍：K = 16/20/24；主場加成 = 20/30/40/50；背靠背扣分 = 0/15/25/35。',
    '- 以訓練集 Log Loss 最低選擇參數，不使用測試集挑參數。',
    '- 最佳參數：k=' + result.best.params.k + ', home=' + result.best.params.home + ', b2b=' + result.best.params.b2b + ', warmup=' + result.best.params.warmup + '。',
    '',
    '| 測試方法 | 場數 | Accuracy | Brier | Log Loss | 平均預測主勝率 | 實際主勝率 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    metricRow('調參後原始 Elo', result.rawTestMetrics),
    metricRow('調參後 + Platt 校準', result.calibratedMetrics),
    metricRow('訓練集主勝率基準', result.baselineMetrics),
    '',
    '## 機率校準',
    '',
    '- Platt intercept：' + fmt(result.calibrator.intercept, 4) + '；slope：' + fmt(result.calibrator.slope, 4) + '；訓練成功：' + (result.calibrator.fitted ? '是' : '否') + '。',
    '',
    '| 預測機率區間 | 場數 | 平均預測 | 實際主勝率 |',
    '|---|---:|---:|---:|',
    ...result.bins.map((b) => '| ' + b.range + ' | ' + b.n + ' | ' + pct(b.predicted) + ' | ' + pct(b.actual) + ' |'),
    '',
    '## 解讀限制',
    '',
    '- 這是逐場時間排序的 expanding-history 回測：測試期間每場預測只使用該場之前已結束的比賽，但模型會在測試期間隨新賽果更新 Elo。',
    '- 參數只在前 70% 訓練區間選擇；後 30% 作為時間外評估。',
    '- Platt 校準器只使用訓練集擬合。',
    '- 未納入歷史賠率快照，因此不計算 ROI、投注收益或 closing-line value。',
    '- 單一賽季且樣本有限，結果不能視為跨賽季泛化證據。',
  ];
  return lines.join('\n') + '\n';
}

async function main() {
  const games = await loadGames();
  const result = await runBacktest(games);
  const report = renderReport(result);
  const path = resolve(ROOT, 'reports/elo-backtest-latest.md');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, report);
  console.log(report);
  console.log('\n報告已寫入：' + path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
