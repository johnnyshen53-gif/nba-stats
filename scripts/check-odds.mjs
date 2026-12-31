// 用過去 30 天的台灣運彩賠率（JBot 整理），驗證照預測投注會賺還是賠
// 執行方式：node scripts/check-odds.mjs（只能手動執行，試用密鑰禁止用於定期排程）
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { TEAMS, IDS, nameOf, dayOf, buildPredictions, sheetRecord, settle, sum } from '../stats.js';

const API = process.env.JBOT_BASE || 'https://api.sportsbot.tech/v2/odds';
const WAIT = Number(process.env.WAIT_MS ?? 6000); // 規定每次間隔要超過 5 秒
const PER_DAY = 15; // 試用額度每天 20 次由所有人共用，留一些給別人
const DIR = new URL('../.odds/', import.meta.url); // 賠率只存在這台電腦，已設定不上傳
const STAKE = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (name, fallback) => { try { return JSON.parse(await readFile(new URL(name, DIR), 'utf8')); } catch { return fallback; } };

// ---- 1. 算出每場比賽的賽前預測 ----
const main = JSON.parse(await readFile(new URL('../data/games.json', import.meta.url), 'utf8'));
// 主檔只放近 14 天已結束的比賽，14 天前以前的在 data/archive/，合併回完整賽程再算預測
const games = [...(await Promise.all((main.archive || []).map(async (m) => JSON.parse(await readFile(new URL(`../data/archive/games-${m}.json`, import.meta.url), 'utf8'))))).flat(), ...main.games]
  .sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
const pred = buildPredictions(games);
const { picks } = sheetRecord(games, pred.rest);
const today = dayOf(Date.now()), oldest = dayOf(Date.now() - 29 * 864e5);
const target = games.filter((g) => picks.has(g.id) && dayOf(g.time) >= oldest && dayOf(g.time) < today);
if (!target.length) { console.error('找不到近 30 天打完的比賽，請先執行 git pull 更新 data/games.json'); process.exit(1); }

// ---- 2. 下載還沒有的日期（從最舊的開始，因為太舊的會查不到）----
await mkdir(DIR, { recursive: true });
const have = new Set((await readdir(DIR)).map((f) => f.replace('.json', '')));
const missing = [...new Set(target.map((g) => dayOf(g.time)))].sort().filter((d) => !have.has(d));
let usage = await readJson('usage.json', {});
if (usage.day !== today) usage = { day: today, n: 0 };
const todo = missing.slice(0, Math.max(0, PER_DAY - usage.n));

// 輸入密鑰時畫面不顯示文字，密鑰也不會存檔
function askToken() {
  const mute = new Writable({ write: (_c, _e, done) => done() });
  const rl = readline.createInterface({ input: process.stdin, output: mute, terminal: process.stdin.isTTY });
  process.stdout.write('請貼上 JBot 密鑰後按 Enter（畫面不會顯示）：');
  return new Promise((ok) => {
    rl.on('SIGINT', () => { console.log('\n已取消'); process.exit(1); });
    rl.on('close', () => ok(''));
    rl.once('line', (v) => { ok(v.trim()); rl.close(); console.log(); });
  });
}

if (todo.length) {
  console.log(`還缺 ${missing.length} 天的賠率，這次查 ${todo.length} 天，約 ${Math.ceil(todo.length * WAIT / 60000)} 分鐘`);
  const token = process.env.JBOT_TOKEN || await askToken();
  if (!token) { console.error('沒有輸入密鑰，已停止'); process.exit(1); }
  if (/[^\x21-\x7e]/.test(token)) { console.error('密鑰含有空格或中文，請重新複製'); process.exit(1); }
  for (const [i, date] of todo.entries()) {
    if (i) await sleep(WAIT);
    usage.n++; await writeFile(new URL('usage.json', DIR), JSON.stringify(usage));
    let body;
    try {
      const res = await fetch(`${API}?${new URLSearchParams({ sport: 'NBA', date, mode: 'close' })}`, { headers: { 'X-JBot-Token': token }, signal: AbortSignal.timeout(30000) });
      body = await res.json().catch(() => ({ status: `伺服器回覆 ${res.status}` }));
    } catch { console.log(`${date}：連不上 JBot，先停止，稍後再執行一次`); break; }
    if (body.status !== 'OK' || !Array.isArray(body.data)) { console.log(`${date}：查詢失敗（${String(body.status ?? '格式不符').slice(0, 100)}），先停止`); break; }
    if (!body.data.length) { console.log(`${date}：沒有資料，先停止，避免浪費額度`); break; }
    await writeFile(new URL(`${date}.json`, DIR), JSON.stringify(body.data));
    console.log(`${date}：${body.data.length} 場`);
    if (body.user?.day_used >= body.user?.day_limit) { console.log('今天的共用額度已用完，明天再執行一次'); break; }
  }
}

