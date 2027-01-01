import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winNow, timeLeft, winPath } from '../stats.js';

const near = (a, b, d = 0.005) => assert.ok(Math.abs(a - b) < d, `${a} 應接近 ${b}`);
const box = (sec) => ({ AAA: Array(5).fill(['x', sec]), BBB: Array(5).fill(['y', sec]) });

test('剛開賽就是賽前勝率，兩隊對調時相加是 100%', () => {
  near(winNow(0.7, 0, 2880), 0.7);
  near(winNow(0.7, 8, 900) + winNow(0.3, -8, 900), 1, 1e-6);
});
test('同樣領先，時間越少勝率越高', () => {
  const p = [2000, 1000, 300, 30].map((s) => winNow(0.5, 5, s));
  assert.ok(p.every((x, i) => !i || x > p[i - 1]));
  assert.ok(winNow(0.9, -20, 60) < 0.01);
});
test('時間到還平手要打延長賽，接近五五波', () => {
  const p = winNow(0.6, 0, 0);
  assert.ok(p > 0.5 && p < 0.56);
  assert.ok(winNow(0.6, 1, 0) > 0.95);
});
test('剩餘時間：時鐘優先，再用上場時間，都沒有就當作半節', () => {
  assert.deepEqual(timeLeft({ period: 4, clock: '8:37' }), { part: 517, total: 517, sure: true });
  assert.deepEqual(timeLeft({ period: 4, clock: '' }, box(2363)), { part: 517, total: 517, sure: true });
  assert.deepEqual(timeLeft({ period: 2, clock: '' }), { part: 360, total: 1800, sure: false });
  assert.equal(timeLeft({ period: 4, clock: '' }, box(700)).sure, false); // 數據落後太多，不能用
  assert.equal(timeLeft({ period: 1, clock: '' }, { AAA: [], BBB: [] }).part, 720);
});
test('中場、節間、延長賽', () => {
  assert.equal(timeLeft({ period: 2, clock: '', half: true }).total, 1440);
  assert.equal(timeLeft({ period: 3, clock: '', half: true }).total, 1440);
  assert.equal(timeLeft({ period: 3, clock: '' }, box(2160)).total, 720);
  assert.deepEqual(timeLeft({ period: 5, clock: '' }, box(3000)), { part: 180, total: 180, sure: true });
  assert.equal(timeLeft({ period: 6, clock: '2:00' }).total, 120);
});
test('走勢：每節一點加上現在，節間不重複，缺一節就不畫', () => {
  const live = { as: 88, hs: 100, period: 4, aq: [25, 27, 29, 7], hq: [33, 38, 23, 6] };
  const path = winPath(0.479, live, { part: 517, total: 517 });
  assert.deepEqual(path.map((x) => x.at), [0, 720, 1440, 2160, 2363]);
  assert.deepEqual(path.map((x) => x.lead), [0, 8, 19, 13, 12]);
  assert.equal(winPath(0.5, { as: 50, hs: 60, period: 3, aq: [25, 25, 0], hq: [30, 30, 0] }, { part: 720, total: 1440 }).length, 3);
  assert.deepEqual(winPath(0.5, { ...live, aq: [25, null, 29, 7] }, { part: 517, total: 517 }), []);
});
