// 下載歷史盤口供回測使用：BetMGM 收盤「猜勝負」賠率（含抽水），2021–22 到 2026-02-12
// 來源：Kaggle「MGM Grand NBA betting data」，作者 Casey Durfee，授權 CC BY-SA 4.0
//   https://www.kaggle.com/datasets/caseydurfee/mgm-grand-nba-betting-data
// 執行方式：node scripts/fetch-odds.mjs（不用金鑰）
// 整理後存在 .odds/history/，已設定不上傳：公開專案只放回測結果，不轉載別人的賠率資料
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const URL_ZIP = process.env.ODDS_ZIP_URL || 'https://www.kaggle.com/api/v1/datasets/download/caseydurfee/mgm-grand-nba-betting-data';
const ROOT = resolve(import.meta.dirname, '..');
const CITY = { Atlanta: 'ATL', Boston: 'BOS', Brooklyn: 'BKN', Charlotte: 'CHA', Chicago: 'CHI', Cleveland: 'CLE', Dallas: 'DAL', Denver: 'DEN', Detroit: 'DET', 'Golden State': 'GSW', Houston: 'HOU', Indiana: 'IND', 'LA Clippers': 'LAC', 'LA Lakers': 'LAL', Memphis: 'MEM',
  Miami: 'MIA', Milwaukee: 'MIL', Minnesota: 'MIN', 'New Orleans': 'NOP', 'New York': 'NYK', 'Oklahoma City': 'OKC', Orlando: 'ORL', Philadelphia: 'PHI', Phoenix: 'PHX', Portland: 'POR', Sacramento: 'SAC', 'San Antonio': 'SAS', Toronto: 'TOR', Utah: 'UTA', Washington: 'WAS' };

// 美式賠率換成含本金的賠率：+150 → 2.5，−200 → 1.5
export const decimal = (american) => american >= 100 ? 1 + american / 100 : american <= -100 ? 1 + 100 / -american : NaN;
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const key = (day, away, home) => `${day} ${away} ${home}`;

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { row.push(cell); cell = ''; if (c === '\n') { rows.push(row); row = []; } }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

// 對到我們的比賽：美東日期、客隊、主隊都要相同，而且勝負要一致，才採用
export function matchHistory(rows, games) {
  const book = new Map(), skipped = { price: 0, winner: 0 }, list = [];
  for (const r of rows) book.set(key(r.game_date.slice(0, 10), CITY[r.away_team], CITY[r.home_team]), r);
  for (const g of games) {
    if (!g.final || g.postponed) continue;
    const r = book.get(key(DAY.format(new Date(g.time)), g.away, g.home));
    if (!r) continue;
    const a = decimal(Number(r.money_away_odds)), h = decimal(Number(r.money_home_odds)), total = 1 / a + 1 / h;
    if (!(total > 1 && total < 1.15)) { skipped.price++; continue; } // 抽水不合理，多半是資料有誤
    if ((r.money_home_won === 'True') !== (g.hs > g.as)) { skipped.winner++; continue; }
    list.push([g.id, +(1 / h / total).toFixed(5), +a.toFixed(4), +h.toFixed(4)]);
  }
  return { list, skipped };
}

async function main() {
  const res = await fetch(URL_ZIP, { signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error(`歷史賠率下載失敗：HTTP ${res.status}`);
  const dir = await mkdtemp(join(tmpdir(), 'nba-odds-'));
  let rows;
  try {
    await writeFile(join(dir, 'a.zip'), Buffer.from(await res.arrayBuffer()));
    rows = parseCsv(execFileSync('unzip', ['-p', join(dir, 'a.zip'), 'all_odds.csv'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8'));
  } finally { await rm(dir, { recursive: true, force: true }); }
  const out = resolve(ROOT, '.odds/history');
  await mkdir(out, { recursive: true });
  for (const season of [2023, 2024, 2025]) {
    const { games } = JSON.parse(await readFile(resolve(ROOT, `data/history/games-${season}.json`), 'utf8'));
    const { list, skipped } = matchHistory(rows, games);
    if (list.length < 500) throw new Error(`${season} 球季只對到 ${list.length} 場賠率，來源格式可能改了，停止`);
    await writeFile(resolve(out, `betmgm-${season}.json`), JSON.stringify({ title: 'BetMGM 收盤賠率', season, games: list,
      note: ['來源：[MGM Grand NBA betting data](https://www.kaggle.com/datasets/caseydurfee/mgm-grand-nba-betting-data)，作者 Casey Durfee，CC BY-SA 4.0。單一莊家的收盤賠率，含抽水，資料到 2026-02-12。',
        '收盤賠率是開打前最後的賠率，實際下注時不一定買得到；台灣運彩的賠率通常更低，所以不能直接當成運彩的成績。'] }));
    console.log(`${season} 球季：${games.length} 場中對到 ${list.length} 場賠率，賠率不合理略過 ${skipped.price} 場，勝負不符略過 ${skipped.winner} 場`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch((e) => { console.error(e); process.exitCode = 1; });
