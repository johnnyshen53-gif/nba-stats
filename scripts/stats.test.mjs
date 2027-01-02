import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, buildPredictions, powerTable, withWithout, watchScore, starList, buildStats, projectSeason, seriesWin, firstRound, formList, shortNames, IDS, injuryOdds, pregameOdds, compareOdds } from '../stats.js';

const completed = { id: 101, home: 'BOS', away: 'NYK', hs: 112, as: 105, final: true };
const pending = { id: 102, home: 'BOS', away: 'NYK', final: false };
const postponed = { id: 103, home: 'BOS', away: 'NYK', postponed: true };

const find = (id) => new Map([
  [completed.id, completed],
  [pending.id, pending],
  [postponed.id, postponed],
]).get(id);

test('settle pays the winning selection using the game lookup callback', () => {
  assert.equal(settle({ game: 101, team: 'BOS', odds: 1.8, stake: 100 }, find), 180);
});

test('settle returns zero for a losing selection', () => {
  assert.equal(settle({ game: 101, team: 'NYK', odds: 2.1, stake: 100 }, find), 0);
});

test('settle returns null while a game is not final', () => {
  assert.equal(settle({ game: 102, team: 'BOS', odds: 1.8, stake: 100 }, find), null);
});

test('settle refunds the stake when a game is postponed', () => {
  assert.equal(settle({ game: 103, team: 'BOS', odds: 1.8, stake: 100 }, find), 100);
});

test('settle returns null when the game cannot be found', () => {
  assert.equal(settle({ game: 999, team: 'BOS', odds: 1.8, stake: 100 }, find), null);
});

test('實力分走勢：每隊每場一筆，最後一筆就是目前分數，贏球的隊分數上升', () => {
  const g = (id, day, home, away, hs, as) => ({ id, time: `2026-11-${day}T10:00:00Z`, home, away, hs, as, final: true });
  const pred = buildPredictions([g(1, '01', 'BOS', 'NYK', 120, 90), g(2, '03', 'NYK', 'BOS', 90, 110), { ...g(3, '05', 'BOS', 'NYK'), final: false }]);
  assert.equal(pred.track.BOS.length, 2);
  assert.equal(pred.track.BOS.at(-1).r, pred.rating.BOS);
  const rows = powerTable(pred.track, 1), bos = rows.find((t) => t.id === 'BOS'), nyk = rows.find((t) => t.id === 'NYK');
  assert.equal(rows[0].id, 'BOS');
  assert.equal(bos.rank, 1);
  assert.equal(nyk.rank, 30);
  assert.ok(Math.abs(bos.change + nyk.change) < 1e-9 && bos.change > 0 && bos.change < bos.now - 1500);
});

test('賽季末預估算得出來：每隊都有結果，每次模擬剛好 16 隊進季後賽', () => {
  const games = IDS.map((home, i) => ({ id: i, time: `2027-01-${String(i % 28 + 1).padStart(2, '0')}T10:00:00Z`, home, away: IDS[(i + 7) % 30], final: false, counts: true }));
  const out = projectSeason(games, buildStats(games), buildPredictions(games), 50);
  assert.equal(Object.keys(out).length, 30);
  assert.ok(Math.abs(Object.values(out).reduce((n, t) => n + t.playoffs, 0) - 16) < 1e-9);
});

test('缺陣影響：換隊前、第一次上場前、數據還沒到的比賽都不算缺陣', () => {
  const g = (id, day, home, away, hs, as, more) => ({ id, time: `2026-11-${day}T10:00:00Z`, home, away, hs, as, final: true, counts: true, ab: [1], aq: [0, 0, 0, 0], hq: [0, 0, 0, 0], ...more });
  const games = [
    g(1, '01', 'LAL', 'NYK', 90, 80), // 他還在 BOS，不算湖人缺陣
    g(2, '02', 'BOS', 'NYK', 90, 80),
    g(3, '05', 'LAL', 'NYK', 100, 90), // 有打 +10
    g(4, '07', 'NYK', 'LAL', 100, 94), // 沒打 −6
    g(5, '09', 'LAL', 'BOS', 104, 100), // 有打 +4
    g(6, '11', 'LAL', 'BOS', 80, 100, { ab: undefined }), // 數據還沒到
    g(7, '12', 'LAL', 'BOS', 80, 100, { counts: false }),
  ];
  const row = (i, team) => ({ g: games[i], team });
  const x = withWithout(games, buildStats(games), 'LAL', [row(1, 'BOS'), row(2, 'LAL'), row(4, 'LAL')]);
  assert.deepEqual([x.on.w, x.on.l, x.on.diff], [2, 0, 7]);
  assert.deepEqual([x.off.w, x.off.l, x.off.diff], [0, 1, -6]);
  assert.equal(x.gap, 13);
  assert.equal(x.few, true);
  assert.equal(withWithout(games, buildStats(games), 'NYK', [row(2, 'LAL')]), null);
});

