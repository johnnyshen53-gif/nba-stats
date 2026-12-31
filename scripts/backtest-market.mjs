// 盤口比較與下注策略回測：只做計算和報告，不下注、不改網站公式
// 名詞：
//   市場勝率 = 賠率換算的機率，先扣掉莊家抽水
//   Edge     = 模型勝率 − 市場勝率（正數代表模型比市場更看好這一隊）
//   Yield    = 總損益 ÷ 總下注金額
//   ROI      = 總損益 ÷ 起始本金（本金固定 100 單位，每注固定 1 單位）
//   最大回撤 = 累積損益從最高點往下掉最多多少單位
import { ELO } from '../stats.js';
import { calculateMetrics, collectPredictions } from './backtest-elo.mjs';

export const BANKROLL = 100;
export const THRESHOLDS = [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.15];
const MIN_BETS = 50; // 門檻在訓練賽季少於 50 注時，成績多半是運氣，不拿來挑
const GRID = [16, 20, 24].flatMap((k) => [20, 30, 40, 50].flatMap((home) => [0, 15, 25, 35].map((b2b) => ({ k, home, b2b, warmup: ELO.warmup }))));

// 把兩隊賠率換成主隊勝率：各自取倒數，再除以總和來扣掉抽水
export const fairHome = (away, home) => (1 / home) / (1 / away + 1 / home);

// 預測（rows）接上盤口（quotes：比賽編號 → { p 市場主隊勝率, a 客隊賠率, h 主隊賠率 }）
export function joinMarket(rows, quotes) {
  return rows.flatMap((r) => {
    const q = quotes.get(r.id);
    return q && q.p > 0 && q.p < 1 && q.a > 1 && q.h > 1 ? [{ ...r, market: q.p, a: q.a, h: q.h }] : [];
  });
}

// 每場只可能買一隊：買 Edge 較大的那邊，達到門檻才下注
export function betsAt(rows, threshold) {
  return rows.flatMap((r) => {
    const homeEdge = r.p - r.market, home = homeEdge >= 0, edge = Math.abs(homeEdge);
    if (edge < threshold || edge === 0) return [];
    const odds = home ? r.h : r.a, won = home === r.homeWin;
    return [{ id: r.id, date: r.date, season: r.season, edge, odds, won, profit: won ? odds - 1 : -1 }];
  });
}

export function settle(bets) {
  let total = 0, peak = 0, maxDrawdown = 0;
  for (const b of [...bets].sort((x, y) => x.date.localeCompare(y.date) || x.id - y.id)) {
    total += b.profit; peak = Math.max(peak, total); maxDrawdown = Math.max(maxDrawdown, peak - total);
  }
  const n = bets.length;
  return { n, wins: bets.filter((b) => b.won).length, profit: total, yield: n ? total / n : null, roi: total / BANKROLL, maxDrawdown };
}

// 重抽 2000 次估計平均值的 95% 可能範圍；固定亂數，同一份資料結果都一樣
export function interval(values, times = 2000) {
  if (values.length < 30) return null;
  let seed = 20261231; const n = values.length, out = [];
  for (let i = 0; i < times; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) { seed = seed * 16807 % 2147483647; s += values[Math.floor(seed / 2147483647 * n)]; }
    out.push(s / n);
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(times * 0.025)], out[Math.ceil(times * 0.975) - 1]];
}

const bySeason = (rows) => {
  const m = new Map();
  for (const r of rows) { if (!m.has(r.season)) m.set(r.season, []); m.get(r.season).push(r); }
  return new Map([...m].sort((a, b) => a[0] - b[0]));
};

// 門檻只用「之前的賽季」挑，再拿下一季驗證；只有一季時不能驗證，回傳空陣列
export function walkForwardThreshold(rows) {
  const seasons = bySeason(rows), keys = [...seasons.keys()], out = [];
  for (let i = 1; i < keys.length; i++) {
    const past = keys.slice(0, i).flatMap((s) => seasons.get(s));
    const ranked = THRESHOLDS.map((t) => ({ t, ...settle(betsAt(past, t)) })).filter((x) => x.n >= MIN_BETS).sort((x, y) => y.yield - x.yield);
    if (!ranked.length) continue;
    const bets = betsAt(seasons.get(keys[i]), ranked[0].t);
    out.push({ train: keys.slice(0, i), test: keys[i], threshold: ranked[0].t, trainYield: ranked[0].yield, trainBets: ranked[0].n, result: settle(bets), range: interval(bets.map((b) => b.profit)) });
  }
  return out;
}

