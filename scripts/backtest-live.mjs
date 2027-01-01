// 檢驗即時勝率：只用本季每節結束時的比分，前面的比賽估係數、後面的比賽驗證。
// 手動執行：node scripts/backtest-live.mjs。限制：歷史資料沒有每分鐘比分，所以只驗得到第一、二、三節結束的時間點；
// 賽前勝率用本站公式，不是實際畫面優先使用的國際賠率（本季存下的賠率還太少）。
import { readFile, readdir } from 'node:fs/promises';
import { buildPredictions, winNow, LIVE } from '../stats.js';

const read = async (path) => JSON.parse(await readFile(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const old = await Promise.all((await readdir(new URL('../data/archive/', import.meta.url))).map((f) => read(`archive/${f}`)));
const games = [...old.flat(), ...(await read('games.json')).games].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
const { home } = buildPredictions(games);
const used = games.filter((g) => g.final && home.has(g.id) && [...g.aq, ...g.hq].every((x) => x != null));
const rows = used.flatMap((g, k) => [1, 2, 3].map((n) => {
  const lead = g.hq.slice(0, n).reduce((s, x, i) => s + x - g.aq[i], 0);
  return { k, n, pre: home.get(g.id), lead, left: LIVE.game - n * LIVE.quarter, won: g.hs > g.as };
}));
const loss = (list, s) => list.reduce((t, r) => { const p = winNow(r.pre, r.lead, r.left, s); return t - Math.log(Math.max(1e-6, r.won ? p : 1 - p)); }, 0) / list.length;
const fit = (list) => { let best = [Infinity]; for (let s = 10; s <= 28; s += 0.5) { const l = loss(list, s); if (l < best[0]) best = [l, s]; } return best[1]; };
const tested = [];
for (let c = 1; c < 5; c++) { // 分五段：用前 c 段估，拿下一段驗證
  const s = fit(rows.filter((r) => r.k < used.length * c / 5));
  for (const r of rows.filter((r) => r.k >= used.length * c / 5 && r.k < used.length * (c + 1) / 5)) tested.push({ ...r, p: winNow(r.pre, r.lead, r.left, s) });
}
console.log(`${used.length} 場，全部資料估出的 spread = ${fit(rows)}（網站用 ${LIVE.spread}）`);
const table = (name, list) => {
  const side = list.map((r) => r.p >= 0.5 ? [r.p, r.won] : [1 - r.p, !r.won]);
  console.log(`\n${name}：看好的隊最後贏 ${(side.filter((x) => x[1]).length / side.length * 100).toFixed(1)}%，Brier ${(list.reduce((s, r) => s + (r.p - r.won) ** 2, 0) / list.length).toFixed(4)}`);
  for (let lo = 50; lo < 100; lo += 10) {
    const b = side.filter(([p]) => p * 100 >= lo && (p * 100 < lo + 10 || lo === 90));
    if (b.length) console.log(`  預測 ${lo}–${lo + 10}%：平均 ${(b.reduce((s, x) => s + x[0], 0) / b.length * 100).toFixed(1)}%，實際贏 ${(b.filter((x) => x[1]).length / b.length * 100).toFixed(1)}%（${b.length} 次）`);
  }
};
table('驗證合計', tested);
for (const n of [1, 2, 3]) table(`第 ${n} 節結束`, tested.filter((r) => r.n === n));