test('看球推薦：五五波、強隊、四位球星是滿分；一面倒又沒有球星是 0 分，主客對調分數不變', () => {
  assert.equal(watchScore(0.5, [1650, 1700], 5).total, 100);
  assert.equal(watchScore(0.9, [1400, 1350], 0).total, 0);
  assert.equal(watchScore(0.3, [1500, 1600], 2).total, watchScore(0.7, [1600, 1500], 2).total);
});

test('球星名單只取場均最高的人，出賽不到 5 場不算', () => {
  const p = (id, gp, pts) => ({ id, gp, pts, reb: 0, ast: 0 });
  const list = starList([p(1, 4, 400), ...Array.from({ length: 40 }, (_, i) => p(i + 2, 10, 100 + i))]);
  assert.equal(list.length, 30);
  assert.equal(list[0].id, 41);
  assert.ok(!list.some((x) => x.id === 1));
});

test('七戰四勝：實力相同時主場多的稍微占優勢，實力差越多晉級機率越高，而且比單場更懸殊', () => {
  const even = seriesWin(0), up = seriesWin(100);
  assert.ok(even > 0.5 && even < 0.56);
  assert.ok(up > 1 / (1 + 10 ** (-100 / 400)) && up < 1);
  assert.ok(Math.abs(seriesWin(2000) - 1) < 1e-3 && seriesWin(-2000) < 1e-3);
  // 用另一種算法核對：假設 7 場都打完，贏 4 場以上的機率
  const p = (d) => 1 / (1 + 10 ** (-d / 400)), each = [1, 1, 0, 0, 1, 0, 1].map((h) => p(100 + (h ? 40 : -40)));
  let all = 0;
  for (let m = 0; m < 128; m++) { let q = 1, w = 0; each.forEach((x, i) => { const hit = m >> i & 1; w += hit; q *= hit ? x : 1 - x; }); if (w >= 4) all += q; }
  assert.ok(Math.abs(all - up) < 1e-9);
});

test('第一輪對戰：1 對 8、2 對 7、3 對 6、4 對 5，第 7、8 種子的機率各加起來是 1', () => {
  const order = IDS.slice(0, 15), f = firstRound(order, {});
  assert.deepEqual([f.one.high, f.two.high, f.three.high, f.four.high], order.slice(0, 4));
  assert.deepEqual([f.three.foes[0].id, f.four.foes[0].id], [order[5], order[4]]);
  for (const s of [f.one, f.two]) assert.ok(Math.abs(s.foes.reduce((n, x) => n + x.p, 0) - 1) < 1e-9);
  assert.deepEqual(f.two.foes.map((x) => x.id).sort(), order.slice(6, 8).sort());
  assert.ok(!f.one.foes.some((x) => order.indexOf(x.id) < 6));
});

test('晉級機率：每次模擬剛好 8、4、2、1 隊往前走，而且越後面的機率不會越高', () => {
  const games = IDS.map((home, i) => ({ id: i, time: `2027-01-${String(i % 28 + 1).padStart(2, '0')}T10:00:00Z`, home, away: IDS[(i + 7) % 30], final: false, counts: true }));
  const out = Object.values(projectSeason(games, buildStats(games), buildPredictions(games), 50)), total = (k) => out.reduce((n, t) => n + t[k], 0);
  for (const [k, n] of [['second', 8], ['semis', 4], ['finals', 2], ['champ', 1]]) assert.ok(Math.abs(total(k) - n) < 1e-9, k);
  for (const t of out) assert.ok(t.playoffs >= t.second && t.second >= t.semis && t.semis >= t.finals && t.finals >= t.champ);
});

