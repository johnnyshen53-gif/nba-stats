// 畫面：讀 data/games.json，依照「目前選了什麼」（state）重畫頁面
import { TEAMS, IDS, nameOf, colorOf, sum, dayOf, buildStats, standings, buildPredictions, TOSS_UP } from './stats.js?v=3';

const FAV = 'nba-favs';
const app = document.getElementById('app');
const readFavs = () => { try { return [...new Set(JSON.parse(localStorage.getItem(FAV)) || [])].filter((id) => TEAMS[id]); } catch { return []; } };
const state = { favs: readFavs(), open: false, day: null, game: null, conf: null, left: null, right: null };
let games = [], stats = {}, info = {}, pred = null;

const timeOf = (g) => new Date(g.time).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });
const short = (day) => `${+day.slice(5, 7)}/${+day.slice(8)}`;
const week = (day) => '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()];
const shift = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isFav = (id) => state.favs.includes(id);
const rec = (id) => stats[id] ? `${stats[id].w} 勝 ${stats[id].l} 敗` : '';
const pct = (x) => (x * 100).toFixed(1) + '%';

const teamId = () => { const id = location.hash.match(/^#team\/([A-Z]{3})$/)?.[1]; return TEAMS[id] ? id : null; };
const signed = (v) => { const s = Math.abs(v).toFixed(1); return s === '0.0' ? s : (v < 0 ? '−' : '+') + s; };
const wl = (x) => x.n ? `${x.w} 勝 ${x.l} 敗` : '還沒有';
const teamLink = (id) => `<a class="team" href="#team/${id}">${nameOf(id)}</a>`;
const page = () => teamId() ? 'team' : ({ '#teams': 'teams', '#compare': 'compare' })[location.hash] || 'games';

function header() {
  const p = page(), f = state.favs;
  const label = !f.length ? '選喜好球隊' : '喜好球隊：' + (f.length < 3 ? f.map(nameOf).join('、') : `${nameOf(f[0])}等 ${f.length} 隊`);
  const link = (id, hash, text) => `<a href="${hash}" ${p === id || (p === 'team' && id === 'teams') ? 'aria-current="page"' : ''}>${text}</a>`;
  const group = (conf) => `<h3>${conf}</h3><div class="checks">${IDS.filter((id) => TEAMS[id][1] === conf).map((id) =>
    `<label><input type="checkbox" id="f-${id}" data-fav="${id}" ${isFav(id) ? 'checked' : ''}>${nameOf(id)}</label>`).join('')}</div>`;
  return `<header><div class="bar"><strong class="brand">NBA 數據站</strong>
    <nav aria-label="主選單">${link('games', '#games', '賽程')}${link('teams', '#teams', '球隊')}${link('compare', '#compare', '對比')}</nav>
    <button id="favs" class="fav" data-act="open" aria-expanded="${state.open}">${label}</button>
    ${state.open ? `<div class="panel" role="group" aria-label="選擇喜好球隊">${group('東區')}${group('西區')}
      <div class="row"><button id="clear" data-act="clear">全部取消</button><button id="done" class="on" data-act="open">完成</button></div></div>` : ''}
  </div></header>`;
}

// 某一場的預測：兩隊百分比（相加一定是 100）與看好哪一隊
function forecast(g) {
  const p = pred.home.get(g.id);
  if (p == null) return null;
  const h = Math.round(p * 100), toss = Math.max(p, 1 - p) < TOSS_UP;
  return { h, a: 100 - h, toss, pick: p > 0.5 ? g.home : g.away, top: Math.max(h, 100 - h) };
}

function forecastBox(g) {
  const f = forecast(g);
  if (!f) return '';
  return `<div><h3>賽前預測勝率</h3><div class="odds"><span><b>${nameOf(g.away)}</b> ${f.a}%</span><span>${f.h}% <b>${nameOf(g.home)}</b></span></div>
    <div class="oddsbar" aria-hidden="true"><i style="width:${f.a}%;background:${colorOf(g.away)}"></i><i style="width:${f.h}%;background:${colorOf(g.home)}"></i></div>
    <p class="hint">${f.toss ? '五五波，兩隊差距很小。' : `看好${nameOf(f.pick)}。`}依過去比分、主客場和是否連兩天出賽計算，不含傷兵與輪休。</p></div>`;
}

function scoreboard() {
  const tile = (name, [hit, n]) => `<div class="card tile"><span>${name}</span><strong>${n ? pct(hit / n) : '累積中'}</strong><small>${n ? `${n} 場猜對 ${hit} 場` : ''}</small></div>`;
  const s = pred.score;
  return `<section><h2>預測成績單</h2><div class="tiles">${tile('本季全部', s.all)}${tile('有把握（勝率 60% 以上）', s.sure)}${tile('五五波（不到 60%）', s.toss)}</div>
    <p class="foot gap">每場都只用開賽前的比分來猜，從兩隊各打滿 10 場後開始計算。僅供看球參考，請勿用於下注。</p></section>`;
}

function mine() {
  if (!state.favs.length) return '';
  const row = (id) => {
    const all = games.filter((g) => g.away === id || g.home === id);
    const last = all.filter((g) => g.final).at(-1), next = all.find((g) => !g.final && !g.postponed && Date.parse(g.time) > Date.parse(info.updated) - 6 * 36e5);
    const vs = (g) => g.home === id ? `主場對${nameOf(g.away)}` : `客場對${nameOf(g.home)}`;
    const res = (g) => { const [m, o] = g.home === id ? [g.hs, g.as] : [g.as, g.hs]; return `${short(dayOf(g.time))} ${vs(g)}　${m} : ${o} ${m > o ? '勝' : '敗'}`; };
    return `<div class="mine"><div class="who" style="background:${colorOf(id)}"><strong>${teamLink(id)}</strong><span>${rec(id)}</span></div>
      <div class="cell"><small>上一場</small><b>${last ? res(last) : '還沒有比賽'}</b></div>
      <div class="cell"><small>下一場</small><b>${next ? `${short(dayOf(next.time))} ${timeOf(next)} ${vs(next)}` : '目前沒有排定'}</b></div></div>`;
  };
  return `<section><h2>我的球隊</h2><div class="card">${state.favs.map(row).join('')}</div></section>`;
}

function detail(g) {
  const c = colorOf(g.home);
  const mid = g.final ? `${g.as} : ${g.hs}` : g.postponed ? '延期' : timeOf(g);
  let body = `<p class="note">${g.postponed ? '這場比賽延期，新的時間確定後會自動更新。' : '比賽結束後，比分會在下一次更新時出現。'}</p>`;
  if (!g.postponed && !g.final) body = forecastBox(g) + body;
  if (g.final && [...g.aq, ...g.hq].every((x) => x != null)) {
    const n = Math.max(g.aq.length, g.hq.length);
    const names = Array.from({ length: n }, (_, i) => i < 4 ? `第${'一二三四'[i]}節` : n === 5 ? '延長' : `延長${i - 3}`);
    const line = (id, q, t) => `<tr><th scope="row">${nameOf(id)}</th>${names.map((_, i) => `<td>${q[i] ?? '—'}</td>`).join('')}<td><b>${t}</b></td></tr>`;
    const lead = names.map((x, i) => {
      const d = sum(g.aq.slice(0, i + 1)) - sum(g.hq.slice(0, i + 1));
      const label = i === n - 1 ? '終場' : i === 1 ? '半場' : x + '後';
      return `<div ${d < 0 ? `style="background:${c};color:#fff"` : ''}><small>${label}</small><b>${d ? `${nameOf(d > 0 ? g.away : g.home)} +${Math.abs(d)}` : '平手'}</b></div>`;
    });
    body = `<div class="scroll"><table><thead><tr><th scope="col">各節得分</th>${names.map((x) => `<th scope="col">${x}</th>`).join('')}<th scope="col">總分</th></tr></thead>
      <tbody>${line(g.away, g.aq, g.as)}${line(g.home, g.hq, g.hs)}</tbody></table></div>
      <div><h3>各節結束時的領先分數</h3><div class="leads">${lead.join('')}</div></div>`;
    const f = forecast(g), win = g.hs > g.as ? g.home : g.away;
    if (f) body += `<p class="hint">賽前預測：${nameOf(f.pick)} ${f.top}%${f.toss ? '（五五波）' : ''}，${f.pick === win ? '猜對' : '猜錯'}</p>`;
  } else if (g.final) body = '<p class="note">這場比賽沒有提供各節得分。</p>';
  return `<div class="card detail"><div class="score" style="background:${c}">
      <div><small>客隊　${rec(g.away)}</small><strong>${nameOf(g.away)}</strong></div><div class="big">${mid}</div><div class="r"><small>主隊　${rec(g.home)}</small><strong>${nameOf(g.home)}</strong></div>
    </div><div class="body">${body}</div></div>`;
}

function gamesPage() {
  const day = state.day;
  const list = games.filter((g) => dayOf(g.time) === day).sort((a, b) => (isFav(b.away) || isFav(b.home)) - (isFav(a.away) || isFav(a.home)));
  const cur = list.find((g) => g.id === state.game) || list[0];
  const item = (g) => {
    const on = g === cur, aw = g.final && g.as > g.hs, hw = g.final && g.hs > g.as;
    const right = g.postponed ? '延期' : timeOf(g), f = g.final || g.postponed ? null : forecast(g);
    return `<button id="g-${g.id}" class="game" data-game="${g.id}" aria-pressed="${on}" ${on ? `style="border-color:${colorOf(g.home)}"` : ''}>
      <span class="${aw ? 'win' : ''}">${nameOf(g.away)}</span><span class="num ${aw ? 'win' : ''}">${g.final ? g.as : right}</span>
      <span class="${hw ? 'win' : ''}">${nameOf(g.home)}<i style="background:${colorOf(g.home)}">主場</i></span><span class="num ${hw ? 'win' : ''}">${g.final ? g.hs : f ? `<small>${f.toss ? '五五波' : `${nameOf(f.pick)} ${f.top}%`}</small>` : ''}</span></button>`;
  };
  const top = (conf) => `<table><thead><tr><th scope="col">${conf}</th><th scope="col">勝</th><th scope="col">敗</th><th scope="col">勝率</th></tr></thead><tbody>
    ${standings(stats, conf).slice(0, 5).map((t) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${t.rank}</span>${teamLink(t.id)}</th><td>${t.w}</td><td>${t.l}</td><td>${pct(t.pct)}</td></tr>`).join('')}</tbody></table>`;
  return `<div class="head"><div><h1>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日（${week(day)}）比賽</h1>
      <p>每天下午 3 點多更新一次，時間皆為台灣時間</p></div>
      <div class="days"><button id="prev" data-day="${shift(day, -1)}">前一天</button><input id="date" type="date" aria-label="選擇日期" value="${day}"><button id="next" data-day="${shift(day, 1)}">後一天</button><button id="latest" class="on" data-day="${info.latest}">最新結果</button></div></div>
    ${mine()}
    ${cur ? `<section class="games" aria-label="比賽"><div class="list">${list.map(item).join('')}</div>${detail(cur)}</section>` : '<p class="note">這一天沒有比賽，可以按「前一天」或「後一天」看看。</p>'}
    ${scoreboard()}
    <section><div class="head"><h2>分區前五名</h2><a href="#teams">看完整排名</a></div><div class="two">${top('東區')}${top('西區')}</div></section>`;
}

function teamsPage() {
  const conf = state.conf || (state.favs[0] ? TEAMS[state.favs[0]][1] : '東區');
  const rows = standings(stats, conf);
  const tab = (c) => { const n = state.favs.filter((id) => TEAMS[id][1] === c).length; return `<button id="c-${c}" class="${c === conf ? 'on' : ''}" aria-pressed="${c === conf}" data-conf="${c}">${c}${n ? `（我的 ${n} 隊）` : ''}</button>`; };
  const part = (name, list) => `<section><h2>${name}</h2><div class="card scroll"><table class="wide"><thead><tr>${['球隊', '勝', '敗', '勝率', '勝差', '場均得分', '場均失分', '淨勝分', '近十場'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>
    ${list.map((t) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${t.rank}</span>${teamLink(t.id)}</th><td>${t.w}</td><td>${t.l}</td><td><b>${pct(t.pct)}</b></td><td>${t.gb ? t.gb.toFixed(1) : '—'}</td><td>${t.ppg.toFixed(1)}</td><td>${t.opp.toFixed(1)}</td><td class="${t.net < 0 ? 'neg' : 'pos'}">${t.net < 0 ? '−' : '+'}${Math.abs(t.net).toFixed(1)}</td><td>${t.w10} 勝 ${t.l10} 敗</td></tr>`).join('')}</tbody></table></div></section>`;
  return `<div class="head"><div><h1>${conf}戰績排名</h1><p>點球隊名稱看詳細數據。前 6 名直接進季後賽，第 7 到 10 名要先打附加賽</p></div><div class="days">${tab('東區')}${tab('西區')}</div></div>
    ${part('季後賽區', rows.slice(0, 6))}${part('附加賽區', rows.slice(6, 10))}${part('第 11 名以後', rows.slice(10))}
    <p class="foot">勝差是落後分區第一名幾場。淨勝分是場均得分減場均失分，正數代表平均贏球。勝率相同時，順序依互相對戰、分區內勝率和淨勝分排列，可能和官方略有不同。</p>`;
}

// 四節強弱圖：往右是平均贏分，往左是平均輸分；比例尺以全聯盟最大值為準
function quarterChart(ids) {
  const max = Math.max(1, ...Object.values(stats).flatMap((t) => t.quarters.map((q) => Math.abs(q.net))));
  return `<div class="quarters">${[0, 1, 2, 3].map((i) => `<div class="quarter"><b>第${'一二三四'[i]}節</b><div>${ids.map((id) => {
    const q = stats[id].quarters[i], w = (Math.abs(q.net) / max * 50).toFixed(1);
    return `<div class="qrow"><span class="qname">${ids.length > 1 ? nameOf(id) : `<span>得 ${q.f.toFixed(1)}</span><span>失 ${q.a.toFixed(1)}</span>`}</span>
      <span class="track" aria-hidden="true"><i style="${q.net < 0 ? 'right' : 'left'}:50%;width:${w}%;background:${colorOf(id)}"></i></span><span class="num">${signed(q.net)}</span></div>`;
  }).join('')}</div></div>`).join('')}</div>`;
}

function teamPage() {
  const id = teamId(), t = stats[id], conf = TEAMS[id][1];
  const rank = standings(stats, conf).find((x) => x.id === id).rank;
  const streak = t.streak ? `${Math.abs(t.streak)} 連${t.streak > 0 ? '勝' : '敗'}` : '還沒有比賽';
  const tiles = [['主場', t.homeRec], ['客場', t.awayRec], ['5 分內的比賽', t.close], ['連兩天出賽的第二場', t.b2b], ['半場領先時', t.ahead], ['半場落後時', t.behind]];
  const order = [0, 1, 2, 3].sort((a, b) => t.quarters[b].net - t.quarters[a].net), cn = (i) => `第${'一二三四'[i]}節`;
  const all = games.filter((g) => g.home === id || g.away === id);
  const past = all.filter((g) => g.final).slice(-10).reverse();
  const next = all.filter((g) => !g.final && !g.postponed && Date.parse(g.time) > Date.parse(info.updated) - 6 * 36e5).slice(0, 5);
  const row = (g) => {
    const home = g.home === id, foe = home ? g.away : g.home, [m, o] = home ? [g.hs, g.as] : [g.as, g.hs], day = dayOf(g.time);
    const f = g.final ? null : forecast(g);
    return `<button class="line ${g.final ? '' : 'next'}" id="l-${g.id}" data-goto="${g.id}"><span class="when">${short(day)}（${week(day)}）</span><span>${home ? '主場' : '客場'}對${nameOf(foe)}</span>
      ${g.final ? `<b class="${m > o ? 'pos' : 'neg'}">${m > o ? '勝' : '敗'}</b><span class="num">${m} : ${o}</span>` : `<span class="chance">${f ? `勝率 ${home ? f.h : f.a}%` : ''}</span><span class="num">${timeOf(g)}</span>`}</button>`;
  };
  return `<a class="back" href="#teams">回球隊排名</a>
    <div class="hero" style="background:${colorOf(id)}"><div><h1>${nameOf(id)}</h1><p>${conf}第 ${rank} 名　${t.w} 勝 ${t.l} 敗（${pct(t.pct)}）</p></div>
      <div class="now"><small>目前</small><strong>${streak}</strong></div>
      <button id="star" data-star="${id}" aria-pressed="${isFav(id)}">${isFav(id) ? '取消喜好球隊' : '加入喜好球隊'}</button></div>
    <section><h2>各種情況的戰績</h2><div class="tiles">${tiles.map(([name, x]) => `<div class="card tile"><span>${name}</span><strong>${wl(x)}</strong><small>${x.n ? `勝率 ${pct(x.pct)}` : ''}</small></div>`).join('')}</div></section>
    <section><h2>四節強弱</h2><div class="card pad"><p>${t.n ? `${cn(order[0])}表現最好，${cn(order[3])}最弱。` : ''}長條往右代表平均贏分，往左代表平均輸分。</p>${quarterChart([id])}</div></section>
    <div class="two"><section><h2>最近 10 場</h2><div class="card">${past.map(row).join('') || '<p class="pad">還沒有比賽</p>'}</div></section>
    <section><h2>接下來 5 場</h2><div class="card">${next.map(row).join('') || '<p class="pad">目前沒有排定</p>'}</div></section></div>
    <p class="foot">點任何一場可以看該場比分。戰績只計例行賽。勝率是依過去比分推算的預測，不含傷兵與輪休。</p>`;
}

function comparePage() {
  const best = (conf) => standings(stats, conf)[0].id;
  const L = state.left || state.favs[0] || best('西區');
  let R = state.right || state.favs.find((id) => id !== L) || best('東區');
  if (R === L) R = [best('西區'), best('東區')].find((id) => id !== L);
  const a = stats[L], b = stats[R];
  const M = [['勝率', a.pct, b.pct, 1, pct], ['場均得分', a.ppg, b.ppg, 140], ['場均失分', a.opp, b.opp, 140, null, true], ['近十場勝場', a.w10, b.w10, 10, (x) => x],
    ...[['主場戰績', 'homeRec'], ['客場戰績', 'awayRec'], ['5 分內的比賽', 'close']].map(([name, k]) => [name, a[k].pct, b[k].pct, 1, null, false, wl(a[k]), wl(b[k]), !a[k].n || !b[k].n])];
  let wins = 0, wr = 0;
  const bars = M.map(([name, x, y, max, fmt, low, tx, ty, skip]) => {
    const d = skip ? 0 : (x - y) * (low ? -1 : 1), f = fmt || ((v) => v.toFixed(1));
    if (d > 0) wins++; else if (d < 0) wr++;
    const w = (v) => Math.min(100, v / max * 100).toFixed(1) + '%';
    return `<div class="metric"><div class="vals"><span class="${d > 0 ? 'win' : ''}">${tx ?? f(x)}</span><em>${name}</em><span class="r ${d < 0 ? 'win' : ''}">${ty ?? f(y)}</span></div>
      <div class="bars" aria-hidden="true"><div class="l"><i style="width:${w(x)};background:${colorOf(L)}"></i></div><div><i style="width:${w(y)};background:${colorOf(R)}"></i></div></div></div>`;
  }).join('');
  const side = (id, key, other, text, n) => `<div class="side ${key === 'right' ? 'r' : ''}" style="background:${colorOf(id)}"><label for="${key}">${text}</label>
    <select id="${key}">${IDS.map((x) => `<option value="${x}" ${x === id ? 'selected' : ''} ${x === other ? 'disabled' : ''}>${nameOf(x)}</option>`).join('')}</select><div>領先 <strong>${n}</strong> 項</div></div>`;
  return `<div class="narrow"><div class="head"><div><h1>球隊對比</h1><p>長條越長數字越大，粗體是那一項表現較好的一方</p></div></div>
    <div class="card"><div class="sides">${side(L, 'left', R, '左邊', wins)}${side(R, 'right', L, '右邊', wr)}</div><div class="metrics">${bars}</div></div>
    <section><h2>四節比較</h2><div class="card pad"><p>長條往右代表那一節平均贏分，往左代表平均輸分。</p>${quarterChart([L, R])}</div></section>
    <p class="foot">場均失分越低越好，所以粗體標在數字較小的一方。主場、客場和 5 分內的比賽依勝率比較。</p></div>`;
}

function render() {
  const id = document.activeElement?.id;
  const top = document.querySelector('.panel')?.scrollTop;
  const p = page();
  const body = !games.length ? '<h1>還沒有比賽資料</h1><p class="note">第一次自動更新完成後，這裡就會出現比賽。</p>' : p === 'team' ? teamPage() : p === 'teams' ? teamsPage() : p === 'compare' ? comparePage() : gamesPage();
  const when = info.updated ? new Date(info.updated).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short', hour12: false }) : '';
  app.innerHTML = `${header()}<main>${body}</main><footer>${when ? `資料更新：${when}　` : ''}數據來源：BALLDONTLIE。本站為個人製作，與 NBA 官方無關。</footer>`;
  if (id) document.getElementById(id)?.focus({ preventScroll: true });
  if (top) document.querySelector('.panel')?.scrollTo(0, top);
}

function setFavs(favs) {
  Object.assign(state, { favs, game: null, conf: null, left: null, right: null });
  try { localStorage.setItem(FAV, JSON.stringify(favs)); } catch {}
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) { if (state.open && !e.target.closest('.panel')) { state.open = false; if (!e.target.closest('a,input,select,label')) render(); } return; }
  const d = b.dataset;
  if (d.act === 'open') { state.open = !state.open; if (!state.open) { render(); document.getElementById('favs').focus(); return; } }
  if (d.act === 'clear') setFavs([]);
  if (d.day) Object.assign(state, { day: d.day, game: null });
  if (d.game) state.game = +d.game;
  if (d.star) setFavs(isFav(d.star) ? state.favs.filter((x) => x !== d.star) : [...state.favs, d.star]);
  if (d.goto) { const g = games.find((x) => x.id === +d.goto); Object.assign(state, { day: dayOf(g.time), game: g.id, open: false }); location.hash = '#games'; return; }
  if (d.conf) state.conf = d.conf;
  render();
  // 手機上比分在清單下方，點了比賽就捲過去
  if (d.game) {
    const box = document.querySelector('.detail');
    if (box.getBoundingClientRect().top > document.querySelector('.list').getBoundingClientRect().bottom - 1) box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
});
app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.fav) setFavs(t.checked ? [...state.favs, t.dataset.fav] : state.favs.filter((x) => x !== t.dataset.fav));
  else if (t.id === 'date') { if (!t.value) return; Object.assign(state, { day: t.value, game: null }); }
  else if (t.id === 'left' || t.id === 'right') { state.left = document.getElementById('left').value; state.right = document.getElementById('right').value; }
  render();
});
app.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) { state.open = false; render(); document.getElementById('favs').focus(); } });
addEventListener('hashchange', () => { state.open = false; render(); scrollTo(0, 0); });

try {
  const res = await fetch('data/games.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(res.status);
  info = await res.json();
  games = info.games;
  stats = buildStats(games);
  pred = buildPredictions(games);
  const last = games.filter((g) => g.final).at(-1) || games[0];
  info.latest = last ? dayOf(last.time) : dayOf(Date.now());
  state.day = info.latest;
  render();
} catch (err) {
  console.error(err);
  app.innerHTML = '<main><h1>資料讀取失敗</h1><p class="note">請檢查網路後重新整理頁面。</p></main>';
}