export function analyzeMarket(rows) {
  if (!rows.length) return { n: 0 };
  const always = (pick) => settle(rows.map((r) => { const home = pick(r), odds = home ? r.h : r.a, won = home === r.homeWin; return { id: r.id, date: r.date, won, profit: won ? odds - 1 : -1 }; }));
  const asMarket = (list) => list.map((r) => ({ ...r, p: r.market }));
  return {
    n: rows.length,
    margin: rows.reduce((s, r) => s + 1 / r.a + 1 / r.h - 1, 0) / rows.length,
    seasons: [...bySeason(rows)].map(([season, list]) => ({ season, model: calculateMetrics(list), market: calculateMetrics(asMarket(list)) })),
    model: calculateMetrics(rows), market: calculateMetrics(asMarket(rows)),
    diff: interval(rows.map((r) => (r.p - r.homeWin) ** 2 - (r.market - r.homeWin) ** 2)),
    thresholds: THRESHOLDS.map((t) => { const bets = betsAt(rows, t); return { t, ...settle(bets), range: interval(bets.map((b) => b.profit)), seasons: [...bySeason(bets)].map(([season, b]) => ({ season, ...settle(b) })) }; }),
    controls: [['每場買市場看好的隊', always((r) => r.market >= 0.5)], ['每場買主隊', always(() => true)], ['每場買市場不看好的隊', always((r) => r.market < 0.5)]],
    walk: walkForwardThreshold(rows),
  };
}

// 跨賽季穩定性：同一組正式參數在每一季的成績，以及在 48 組參數中的名次
export function stability(seasons) {
  return [...seasons].map(([season, games]) => {
    const current = collectPredictions(games, ELO);
    if (current.length < 60) return null;
    const metrics = calculateMetrics(current), half = Math.floor(current.length / 2);
    const grid = GRID.map((params) => ({ params, logLoss: calculateMetrics(collectPredictions(games, params)).logLoss })).sort((a, b) => a.logLoss - b.logLoss);
    return { season, metrics, range: interval(current.map((r) => +((r.p >= 0.5) === r.homeWin))), early: calculateMetrics(current.slice(0, half)), late: calculateMetrics(current.slice(half)),
      rank: 1 + grid.filter((g) => g.logLoss < metrics.logLoss - 1e-12).length, grid: grid.length, best: grid[0], gap: metrics.logLoss - grid[0].logLoss };
  }).filter(Boolean);
}

const pct = (v, d = 1) => v == null ? '—' : (v * 100).toFixed(d) + '%';
const signed = (v, d = 1) => v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(d);
const sPct = (v) => v == null ? '—' : signed(v * 100) + '%';
const range = (r) => r ? sPct(r[0]) + ' ～ ' + sPct(r[1]) : '注數太少';
const name = (s) => s + '–' + String(s + 1).slice(2);

export function renderStability(list) {
  return ['## 跨賽季穩定性（正式公式，參數不變）', '',
    '| 賽季 | 場數 | 猜對率 | 可能範圍 | Brier | Log Loss | 前半季猜對 | 後半季猜對 | 參數名次 | 和當季最佳差多少 |', '|---|---:|---:|---|---:|---:|---:|---:|---:|---:|',
    ...list.map((s) => `| ${name(s.season)} | ${s.metrics.n} | ${pct(s.metrics.accuracy)} | ${pct(s.range?.[0])} ～ ${pct(s.range?.[1])} | ${s.metrics.brier.toFixed(4)} | ${s.metrics.logLoss.toFixed(4)} | ${pct(s.early.accuracy)} | ${pct(s.late.accuracy)} | 第 ${s.rank}／${s.grid} | ${s.gap.toFixed(4)} |`), '',
    '- 參數名次：把 48 組參數都套到同一季，正式參數的 Log Loss 排第幾。這是事後比較，只看穩不穩定，不能拿來當成預測成績。', ''];
}

