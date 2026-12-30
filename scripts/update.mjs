// 向 BALLDONTLIE 拿本季所有比賽，整理後存成 data/games.json
// 執行方式：BALLDONTLIE_API_KEY=你的金鑰 node scripts/update.mjs
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';

const KEY = process.env.BALLDONTLIE_API_KEY;
const BASE = process.env.API_BASE || 'https://api.balldontlie.io/v1';
let wait = Number(process.env.WAIT_MS ?? 13000); // 免費版一分鐘只能問 5 次，所以每次間隔 13 秒；確定是付費版後會改成約 1 秒
const OUT = new URL('../data/games.json', import.meta.url);

if (!KEY) { console.error('找不到金鑰，請先設定 BALLDONTLIE_API_KEY'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let first = true;

async function ask(path, params) {
  for (let n = 1; n <= 5; n++) {
    if (!first) await sleep(wait);
    first = false;
    let res;
    try {
      res = await fetch(`${BASE}/${path}?${params}`, { headers: { Authorization: KEY }, signal: AbortSignal.timeout(30000) });
    } catch (e) { console.log(`連線失敗，第 ${n} 次重試`); continue; }
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('金鑰無效，或這個方案不能使用這項資料'), { denied: true });
    if (res.status !== 429 && res.status < 500) throw new Error(`API 回覆錯誤 ${res.status}`);
    console.log(`API 忙碌（${res.status}），稍後重試`);
    await sleep(Math.max(wait, 5000) * n);
  }
  throw new Error('試了 5 次都失敗');
}

// 一頁最多 100 場，用 cursor（書籤）一頁一頁往下拿
async function fetchAll(path, query) {
  const all = [];
  let cursor = null;
  do {
    const p = new URLSearchParams({ ...query, per_page: 100 });
    if (cursor) p.set('cursor', cursor);
    const { data, meta } = await ask(path, p);
    all.push(...data);
    const next = meta?.next_cursor ?? null;
    if (next === cursor) break;
    cursor = next;
  } while (cursor);
  return all;
}

// 傷兵名單（付費方案才有）。拿不到時不影響比分更新
async function fetchInjuries() {
  try {
    const raw = await fetchAll('player_injuries', {});
    if (process.env.WAIT_MS === undefined) wait = 1100; // 拿得到傷兵＝付費版，一分鐘可以問 60 次
    return raw;
  } catch (e) {
    console.log(`沒有拿到傷兵名單：${e.message}`);
    return e.denied ? null : undefined; // null：方案不含傷兵；undefined：暫時失敗，沿用舊名單
  }
}

// 把「Jan 2」這種美國日期換成台灣日期（加 1 天）。7～12 月算球季開始那年，其餘算隔年
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function backDay(text, season) {
  const iso = String(text || '').match(/(\d{4})-(\d\d)-(\d\d)/);
  if (iso) return Date.UTC(+iso[1], iso[2] - 1, +iso[3] + 1);
  const m = String(text || '').match(/([A-Za-z]{3})[a-z]*\.? (\d{1,2})/), i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return i < 0 ? null : Date.UTC(i >= 6 ? season : season + 1, i, +m[2] + 1);
}

// 說明文字裡的受傷部位；真實資料是官方傷兵報告，會附上是哪一場比賽，例如 (2026-12-30, HOU@GSW)
const BODY = /achilles|adductor|ankle|back|calf|concussion|elbow|eye|face|finger|foot|groin|hamstring|hand|heel|hip|illness|knee|leg|neck|nose|oblique|personal|quad|rest\b|rib|shin|shoulder|suspension|thigh|thumb|tibia|toe|wrist|abdom\w*/i;
function tidyInjuries(raw, season, teamOf) {
  const list = [], words = {};
  for (const x of raw) {
    const p = x.player || {}, team = teamOf.get(p.team_id), says = String(x.status || ''), text = String(x.description || '').replace(/^\s*injury\/illness\s*-?\s*/i, '');
    words[says] = (words[says] || 0) + 1;
    if (!team || !p.id) continue;
    let back = backDay(x.return_date, season), status = /season/i.test(says) ? 'season' : /^(out|susp)/i.test(says) ? 'out' : 'gtd';
    const game = backDay(text.match(/\d{4}-\d\d-\d\d/)?.[0], season); // 這個狀態說的是哪一場（台灣日期）
    if (back && back < now - 45 * 864e5) status = 'season'; // 例如 12 月時寫 10/1，表示要等下一季
    list.push({ id: p.id, team, name: `${p.first_name} ${p.last_name}`.trim(), status, back: back && status !== 'season' ? new Date(back).toISOString().slice(0, 10) : '',
      game: game ? new Date(game).toISOString().slice(0, 10) : '', part: /^susp/i.test(says) ? 'suspension' : (text.match(BODY)?.[0] || '').toLowerCase() }); // 只留受傷部位，不轉載整段說明
  }
  console.log(`傷兵：${list.length} 人，狀態：${JSON.stringify(words)}`);
  return list;
}

const now = new Date();
const season = now.getUTCMonth() >= 9 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const games = new Map();
const stages = new Set();
const teamOf = new Map(); // 球隊編號 → 縮寫
const rawInjuries = await fetchInjuries(); // 先問傷兵，才知道是不是付費版

for (const type of ['regular', 'ist', 'playin', 'playoffs']) {
  const found = await fetchAll('games', { 'seasons[]': season, season_type: type });
  console.log(`${type}：${found.length} 場`);
  for (const g of found) {
    for (const t of [g.visitor_team, g.home_team]) teamOf.set(t.id, t.abbreviation);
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

// 名單是空的或暫時失敗就沿用上一次的；方案不含傷兵就不放
const hurt = rawInjuries ? tidyInjuries(rawInjuries, season, teamOf) : [];
const injuries = hurt.length ? { updated: now.toISOString(), sample: [...rawInjuries.filter((x) => x.return_date).slice(0, 3), ...rawInjuries.filter((x) => !/\d{4}-\d\d-\d\d/.test(x.description)).slice(0, 3), ...rawInjuries.slice(0, 3)].map((x) => [x.status, x.return_date, String(x.description || '').slice(0, 120)]), list: hurt } : rawInjuries === null ? undefined : old?.injuries;

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
const tmp = new URL('../data/games.tmp', import.meta.url);
await writeFile(tmp, JSON.stringify({ updated: now.toISOString(), season, injuries, games: list }).replaceAll('{"id"', '\n{"id"') + '\n');
await rename(tmp, OUT);
console.log(`完成：${season} 球季共 ${list.length} 場，已打完 ${list.filter((g) => g.final).length} 場`);
