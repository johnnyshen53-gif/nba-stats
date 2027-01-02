// 檢查累計正負值：用假的 API 和暫存資料夾實際跑 update.mjs，不會碰到真的 data/
// 執行方式：node --test scripts/update.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
const team = (abbreviation) => ({ id: abbreviation.charCodeAt(0), abbreviation });
const game = (id, days, away, home, as, hs) => ({ id, datetime: ago(days), status_state: 'final', visitor_team: team(away), home_team: team(home), visitor_team_score: as, home_team_score: hs });
const line = (gameId, playerId, abbreviation, pts, plus_minus) => ({ game: { id: gameId }, team: { abbreviation }, min: '30:00', pts, plus_minus, player: { id: playerId, first_name: 'P', last_name: `N${playerId}` } });

async function setup(t, api) {
  const dir = await mkdtemp(join(tmpdir(), 'nba-'));
  await cp(new URL('.', import.meta.url), join(dir, 'scripts'), { recursive: true });
  await cp(new URL('../stats.js', import.meta.url), join(dir, 'stats.js'));
  const asked = []; // 每次向 API 要了哪些比賽的球員數據
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), path = url.pathname.slice(1);
    let data = [];
    if (path === 'games' && url.searchParams.get('season_type') === 'regular') data = api.games;
    if (path === 'player_injuries' && api.injuries) data = api.injuries;
    if (path === 'site/data/games-live.json') { if (!api.site) res.statusCode = 404; res.end(JSON.stringify(api.site || {})); return; }
    if (path === 'v1/nba/players/impact') { res.end(JSON.stringify(api.impact)); return; }
    if (path === 'stats') { const ids = url.searchParams.getAll('game_ids[]').map(Number); asked.push(...ids); data = api.stats.filter((x) => ids.includes(x.game.id)); }
    res.end(JSON.stringify({ data, meta: {} }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
  const file = join(dir, 'data/games.json');
  const load = async () => JSON.parse(await readFile(file, 'utf8'));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    dir, base, asked, load, save: (d) => writeFile(file, JSON.stringify(d)),
    update: (extra) => run(process.execPath, [join(dir, 'scripts/update.mjs')], { env: { ...process.env, ODDS_API_KEY: '', DATABALLR_API_KEY: '', ...extra, BALLDONTLIE_API_KEY: 'x', WAIT_MS: '0', API_BASE: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1' } }),
    pm: async () => Object.fromEntries((await load()).players.list.map((p) => [p.id, p.pm])),
  };
}
const season = () => ({
  games: [game(1, 9, 'AAA', 'BBB', 10, 12), game(2, 8, 'AAA', 'BBB', 20, 15)],
  stats: [line(1, 7, 'AAA', 10, -2), line(1, 8, 'BBB', 12, 2), line(2, 7, 'AAA', 20, 5), line(2, 8, 'BBB', 15, -5)],
});

test('每場正負值加總成整季累計，重跑不會重複加', async (t) => {
  const s = await setup(t, season());
  await s.update();
  assert.deepEqual(await s.pm(), { 7: 3, 8: -3 });
  await s.update();
  assert.deepEqual(await s.pm(), { 7: 3, 8: -3 });
});

test('舊資料沒有累計時用已存的單場檔回補，不重抓舊比賽，換隊仍算同一人', async (t) => {
  const api = season(), s = await setup(t, api);
  await s.update();
  const d = await s.load();
  for (const p of d.players.list) delete p.pm;
  await s.save(d);
  s.asked.length = 0;
  api.games.push(game(3, 7, 'CCC', 'BBB', 30, 20));
  api.stats.push(line(3, 7, 'CCC', 30, 10), line(3, 8, 'BBB', 20, -10));
  await s.update();
  assert.deepEqual(await s.pm(), { 7: 13, 8: -13 });
  assert.deepEqual(s.asked, [3]);
});

test('先採用的錯誤數據修正後，累計會先扣舊的再加新的', async (t) => {
  const api = season(), s = await setup(t, api);
  api.stats[2] = line(2, 7, 'AAA', 19, 9); // 得分和比分不符，會先採用再重驗
  await s.update();
  assert.deepEqual(await s.pm(), { 7: 7, 8: -3 });
  const d = await s.load();
  d.games.find((g) => g.id === 2).sp.next = 0;
  await s.save(d);
  api.stats[2] = line(2, 7, 'AAA', 20, 5);
  await s.update();
  assert.deepEqual(await s.pm(), { 7: 3, 8: -3 });
});

test('開賽前最後一次賠率會記在比賽上，之後更新也不會消失', async (t) => {
  const s = await setup(t, season()), last = { a: 2.1, h: 1.75, p: 0.545, n: 20 }, at = ago(9);
  await s.update();
  const d = await s.load();
  await s.save({ ...d, odds: { updated: at, left: 400, list: { 2: last } } });
  await s.update();
  const again = await s.load();
  assert.deepEqual(again.games.find((g) => g.id === 2).o, { ...last, at });
  await s.save({ ...again, odds: undefined });
  await s.update();
  assert.deepEqual((await s.load()).games.find((g) => g.id === 2).o, { ...last, at });
});

test('進行中的球員數據只進部署網站，不進 repo、不算進累計；打完才改用正式數據', async (t) => {
  const api = season(), s = await setup(t, api), site = async () => JSON.parse(await readFile(join(s.dir, '_site/data/games-live.json'), 'utf8'));
  const now = { ...game(3, 0.05, 'AAA', 'BBB', 30, 28), status_state: 'in_progress', period: 2 };
  api.games.push(now);
  api.stats.push(line(3, 7, 'AAA', 30, 2), line(3, 8, 'BBB', 28, -2));
  await s.update();
  const repo = await readFile(join(s.dir, 'data/games.json'), 'utf8');
  assert.equal((await site()).games.find((g) => g.id === 3).lb.AAA[0][2], 30);
  assert.ok(!repo.includes('"lb"') && !repo.includes('"live"'));
  assert.deepEqual(await s.pm(), { 7: 3, 8: -3 });
  api.stats[4] = line(3, 7, 'AAA', 33, 5);
  await s.update(); // 比賽中數據變了，repo 檔案也不能跟著變，才不會每 5 分鐘多一筆提交
  assert.equal(await readFile(join(s.dir, 'data/games.json'), 'utf8'), repo);
  await assert.rejects(readFile(join(s.dir, `data/box/${new Date(Date.parse(now.datetime) + 8 * 36e5).toISOString().slice(0, 10)}.json`)));
  Object.assign(now, { status_state: 'final', visitor_team_score: 35 }); // 剛打完，球員得分還沒追上比分
  await s.update();
  assert.equal((await site()).games.find((g) => g.id === 3).lb.AAA[0][2], 33);
  assert.deepEqual(await s.pm(), { 7: 3, 8: -3 });
  api.stats[4] = line(3, 7, 'AAA', 35, 7); api.stats[5] = line(3, 8, 'BBB', 28, -7);
  await s.update();
  assert.equal((await site()).games.find((g) => g.id === 3).lb, undefined);
  assert.deepEqual(await s.pm(), { 7: 10, 8: -10 });
});

test('Databallr 的 DPM 只進部署網站，不進公開的 repo', async (t) => {
  const api = season(), s = await setup(t, api);
  api.injuries = [{ player: { id: 7, first_name: 'P', last_name: 'Seven', team_id: 65 }, status: 'Out', description: '', return_date: '' }];
  const now = new Date(), year = now.getUTCMonth() >= 9 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  api.impact = [{ nba_id: 70, player_name: 'P Seven', dpm: 3.21, year }, { nba_id: 71, player_name: 'Not Hurt', dpm: 4.56, year }];
  await s.update({ DATABALLR_API_KEY: 'dbrk_x', DATABALLR_API_BASE: s.base, SITE_BASE: `${s.base}/none/` });
  const live = await readFile(join(s.dir, '_site/data/games-live.json'), 'utf8'), repo = await readFile(join(s.dir, 'data/games.json'), 'utf8');
  assert.deepEqual(JSON.parse(live).dpm.list.map((x) => x.dpm), [3.2]);
  assert.ok(!live.includes('Not Hurt') && !repo.includes('"dpm"'));
});

test('兩種賽前勝率：開打前只放部署網站，開打後把最後一次存進比賽，之後不再改', async (t) => {
  const real = { BOS: 1, NYK: 2 }, side = (abbreviation) => ({ id: real[abbreviation], abbreviation });
  const at = (x) => ({ ...x, visitor_team: side('NYK'), home_team: side('BOS') });
  const next = { ...at(game(3, -0.2, 'AAA', 'BBB')), status_state: 'scheduled' };
  const api = { games: [at(game(1, 9, 'AAA', 'BBB', 90, 99)), next], stats: [line(1, 7, 'BOS', 99, 9), line(1, 8, 'NYK', 90, -9)], injuries: [{ player: { id: 7, first_name: 'P', last_name: 'N7', team_id: 1 }, status: 'Out', description: '', return_date: '' }] };
  const s = await setup(t, api), env = { SITE_BASE: `${s.base}/site/` };
  const site = async () => JSON.parse(await readFile(join(s.dir, '_site/data/games-live.json'), 'utf8')), w = (d) => d.games.find((g) => g.id === 3).w;
  await s.update(env);
  const before = w(await site());
  assert.ok(before.p > 0.5 && before.q <= before.p);
  assert.equal(w(await s.load()), undefined); // 還沒開打，不寫進 GitHub
  api.site = await site();
  Object.assign(next, { datetime: new Date().toISOString(), status_state: 'in_progress', period: 1 });
  await s.update(env);
  assert.deepEqual(w(await s.load()), before);
  assert.deepEqual(w(await site()), before);
  api.site = null; api.injuries = [{ player: { id: 99, first_name: 'X', last_name: 'Y', team_id: 1 }, status: 'Out' }]; // 網站讀不到、名單也變了
  await s.update(env);
  assert.deepEqual(w(await s.load()), before);
});
