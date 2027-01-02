// 球隊資料與計算：只負責算數字，不碰畫面
export const TEAMS = {
  CLE: ['騎士', '東區', '#860038'], NYK: ['尼克', '東區', '#006BB6'], BOS: ['塞爾提克', '東區', '#007A33'], DET: ['活塞', '東區', '#1D42BA'], ORL: ['魔術', '東區', '#0077C0'],
  MIL: ['公鹿', '東區', '#00471B'], ATL: ['老鷹', '東區', '#D0282C'], MIA: ['熱火', '東區', '#98002E'], PHI: ['七六人', '東區', '#006BB6'], TOR: ['暴龍', '東區', '#CE1141'],
  CHI: ['公牛', '東區', '#CE1141'], IND: ['溜馬', '東區', '#002D62'], CHA: ['黃蜂', '東區', '#1D1160'], BKN: ['籃網', '東區', '#000000'], WAS: ['巫師', '東區', '#002B5C'],
  OKC: ['雷霆', '西區', '#007AC1'], DEN: ['金塊', '西區', '#0E2240'], SAS: ['馬刺', '西區', '#000000'], HOU: ['火箭', '西區', '#CE1141'], LAL: ['湖人', '西區', '#552583'],
  MIN: ['灰狼', '西區', '#0C2340'], PHX: ['太陽', '西區', '#1D1160'], GSW: ['勇士', '西區', '#1D428A'], POR: ['拓荒者', '西區', '#D0282C'], DAL: ['獨行俠', '西區', '#00538C'],
  MEM: ['灰熊', '西區', '#5D76A9'], LAC: ['快艇', '西區', '#C8102E'], SAC: ['國王', '西區', '#5A2D81'], UTA: ['爵士', '西區', '#002B5C'], NOP: ['鵜鶘', '西區', '#0C2340'],
};
export const IDS = Object.keys(TEAMS);
export const nameOf = (id) => TEAMS[id]?.[0] ?? String(id).replace(/[^\w-]/g, '');
export const colorOf = (id) => TEAMS[id]?.[2] ?? '#1E40AF';
export const sum = (a) => a.reduce((x, y) => x + y, 0);

// 開賽時間換成台灣日期，例如 2026-12-28
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (time) => dayFmt.format(new Date(time));

// 美國當地比賽日（第幾天），用來判斷是不是連兩天出賽
const usFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const usDay = (time) => Date.parse(usFmt.format(new Date(time))) / 864e5;

// 進階戰績：全部由每場比分算出來
function details(t) {
  const rec = (test) => { const a = t.list.filter(test), w = a.filter((x) => x.win).length; return { w, l: a.length - w, n: a.length, pct: a.length ? w / a.length : 0 }; };
  const hasQ = t.list.filter((x) => [...x.q.slice(0, 4), ...x.p.slice(0, 4)].every((v) => v != null));
  const half = (x) => sum(x.q.slice(0, 2)) - sum(x.p.slice(0, 2));
  const withQ = new Set(hasQ);
  t.homeRec = rec((x) => x.home); t.awayRec = rec((x) => !x.home);
  t.close = rec((x) => Math.abs(x.mine - x.theirs) <= 5);
  t.b2b = rec((x) => x.b2b);
  t.vs = { 東區: rec((x) => TEAMS[x.foe][1] === '東區'), 西區: rec((x) => TEAMS[x.foe][1] === '西區') }; // 只供參考，實測列入評分不會更準
  t.against = (id) => rec((x) => x.foe === id);
  t.ahead = rec((x) => withQ.has(x) && half(x) > 0); t.behind = rec((x) => withQ.has(x) && half(x) < 0);
  t.quarters = [0, 1, 2, 3].map((i) => {
    const n = hasQ.length || 1, f = sum(hasQ.map((x) => x.q[i])) / n, a = sum(hasQ.map((x) => x.p[i])) / n;
    return { f, a, net: f - a };
  });
  t.streak = 0;
  for (const x of [...t.list].reverse()) { if (t.streak && x.win !== t.streak > 0) break; t.streak += x.win ? 1 : -1; }
}

export function buildStats(games) {
  const box = {};
  const s = Object.fromEntries(IDS.map((id) => [id, { id, w: 0, l: 0, pf: 0, pa: 0, cw: 0, cl: 0, log: [], list: [], beat: {}, lastDay: null }]));
  for (const g of games) {
    if (!g.final || !s[g.away] || !s[g.home]) continue;
    const day = usDay(g.time);
    const b2b = Object.fromEntries([g.away, g.home].map((id) => [id, day - s[id].lastDay === 1]));
    s[g.away].lastDay = s[g.home].lastDay = day;
    if (!g.counts) continue;
    if (g.ab && g.hb) { (box[g.away] ??= []).push([g.ab, g.hb]); (box[g.home] ??= []).push([g.hb, g.ab]); }
    const same = TEAMS[g.away][1] === TEAMS[g.home][1];
    for (const [me, foe, mine, theirs] of [[g.away, g.home, g.as, g.hs], [g.home, g.away, g.hs, g.as]]) {
      const t = s[me], win = mine > theirs;
      win ? t.w++ : t.l++;
      if (same) win ? t.cw++ : t.cl++;
      t.pf += mine; t.pa += theirs; t.log.push(win);
      t.list.push({ win, foe, mine, theirs, home: me === g.home, q: me === g.home ? g.hq : g.aq, p: me === g.home ? g.aq : g.hq, b2b: b2b[me] });
      if (win) t.beat[foe] = (t.beat[foe] || 0) + 1;
    }
  }
  for (const t of Object.values(s)) {
    const n = t.w + t.l;
    t.n = n; t.pct = n ? t.w / n : 0; t.cpct = t.cw + t.cl ? t.cw / (t.cw + t.cl) : 0;
    t.ppg = n ? t.pf / n : 0; t.opp = n ? t.pa / n : 0; t.net = t.ppg - t.opp;
    const last = t.log.slice(-10);
    t.w10 = last.filter(Boolean).length; t.l10 = last.length - t.w10;
    const ten = t.list.slice(-10);
    t.net10 = ten.length ? sum(ten.map((x) => x.mine - x.theirs)) / ten.length : 0;
    details(t);
    t.four = fourOf(box[t.id] || []); // 沒有球員數據時是 null
  }
  return s;
}

