// 下載本季每位球員每場的數據，只用來檢驗預測準不準；存在這台電腦的 .odds/ 資料夾，不會上傳
// 執行方式：node scripts/player-games.mjs（會請你貼上金鑰，畫面不會顯示）。中斷後再執行會接著抓
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import readline from 'node:readline';
import { Writable } from 'node:stream';

const BASE = process.env.API_BASE || 'https://api.balldontlie.io/v1';
const WAIT = Number(process.env.WAIT_MS ?? 1100); // 付費版一分鐘可以問 60 次
const OUT = new URL('../.odds/player-games.json', import.meta.url), TMP = new URL('../.odds/player-games.tmp', import.meta.url);
const FIELDS = ['fgm', 'fga', 'fg3m', 'fg3a', 'ftm', 'fta', 'oreb', 'reb', 'ast', 'stl', 'blk', 'turnover', 'pts', 'plus_minus'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const askKey = () => new Promise((ok) => {
  process.stdout.write('請貼上 BALLDONTLIE 金鑰後按 Enter（畫面不會顯示）：');
  const rl = readline.createInterface({ input: process.stdin, output: new Writable({ write: (c, e, done) => done() }), terminal: true });
  rl.on('SIGINT', () => process.exit(1));
  rl.question('', (a) => { rl.close(); console.log(); ok(a.trim()); });
});
const KEY = process.env.BALLDONTLIE_API_KEY || await askKey();
if (!KEY) { console.error('沒有輸入金鑰'); process.exit(1); }

async function ask(params) {
  for (let n = 1; n <= 5; n++) {
    await sleep(WAIT);
    let res;
    try { res = await fetch(`${BASE}/stats?${params}`, { headers: { Authorization: KEY }, signal: AbortSignal.timeout(30000) }); } catch { console.log('連線失敗，重試'); continue; }
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) { console.error('金鑰不正確，或方案不能使用球員數據'); process.exit(1); }
    console.log(`API 忙碌（${res.status}），稍後重試`);
    await sleep(5000 * n);
  }
  console.error('試了 5 次都失敗，已抓到的有存檔，稍後再執行一次就會接著抓'); process.exit(1);
}

const { games: mainGames, season, archive } = JSON.parse(await readFile(new URL('../data/games.json', import.meta.url), 'utf8'));
// 主檔只放近 14 天已結束的比賽，14 天前以前的在 data/archive/，合併回完整賽程
const games = [...(await Promise.all((archive || []).map(async (m) => JSON.parse(await readFile(new URL(`../data/archive/games-${m}.json`, import.meta.url), 'utf8'))))).flat(), ...mainGames];
await mkdir(new URL('../.odds/', import.meta.url), { recursive: true });
let saved = { season, fields: ['player', 'team', 'min', ...FIELDS], names: {}, games: {} };
try { const s = JSON.parse(await readFile(OUT, 'utf8')); if (s.season === season) saved = s; } catch {}
const minutes = (t) => { const [m, s] = String(t ?? '').split(':').map(Number); return Math.round(((m || 0) + (s || 0) / 60) * 100) / 100; };

const todo = games.filter((g) => g.final && g.counts && !saved.games[g.id]);
console.log(`要下載 ${todo.length} 場，大約 ${Math.max(1, Math.ceil(todo.length * 0.4 * WAIT / 60000))} 分鐘`);
for (let i = 0; i < todo.length; i += 10) {
  const part = todo.slice(i, i + 10), rows = [];
  let cursor = null;
  do {
    const p = new URLSearchParams([...part.map((g) => ['game_ids[]', g.id]), ['per_page', 100]]);
    if (cursor) p.set('cursor', cursor);
    const { data, meta } = await ask(p), next = meta?.next_cursor ?? null;
    rows.push(...data);
    if (next === cursor) break;
    cursor = next;
  } while (cursor);
  for (const g of part) {
    const mine = rows.filter((x) => x.game?.id === g.id && x.player?.id && x.team);
    if (!mine.length) continue;
    saved.games[g.id] = mine.map((x) => { saved.names[x.player.id] = `${x.player.first_name} ${x.player.last_name}`.trim(); return [x.player.id, x.team.abbreviation, minutes(x.min), ...FIELDS.map((f) => x[f] ?? 0)]; });
  }
  await writeFile(TMP, JSON.stringify(saved)); await rename(TMP, OUT);
  console.log(`${Math.min(i + 10, todo.length)} / ${todo.length}`);
}
console.log(`完成：${Object.keys(saved.games).length} 場，${Object.keys(saved.names).length} 位球員`);
