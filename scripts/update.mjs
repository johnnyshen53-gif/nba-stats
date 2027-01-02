// 向 BALLDONTLIE 拿本季所有比賽，整理後存成 data/games.json
// 執行方式：BALLDONTLIE_API_KEY=你的金鑰 node scripts/update.mjs
import { readFile, writeFile, mkdir, rename, readdir, rm } from 'node:fs/promises';
import { updateOdds, keepPregame } from './odds.mjs';
import { buildLogs, saveLogs } from './player-log.mjs';
import { updateBio } from './bio.mjs';
import { updateDpm, lastSite } from './dpm.mjs';
import { buildPredictions, pregameOdds } from '../stats.js';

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
    const p = new URLSearchParams([...Object.entries(query).flatMap(([k, v]) => [v].flat().map((x) => [k, x])), ['per_page', 100]]);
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
    if (back && back >= Date.UTC(season + 1, 5, 25)) status = 'season'; // 復出日在總冠軍賽之後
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
    // 進行中：status_state 是 in_progress（舊格式沒有這欄時，用 period > 0 判斷）。
    // 即時比分另外放在 live，不寫進 as/hs，球員數據與戰績只認 final，不會被即時比分污染。
    const live = !final && !g.postponed && (g.status_state ? g.status_state === 'in_progress' : Number(g.period) > 0);
    // 時鐘有時前面帶節次（例如「Q4 8:37」），只取時間；實際收到什麼印在執行紀錄裡，方便查
    const clock = live ? String(g.time || '').match(/(?:^|\s)(\d{1,2}:\d{2}(?:\.\d)?)\s*$/)?.[1] || '' : '';
    if (live) console.log(`進行中 ${g.id}：status=${JSON.stringify(g.status)} period=${g.period} time=${JSON.stringify(g.time)}`);
    games.set(g.id, {
      id: g.id, time: g.datetime || `${g.date}T17:00:00.000Z`, final: final && !g.postponed, postponed: !!g.postponed, counts,
      away: g.visitor_team.abbreviation, home: g.home_team.abbreviation,
      ...(final && !g.postponed ? { as: g.visitor_team_score, hs: g.home_team_score, aq: q('visitor'), hq: q('home') } : {}),
      ...(live ? { live: { as: g.visitor_team_score ?? 0, hs: g.home_team_score ?? 0, period: Number(g.period) || 1, clock, ...(/half/i.test(g.status || '') ? { half: true } : {}), aq: q('visitor'), hq: q('home') } } : {}),
    });
  }
}