// 排名：先比勝率；同勝率依序比互相對戰、分區內勝率、淨勝分（NBA 正式規則更複雜）
export function standings(stats, conf) {
  const list = IDS.filter((id) => TEAMS[id][1] === conf).map((id) => stats[id]);
  const h2h = (t) => {
    const tied = list.filter((o) => o !== t && o.pct === t.pct);
    const w = sum(tied.map((o) => t.beat[o.id] || 0)), l = sum(tied.map((o) => o.beat[t.id] || 0));
    return w + l ? w / (w + l) : 0.5;
  };
  const key = new Map(list.map((t) => [t, h2h(t)]));
  list.sort((a, b) => b.pct - a.pct || key.get(b) - key.get(a) || b.cpct - a.cpct || b.net - a.net);
  return list.map((t, i) => ({ ...t, rank: i + 1, gb: ((list[0].w - t.w) + (t.l - list[0].l)) / 2 }));
}

// 賽前勝率預測（Elo 評分）：每隊從 1500 分開始，贏球加分、輸球扣分，贏強隊或大勝加得多
export const ELO = { k: 20, home: 40, b2b: 25, warmup: 10 }; // 主場加 40 分，連兩天出賽扣 25 分，每隊打滿 10 場才計入成績單
export const TOSS_UP = 0.6; // 勝率不到 60% 的比賽，實測和丟銅板差不多，標成五五波

export function buildPredictions(games, options = {}) {
  const config = { ...ELO, ...options };
  const rating = {}, lastDay = {}, played = {}, home = new Map(), rest = new Map(), track = {}; // track：每隊每場打完後的分數，畫走勢圖用； home：比賽編號 → 主隊賽前勝率
  const score = { all: [0, 0], sure: [0, 0], toss: [0, 0] }; // [猜對, 總場數]
  for (const g of games) { // games 已依時間排序，所以每場只用得到賽前的資料
    if (g.postponed || !TEAMS[g.home] || !TEAMS[g.away]) continue;
    const day = usDay(g.time), r = (id) => rating[id] ?? 1500;
    const tired = (id) => day - lastDay[id] === 1 ? config.b2b : 0;
    const diff = r(g.home) - r(g.away) + config.home - tired(g.home) + tired(g.away);
    const p = 1 / (1 + 10 ** (-diff / 400));
    home.set(g.id, p);
    rest.set(g.id, [day - lastDay[g.away], day - lastDay[g.home]]); // 兩隊距離上一場幾天，1 代表連兩天出賽
    lastDay[g.home] = lastDay[g.away] = day;
    if (!g.final) continue;
    const win = g.hs > g.as;
    if (Math.min(played[g.home] || 0, played[g.away] || 0) >= config.warmup) {
      const hit = p > 0.5 === win ? 1 : 0;
      for (const k of ['all', Math.max(p, 1 - p) >= TOSS_UP ? 'sure' : 'toss']) { score[k][0] += hit; score[k][1]++; }
    }
    const margin = Math.abs(g.hs - g.as);
    const step = config.k * (margin + 3) ** 0.8 / (7.5 + 0.006 * (win ? diff : -diff)) * ((win ? 1 : 0) - p);
    rating[g.home] = r(g.home) + step; rating[g.away] = r(g.away) - step;
    for (const id of [g.home, g.away]) (track[id] ??= []).push({ day: dayOf(g.time), r: rating[id] });
    played[g.home] = (played[g.home] || 0) + 1; played[g.away] = (played[g.away] || 0) + 1;
  }
  return { home, score, rest, rating, track };
}

// 實力分的現況：目前幾分、聯盟第幾、最近 span 場變多少、本季最高和最低
export function powerTable(track, span = 10) {
  const rows = IDS.map((id) => {
    const all = [1500, ...(track[id] || []).map((x) => x.r)], now = all.at(-1);
    return { id, now, all, n: all.length - 1, change: now - all[Math.max(0, all.length - 1 - span)], high: Math.max(...all), low: Math.min(...all) };
  });
  const order = [...rows].sort((a, b) => b.now - a.now);
  for (const t of rows) t.rank = order.indexOf(t) + 1;
  return rows.sort((a, b) => b.change - a.change);
}

// 缺陣影響：同一隊「他有打」和「他沒打」的比賽分開算
// rows：他本季有上場的比賽，依時間排序，每筆 { g, team }。只從他最近一次加入這隊後的第一場算起，換隊前和還沒來的比賽都不算缺陣
export function withWithout(games, stats, team, rows) {
  let i = rows.length;
  while (i && rows[i - 1].team === team) i--;
  const here = rows.slice(i);
  if (!here.length) return null;
  const played = new Set(here.map((x) => x.g.id)), from = here[0].g.time;
  const all = games.filter((g) => g.final && g.counts && (g.ab || played.has(g.id)) && g.time >= from && (g.home === team || g.away === team)); // 沒有 ab＝球員數據還沒到，不能當成缺陣
  const total = (list) => {
    const n = list.length, me = list.map((g) => g.home === team ? { diff: g.hs - g.as, foe: g.away } : { diff: g.as - g.hs, foe: g.home }), w = me.filter((x) => x.diff > 0).length;
    return { n, w, l: n - w, pct: n ? w / n : 0, diff: n ? sum(me.map((x) => x.diff)) / n : 0, foe: n ? sum(me.map((x) => stats[x.foe].pct)) / n : 0 };
  };
  const on = total(all.filter((g) => played.has(g.id))), off = total(all.filter((g) => !played.has(g.id)));
  return { on, off, gap: on.diff - off.diff, few: Math.min(on.n, off.n) < FEW };
}
export const FEW = 10; // 有打或沒打不到 10 場，只能參考