export function renderMarket(title, note, r) {
  if (!r.n) return ['## 盤口與下注策略：' + title, '', '- 目前沒有可用的比賽。', ''];
  return ['## 盤口與下注策略：' + title, '', ...note.map((x) => '- ' + x), `- 共 ${r.n} 場；這組賠率的平均抽水 ${pct(r.margin)}。`, '',
    '### 模型和市場誰比較準', '', '| 賽季 | 場數 | 模型猜對 | 市場猜對 | 模型 Brier | 市場 Brier | 模型 Log Loss | 市場 Log Loss |', '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...[...r.seasons, { season: null, model: r.model, market: r.market }].map((s) => `| ${s.season == null ? '合計' : name(s.season)} | ${s.model.n} | ${pct(s.model.accuracy)} | ${pct(s.market.accuracy)} | ${s.model.brier.toFixed(4)} | ${s.market.brier.toFixed(4)} | ${s.model.logLoss.toFixed(4)} | ${s.market.logLoss.toFixed(4)} |`), '',
    ...(r.diff ? [`- 模型減市場的 Brier 差，95% 可能範圍：${signed(r.diff[0], 4)} ～ ${signed(r.diff[1], 4)}（正數代表市場比較準）。`, ''] : []),
    '### 不同 Edge 門檻', '', '| Edge 至少 | 注數 | 猜對 | 損益（單位） | Yield | Yield 可能範圍 | ROI | 最大回撤（單位） | 各季 Yield（注數） |', '|---:|---:|---:|---:|---:|---|---:|---:|---|',
    ...r.thresholds.map((t) => `| ${pct(t.t, 0)} | ${t.n} | ${t.n ? pct(t.wins / t.n) : '—'} | ${signed(t.profit)} | ${sPct(t.yield)} | ${range(t.range)} | ${sPct(t.roi)} | ${t.maxDrawdown.toFixed(1)} | ${t.seasons.map((s) => `${name(s.season)} ${sPct(s.yield)}（${s.n}）`).join('、') || '—'} |`), '',
    '- 上表每個門檻都用同一批比賽計算，看到最好的那格不代表以後也會最好；要看下面「先挑再驗證」的結果。', '',
    '### 對照組（不看模型）', '', '| 投法 | 注數 | 猜對 | Yield | ROI | 最大回撤（單位） |', '|---|---:|---:|---:|---:|---:|',
    ...r.controls.map(([label, c]) => `| ${label} | ${c.n} | ${pct(c.wins / c.n)} | ${sPct(c.yield)} | ${sPct(c.roi)} | ${c.maxDrawdown.toFixed(1)} |`), '',
    '### 先挑門檻、再用下一季驗證', '',
    ...(r.walk.length ? ['| 用哪幾季挑 | 挑到的門檻 | 挑選時 Yield（注數） | 驗證賽季 | 注數 | 驗證 Yield | 可能範圍 | ROI | 最大回撤（單位） |', '|---|---:|---:|---|---:|---:|---|---:|---:|',
      ...r.walk.map((w) => `| ${w.train.map(name).join('、')} | ${pct(w.threshold, 0)} | ${sPct(w.trainYield)}（${w.trainBets}） | ${name(w.test)} | ${w.result.n} | ${sPct(w.result.yield)} | ${range(w.range)} | ${sPct(w.result.roi)} | ${w.result.maxDrawdown.toFixed(1)} |`),
      ...(r.walk.some((w) => w.trainYield <= 0) ? ['', '- 挑選時的 Yield 是負數，代表當時所有門檻都賠錢，只是挑賠最少的；實際上最好的選擇是不下注。'] : [])]
      : ['- 有盤口的賽季不到兩季，還不能驗證。']), ''];
}

export const GLOSSARY = ['## 名詞', '',
  '- 市場勝率：賠率換算的機率，已扣掉莊家抽水。',
  '- Edge（Model Edge）：模型勝率減市場勝率。每場只看 Edge 為正的那一隊。',
  '- Yield：總損益 ÷ 總下注金額，也就是平均每投 1 元賺或賠多少。',
  `- ROI：總損益 ÷ 起始本金。這裡固定本金 ${BANKROLL} 單位、每注 1 單位，所以下注越多次，ROI 變動越大；低於 −100% 代表本金早就賠光。`,
  '- 最大回撤：累積損益從最高點往下掉最多幾單位，代表過程中最難熬的一段。',
  '- 可能範圍：重抽 2,000 次得到的 95% 範圍；同時包含正數和負數時，不能判斷會賺或會賠。', ''];
