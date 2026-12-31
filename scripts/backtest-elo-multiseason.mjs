import { readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ELO } from '../stats.js';
import { calculateMetrics, collectPredictions, fitPlatt, applyPlatt, runBacktest } from './backtest-elo.mjs';
import { GLOSSARY, analyzeMarket, joinMarket, renderMarket, renderStability, stability } from './backtest-market.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const fmt = (v, digits = 3) => v == null ? '—' : v.toFixed(digits);
const pct = (v) => v == null ? '—' : (v * 100).toFixed(1) + '%';
const metricRow = (name, m) => '| ' + name + ' | ' + m.n + ' | ' + pct(m.accuracy) + ' | ' + fmt(m.brier, 4) + ' | ' + fmt(m.logLoss, 4) + ' | ' + pct(m.meanPredicted) + ' | ' + pct(m.actualRate) + ' |';

export function inferSeason(time) {
  const d = new Date(time);
  return d.getUTCMonth() >= 9 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

export function groupGamesBySeason(games) {
  const groups = new Map();
  for (const game of games) {
    const season = Number.isInteger(game.season) ? game.season : inferSeason(game.time);
    if (!groups.has(season)) groups.set(season, []);
    groups.get(season).push(game);
  }
  return new Map([...groups.entries()].sort((a, b) => a[0] - b[0]).map(([s, list]) =>
    [s, list.sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id)]));
}