// 看球推薦：滿分 100 = 接近程度 40 + 兩隊實力 30 + 球星 30。只管好不好看，和誰會贏無關
// p：主隊賽前勝率（五五波 40 分，一面倒到 85% 以上 0 分）；ratings：兩隊實力分（平均 1400 以下 0 分，1650 以上 30 分）；stars：預計會上場的球星人數（4 人以上 30 分）
export function watchScore(p, ratings, stars) {
  const part = (v) => Math.max(0, Math.min(1, v));
  const close = 40 * part(1 - Math.abs(p - 0.5) / 0.35), strong = 30 * part((sum(ratings) / 2 - 1400) / 250), star = 30 * part(stars / 4);
  return { close, strong, star, total: Math.round(close + strong + star) };
}
export const STARS = 30;
// 球星：場均得分＋籃板＋助攻最高的 30 人，至少出賽 5 場
export const starList = (players) => players.filter((p) => p.gp >= 5).map((p) => ({ p, v: (p.pts + p.reb + p.ast) / p.gp })).sort((a, b) => b.v - a.v).slice(0, STARS).map((x) => x.p);

// 近期爆發榜：最近 5 場和「這 5 場以前」的自己比
// 表現分＝得分＋籃板＋助攻＋抄截＋阻攻－失誤－投籃沒進－罰球沒進（聯盟常用的 EFF）
// 先換算成「和平常一樣的上場時間」再比，單純多打幾分鐘不會算成進步
// timeOf：比賽編號 → 開賽時間。p.r 是近 10 場明細：[比賽編號, 分鐘, 投進, 出手, 三分進, 三分出手, 罰球進, 罰球出手, 進攻籃板, 籃板, 助攻, 抄截, 阻攻, 失誤, 得分, 正負值]
export const HOT = { span: 5, base: 10, baseMin: 20, nowMin: 15, gap: 4, min: 5, rest: 14 };
const LINE = { fgm: 2, fga: 3, ftm: 6, fta: 7, reb: 9, ast: 10, stl: 11, blk: 12, tov: 13, pts: 14 };
export function formList(players, timeOf) {
  const eff = (t) => t.pts + t.reb + t.ast + t.stl + t.blk - t.tov - (t.fga - t.fgm) - (t.fta - t.ftm), out = [];
  for (const p of players) {
    const last = (p.r || []).slice(-HOT.span), n = p.gp - HOT.span;
    if (last.length < HOT.span || n < HOT.base) continue;
    const now = { gp: HOT.span, min: sum(last.map((x) => x[1])), ...Object.fromEntries(Object.entries(LINE).map(([k, i]) => [k, sum(last.map((x) => x[i]))])) };
    const base = { gp: n, ...Object.fromEntries(['min', ...Object.keys(LINE)].map((k) => [k, p[k] - now[k]])) }; // 平常＝整季減掉這 5 場
    const usual = base.min / n, lately = now.min / HOT.span;
    if (usual < HOT.baseMin || lately < HOT.nowMin) continue;
    const days = p.r.slice(-HOT.span - 1).map((x) => Date.parse(timeOf(x[0])) / 864e5); // 多看一場，才知道這 5 場之前是不是停了很久
    out.push({ p, now, base, change: (eff(now) / now.min - eff(base) / base.min) * usual, more: lately - usual, rest: Math.round(Math.max(...days.slice(1).map((d, i) => d - days[i]))) });
  }
  return out.sort((a, b) => b.change - a.change);
}

