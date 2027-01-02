// 檢查自動抓 DPM：全部用自編數字和假的伺服器，不會用到金鑰，也不會連到 Databallr
// 執行方式：node --test scripts/dpm.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { pickDpm, updateDpm } from './dpm.mjs';

const row = (nba_id, player_name, dpm, more = {}) => ({ nba_id, player_name, dpm, year: 2027, ...more });
const hurt = (name, team = 'AAA') => ({ id: 1, name, team });
const NOW = Date.parse('2027-01-02T04:00:00Z'), HOUR = 36e5;

async function fake(t, { reply = [], status = 200, site = null } = {}) {
  const asked = [], server = createServer((req, res) => {
    if (req.url.startsWith('/site/')) { res.statusCode = site ? 200 : 404; return res.end(JSON.stringify(site)); }
    asked.push({ url: new URL(req.url, 'http://x'), auth: req.headers.authorization });
    res.statusCode = status; res.end(JSON.stringify(reply));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const at = `http://127.0.0.1:${server.address().port}`, logs = [], real = console.log;
  console.log = (...a) => logs.push(a.join(' ')); t.after(() => { console.log = real; });
  return { asked, logs, go: (list, more) => updateDpm(list, { key: 'dbrk_secret', season: 2026, now: NOW, base: at, site: `${at}/site/`, ...more }) };
}

test('只留傷兵的 DPM，名字的重音和 Jr. 不影響配對', () => {
  const rows = [row(1, 'José Testér Jr.', 2.345), row(2, 'Healthy Guy', 9)];
  assert.deepEqual(pickDpm(rows, [hurt('Jose Tester')], 2027), [{ name: 'Jose Tester', team: 'AAA', dpm: 2.3 }]);
});
test('同名不同人不猜；同一人重複列只算一次', () => {
  assert.deepEqual(pickDpm([row(1, 'Same Name', 1), row(2, 'Same Name', 5)], [hurt('Same Name')], 2027), []);
  assert.equal(pickDpm([row(1, 'Same Name', 1), row(1, 'Same Name', 1)], [hurt('Same Name')], 2027).length, 1);
});
test('其他球季、空白或離譜的數字不採用', () => {
  const rows = [row(1, 'Old Year', 1, { year: 2026 }), row(2, 'Null Value', null), row(3, 'Too Big', 40)];
  assert.deepEqual(pickDpm(rows, ['Old Year', 'Null Value', 'Too Big'].map((n) => hurt(n)), 2027), []);
});
test('一次要回本季全部球員，金鑰只放在標頭', async (t) => {
  const s = await fake(t, { reply: [row(1, 'Hurt One', 1.5)] }), d = await s.go([hurt('Hurt One')]);
  assert.deepEqual(d, { updated: new Date(NOW).toISOString(), season: 2026, v: 2, list: [{ name: 'Hurt One', team: 'AAA', dpm: 1.5 }] });
  assert.equal(s.asked.length, 1);
  assert.equal(s.asked[0].auth, 'Bearer dbrk_secret');
  assert.equal(s.asked[0].url.searchParams.get('year'), '2027');
  assert.ok(!s.asked[0].url.href.includes('secret'));
});
test('3 小時內沿用網站上那份、不用額度，已復出的人拿掉', async (t) => {
  const dpm = { updated: new Date(NOW - 2 * HOUR).toISOString(), season: 2026, v: 2, list: [{ name: 'Hurt One', team: 'AAA', dpm: 1 }, { name: 'Back Now', team: 'AAA', dpm: 2 }] };
  const s = await fake(t, { site: { dpm } }), d = await s.go([hurt('Hurt One')]);
  assert.equal(s.asked.length, 0);
  assert.deepEqual(d, { ...dpm, list: [dpm.list[0]] });
});
test('抓取失敗就沿用舊的，記錄檔不會出現金鑰', async (t) => {
  const dpm = { updated: new Date(NOW - 9 * HOUR).toISOString(), season: 2026, v: 2, list: [{ name: 'Hurt One', team: 'AAA', dpm: 1 }] };
  const s = await fake(t, { site: { dpm }, status: 429, reply: { error: 'CREDITS_USED', message: 'dbrk_secret' } });
  assert.deepEqual(await s.go([hurt('Hurt One')]), dpm);
  assert.match(s.logs.join(), /CREDITS_USED/);
  await s.go([hurt('Hurt One')], { key: 'dbrk_secret\nbad' });
  assert.ok(!s.logs.join().includes('secret'));
});
test('上一季的舊資料不沿用', async (t) => {
  const s = await fake(t, { site: { dpm: { updated: new Date(NOW).toISOString(), season: 2025, list: [{ name: 'Hurt One', team: 'AAA', dpm: 1 }] } }, status: 500 });
  assert.equal(await s.go([hurt('Hurt One')]), undefined);
});
test('沒有金鑰就略過，不連線', async (t) => {
  const s = await fake(t);
  assert.equal(await s.go([hurt('Hurt One')], { key: '' }), undefined);
  assert.equal(s.asked.length, 0);
});
test('兩邊寫法不同的名字用對照表，名單上仍顯示原本的名字', () => {
  const rows = [row(1, 'Ace Bailey', -1.5), row(2, 'Yang Hansen', 0.5)];
  assert.deepEqual(pickDpm(rows, [hurt('Airious Bailey'), hurt('Hansen Yang')], 2027).map((x) => [x.name, x.dpm]), [['Airious Bailey', -1.5], ['Hansen Yang', 0.5]]);
});
test('配對規則改版後馬上重抓，不等 3 小時', async (t) => {
  const dpm = { updated: new Date(NOW - HOUR).toISOString(), season: 2026, list: [{ name: 'Hurt One', team: 'AAA', dpm: 1 }] };
  const s = await fake(t, { site: { dpm }, reply: [row(1, 'Hurt One', 2)] }), d = await s.go([hurt('Hurt One')]);
  assert.equal(s.asked.length, 1);
  assert.equal(d.list[0].dpm, 2);
});