const list = [...games.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
if (stages.size) console.log('季中錦標賽階段名稱：', [...stages].join('、'));

// 首頁瘦身：主檔 data/games.json 只放近 14 天已結束的比賽、未打的比賽和球員本季總計；
// 更舊的已結束比賽按月拆到 data/archive/games-YYYY-MM.json，球員近 10 場明細拆到
// data/players-recent.json，前端首頁先畫主檔、再背景載入拆出去的部分合併。
// 這裡先把舊的主檔＋封存＋近況合併回完整資料，後面的累計、重驗邏輯才不用改。
const ARCHIVE = new URL('../data/archive/', import.meta.url);
const RECENT = new URL('../data/players-recent.json', import.meta.url);
let old = null, oldMain = null;
try { oldMain = JSON.parse(await readFile(OUT, 'utf8')); old = structuredClone(oldMain); } catch {}
if (old) {
  for (const month of old.archive || []) {
    try { old.games.push(...JSON.parse(await readFile(new URL(`games-${month}.json`, ARCHIVE), 'utf8'))); }
    catch { console.log(`封存檔 games-${month}.json 讀不出來，舊比賽的累計標記可能遺失`); }
  }
  old.games.sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
  if (old.recent && old.players?.list) {
    try {
      const r = new Map(JSON.parse(await readFile(RECENT, 'utf8')).list);
      for (const p of old.players.list) if (r.has(p.id)) p.r = r.get(p.id);
    } catch { console.log('球員近況檔讀不出來，近況會從這次之後重新累積'); }
  }
}

// 保護：拿到的比賽明顯變少時不覆蓋舊檔，網站會維持上一次的正確資料
if (!list.length) throw new Error('沒有拿到任何比賽，保留舊資料');
if (old?.season === season && list.length < old.games.length * 0.9) throw new Error(`比賽從 ${old.games.length} 場變成 ${list.length} 場，不正常，保留舊資料`);

// 名單是空的或暫時失敗就沿用上一次的；方案不含傷兵就不放
const hurt = rawInjuries ? tidyInjuries(rawInjuries, season, teamOf) : [];
const injuries = rawInjuries === undefined ? old?.injuries : rawInjuries === null ? undefined : { updated: now.toISOString(), list: hurt };

// ---- 每場球員數據（付費方案才有）：只抓還沒算過的比賽，累加成球員本季總計和球隊每場的四大要素材料 ----
const VERSION = 2; // 算法改變時加 1，會整季重抓
const TOTALS = { fgm: 'fgm', fga: 'fga', m3: 'fg3m', a3: 'fg3a', ftm: 'ftm', fta: 'fta', orb: 'oreb', reb: 'reb', ast: 'ast', stl: 'stl', blk: 'blk', tov: 'turnover', pts: 'pts' };
const minutes = (t) => { const [m, s] = String(t ?? '').split(':').map(Number); return (m || 0) + (s || 0) / 60; };
const dayTW = (time) => new Date(Date.parse(time) + 8 * 36e5).toISOString().slice(0, 10);

function addGame(g, rows, players) {
  const box = {};
  for (const x of rows) {
    const team = x.team?.abbreviation, mp = minutes(x.min);
    if (!x.player?.id || (team !== g.away && team !== g.home)) continue;
    const b = (box[team] ??= [0, 0, 0, 0, 0, 0, 0]); // 投進、出手、三分進、罰球出手、進攻籃板、防守籃板、失誤
    ['fgm', 'fga', 'fg3m', 'fta', 'oreb', 'dreb', 'turnover'].forEach((k, i) => { b[i] += x[k] || 0; });
    if (!mp) continue; // 沒上場
    const old = players.get(x.player.id);
    const p = old || { id: x.player.id, name: `${x.player.first_name} ${x.player.last_name}`.trim(), team, pos: x.player.position || '', gp: 0, tg: 0, last: '', min: 0, pm: 0, ...Object.fromEntries(Object.keys(TOTALS).map((k) => [k, 0])) };
    const day = dayTW(g.time);
    if (day >= p.last) { if (p.team !== team) Object.assign(p, { team, tg: 0 }); p.last = day; } // tg：在目前球隊的出賽場數
    if (p.team === team) p.tg++;
    p.gp++; p.min = Math.round((p.min + mp) * 100) / 100;
    for (const [k, from] of Object.entries(TOTALS)) p[k] += x[from] || 0;
    if (p.pm != null) p.pm += Number(x.plus_minus) || 0; // 本季累計正負值；沒有這欄的舊資料由 fillPlusMinus 回補
    // 最近 10 場的明細，算近況用：[比賽編號, 分鐘, 依 TOTALS 順序的 13 項, 正負值]
    p.r = [...(p.r || []), [g.id, Math.round(mp * 10) / 10, ...Object.values(TOTALS).map((from) => x[from] || 0), Number(x.plus_minus) || 0]].sort((a, b) => games.get(a[0]).time.localeCompare(games.get(b[0]).time)).slice(-10);
    players.set(p.id, p);
  }
  g.ab = box[g.away]; g.hb = box[g.home];
}

// ---- 單場球員數據：賽程頁用。每個台灣日期存一個小檔 data/box/日期.json，點到那天才下載，首頁不會變慢 ----
const BOX = new URL('../data/box/', import.meta.url);
// 每位球員一列：[名字, 上場秒數, 依序以下各項]，順序要和 app.js 的 boxTable 一致
const LINE = ['pts', 'reb', 'ast', 'stl', 'blk', 'turnover', 'fgm', 'fga', 'fg3m', 'fg3a', 'ftm', 'fta', 'plus_minus'];
const boxes = new Map(), boxed = new Set(), dirty = new Set(); // 日期 → 那天的內容；已經有數據的比賽；這次要重寫的日期

async function readBoxes() {
  let files = [];
  try { files = await readdir(BOX); } catch {} // 第一次執行還沒有資料夾
  for (const f of files.filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x))) {
    try {
      const day = JSON.parse(await readFile(new URL(f, BOX), 'utf8'));
      boxes.set(f.slice(0, 10), day);
      for (const id of Object.keys(day)) boxed.add(+id);
    } catch { console.log(`${f} 讀不出來，會重新抓`); }
  }
}