// 賽季末預估：把剩下的例行賽照賽前勝率模擬很多次，統計每隊最後的勝場和名次
// DRIFT：每次模擬時讓各隊實力隨機高低一點，代表之後的傷兵、交易和狀態變化（本季回測，80% 範圍約有 82% 命中）
const DRIFT = 60;
const chanceOf = (d) => 1 / (1 + 10 ** (-d / 400)); // 實力分差 d 的單場勝率
// 七戰四勝：排名高的隊在第 1、2、5、7 場主場。d 是排名高的隊減排名低的隊的實力分，回傳排名高的隊晉級機率
const HOSTS = [1, 1, 0, 0, 1, 0, 1];
export function seriesWin(d) {
  const home = chanceOf(d + ELO.home), away = chanceOf(d - ELO.home);
  let at = [1, 0, 0, 0], win = 0; // at[w]：排名高的隊目前贏 w 場、而且系列賽還沒結束的機率
  HOSTS.forEach((host, i) => {
    const p = host ? home : away, next = [0, 0, 0, 0];
    at.forEach((v, w) => { // 打第 i + 1 場之前，輸了 i − w 場
      if (!v) return;
      if (w === 3) win += v * p; else next[w + 1] += v * p;
      if (i - w < 3) next[w] += v * (1 - p);
    });
    at = next;
  });
  return win;
}
// 照目前排名，季後賽第一輪誰打誰。order：某一區 15 隊的名次順序；rating：各隊實力分
// 第 7、8 種子要打附加賽才知道，所以列出每一隊拿到的機率，再依機率加權算系列賽
export function firstRound(order, rating) {
  const r = (id) => rating[id] ?? 1500, duel = (h, a) => chanceOf(r(h) - r(a) + ELO.home), [a, b, c, d] = order.slice(6, 10);
  const ab = duel(a, b), cd = duel(c, d), eight = { [a]: 0, [b]: 0, [c]: 0, [d]: 0 };
  for (const [lost, p] of [[a, 1 - ab], [b, ab]]) for (const [alive, q] of [[c, cd], [d, 1 - cd]]) { // 7 對 8 的輸家在主場打 9 對 10 的贏家
    const w = duel(lost, alive);
    eight[lost] += p * q * w; eight[alive] += p * q * (1 - w);
  }
  const series = (high, foes) => ({ high, foes: Object.entries(foes).map(([id, p]) => ({ id, p })).sort((x, y) => y.p - x.p), win: sum(Object.entries(foes).map(([id, p]) => p * seriesWin(r(high) - r(id)))) });
  return { one: series(order[0], eight), four: series(order[3], { [order[4]]: 1 }), two: series(order[1], { [a]: ab, [b]: 1 - ab }), three: series(order[2], { [order[5]]: 1 }) };
}
export function projectSeason(games, stats, pred, times = 3000) {
  let seed = 20261230; // 固定亂數，同一份資料每次打開結果都一樣
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, bell = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  let seed2 = 20270418; // 季後賽另外用一組亂數，例行賽預估的數字才不會跟著變
  const luck2 = () => (seed2 = seed2 * 16807 % 2147483647) / 2147483647;
  const beat = chanceOf, at = new Map(IDS.map((id, i) => [id, i])), base = IDS.map((id) => pred.rating[id] ?? 1500);
  const left = games.filter((g) => !g.final && !g.postponed && g.counts && TEAMS[g.home] && TEAMS[g.away]).map((g) => { const p = pred.home.get(g.id); return [at.get(g.home), at.get(g.away), 400 * Math.log10(p / (1 - p))]; });
  const out = IDS.map((id) => ({ id, left: 0, wins: [], ranks: 0, top6: 0, playin: 0, playoffs: 0, second: 0, semis: 0, finals: 0, champ: 0 }));
  for (const [h, a] of left) { out[h].left++; out[a].left++; }
  const confs = ['東區', '西區'].map((c) => IDS.map((id, i) => i).filter((i) => TEAMS[IDS[i]][1] === c));
  for (let k = 0; k < times; k++) {
    const shift = IDS.map(() => DRIFT * bell()), won = IDS.map((id) => stats[id].w);
    for (const [h, a, d] of left) won[rnd() < beat(d + shift[h] - shift[a]) ? h : a]++;
    const series = (h, a) => luck2() < seriesWin(base[h] + shift[h] - base[a] - shift[a]) ? h : a, kings = [];
    for (const list of confs) {
      const luck = new Map(list.map((i) => [i, rnd()])), order = [...list].sort((x, y) => won[y] - won[x] || luck.get(x) - luck.get(y)); // 同勝場用抽籤決定先後
      order.forEach((i, r) => { out[i].wins.push(won[i]); out[i].ranks += r + 1; if (r < 6) { out[i].top6++; out[i].playoffs++; } else if (r < 10) out[i].playin++; });
      // 附加賽：7 對 8，贏的晉級；輸的再和 9 對 10 的贏家搶最後一席，都在排名高的主場打
      const duel = (h, a) => rnd() < beat(base[h] + shift[h] - base[a] - shift[a] + ELO.home) ? [h, a] : [a, h];
      const [in7, lost] = duel(order[6], order[7]), [alive] = duel(order[8], order[9]), [in8] = duel(lost, alive);
      out[in7].playoffs++; out[in8].playoffs++;
      // 季後賽：1 對 8 的贏家打 4 對 5 的贏家，2 對 7 的贏家打 3 對 6 的贏家；種子高的有主場優勢
      const seeds = [...order.slice(0, 6), in7, in8], meet = (x, y) => seeds.indexOf(x) < seeds.indexOf(y) ? series(x, y) : series(y, x);
      const next = [[0, 7], [3, 4], [1, 6], [2, 5]].map(([x, y]) => meet(seeds[x], seeds[y])), last = [meet(next[0], next[1]), meet(next[2], next[3])], king = meet(...last);
      for (const i of next) out[i].second++;
      for (const i of last) out[i].semis++;
      out[king].finals++; kings.push(king);
    }
    const [e, w] = kings; // 總冠軍賽：勝場多的有主場優勢，一樣多就抽籤
    out[won[e] > won[w] || (won[e] === won[w] && luck2() < 0.5) ? series(e, w) : series(w, e)].champ++;
  }
  const pick = (a, p) => a[Math.round(p * (a.length - 1))];
  return Object.fromEntries(out.map((t) => {
    const w = t.wins.sort((a, b) => a - b), n = stats[t.id].n + t.left, avg = sum(w) / times;
    return [t.id, { id: t.id, left: t.left, games: n, avg, w: Math.round(avg), l: n - Math.round(avg), low: pick(w, 0.1), high: pick(w, 0.9), rank: t.ranks / times, top6: t.top6 / times, playin: t.playin / times, playoffs: t.playoffs / times, ...Object.fromEntries(['second', 'semis', 'finals', 'champ'].map((k) => [k, t[k] / times])) }];
  }));
}

// 剩餘賽程強度：把每隊還沒打完的例行賽對手找出來，平均他們目前的勝率，越高代表越難（同一個對手剩兩場就算兩次）
// games 一定要是整季的，否則對手勝率會算錯；rest 來自 buildPredictions，1 代表連兩天出賽
export const SEASON = 82; // 每隊例行賽場數，用來檢查有沒有漏掉還沒改期的比賽
export function restSchedule(games, stats, rest) {
  const out = Object.fromEntries(IDS.map((id) => [id, { id, left: 0, foes: 0, strong: 0, home: 0, away: 0, b2b: 0 }]));
  for (const g of games) {
    if (g.final || g.postponed || !g.counts || !stats[g.home] || !stats[g.away]) continue;
    const [da, dh] = rest.get(g.id) || [];
    for (const [me, foe, side, days] of [[g.away, g.home, 'away', da], [g.home, g.away, 'home', dh]]) {
      const t = out[me];
      t.left++; t[side]++; t.foes += stats[foe].pct;
      if (stats[foe].pct >= 0.5) t.strong++;
      if (days === 1) t.b2b++;
    }
  }
  // missing：已打加剩下不到 82 場，差的就是延期後還沒排新日期的比賽
  return Object.values(out).map((t) => ({ ...t, sos: t.left ? t.foes / t.left : null, missing: SEASON - stats[t.id].n - t.left }))
    .sort((a, b) => (b.sos ?? -1) - (a.sos ?? -1) || b.away - a.away);
}

