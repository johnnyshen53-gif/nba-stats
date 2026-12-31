import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const KEY = process.env.BALLDONTLIE_API_KEY;
const BASE = process.env.API_BASE || 'https://api.balldontlie.io/v1';
const WAIT_MS = Number(process.env.WAIT_MS || 1500); // 付費方案一分鐘可以問 60 次；太快時 ask() 會自動等久一點再試
const SEASONS = (process.env.SEASONS || '2023,2024,2025')
  .split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x >= 2000 && x <= 2100);

if (!KEY) throw new Error('缺少 BALLDONTLIE_API_KEY，請在 GitHub Actions Secrets 設定。');
if (!SEASONS.length) throw new Error('SEASONS 沒有有效的球季年份。');

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
let lastRequest = 0;

async function ask(path, params) {
  const url = BASE + '/' + path + '?' + params.toString();
  for (let attempt = 1; attempt <= 5; attempt++) {
    const wait = Math.max(0, WAIT_MS - (Date.now() - lastRequest));
    if (wait) await sleep(wait);
    lastRequest = Date.now();
    let response;
    try {
      response = await fetch(url, {
        headers: { Authorization: KEY },
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      if (attempt === 5) throw error;
      console.log('連線失敗，稍後重試：' + error.message);
      await sleep(WAIT_MS * attempt);
      continue;
    }
    if (response.ok) return response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error('BALLDONTLIE 金鑰無效，或目前方案無法讀取歷史比賽。');
    }
    if (response.status !== 429 && response.status < 500) {
      throw new Error('BALLDONTLIE API 回覆錯誤：HTTP ' + response.status);
    }
    if (attempt === 5) throw new Error('BALLDONTLIE API 重試 5 次仍失敗：HTTP ' + response.status);
    console.log('API 暫時忙碌（' + response.status + '），稍後重試。');
    await sleep(Math.max(WAIT_MS, 5000) * attempt);
  }
}

async function fetchAll(season, seasonType) {
  const all = [];
  let cursor = null;
  do {
    const params = new URLSearchParams();
    params.set('seasons[]', String(season));
    params.set('season_type', seasonType);
    params.set('per_page', '100');
    if (cursor != null) params.set('cursor', String(cursor));
    const response = await ask('games', params);
    all.push(...(response.data || []));
    const next = response.meta?.next_cursor ?? null;
    // 只有一頁時 next 和 cursor 都是 null，屬於正常結束；拿到同一個頁碼才是卡住
    if (next != null && next === cursor) throw new Error('API cursor 沒有前進，停止避免無限迴圈。');
    cursor = next;
  } while (cursor != null);
  return all;
}

function normalize(game) {
  const final = game.status_state ? game.status_state === 'final' : game.status === 'Final';
  if (!final || game.postponed) return null;
  // 季中錦標賽冠軍戰、季後賽不算例行賽，和 update.mjs 的 counts 規則相同
  if (game.postseason || /^(championship|finals?)$/i.test(game.ist_stage || '')) return null;
  const away = game.visitor_team?.abbreviation;
  const home = game.home_team?.abbreviation;
  if (!away || !home || !Number.isFinite(game.visitor_team_score) || !Number.isFinite(game.home_team_score)) return null;
  return {
    id: game.id,
    time: game.datetime || (String(game.date) + 'T17:00:00.000Z'),
    final: true,
    postponed: false,
    counts: true,
    away,
    home,
    as: game.visitor_team_score,
    hs: game.home_team_score,
  };
}

const output = resolve(import.meta.dirname, '../data/history');
await mkdir(output, { recursive: true });

for (const season of [...new Set(SEASONS)].sort((a, b) => a - b)) {
  const found = [];
  for (const type of ['regular', 'ist']) {
    const rows = await fetchAll(season, type);
    console.log(season + '–' + (season + 1) + ' ' + type + '：API 回傳 ' + rows.length + ' 場');
    found.push(...rows);
  }
  const unique = new Map();
  for (const raw of found) {
    const game = normalize(raw);
    if (game) unique.set(game.id, game);
  }
  const games = [...unique.values()].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
  if (games.length < 1000) {
    throw new Error(season + '–' + (season + 1) + ' 僅取得 ' + games.length + ' 場有效例行賽，低於 1,000 場；不寫入不完整檔案。');
  }
  const file = resolve(output, 'games-' + season + '.json');
  await writeFile(file, JSON.stringify({ season, games }, null, 2) + '\n');
  console.log('已儲存 ' + file + '（' + games.length + ' 場）。');
}