function boxOf(g, rows) {
  const side = (id) => rows.filter((x) => x.team?.abbreviation === id && x.player?.id && minutes(x.min))
    .map((x) => [`${x.player.first_name} ${x.player.last_name}`.trim(), Math.round(minutes(x.min) * 60), ...LINE.map((k) => Number(x[k]) || 0)])
    .sort((a, b) => b[1] - a[1] || b[2] - a[2]); // 上場時間多的在前，一樣就看得分
  return { [g.away]: side(g.away), [g.home]: side(g.home) };
}

function addBox(g, rows) {
  const day = dayTW(g.time);
  if (!boxes.has(day)) boxes.set(day, {});
  boxes.get(day)[g.id] = boxOf(g, rows);
  boxed.add(g.id); dirty.add(day);
}

async function saveBoxes() {
  if (!dirty.size) return;
  await mkdir(BOX, { recursive: true });
  for (const day of dirty) {
    const tmp = new URL(`${day}.tmp`, BOX);
    await writeFile(tmp, JSON.stringify(boxes.get(day)).replaceAll('],[', '],\n[') + '\n');
    await rename(tmp, new URL(`${day}.json`, BOX));
  }
  dirty.clear();
  console.log(`單場球員數據：存檔完成，共 ${boxed.size} 場`);
}

// 採用了「球員得分加總與比分不符」的數據時，記下當時每位球員的貢獻（sp.rows），
// 之後 14 天內每 12 小時重抓核對一次；加總吻合就先扣掉舊貢獻再加新的，不會重複累加。
// 14 天後仍不符就接受現況、清除標記，避免無限重抓消耗 API。
const RECHECK_MS = 12 * 36e5, PROVISIONAL_MS = 14 * 864e5;
function markProvisional(g, rows) {
  g.sp = {
    until: now.getTime() + PROVISIONAL_MS, next: now.getTime() + RECHECK_MS,
    rows: rows.filter((x) => x.player?.id && minutes(x.min) && (x.team?.abbreviation === g.away || x.team?.abbreviation === g.home))
      .map((x) => [x.player.id, x.team.abbreviation, Math.round(minutes(x.min) * 100) / 100, ...Object.values(TOTALS).map((from) => x[from] || 0), Number(x.plus_minus) || 0]),
  };
}
function unaddGame(g, players) { // 扣掉 markProvisional 記下的舊貢獻（addGame 的逆操作）
  for (const [id, team, mp, ...vals] of g.sp.rows) {
    const p = players.get(id);
    if (!p) continue;
    p.gp = Math.max(0, p.gp - 1);
    if (p.team === team) p.tg = Math.max(0, p.tg - 1);
    p.min = Math.round((p.min - mp) * 100) / 100;
    Object.keys(TOTALS).forEach((k, i) => { p[k] -= vals[i]; });
    const pm = vals[Object.keys(TOTALS).length]; // 正負值接在 TOTALS 各項後面
    if (pm == null) delete p.pm; else if (p.pm != null) p.pm -= pm; // 舊格式沒記正負值：清掉，下次更新用單場檔重算
    if (p.r) p.r = p.r.filter((r) => r[0] !== g.id);
  }
}

// 還沒有累計正負值的球員，用已存的單場檔（data/box/）加總補上，不必重抓整季。
// 單場檔只有名字，所以要出賽場數和總得分都對得上才採用（擋掉同名或缺檔），對不上就先留空，下次更新再試
function fillPlusMinus(players) {
  const need = [...players.values()].filter((p) => p.pm == null);
  if (!need.length) return;
  const total = new Map(); // 名字 → [出賽, 得分, 正負值]
  for (const day of boxes.values()) for (const [id, box] of Object.entries(day)) {
    if (!games.get(+id)?.ab) continue; // 只算已累加進本季數據的比賽
    for (const line of Object.values(box).flat()) {
      const t = total.get(line[0]) || [0, 0, 0];
      total.set(line[0], [t[0] + 1, t[1] + line[2], t[2] + line.at(-1)]);
    }
  }
  let done = 0;
  for (const p of need) {
    const t = total.get(p.name);
    if (t && t[0] === p.gp && t[1] === p.pts) { p.pm = t[2]; done++; }
  }
  console.log(`累計正負值：回補 ${done} 人，${need.length - done} 人對不上，下次再試`);
}