// 賽前評分表：公式照「NBA 賽前量化評分模板」試算表，回傳客隊分數，主隊一律是 10 減客隊
const clamp = (v) => Math.max(0, Math.min(10, v));
export const FACTORS = [ // 四大要素：名稱、權重、每差多少（百分點）讓客隊加 1 分、是否越低越好
  { key: 'efg', name: '有效命中率 eFG%', weight: 0.1, step: 2 },
  { key: 'tov', name: '失誤率 TOV%', weight: 0.065, step: 2, low: true },
  { key: 'orb', name: '進攻籃板率 ORB%', weight: 0.05, step: 4 },
  { key: 'ftr', name: '罰球率 FTr', weight: 0.035, step: 6 },
];
export const WEIGHTS = { net: 0.35, four: 0.25, injury: 0.2, rest: 0.12, home: 0.08 };

// 體能的自動分數：試算表只寫原則，這裡訂成固定規則，可手動調整
export function restScore([away, home]) {
  if (away === 1 && home !== 1) return 2.5;
  if (home === 1 && away !== 1) return 5.5; // 本季主隊背靠背看不出明顯劣勢，只小扣
  const d = Math.min(away || 4, 4) - Math.min(home || 4, 4); // 多休一天加 0.5 分，最多 1 分
  return 5 + Math.max(-1, Math.min(1, d * 0.5));
}

// 主客場的自動分數：客隊的客場戰績對主隊的主場戰績，勝率每差 10% 差 1 分
// 場次少時戰績不可靠，所以兩邊各先加 5 勝 5 敗再算勝率
const steady = (rec) => (rec.w + 5) / (rec.n + 10);
export const courtScore = (awayRec, homeRec) => Math.round(clamp(5 + 5 * (steady(awayRec) - steady(homeRec))) * 10) / 10;

export const SURE = 2; // 明顯優勢的門檻。四大要素和淨效率有重疊，會放大分差，所以從原本的 1.8 提高（本季回測）
// away、home：{ net, net10 }；fa、fh：四大要素（可缺）；injury、rest、court：客隊分數
export function sheetScore(away, home, { fa = {}, fh = {}, injury = 5, rest = 5, court = 3.5 } = {}) {
  const mix = (t) => t.net * 0.65 + t.net10 * 0.35;
  const net = clamp(5 + (mix(away) - mix(home)) / 4);
  const factor = Object.fromEntries(FACTORS.map((f) => {
    const a = fa[f.key], h = fh[f.key];
    return [f.key, a == null || h == null ? 5 : clamp(5 + (f.low ? h - a : a - h) / f.step)];
  }));
  const four = sum(FACTORS.map((f) => f.weight * factor[f.key])) / WEIGHTS.four;
  const parts = { net, four, injury, rest, home: court };
  const total = sum(Object.entries(WEIGHTS).map(([k, w]) => w * parts[k]));
  const gap = Math.abs(10 - 2 * total);
  return { parts, factor, away: total, home: 10 - total, gap, level: gap >= SURE ? 2 : gap >= 0.8 ? 1 : 0 };
}

// 四大要素：由每場的 [投進, 出手, 三分進, 罰球出手, 進攻籃板, 防守籃板, 失誤] 加總後計算，單位是百分比
export function fourOf(rows) { // rows：[[自己, 對手], …]
  if (!rows.length) return null;
  const t = (side, i) => sum(rows.map((r) => r[side][i])), fga = t(0, 1);
  return { efg: (t(0, 0) + t(0, 2) / 2) / fga * 100, tov: t(0, 6) / (fga + 0.44 * t(0, 3) + t(0, 6)) * 100, orb: t(0, 4) / (t(0, 4) + t(1, 5)) * 100, ftr: t(0, 3) / fga * 100 };
}

// 用本季比賽回測評分表的自動項目（傷兵以 5 比 5 計；有球員數據時會算四大要素），一樣只用賽前資料
export function sheetRecord(games, rest, useFour = true) {
  const box = {};
  const m = {}, road = {}, court = {}, all = [0, 0], high = [0, 0], picks = new Map(); // picks：比賽編號 → 賽前看好哪隊、是否明顯優勢
  const add = (o, id, win) => { o[id] ??= { w: 0, n: 0 }; o[id].n++; if (win) o[id].w++; };
  const mean = (a) => a.length ? sum(a) / a.length : 0;
  const of = (id) => ({ net: mean(m[id] || []), net10: mean((m[id] || []).slice(-10)) });
  for (const g of games) {
    if (!g.final || !TEAMS[g.home] || !TEAMS[g.away]) continue;
    if (Math.min(m[g.home]?.length || 0, m[g.away]?.length || 0) >= 10) {
      const s = sheetScore(of(g.away), of(g.home), { rest: restScore(rest.get(g.id)), court: courtScore(road[g.away] || { w: 0, n: 0 }, court[g.home] || { w: 0, n: 0 }), fa: (useFour && fourOf(box[g.away] || [])) || {}, fh: (useFour && fourOf(box[g.home] || [])) || {} });
      const hit = s.home > s.away === g.hs > g.as ? 1 : 0;
      all[0] += hit; all[1]++;
      if (s.level === 2) { high[0] += hit; high[1]++; }
      picks.set(g.id, { team: s.home > s.away ? g.home : g.away, sure: s.level === 2 });
    }
    if (g.counts) { (m[g.home] ??= []).push(g.hs - g.as); (m[g.away] ??= []).push(g.as - g.hs); add(court, g.home, g.hs > g.as); add(road, g.away, g.as > g.hs); if (g.ab && g.hb) { (box[g.away] ??= []).push([g.ab, g.hb]); (box[g.home] ??= []).push([g.hb, g.ab]); } }
  }
  return { all, high, picks };
}