// ---- 3. 把賠率對到比賽 ----
const EXTRA = { BOS: ['波士頓', '塞爾蒂克', '賽爾提克'], PHI: ['費城', '76人'], TOR: ['多倫多', '速龍'], DAL: ['達拉斯', '小牛'], NOP: ['紐奧良', '鵜鶘'], IND: ['印第安那', '步行者'], POR: ['波特蘭', '開拓者'], MIN: ['明尼蘇達', '木狼'], CLE: ['克里夫蘭', '克利夫蘭'], MIL: ['密爾瓦基'], SAS: ['聖安東尼奧'], OKC: ['奧克拉荷馬'], UTA: ['猶他'], GSW: ['金州'] };
const teamOf = (text) => IDS.find((id) => [TEAMS[id][0], ...(EXTRA[id] || [])].some((n) => String(text).includes(n)));
const found = new Map(), unknown = new Set();
let late = 0;
for (const f of await readdir(DIR)) {
  if (!/^\d{4}-\d\d-\d\d\.json$/.test(f)) continue;
  for (const m of await readJson(f, [])) {
    if (m.league && !String(m.league).includes('美國職籃') && !/NBA/i.test(m.league)) continue;
    const away = teamOf(m.away), home = teamOf(m.home);
    if (!away || !home) { unknown.add(!away ? m.away : m.home); continue; }
    const start = Date.parse(`${m.time}+08:00`); // JBot 的時間是台灣時間
    const g = target.find((x) => x.away === away && x.home === home && Math.abs(Date.parse(x.time) - start) < 12 * 36e5);
    const last = m.odds?.filter((o) => o.normal).at(-1), a = Number(last?.normal.a), h = Number(last?.normal.h);
    if (!g || !(a > 1) || !(h > 1)) continue;
    if (Date.parse(`${last.update}+08:00`) > start + 10 * 6e4) { late++; continue; } // 開打後的賠率不能用
    found.set(g.id, { g, odds: { [away]: a, [home]: h } });
  }
}

// ---- 4. 結算：每種投法每注固定 100 元 ----
const list = [...found.values()];
const bet = ({ g, odds }, team) => ({ team, odds: odds[team], p: team === g.home ? pred.home.get(g.id) : 1 - pred.home.get(g.id), back: settle({ game: g.id, stake: STAKE, team, odds: odds[team] }, (id) => id === g.id ? g : undefined) });
const mine = list.map((x) => ({ ...bet(x, picks.get(x.g.id).team), sure: picks.get(x.g.id).sure }));
const both = list.flatMap((x) => [bet(x, x.g.away), bet(x, x.g.home)]);
const pad = (v, n) => { const s = String(v), w = [...s].reduce((t, c) => t + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0); return s + ' '.repeat(Math.max(1, n - w)); };
const signed = (v) => (v > 0 ? '+' : '') + v;

function show(name, rows) {
  const n = rows.length;
  if (!n) return console.log(pad(name, 30) + '沒有符合的比賽');
  const gain = rows.map((r) => r.back - STAKE), avg = sum(gain) / n;
  const sd = Math.sqrt(sum(gain.map((v) => (v - avg) ** 2)) / Math.max(1, n - 1));
  const err = 1.96 * sd / Math.sqrt(n);
  console.log(pad(name, 30) + pad(n, 6) + pad(`${(rows.filter((r) => r.back > 0).length / n * 100).toFixed(0)}%`, 8) + pad((sum(rows.map((r) => r.odds)) / n).toFixed(2), 10)
    + pad(signed(Math.round(sum(gain))), 9) + pad(`${signed(avg.toFixed(1))}%`, 10) + (n >= 10 ? `${signed((avg - err).toFixed(0))}% ～ ${signed((avg + err).toFixed(0))}%` : '場數太少'));
}

console.log(`\n===== 驗證結果：${list.length} 場對到賠率（近 30 天共 ${target.length} 場）=====`);
if (list.length) {
  const days = list.map((x) => dayOf(x.g.time)).sort();
  console.log(`期間 ${days[0]} 到 ${days.at(-1)}，每注 ${STAKE} 元\n`);
  console.log(pad('投法', 30) + pad('注數', 6) + pad('猜對', 8) + pad('平均賠率', 10) + pad('賺賠(元)', 9) + pad('報酬率', 10) + '可能範圍');
  show('只投有把握的', mine.filter((r) => r.sure));
  show('有把握而且划算', mine.filter((r) => r.sure && r.p * r.odds >= 1));
  show('只投划算的（不管有沒有把握）', both.filter((r) => r.p * r.odds >= 1));
  show('每場都投看好的隊', mine);
  show('對照：每場都投熱門隊', list.map((x) => bet(x, x.odds[x.g.away] < x.odds[x.g.home] ? x.g.away : x.g.home)));
  const keep = list.map((x) => 1 / (1 / x.odds[x.g.away] + 1 / x.odds[x.g.home]));
  console.log(`\n這些賠率平均抽水：每投 100 元，莊家先留下約 ${((1 - sum(keep) / keep.length) * 100).toFixed(1)} 元`);
  console.log('可能範圍：考慮運氣後，真正的報酬率大約落在這裡；如果同時包含正數和負數，就還不能判斷會賺或會賠');
}
if (late) console.log(`略過 ${late} 場：只有開打後的賠率`);
if (unknown.size) console.log(`認不得的隊名：${[...unknown].join('、')}（請把這行貼給 Claude）`);
const now = new Set(await readdir(DIR)), left = missing.filter((d) => !now.has(`${d}.json`)).length;
if (left) console.log(`還有 ${left} 天沒查到，請明天再執行一次`);