async function fetchStats() {
  const keep = old?.season === season && old.players?.v === VERSION;
  const players = new Map(keep ? old.players.list.map((p) => [p.id, p]) : []);
  if (keep) for (const o of old.games) { const g = games.get(o.id); if (o.ab && g?.final) Object.assign(g, { ab: o.ab, hb: o.hb, ...(o.sp ? { sp: o.sp } : {}) }); }
  await readBoxes();
  fillPlusMinus(players); // 要在加入新比賽之前補，才不會重複加
  const fresh = (g) => g.counts && !g.ab; // 還沒累加進球員本季數據。已經累加過、只缺單場數據的舊比賽不能再加一次
  const recheck = (g) => g.sp && now.getTime() >= g.sp.next; // 待重驗且到了重驗時間
  const finals = list.filter((g) => g.final);
  const todo = [...finals.filter(fresh), ...finals.filter(recheck), ...finals.filter((g) => !fresh(g) && !recheck(g) && !boxed.has(g.id)).reverse()]; // 新比賽先抓，再重驗待修正的，最後從最近的往回補
  let added = 0;
  let wait2 = 0;
  try {
    for (let i = 0; i < todo.length; i += 10) {
      const part = todo.slice(i, i + 10), rows = await fetchAll('stats', { 'game_ids[]': part.map((g) => g.id) });
      for (const g of part) {
        const mine = rows.filter((x) => x.game?.id === g.id), pts = (id) => mine.filter((x) => x.team?.abbreviation === id).reduce((n, x) => n + (x.pts || 0), 0);
        const ok = pts(g.away) === g.as && pts(g.home) === g.hs; // 球員得分加總要等於比分，不然就是資料還沒到齊
        if (g.sp) { // 重驗先前採用了不符數據的比賽
          if (mine.length && ok) {
            console.log(`第 ${g.id} 場球員數據已修正，更新累計`);
            if (g.counts) unaddGame(g, players); delete g.sp;
            addBox(g, mine);
            if (g.counts) addGame(g, mine, players);
          } else if (now.getTime() >= g.sp.until) {
            console.log(`第 ${g.id} 場重驗 14 天仍不符，接受現況`);
            delete g.sp;
          } else g.sp.next = now.getTime() + RECHECK_MS; // 還沒修正，12 小時後再驗
          continue;
        }
        if (!mine.length || (!ok && now - Date.parse(g.time) < 3 * 864e5)) { wait2++; continue; }
        if (!ok) { console.log(`第 ${g.id} 場球員得分和比分不符，仍採用，14 天內會重驗`); markProvisional(g, mine); }
        addBox(g, mine);
        if (fresh(g)) { addGame(g, mine, players); added++; }
      }
    }
  } catch (e) {
    console.log(`球員數據沒有抓完，下次再補：${e.message}`);
    await saveBoxes(); // 已經抓到的單場數據先存，下次接著補
    if (!keep && old?.season === season && old.players) { // 整季重抓卻中斷：先沿用完整的舊資料，下次再從頭抓
      for (const g of list) { delete g.ab; delete g.hb; delete g.sp; }
      for (const o of old.games) { const g = games.get(o.id); if (o.ab && g) Object.assign(g, { ab: o.ab, hb: o.hb }); }
      return old.players;
    }
  }
  await saveBoxes();
  console.log(`球員：${players.size} 人，這次新增 ${added} 場，待補 ${wait2} 場`);
  return players.size ? { v: VERSION, list: [...players.values()] } : undefined;
}
const players = rawInjuries ? await fetchStats() : old?.players; // 停訂或暫時失敗時沿用舊的
if (!rawInjuries && old?.season === season) for (const o of old.games) { const g = games.get(o.id); if (o.ab && g) Object.assign(g, { ab: o.ab, hb: o.hb }); }