test('近期爆發榜：平常不含最近 5 場；只是多打幾分鐘不算進步；場次或時間太少不列；看得出中間停賽', () => {
  // 每場 [編號, 分鐘, 投進, 出手, 三分進, 三分出手, 罰球進, 罰球出手, 進攻籃板, 籃板, 助攻, 抄截, 阻攻, 失誤, 得分, 正負值]
  const game = (id, min, pts) => [id, min, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, pts, 0];
  const make = (id, n, min, pts, min5, pts5) => ({ id, gp: n + 5, min: n * min + 5 * min5, pts: n * pts + 5 * pts5, ...Object.fromEntries(['fgm', 'fga', 'ftm', 'fta', 'reb', 'ast', 'stl', 'blk', 'tov'].map((k) => [k, 0])), r: [...Array(5).fill(0).map((_, i) => game(i, min, pts)), ...Array(5).fill(0).map((_, i) => game(i + 5, min5, pts5))] });
  const day = (id) => new Date(Date.UTC(2026, 10, 1 + id * 2 + (id >= 5 ? 20 : 0))).toISOString();
  const out = formList([make(1, 10, 30, 15, 30, 25), make(2, 10, 24, 12, 36, 18), make(3, 9, 30, 15, 30, 25), make(4, 10, 15, 8, 30, 20), make(5, 10, 30, 20, 30, 10), make(6, 10, 30, 20, 10, 10)], day);
  assert.deepEqual(out.map((x) => x.p.id), [1, 2, 5]);
  assert.ok(Math.abs(out[0].change - 10) < 1e-9 && Math.abs(out[1].change) < 1e-9 && Math.abs(out[2].change + 10) < 1e-9);
  assert.equal(out[1].more, 12);
  assert.equal(out[0].base.pts / out[0].base.gp, 15);
  assert.equal(out[0].rest, 22);
});

test('手機版短名：只留名；同名加姓的字母到分得出來；縮寫名、單名照常', () => {
  const out = (...names) => [...shortNames(names).values()];
  assert.deepEqual(out('LeBron James', 'P.J. Washington', "De'Aaron Fox", 'Karl-Anthony Towns', 'Nene'), ['LeBron', 'P.J.', "De'Aaron", 'Karl-Anthony', 'Nene']);
  assert.deepEqual(out('Anthony Davis', 'Anthony Gill', 'Trae Young'), ['Anthony D.', 'Anthony G.', 'Trae']);
  assert.deepEqual(out('Jalen Williams', 'Jalen Wilson'), ['Jalen Will.', 'Jalen Wils.']);
  assert.deepEqual(out('Gary Payton', 'Gary Payton II'), ['Gary Payton', 'Gary Payton II']);
});

test('算進傷兵後的勝率：缺人較多的一隊下降，兩隊一樣就不變', () => {
  assert.equal(injuryOdds(0.5, 2, 2), 0.5);
  assert.ok(Math.abs(injuryOdds(0.5, 0, 5) - 0.366) < 0.005); // 主隊少 5 分
  assert.ok(Math.abs(injuryOdds(0.5, 5, 0) - 0.634) < 0.005);
  assert.ok(injuryOdds(0.95, 0, 30) > 0 && injuryOdds(0.95, 30, 0) < 1);
});

test('開賽前的兩種勝率：只算三天內還沒開打的比賽，出賽存疑不扣分', () => {
  const now = Date.parse('2027-01-02T04:00:00Z');
  const g = (id, hours) => ({ id, time: new Date(now + hours * 36e5).toISOString(), away: 'NYK', home: 'BOS', counts: true });
  const games = [g(1, -1), g(2, 5), g(3, 100)], players = [{ id: 7, name: 'Big Star', team: 'BOS', gp: 30, tg: 30, min: 1080, last: '2026-12-30' }];
  const home = new Map([[1, 0.6], [2, 0.6], [3, 0.6]]), feed = (status) => [{ id: 7, team: 'BOS', name: 'Big Star', status, back: '', game: '' }];
  const run = (status) => pregameOdds(games, { home, feed: feed(status), players, dpm: [{ name: 'Big Star', team: 'BOS', dpm: 6 }], now });
  assert.deepEqual([...run('out').keys()], [2]);
  const w = run('out').get(2);
  assert.equal(w.p, 0.6);
  assert.equal(w.q, Math.round(injuryOdds(0.6, 0, 6) * 100) / 100); // (6 + 2) × 36 ÷ 48 = 6 分
  assert.equal(w.at, new Date(now).toISOString());
  assert.equal(run('gtd').get(2).q, 0.6);
});

test('比較兩種勝率：只算打完而且有賽前紀錄的比賽', () => {
  const games = [
    { final: true, hs: 100, as: 90, w: { p: 0.4, q: 0.6 } },
    { final: true, hs: 90, as: 100, w: { p: 0.7, q: 0.5 } }, // 剛好 50% 時沿用原本看好的隊
    { final: true, hs: 90, as: 100 }, { final: false, w: { p: 0.5, q: 0.5 } },
  ];
  const r = compareOdds(games);
  assert.equal(r.n, 2);
  assert.equal(r.flips, 1);
  assert.deepEqual([r.plain.hit, r.hurt.hit], [0, 1]);
  assert.ok(Math.abs(r.plain.miss - (0.36 + 0.49) / 2) < 1e-9 && Math.abs(r.hurt.miss - (0.16 + 0.25) / 2) < 1e-9);
});