// 傷兵換算器：每名缺陣球員讓球隊少幾分 =（DPM − 替補水準）× 上場分鐘 ÷ 48
const REPLACEMENT = -2; // 頂替上場的人假設是替補水準，DPM 約 −2
export const outLoss = (outs, team) => sum(outs.filter((o) => o.team === team && Number.isFinite(o.dpm) && Number.isFinite(o.min)).map((o) => Math.max(0, (o.dpm - REPLACEMENT) * o.min / 48)));
// 缺陣一陣子後，球隊成績已經反映一部分影響：比例照淨效率的算法（本季 65%、近 10 場 35%）
// missed：這名球員已缺席的場數（連續到現在）、played：球隊本季已打場數、gp：他本季出賽場數（可不填）
// 有填 gp 時，本季部分改用「球隊場數 − 出賽場數」，季中斷斷續續缺席的也算得到
export function reflected(missed, played, gp) {
  if (!played) return 0;
  if (gp === 0) return 1; // 本季沒上過場，球隊成績本來就沒有他
  const season = Number.isFinite(gp) ? Math.max(missed, played - gp) : missed;
  return 0.65 * Math.min(1, season / played) + 0.35 * Math.min(1, missed / Math.min(10, played));
}
// 換成傷兵單項分：讓「少 1 分」對總分的影響，和淨效率項目差 1 分時相同（1/4 × 35% ÷ 20%）
export const injuryScore = (lossAway, lossHome) => clamp(5 + (lossHome - lossAway) / 4 * WEIGHTS.net / WEIGHTS.injury);

// ---- 自動傷兵名單怎麼扣分：網頁和更新程式（存賽前紀錄）共用，兩邊才會算出一樣的數字 ----
const nextDay = (day) => new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10);
// 編號用負數，以前存的換算器紀錄靠它對到人。reason：把受傷部位換成中文的函式，只有網頁要用
export const autoRoster = (feed, players, games, reason = () => '') => fillHurt(feed.filter((f) => TEAMS[f.team]).map((f) => ({ id: -f.id, team: f.team, name: f.name, reason: reason(f.part), status: f.status, since: '', back: f.back || (f.game && f.status === 'out' ? nextDay(f.game) : '') })), players, games).list;
export const outOn = (x, day) => x.status !== 'gtd' && day >= (x.since || '') && (x.status === 'season' || !x.back || day < x.back);
// x 要先填好 DPM 和分鐘。full：少幾分；left：扣掉球隊成績已經反映的部分
export function lossFor(x, games) {
  const done = games.filter((g) => g.final && g.counts && !g.postponed && (g.away === x.team || g.home === x.team));
  const missed = x.since ? done.filter((g) => dayOf(g.time) >= x.since).length : null; // 不知道從哪天開始缺，就不打折
  const full = outLoss([x], x.team);
  return { full, left: full * (1 - reflected(missed || 0, done.length, x.gp)), missed };
}

// ---- 算進傷兵後的勝率 ----
// 預期分差每 1 分約等於 19 點實力分：拿 2023–24 到 2025–26 三季 3,226 場（兩隊都打滿 10 場後）的實力分差對實際分差做迴歸，
// 三季分別是 20.4、18.8、18.0。只是換算，沒有驗證加進傷兵會比較準，所以原本的勝率照舊，兩個並排、存起來比較
const PER_POINT = 19;
export const injuryOdds = (p, lossAway, lossHome) => chanceOf(400 * Math.log10(p / (1 - p)) + PER_POINT * (lossAway - lossHome));

// 快開打的比賽，算出兩種主隊勝率：p 原本的、q 算進傷兵後的（只留到百分之一）、at 計算時間
// 傷兵名單說的是現在，太遠的比賽不準，所以只算三天內。home 來自 buildPredictions；dpm 是自動抓的，沒有的人用估計值
const SOON = 3 * 864e5;
export function pregameOdds(games, { home, feed, players, dpm = [], now }) {
  const find = playerFinder(players), real = dpmFinder(dpm), guess = estimateDpm(players, games), out = new Map();
  const list = autoRoster(feed, players, games).map((x) => ({ ...x, dpm: real(x)?.dpm ?? guess.get(find(x)?.id) })).map((x) => ({ x, left: lossFor(x, games).left }));
  const loss = (id, day) => sum(list.filter(({ x }) => x.team === id && outOn(x, day)).map((k) => k.left));
  for (const g of games) {
    const start = Date.parse(g.time), p = home.get(g.id);
    if (g.final || g.postponed || p == null || start <= now || start > now + SOON) continue;
    const day = dayOf(g.time), q = injuryOdds(p, loss(g.away, day), loss(g.home, day));
    out.set(g.id, { p: Math.round(p * 1000) / 1000, q: Math.round(q * 100) / 100, at: new Date(now).toISOString() });
  }
  return out;
}

// 比較兩種勝率準不準。hit：猜對幾場；miss：平均誤差分數（勝率和結果差距的平方，越低越準）；flips：兩種看好不同隊的場數
export function compareOdds(games) {
  const list = games.filter((g) => g.final && g.w), win = (g) => g.hs > g.as;
  const plain = (g) => g.w.p > 0.5, hurt = (g) => g.w.q === 0.5 ? plain(g) : g.w.q > 0.5; // 剛好 50% 就沿用原本看好的隊
  const score = (pick, key) => ({ hit: list.filter((g) => pick(g) === win(g)).length, miss: list.length ? sum(list.map((g) => (g.w[key] - (win(g) ? 1 : 0)) ** 2)) / list.length : null });
  return { n: list.length, flips: list.filter((g) => plain(g) !== hurt(g)).length, plain: score(plain, 'p'), hurt: score(hurt, 'q') };
}

// 模擬投注結算：單場是一場，過關是 legs 裡的每一場都要猜對
// 贏拿回 下注 × 賠率（過關是各場賠率相乘），任何一場輸就是 0；延期的那場賠率算 1，全部延期等於退回本金；還沒分出結果回傳 null
export const legsOf = (bet) => bet.legs || [bet];
export function settle(bet, find) {
  const rates = legsOf(bet).map((x) => {
    const g = find(x.game);
    if (!g) return null;
    if (g.postponed) return 1;
    if (!g.final) return null;
    return x.team === (g.hs > g.as ? g.home : g.away) ? x.odds : 0;
  });
  if (rates.includes(0)) return 0; // 過關只要錯一場就輸了，不用等其他場
  return rates.includes(null) ? null : bet.stake * rates.reduce((a, b) => a * b, 1);
}
// 過關單合不合規定：至少要有各場要求的關數。台灣運彩的例外：要過 3 關的比賽，搭到可單場買的比賽就不受限制
export function slipNeed(legs) {
  const need = Math.max(2, ...legs.map((x) => x.min));
  return need === 3 && legs.some((x) => x.min === 1) ? 2 : need;
}