// ---- 進行中的球員數據：放在比賽的 lb，只給賽程頁顯示，和 live 一樣只進部署網站、不進 repo ----
// 不經過 addGame／addBox，所以不會算進本季累計、近 10 場、正負值、四大要素。
// 剛打完、正式數據還沒核對好的比賽也先放最後收到的數據，免得終場那一刻反而變空白。
async function fetchLiveBoxes() {
  const need = list.filter((g) => g.live || (g.final && !boxed.has(g.id) && now - Date.parse(g.time) < 2 * 864e5));
  if (!need.length) return;
  try {
    const rows = await fetchAll('stats', { 'game_ids[]': need.map((g) => g.id) });
    for (const g of need) {
      const box = boxOf(g, rows.filter((x) => x.game?.id === g.id));
      if (box[g.away].length || box[g.home].length) g.lb = box;
    }
    console.log(`進行中的球員數據：${need.filter((g) => g.lb).length} / ${need.length} 場`);
  } catch (e) { console.log(`沒有拿到進行中的球員數據，下次再試：${e.message}`); } // 只影響顯示，不能擋住比分更新
}
if (rawInjuries) await fetchLiveBoxes();

if (old?.season === season) keepPregame(list, old, now.getTime()); // 開賽前最後一次賠率存進比賽，供回測使用
const odds = await updateOdds(old?.odds, list, { key: process.env.ODDS_API_KEY, base: process.env.ODDS_API_BASE });
// 傷兵的 DPM 只進部署網站：Databallr 不允許公開存下來的副本，所以不能放進下面的 payload
const dpm = await updateDpm(injuries?.list, { key: process.env.DATABALLR_API_KEY, season, now: now.getTime(), base: process.env.DATABALLR_API_BASE, site: process.env.SITE_BASE });

// ---- 兩種賽前勝率（g.w）：原本的、算進傷兵後的。開打前每次重算、只放部署網站；開打後固定不動並存進 repo，之後才能比較哪個準 ----
// 只存勝率，不存球員的 DPM。賽後不能重算，因為那時的傷兵名單已經不是賽前的樣子
async function addWinOdds() {
  const t = now.getTime(), started = list.filter((g) => !g.postponed && Date.parse(g.time) <= t), saved = new Map(old?.season === season ? old.games.map((g) => [g.id, g.w]) : []);
  for (const g of started) if (saved.get(g.id)) g.w = saved.get(g.id);
  const miss = started.filter((g) => !g.w && t - Date.parse(g.time) < 864e5); // 剛開打：最後一次的賽前勝率只在目前的網站上
  if (miss.length) {
    const last = new Map(((await lastSite(process.env.SITE_BASE, t))?.games || []).map((g) => [g.id, g.w]));
    for (const g of miss) { const w = last.get(g.id); if (w && Date.parse(w.at) < Date.parse(g.time)) g.w = w; }
  }
  if (!injuries?.list?.length || !players) return; // 沒有傷兵名單就不算，免得把「沒資料」當成「沒人受傷」
  const soon = pregameOdds(list, { home: buildPredictions(list).home, feed: injuries.list, players: players.list, dpm: dpm?.list, now: t });
  for (const g of list) if (soon.has(g.id)) g.w = soon.get(g.id);
  console.log(`算進傷兵後的勝率：${soon.size} 場未開打，已存 ${list.filter((g) => g.w).length - soon.size} 場賽前紀錄`);
}
try { await addWinOdds(); } catch (e) { console.log(`算進傷兵後的勝率這次沒算出來：${e.message}`); } // 不能擋住比分更新