async function loadGames() {
  const current = JSON.parse(await readFile(resolve(ROOT, 'data/games.json'), 'utf8'));
  const archives = await Promise.all((current.archive || []).map(async (month) =>
    JSON.parse(await readFile(resolve(ROOT, 'data/archive', 'games-' + month + '.json'), 'utf8'))));
  const all = [...archives.flat(), ...(current.games || [])].filter((g) => g.counts !== false).map((g) => ({ ...g, season: current.season }));
  let files = [];
  try { files = await readdir(resolve(ROOT, 'data/history')); } catch {}
  for (const file of files.filter((f) => /^games-20\d{2}\.json$/.test(f)).sort()) {
    const season = Number(file.match(/\d{4}/)[0]);
    const saved = JSON.parse(await readFile(resolve(ROOT, 'data/history', file), 'utf8'));
    all.push(...(saved.games || []).filter((g) => g.counts !== false).map((g) => ({ ...g, season })));
  }
  const unique = new Map();
  for (const game of all) unique.set(game.id, game);
  return [...unique.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
}

// 盤口來源有兩種，分開計算，不混在一起：
// 1. .odds/history/*.json：fetch-odds.mjs 下載的歷史賠率（含抽水，不上傳）
// 2. 比賽上的 g.o：本站從 2026-12-31 起自己保存的開賽前平均賠率（含抽水）
async function loadQuotes(games) {
  const sets = [];
  let files = [];
  try { files = (await readdir(resolve(ROOT, '.odds/history'))).filter((f) => f.endsWith('.json')).sort(); } catch {}
  for (const file of files) {
    const saved = JSON.parse(await readFile(resolve(ROOT, '.odds/history', file), 'utf8'));
    let set = sets.find((x) => x.title === saved.title);
    if (!set) sets.push(set = { title: saved.title, note: saved.note, quotes: new Map() });
    for (const [id, p, a, h] of saved.games) set.quotes.set(id, { p, a, h });
  }
  sets.push({ title: '本站自己保存的賽前平均賠率', note: ['來源：The Odds API 歐洲各家平均，開賽前最後一次抓到的賠率，含抽水，從 2026-12-31 開始累積。'],
    quotes: new Map(games.filter((g) => g.o).map((g) => [g.id, g.o])) });
  return sets;
}

function collectForSeasons(seasons, params) {
  return [...seasons.entries()].flatMap(([season, games]) =>
    collectPredictions(games, params).map((row) => ({ ...row, season })));
}

function tune(trainSeasons, trainRows) {
  const candidates = [];
  for (const k of [16, 20, 24]) for (const home of [20, 30, 40, 50]) for (const b2b of [0, 15, 25, 35]) {
    const params = { k, home, b2b, warmup: ELO.warmup };
    const rows = collectForSeasons(trainSeasons, params);
    candidates.push({ params, metrics: calculateMetrics(rows) });
  }
  candidates.sort((a, b) => (a.metrics.logLoss ?? Infinity) - (b.metrics.logLoss ?? Infinity)
    || (a.metrics.brier ?? Infinity) - (b.metrics.brier ?? Infinity));
  return candidates[0];
}

function binsFor(rows) {
  return Array.from({ length: 5 }, (_, i) => {
    const group = rows.filter((r) => r.p >= i * 0.2 && (r.p < (i + 1) * 0.2 || i === 4));
    return {
      range: (i * 20) + '–' + ((i + 1) * 20) + '%',
      n: group.length,
      predicted: group.length ? group.reduce((s, r) => s + r.p, 0) / group.length : null,
      actual: group.length ? group.filter((r) => r.homeWin).length / group.length : null,
    };
  });
}

export async function runMultiSeasonBacktest(games) {
  const seasons = groupGamesBySeason(games);
  const keys = [...seasons.keys()];
  if (keys.length < 2) return { singleSeason: true, legacy: await runBacktest(games), seasons: keys };

  const folds = [];
  for (let i = 1; i < keys.length; i++) {
    const trainKeys = keys.slice(0, i);
    const trainSeasons = new Map(trainKeys.map((s) => [s, seasons.get(s)]));
    const trainRows = collectForSeasons(trainSeasons, ELO);
    const best = tune(trainSeasons, trainRows);
    const selectedTrain = collectForSeasons(trainSeasons, best.params);
    const testSeason = keys[i];
    const testMap = new Map([[testSeason, seasons.get(testSeason)]]);
    const currentTest = collectForSeasons(testMap, ELO);
    const selectedTest = collectForSeasons(testMap, best.params);
    const calibrator = fitPlatt(selectedTrain);
    const calibratedTest = selectedTest.map((r) => ({ ...r, p: applyPlatt(r.p, calibrator) }));
    const homeRate = selectedTrain.length ? selectedTrain.filter((r) => r.homeWin).length / selectedTrain.length : 0.5;
    const baseline = selectedTest.map((r) => ({ ...r, p: homeRate }));
    folds.push({
      trainSeasons: trainKeys, testSeason, trainCount: selectedTrain.length, best,
      currentTest, selectedTest, calibratedTest, baseline,
    });
  }
  const flatten = (key) => folds.flatMap((f) => f[key]);
  const current = flatten('currentTest'), raw = flatten('selectedTest');
  const calibrated = flatten('calibratedTest'), baseline = flatten('baseline');
  return {
    singleSeason: false, seasons: keys, folds,
    current: calculateMetrics(current), raw: calculateMetrics(raw),
    calibrated: calculateMetrics(calibrated), baseline: calculateMetrics(baseline),
    bins: binsFor(calibrated), testCount: calibrated.length,
  };
}

export function renderMultiSeasonReport(result) {
  if (result.singleSeason) {
    const legacy = result.legacy || {};
    const lines = [
      '# NBA Elo Backtest',
      '',
      '> 尚未完成多賽季歷史資料回補；目前先顯示單一賽季的 70/30 時間切分結果。',
      '',
      '- 有效預測：' + (legacy.rows?.length ?? 0) + ' 場。',
      '- 訓練集：' + (legacy.train?.length ?? 0) + ' 場。',
      '- 測試集：' + (legacy.test?.length ?? 0) + ' 場。',
      '',
      '| 模型 | 場數 | Accuracy | Brier | Log Loss | 平均預測主勝率 | 實際主勝率 |',
      '|---|---:|---:|---:|---:|---:|---:|',
      metricRow('現行 Elo（全體）', legacy.currentAll || calculateMetrics([])),
      metricRow('現行 Elo（測試集）', legacy.currentTestMetrics || calculateMetrics([])),
      '',
      '歷史回補完成後，本工具會自動切換成逐賽季 walk-forward 評估。',
    ];
    return lines.join('\n') + '\n';
  }
  const lines = [
    '# NBA Elo Multi-season Walk-forward Backtest',
    '',
    '> 歷史回測不代表未來績效或投注獲利保證。正式網站 Elo 預設參數不會因本報告自動變更。',
    '',
    '## 資料範圍與方法',
    '',
    '- 納入賽季：' + result.seasons.map((s) => s + '–' + (s + 1)).join('、') + '。',
    '- 評估方式：逐賽季 walk-forward；每個測試賽季只使用此前賽季選參數與校準。',
    '- 每個賽季的 Elo 從 1500 重新開始；每場預測只使用該場之前已結束的比賽。',
    '- 每隊至少完成 ' + ELO.warmup + ' 場才納入有效預測。',
    '- 測試集共 ' + result.testCount + ' 場；不包含最早賽季（因為它作為第一輪訓練資料）。',
    '',
    '## 各測試賽季結果',
    '',
    '| 訓練賽季 | 測試賽季 | 訓練場數 | 測試場數 | K | 主場加成 | B2B 扣分 | 校準後 Log Loss |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
    ...result.folds.map((f) => '| ' + f.trainSeasons.join(', ') + ' | ' + f.testSeason + ' | ' + f.trainCount + ' | ' + f.calibratedTest.length + ' | ' + f.best.params.k + ' | ' + f.best.params.home + ' | ' + f.best.params.b2b + ' | ' + fmt(calculateMetrics(f.calibratedTest).logLoss, 4) + ' |'),
    '',
    '## 合併測試集表現',
    '',
    '| 模型 | 場數 | Accuracy | Brier | Log Loss | 平均預測主勝率 | 實際主勝率 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    metricRow('現行 Elo', result.current),
    metricRow('逐季選參數 Elo', result.raw),
    metricRow('逐季選參數 + Platt 校準', result.calibrated),
    metricRow('訓練集主勝率基準', result.baseline),
    '',
    '## 機率校準',
    '',
    '| 預測機率區間 | 場數 | 平均預測 | 實際主勝率 |',
    '|---|---:|---:|---:|',
    ...result.bins.map((b) => '| ' + b.range + ' | ' + b.n + ' | ' + pct(b.predicted) + ' | ' + pct(b.actual) + ' |'),
    '',
    '## 限制與解讀',
    '',
    '- 最早賽季只作訓練資料，不計入測試成績；每個後續賽季都只用過去資料選參數。',
    '- Platt 校準器只使用該測試賽季之前的資料擬合。',
    '- 歷史檔只回補例行賽與季中錦標賽例行賽，不把附加賽、季後賽混入例行賽模型。',
    '- 盤口、Edge、ROI、Yield 與最大回撤列在後面的「盤口與下注策略」，只涵蓋有盤口的比賽。',
    '- 本工具只產生評估報告，不會改動正式網站 Elo 參數。',
  ];
  return lines.join('\n') + '\n';
}

async function main() {
  const games = await loadGames();
  const result = await runMultiSeasonBacktest(games);
  const seasons = groupGamesBySeason(games), rows = collectForSeasons(seasons, ELO);
  const markets = (await loadQuotes(games)).map((set) => renderMarket(set.title, set.note, analyzeMarket(joinMarket(rows, set.quotes))));
  const report = [renderMultiSeasonReport(result), ...renderStability(stability(seasons)), ...GLOSSARY, ...markets.flat()].join('\n');
  const path = resolve(ROOT, 'reports/elo-backtest-latest.md');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, report);
  console.log(report);
  console.log('\n報告已寫入：' + path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