// ---- 自動傷兵名單（BALLDONTLIE）和自己填的名單合併 ----
// 比對名字時忽略重音符號、大小寫和 Jr.、III 這類字尾
export const sameName = (a, b) => plain(a) === plain(b);
export const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z]/g, '');
export const TRADED = /^已交易/; // 傷勢寫「已交易」的是離隊紀錄，不跟自動名單比對

// 用球員數據自動填傷兵名單的平均分鐘、本季出賽場數、開始缺陣日。DPM 沒有來源，保留自己填的
const byName = (players) => { const m = new Map(); for (const p of players) { const k = plain(p.name); m.set(k, [...(m.get(k) || []), p]); } return m; };
export function playerFinder(players) { // 用名字找球員，同名時以同隊優先
  const m = byName(players);
  return (x) => { const a = m.get(plain(x.name)) || []; return a.find((p) => p.team === x.team) || a[0]; };
}
// whole：games 是不是整季都有。只有近 14 天時，缺陣較久的人會算成太晚的日期，所以不碰開始缺陣日
export function fillHurt(hurt, players, games, whole = true) {
  let changed = false;
  const find = playerFinder(players);
  const list = hurt.map((x) => {
    if (TRADED.test(x.reason || '')) return x;
    const p = find(x);
    if (!p) return x;
    const y = { ...x, min: Math.round(p.min / p.gp * 10) / 10, gp: p.team === x.team ? p.tg : 0 };
    if (whole && x.status !== 'gtd' && !x.gone && p.team === x.team) {
      const first = games.find((g) => g.ab && (g.away === x.team || g.home === x.team) && dayOf(g.time) > p.last); // 最後一次上場後，球隊的下一場
      if (first) y.since = dayOf(first.time);
    }
    if (y.min === x.min && y.gp === x.gp && y.since === x.since) return x;
    changed = true; return y;
  });
  return { list, changed };
}

// ---- 讀懂從 Databallr 複製的表格（使用者自己複製貼上，不自動抓）----
// 貼上的文字每格一行。每位球員有一行「隊 • 位置 • 年」：上一行是名字，下面依序是出賽、分鐘、OnBall%、DPM、ODPM、DDPM、得分…
// 表格裡 rTS% 也帶正負號，所以不能只看正負號：要連續三個都帶正負號，而且第一個 ≈ 後兩個相加（DPM = 進攻 + 防守），才確定是 DPM
const ABBR = { GS: 'GSW', SA: 'SAS', NY: 'NYK', NO: 'NOP', BRK: 'BKN', PHO: 'PHX', CHO: 'CHA', UTAH: 'UTA', WSH: 'WAS' };
const ROW = /^([A-Z]{2,4})\s*•.*?(\d{4})$/, SIGNED = /^([+-]\d{1,2}\.\d+|0\.0+)$/;
function dpmIn(cells) {
  for (let i = 0; i < cells.length; i++) {
    const v = [];
    for (let j = i; v.length < 3 && SIGNED.test(cells[j] || ''); j++) { v.push(+cells[j]); if (/^\d{1,3}$/.test(cells[j + 1] || '')) j++; } // 每個數字後面跟著一格百分位，跳過
    if (v.length === 3 && Math.abs(v[0] - v[1] - v[2]) < 0.16 && Math.abs(v[0]) <= 15) return v[0]; // 四捨五入最多差 0.1
  }
}
export function readDpms(text, year) { // 回傳 rows 讀到的人、bad 讀不到 DPM 的名字、old 其他球季的人數、total 表格總人數
  const t = String(text).split(/[\n\r\t]+/).map((x) => x.trim().replace(/[−–]/g, '-')).filter(Boolean), at = t.flatMap((x, i) => ROW.test(x) ? [i] : []);
  const rows = new Map(), bad = []; let old = 0;
  at.forEach((i, n) => {
    const [, team, y] = t[i].match(ROW), name = (t[i - 1] || '').slice(0, 40), id = ABBR[team] || team;
    if (!plain(name)) return;
    if (year && +y !== year) { old++; return; }
    const dpm = dpmIn(t.slice(i + 1, at[n + 1]));
    if (dpm === undefined) bad.push(name); else rows.set(`${plain(name)}|${id}`, { name, team: id, dpm });
  });
  const r = t.findIndex((x) => /^RECORDS$/i.test(x));
  return { rows: [...rows.values()], bad, old, total: r > 0 && /^\d+$/.test(t[r - 1]) ? +t[r - 1] : null };
}
// 分段貼上要累加：同一個人換成新的，其他人保留
export function addDpms(have, rows) {
  const names = new Set(rows.map((x) => plain(x.name)));
  return [...have.filter((x) => !names.has(plain(x.name))), ...rows];
}
// 用名字找貼上的 DPM。只有一位同名就用他（換隊也找得到）；兩人以上同名時一定要同隊，不猜
export function dpmFinder(list) {
  const m = byName(list);
  return (x) => { const a = m.get(plain(x.name)) || []; return a.length === 1 ? a[0] : a.find((p) => p.team === x.team); };
}

