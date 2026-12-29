// 向 BALLDONTLIE 拿本季所有比賽，整理後存成 data/games.json
// 執行方式：BALLDONTLIE_API_KEY=你的金鑰 node scripts/update.mjs
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';

const KEY = process.env.BALLDONTLIE_API_KEY;
const BASE = process.env.API_BASE || 'https://api.balldontlie.io/v1';
const WAIT = Number(process.env.WAIT_MS ?? 13000); // 免費版一分鐘只能問 5 次，所以每次間隔 13 秒
const OUT = new URL('../data/games.json', import.meta.url);

if (!KEY) { console.error('找不到金鑰，請先設定 BALLDONTLIE_API_KEY'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let first = true;

async function ask(params) {
  for (let n = 1; n <= 5; n++) {
    if (!first) await sleep(WAIT);
    first = false;
    let res;
    try {
      res = await fetch(`${BASE}/games?${params}`, { headers: { Authorization: KEY }, signal: AbortSignal.timeout(30000) });
    } catch (e) { console.log(`連線失敗，第 ${n} 次重試`); continue; }
    if (res.ok) return res.json();
    if (res.status === 401) throw new Error('金鑰無效，或這個方案不能使用這項資料');
    if (res.status !== 429 && res.status < 500) throw new Error(`API 回覆錯誤 ${res.status}`);
    console.log(`API 忙碌（${res.status}），稍後重試`);
    await sleep(WAIT * n);
  }
  throw new Error('試了 5 次都失敗');
}

// 一頁最多 100 場，用 cursor（書籤）一頁一頁往下拿
async function fetchType(season, type) {
  const all = [];
  let cursor = null;
  do {
    const p = new URLSearchParams({ 'seasons[]': season, season_type: type, per_page: 100 });
    if (cursor) p.set('cursor', cursor);
    const { data, meta } = await ask(p);
    all.push(...data);
    const next = meta?.next_cursor ?? null;
    if (next === cursor) break;
    cursor = next;
  } while (cursor);
  console.log(`${type}：${all.length} 場`);
  return all;
}

const now = new Date();
const season = now.getUTCMonth() >= 9 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const games = new Map();
const stages = new Set();

for (const type of ['regular', 'ist', 'playin', 'playoffs']) {
  for (const g of await fetchType(season, type)) {
    if (games.has(g.id)) continue;
    if (g.ist_stage) stages.add(g.ist_stage);
    // 季中錦標賽冠軍戰、附加賽、季後賽都不算進例行賽戰績
    const cupFinal = /^(championship|finals?)$/i.test(g.ist_stage || '');
    const counts = (type === 'regular' || type === 'ist') && !g.postseason && !cupFinal;
    const q = (side) => [1, 2, 3, 4].map((n) => g[`${side}_q${n}`]).concat([1, 2, 3].map((n) => g[`${side}_ot${n}`]).filter((x) => x != null));
    const final = g.status_state ? g.status_state === 'final' : g.status === 'Final';
    games.set(g.id, {
      id: g.id, time: g.datetime || `${g.date}T17:00:00.000Z`, final: final && !g.postponed, postponed: !!g.postponed, counts,
      away: g.visitor_team.abbreviation, home: g.home_team.abbreviation,
      ...(final && !g.postponed ? { as: g.visitor_team_score, hs: g.home_team_score, aq: q('visitor'), hq: q('home') } : {}),
    });
  }
}

const list = [...games.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
if (stages.size) console.log('季中錦標賽階段名稱：', [...stages].join('、'));

// 保護：拿到的比賽明顯變少時不覆蓋舊檔，網站會維持上一次的正確資料
let old = null;
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
if (!list.length) throw new Error('沒有拿到任何比賽，保留舊資料');
if (old?.season === season && list.length < old.games.length * 0.9) throw new Error(`比賽從 ${old.games.length} 場變成 ${list.length} 場，不正常，保留舊資料`);

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
const tmp = new URL('../data/games.tmp', import.meta.url);
await writeFile(tmp, JSON.stringify({ updated: now.toISOString(), season, games: list }).replaceAll('{"id"', '\n{"id"') + '\n');
await rename(tmp, OUT);
console.log(`完成：${season} 球季共 ${list.length} 場，已打完 ${list.filter((g) => g.final).length} 場`);
