// 檢查歷史回補：用假的 API 和暫存資料夾實際跑 backfill-history.mjs，不會碰到真的 data/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);
const game = (id, extra = {}) => ({ id, datetime: new Date(Date.UTC(2023, 9, 25) + id * 36e5).toISOString(), status_state: 'final',
  visitor_team: { abbreviation: 'BOS' }, home_team: { abbreviation: 'LAL' }, visitor_team_score: 100, home_team_score: 101, ...extra });

async function backfill(t, reply) {
  const dir = await mkdtemp(join(tmpdir(), 'nba-history-'));
  await cp(new URL('.', import.meta.url), join(dir, 'scripts'), { recursive: true });
  const server = createServer((req, res) => {
    const q = new URL(req.url, 'http://localhost').searchParams;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(reply(q.get('season_type'), q.get('cursor'))));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
  await run(process.execPath, [join(dir, 'scripts/backfill-history.mjs')], { env: { ...process.env, NO_PROXY: '127.0.0.1',
    BALLDONTLIE_API_KEY: 'x', SEASONS: '2023', WAIT_MS: '1', API_BASE: `http://127.0.0.1:${server.address().port}` } });
  return JSON.parse(await readFile(join(dir, 'data/history/games-2023.json'), 'utf8'));
}

const regular = Array.from({ length: 1000 }, (_, i) => game(i + 1));

test('多頁和只有一頁的回覆都能抓完，冠軍戰與季後賽不算', async (t) => {
  const saved = await backfill(t, (type, cursor) => {
    if (type === 'ist') return { data: [game(5), game(2001, { ist_stage: 'Championship' }), game(2002, { postseason: true })], meta: { per_page: 100 } };
    return cursor ? { data: regular.slice(600), meta: {} } : { data: regular.slice(0, 600), meta: { next_cursor: 600 } };
  });
  assert.equal(saved.games.length, 1000);
  assert.ok(!saved.games.some((g) => g.id > 2000));
});

test('頁碼一直重複時停止並報錯', async (t) => {
  await assert.rejects(backfill(t, () => ({ data: regular, meta: { next_cursor: 7 } })), /cursor 沒有前進/);
});