// 估計 DPM：先用公開的 BPM 2.0 係數（每 100 回合的基本數據 → 影響力，再讓全隊加總等於球隊淨勝分），
// 再用 50 名球員的真 DPM 校正（2026-12-30；留一驗證平均誤差約 1.0）。防守很難從基本數據看出來，所以只是估計
const BPM = { pts: [0.86, 0.86], fga: [-0.56, -0.78], fta: [-0.246, -0.343], m3: [0.389, 0.389], ast: [0.58, 1.034], tov: [-0.964, -0.964], orb: [0.613, 0.181], drb: [0.116, 0.181], stl: [1.369, 1.008], blk: [1.327, 0.703] }; // [後衛, 中鋒]
const FIT = { base: -1.31, bpm: 0.693, min: 0.0958, center: 0.826, shrink: 800 };
export function estimateDpm(players, games) {
  const t = {}, out = new Map();
  for (const g of games) {
    if (!g.ab || !g.hb || !g.counts) continue;
    for (const [id, b, margin] of [[g.away, g.ab, g.as - g.hs], [g.home, g.hb, g.hs - g.as]]) {
      const o = (t[id] ??= { n: 0, poss: 0, margin: 0, raw: 0, share: 0 });
      o.n++; o.margin += margin; o.poss += b[1] + 0.44 * b[3] - b[4] + b[6];
    }
  }
  const spot = (pos) => { const a = [...pos].filter((c) => 'GFC'.includes(c)).map((c) => ({ G: 1.6, F: 3.5, C: 4.8 })[c]); return a.length ? sum(a) / a.length : 3; };
  const rows = players.filter((p) => t[p.team] && p.min > 0).map((p) => {
    const o = t[p.team], poss = p.min * o.poss / (o.n * 48), k = (spot(p.pos || '') - 1) / 4, share = p.min / (o.n * 48);
    const raw = sum(Object.entries(BPM).map(([key, [a, b]]) => (a + (b - a) * k) * (key === 'drb' ? p.reb - p.orb : p[key]) / poss * 100));
    o.raw += raw * share; o.share += share;
    return { p, raw };
  });
  for (const { p, raw } of rows) {
    const o = t[p.team], bpm = raw + (o.margin / o.poss * 100 - o.raw) / o.share;
    const steady = (bpm * p.min - 2 * FIT.shrink) / (p.min + FIT.shrink); // 上場時間越少，越靠近替補水準
    const v = FIT.base + FIT.bpm * steady + FIT.min * p.min / p.gp + ((p.pos || '').includes('C') ? FIT.center : 0);
    out.set(p.id, Math.round(Math.max(REPLACEMENT, v) * 10) / 10); // 最低當作替補水準，缺陣不會變成加分
  }
  return out;
}

// 手機版球員數據表用的短名：只留「名」。同一份名單有人同名，就加上姓的開頭字母，加到分得出來為止；只有單名的照原樣。
// 想改成顯示姓，改 first 和 rest 這兩行就好
export function shortNames(names) {
  const all = [...new Set(names)];
  const first = (name) => name.trim().split(/\s+/)[0];
  const rest = (name) => name.trim().split(/\s+/).slice(1).join(' ');
  return new Map(all.map((name) => {
    const same = all.filter((x) => x !== name && first(x) === first(name)), last = rest(name);
    if (!same.length || !last) return [name, first(name)];
    for (let n = 1; n < last.split(' ')[0].length; n++) if (same.every((x) => rest(x).slice(0, n) !== last.slice(0, n))) return [name, `${first(name)} ${last.slice(0, n)}.`];
    return [name, name];
  }));
}

// ---- 進行中比賽的即時勝率 ----
// 想法：剩下的時間越少，目前的領先越有用；剩下的時間越多，賽前誰比較強越有用。
// 把「目前分差」除以「剩餘時間還可能變動的幅度」，再加上賽前勝率換算的強弱，轉成機率。
// spread = 19 是用本季 505 場、每節結束時的分差與最後輸贏估出來的（scripts/backtest-live.mjs 可重算）。
export const LIVE = { spread: 19, game: 2880, over: 300, quarter: 720 };
const bell = (z) => { // 常態分布累積機率
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z < 0 ? tail / 2 : 1 - tail / 2;
};
const unbell = (p) => { let lo = -6, hi = 6; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (bell(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
// pre：主隊賽前勝率；lead：主隊領先幾分；left：剩幾秒
export function winNow(pre, lead, left, spread = LIVE.spread) {
  const f = Math.max(left || (lead ? 1 : LIVE.over), 1) / LIVE.game; // 時間到又平手：還有一次延長賽
  return bell(lead / (spread * Math.sqrt(f)) + unbell(Math.min(0.99, Math.max(0.01, pre))) * Math.sqrt(f));
}
// 這一節還剩幾秒。官方時鐘優先；沒有的話，場上永遠是 5 個人，所以全隊上場秒數加起來除以 5 就是已經打了多久
// sure 是 false 表示兩種都拿不到，先當作這節打到一半
export function timeLeft(live, box) {
  const over = live.period > 4, length = over ? LIVE.over : LIVE.quarter;
  const before = over ? LIVE.game + (live.period - 5) * LIVE.over : (live.period - 1) * LIVE.quarter;
  let part = null;
  const c = live.clock?.match(/^(\d{1,2}):(\d{2})/);
  if (live.half) part = live.period >= 3 ? length : 0;
  else if (c) part = +c[1] * 60 + +c[2];
  else if (box) {
    const [a, b] = Object.values(box).map((rows) => sum(rows.map((r) => r[1])) / 5);
    const played = (a + b) / 2 - before;
    if (Math.abs(a - b) <= 10 && played >= -10 && played <= length + 10) part = Math.round(length - played);
  }
  const sure = part != null, left = Math.min(length, Math.max(0, sure ? part : length / 2));
  return { part: left, total: left + (over ? 0 : LIVE.game - before - length), sure };
}
// 勝率走勢：開賽前、每節結束時、現在。at 是已經打了幾秒，p 是主隊勝率
export function winPath(pre, live, left) {
  const out = [{ at: 0, p: pre, lead: 0, n: 0 }], played = (n) => n <= 4 ? n * LIVE.quarter : LIVE.game + (n - 4) * LIVE.over;
  let lead = 0;
  for (let n = 1; n < live.period; n++) {
    const a = live.aq[n - 1], h = live.hq[n - 1];
    if (a == null || h == null) return []; // 少一節就畫不準，乾脆不畫
    lead += h - a;
    out.push({ at: played(n), p: winNow(pre, lead, Math.max(0, LIVE.game - played(n))), lead, n });
  }
  const now = live.hs - live.as, at = played(live.period) - left.part;
  if (at <= out.at(-1).at) out.pop();
  out.push({ at, p: winNow(pre, now, left.total), lead: now, n: 'now' });
  return out;
}