// 即時比分只進部署網站、不進 repo：每 5 分鐘更新時 live 一直變，寫進 data 會讓 git history 膨脹。
// repo 版 data/games.json 不含 live 和 lb（進行中的球員數據），且內容（不含 updated 時間）沒變時完全不重寫，commit 回到一天幾次；
// 網站版寫 _site/data/games-live.json（workflow 的 cp -R data/. _site/data/ 不會刪它，前端優先讀它，
// 封存與近況檔在 data/ 下，也會被 cp 一起部署）。
// 主檔瘦身：14 天前以前已結束的比賽進封存檔（按台灣月份），球員近 10 場明細進近況檔；
// 主檔只留 archive 月份清單與 recent 標記，前端背景載入後合併，排名與預測照樣用完整資料算。
const cutoff = now.getTime() - 14 * 864e5;
const isArchived = (g) => g.final && Date.parse(g.time) < cutoff;
const archived = list.filter(isArchived).map(({ live, lb, ...g }) => g);
const months = [...new Set(archived.map((g) => dayTW(g.time).slice(0, 7)))];
const slimPlayers = players ? { v: players.v, list: players.list.map(({ r, ...p }) => p) } : players;
const recentList = players ? players.list.filter((p) => p.r?.length).map((p) => [p.id, p.r]) : [];
// 傷兵名單沒變就沿用舊的（含舊 updated），避免時間戳造成無意義的 diff
const sameInjuries = injuries && old?.injuries && JSON.stringify(injuries.list) === JSON.stringify(old.injuries.list);
const repoInjuries = sameInjuries ? old.injuries : injuries;
const payload = { season, injuries: repoInjuries, odds, players: slimPlayers, archive: months, recent: recentList.length > 0, games: list.filter((g) => !isArchived(g)).map(({ live, lb, w, ...g }) => w && Date.parse(g.time) <= now.getTime() ? { ...g, w } : g) };
const unchanged = oldMain && JSON.stringify(payload) === JSON.stringify({ season: oldMain.season, injuries: oldMain.injuries, odds: oldMain.odds, players: oldMain.players, archive: oldMain.archive, recent: oldMain.recent, games: oldMain.games });
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
if (unchanged) console.log('repo 資料沒變，不重寫 data/games.json');
else {
  const tmp = new URL('../data/games.tmp', import.meta.url);
  await writeFile(tmp, JSON.stringify({ updated: now.toISOString(), ...payload }).replaceAll('{"id"', '\n{"id"') + '\n');
  await rename(tmp, OUT);
}
// 封存與近況檔內容沒變就不重寫（沒有時間戳，字串相同就是沒變），避免無意義的 commit
const writeIfChanged = async (url, text) => {
  try { if (await readFile(url, 'utf8') === text) return false; } catch {}
  const tmp = new URL(url.pathname.split('/').pop() + '.tmp', url);
  await writeFile(tmp, text);
  await rename(tmp, url);
  return true;
};
await mkdir(ARCHIVE, { recursive: true });
for (const month of months) {
  const text = JSON.stringify(archived.filter((g) => dayTW(g.time).startsWith(month))).replaceAll('{"id"', '\n{"id"') + '\n';
  if (await writeIfChanged(new URL(`games-${month}.json`, ARCHIVE), text)) console.log(`封存檔 games-${month}.json 已更新`);
}
for (const f of await readdir(ARCHIVE).catch(() => [])) { // 換季或月份消失時清掉舊封存，免得部署到過期資料
  const m = f.match(/^games-(\d{4}-\d\d)\.json$/);
  if (m && !months.includes(m[1])) await rm(new URL(f, ARCHIVE));
}
if (recentList.length) await writeIfChanged(RECENT, JSON.stringify({ v: players.v, list: recentList }).replaceAll('],[', '],\n[') + '\n');
else await rm(RECENT, { force: true });
await mkdir(new URL('../_site/data/', import.meta.url), { recursive: true });
await writeFile(new URL('../_site/data/games-live.json', import.meta.url),
  JSON.stringify({ updated: now.toISOString(), season, injuries, dpm, odds, players: slimPlayers, archive: months, recent: recentList.length > 0, games: list.filter((g) => !isArchived(g)) }).replaceAll('{"id"', '\n{"id"') + '\n');
// 球員個人頁的基本資料。放在比分都存好之後，失敗也不影響比分
if (rawInjuries && players) await updateBio(players.list.map((p) => p.id), { ask, file: new URL('../data/bio.json', import.meta.url), day: dayTW(now.toISOString()) });
// 球員個人頁的整季每場紀錄，只進部署網站
if (players) {
  if (!boxes.size) await readBoxes(); // 傷兵暫時拿不到時，前面沒有讀過單場檔
  await saveLogs(buildLogs(list, boxes.values(), players.list), new URL('../_site/data/log/', import.meta.url));
}
console.log(`完成：${season} 球季共 ${list.length} 場，已打完 ${list.filter((g) => g.final).length} 場，進行中 ${list.filter((g) => g.live).length} 場`);
