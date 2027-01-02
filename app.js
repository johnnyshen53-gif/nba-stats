// 畫面：讀 data/games.json，依照「目前選了什麼」（state）重畫頁面
import { TEAMS, IDS, nameOf, colorOf, sum, dayOf, buildStats, standings, buildPredictions, powerTable, withWithout, FEW, watchScore, starList, STARS, projectSeason, firstRound, formList, HOT, restSchedule, SEASON, TOSS_UP, sheetScore, sheetRecord, restScore, courtScore, FACTORS, WEIGHTS, outLoss, injuryScore, reflected, settle, legsOf, slipNeed, sameName, feedKey, findFeed, syncHurt, TRADED, fillHurt, playerFinder, estimateDpm, readDpms, addDpms, dpmFinder, shortNames, timeLeft, winNow, winPath } from './stats.js?v=60';

const FAV = 'nba-favs';
const app = document.getElementById('app');
const readFavs = () => { try { return [...new Set(JSON.parse(localStorage.getItem(FAV)) || [])].filter((id) => TEAMS[id]); } catch { return []; } };
const state = { view: 'now', folds: {}, sorts: {}, pl: { q: '', team: 'all', sort: 'pts', all: false, more: 50, span: 0, order: 'value' }, favs: readFavs(), open: false, day: null, game: null, conf: null, left: null, right: null };
let games = [], stats = {}, info = {}, pred = null, sheetRec = null;

const timeOf = (g) => new Date(g.time).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });
// 即時比分：update.mjs 把進行中的比分放在 g.live，和終場的 as/hs 分開
const liveOf = (g) => !g.final && !g.postponed && g.live ? g.live : null;
const periodText = (l) => l.half ? '中場休息' : `${l.period <= 4 ? `第${'一二三四'[l.period - 1] || l.period}節` : l.period === 5 ? '延長賽' : `延長賽${l.period - 4}`}${l.clock ? ` 剩 ${l.clock}` : ''}`;
const liveBadge = '<span class="live">LIVE</span>';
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
const playerId = () => +location.hash.match(/^#player\/(\d+)$/)?.[1] || null;
const page = () => teamId() ? 'team' : playerId() ? 'player' : ({ '#teams': 'teams', '#compare': 'compare', '#sim': 'sim', '#real': 'real', '#injury': 'injury', '#players': 'players' })[location.hash] || 'games';

function header() {
  const p = page(), f = state.favs;
  const label = !f.length ? '選喜好球隊' : '喜好球隊：' + (f.length < 3 ? f.map(nameOf).join('、') : `${nameOf(f[0])}等 ${f.length} 隊`);
  const link = (id, hash, text) => `<a href="${hash}" ${p === id || (p === 'team' && id === 'teams') || (p === 'player' && id === 'players') ? 'aria-current="page"' : ''}>${text}</a>`;
  const group = (conf) => `<h3>${conf}</h3><div class="checks">${IDS.filter((id) => TEAMS[id][1] === conf).map((id) =>
    `<label><input type="checkbox" id="f-${id}" data-fav="${id}" ${isFav(id) ? 'checked' : ''}>${nameOf(id)}</label>`).join('')}</div>`;
  return `<header><div class="bar"><strong class="brand">NBA 數據站</strong>
    <nav aria-label="主選單">${link('games', '#games', '賽程')}${link('teams', '#teams', '球隊')}${link('players', '#players', '球員')}${link('compare', '#compare', '對比')}${link('injury', '#injury', '傷兵')}${link('sim', '#sim', '模擬')}${link('real', '#real', '真錢')}</nav>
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

// 打完的比賽：賽前看好的隊有沒有贏
const guessed = (g, f) => f.pick === (g.hs > g.as ? g.home : g.away);
function mark(g) {
  const f = g.final && !g.postponed ? forecast(g) : null;
  if (!f) return '';
  const ok = guessed(g, f);
  return `<span class="mark ${ok ? 'ok' : 'miss'}"><b>${ok ? '✓ 猜對' : '✗ 猜錯'}</b> 賽前看好${nameOf(f.pick)} ${f.top}%${f.toss ? '（五五波）' : ''}</span>`;
}

function forecastBox(g) {
  const f = forecast(g);
  if (!f) return '';
  return `<div><h3>賽前預測勝率</h3><div class="odds"><span><b>${nameOf(g.away)}</b> ${f.a}%</span><span>${f.h}% <b>${nameOf(g.home)}</b></span></div>
    <div class="oddsbar" aria-hidden="true"><i style="width:${f.a}%;background:${colorOf(g.away)}"></i><i style="width:${f.h}%;background:${colorOf(g.home)}"></i></div>
    <p class="hint">${f.toss ? '五五波，兩隊差距很小。' : `看好${nameOf(f.pick)}。`}依過去比分、主客場和是否連兩天出賽計算，不含傷兵與輪休。</p></div>`;
}

// ---- 賽前評分表：自動項目由網站算，其他由使用者調整，只存在自己的瀏覽器 ----
const SHEET = 'nba-sheet';
const sheet = (() => { try { const s = JSON.parse(localStorage.getItem(SHEET)) || {}; return { games: s.games || {}, teams: s.teams || {} }; } catch { return { games: {}, teams: {} }; } })();
const saveSheet = () => { try { localStorage.setItem(SHEET, JSON.stringify(sheet)); } catch {} };
const LEVELS = ['五五波膠著局（保守看待）', '小幅優勢局（留意臨場變數）', '明顯優勢局（高信心）'];
const SLIDERS = [['injury', '傷兵與完整度', '主力都健康就維持 5 比 5，往狀況較好的一隊拉，或用下方換算器'], ['rest', '賽程與體能負荷', ''], ['court', '主客場戰績', '']];
const autoOf = (g) => ({ injury: Math.round(injuryScore(teamLoss(g, g.away), teamLoss(g, g.home)) * 10) / 10, rest: restScore(pred.rest.get(g.id) || []), court: courtScore(stats[g.away].awayRec, stats[g.home].homeRec) });
const percent = (w) => (w * 100).toFixed(0) + '%';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const DATABALLR = (path, text) => `<a href="https://databallr.com/${path}" target="_blank" rel="noopener">${text}</a>`;
// 手動更新要到 GitHub 按 Run workflow。網站是公開的，不能放金鑰，所以只連過去、不直接觸發
const RUN = 'https://github.com/johnnyshen53-gif/nba-stats/actions/workflows/update.yml';
const clock = (t) => new Date(t).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const outsOf = (g) => sheet.games[g.id]?.outs || [];

// ---- 傷兵資料庫：使用者自己輸入，只存在自己的瀏覽器 ----
// 每筆：{ id, team, name, reason, status, since 開始缺陣日（可空白）, back 預計復出日（空白＝未定）, note, dpm, min, gp 本季出賽場數, updated }，日期都是台灣日期
// status：out 確定缺陣、gtd 出賽存疑（賽前決定，不計分）、season 本季報銷
const STATUS = { out: '確定缺陣', gtd: '出賽存疑', season: '本季報銷' };
const HURT = 'nba-injury';
const readHurt = () => { try { const a = JSON.parse(localStorage.getItem(HURT)); return Array.isArray(a) ? a.filter((x) => TEAMS[x?.team]) : []; } catch { return []; } };
let adding = false; // 新增球員的表單有沒有展開，重畫時才不會自己收起來
let hurt = readHurt(), editing = null, draft = null; // draft：從自動名單帶進表單、還沒存的球員
const feed = () => info.injuries?.list || [];
const PARTS = { knee: '膝蓋', ankle: '腳踝', hamstring: '大腿後肌', back: '背部', shoulder: '肩膀', calf: '小腿', foot: '腳掌', hip: '髖部', groin: '鼠蹊', quad: '大腿前側', quadriceps: '大腿前側', thigh: '大腿', achilles: '阿基里斯腱', wrist: '手腕', hand: '手', finger: '手指', thumb: '拇指', elbow: '手肘', toe: '腳趾', neck: '頸部', concussion: '腦震盪', illness: '生病', personal: '個人因素', rest: '輪休', suspension: '禁賽', heel: '腳跟', leg: '腿部', rib: '肋骨', ribs: '肋骨', oblique: '側腹', face: '臉部', eye: '眼睛', nose: '鼻子', adductor: '內收肌', abdomen: '腹部', abdominal: '腹部', forearm: '前臂', tibia: '脛骨', shin: '小腿骨', plantar: '足底', conditioning: '體能調整', 'not injury related': '非受傷' };
const partText = (t) => String(t || '').split(/\s*[,/]\s*/).filter(Boolean).map((w) => PARTS[w.toLowerCase()] || PARTS[w.toLowerCase().replace(/^(left|right|lower) /, '')] || w).join('、');
// ---- 從 Databallr 貼上的 DPM：每筆 { name, team, dpm, day 貼上日期 }，和傷兵名單分開存，只在自己的瀏覽器 ----
// 不只存傷兵，讀到的人全部留著，以後有人受傷就能直接用
const DPMS = 'nba-dpm';
const cleanDpms = (a) => (Array.isArray(a) ? a : []).filter((x) => x && typeof x.name === 'string' && x.name && Number.isFinite(x.dpm) && Math.abs(x.dpm) <= 15 && /^\d{4}-\d\d-\d\d$/.test(x.day)).map((x) => ({ name: x.name.slice(0, 40), team: TEAMS[x.team] ? x.team : '', dpm: x.dpm, day: x.day }));
const readDpm = () => { try { return cleanDpms(JSON.parse(localStorage.getItem(DPMS))); } catch { return []; } };
let dpms = [], realOf = () => undefined, dpmMsg = null; // dpmMsg：剛才貼上的結果
const setDpms = (list) => { dpms = list; realOf = dpmFinder(list); };
setDpms(readDpm());
const saveDpms = () => { try { localStorage.setItem(DPMS, JSON.stringify(dpms)); } catch { if (dpmMsg) dpmMsg.full = true; } autoSave(); };
addEventListener('storage', (e) => { if (e.key === DPMS) { setDpms(readDpm()); if (page() !== 'injury') render(); } });
// 更新程式從 Databallr 自動抓的 DPM（只有傷兵名單上的人），跟著主檔一起換新
let autoFor = null, autoFind = () => undefined;
const autoDpm = (x) => { if (autoFor !== info.dpm) { autoFor = info.dpm; autoFind = dpmFinder(info.dpm?.list || []); } return autoFind(x); };
const credit = () => info.dpm ? `DPM 來源：${DATABALLR('', 'databallr')}（${stamp(info.dpm.updated)} 取得）` : '';
// DPM 的優先順序：自動抓的 → 自己填的 → 從 Databallr 貼上的 → 估計值（D2 2027-01-02 決定）。自己填的仍留在名單裡，自動抓不到時就會用到
// typed：賽前評分表的換算器裡，使用者替那一場填的數字，照他填的算
let finder = () => undefined, guess = new Map();
const known = (x) => {
  if (TRADED.test(x.reason || '') || (x.typed && Number.isFinite(x.dpm))) return x;
  const p = finder(x), auto = autoDpm(x);
  if (!auto && Number.isFinite(x.dpm)) return x;
  const real = auto || realOf(x), v = real ? real.dpm : p && guess.get(p.id);
  return v === undefined ? x : { ...x, dpm: v, min: x.min ?? (p && Math.round(p.min / p.gp * 10) / 10), ...(auto ? { auto: true } : real ? { day: real.day } : { guess: true }) };
};
// 全部傷兵＝自己的名單＋自動名單裡的其他人（編號用負數，只在畫面上用、不存檔）
let rosterFor = null, rosterList = [];
function roster() {
  if (rosterFor === hurt) return rosterList;
  const more = others().map((f) => ({ id: -f.id, team: f.team, name: f.name, reason: partText(f.part), status: f.status, since: '', back: f.back || (f.game && f.status === 'out' ? shift(f.game, 1) : ''), note: '' }));
  rosterList = [...hurt, ...fillHurt(more, players(), games).list]; rosterFor = hurt;
  return rosterList;
}
const others = () => feed().filter((f) => TEAMS[f.team] && !hurt.some((x) => findFeed([f], x))); // 自動名單裡，自己還沒填資料的人
const saveHurt = () => { try { localStorage.setItem(HURT, JSON.stringify(hurt)); } catch {} autoSave(); };
addEventListener('storage', (e) => { if (e.key === HURT) { hurt = readHurt(); if (page() !== 'injury') render(); } });
const plays = (g, id) => (g.away === id || g.home === id) && !g.postponed;
const outOn = (x, day) => !x.gone && x.status !== 'gtd' && day >= (x.since || '') && (x.status === 'season' || !x.back || day < x.back);

// 這名球員讓球隊再少幾分：扣掉球隊成績已經反映的部分；沒填 DPM 或分鐘就不計分
function lossOf(raw) {
  const x = known(raw);
  const done = games.filter((g) => g.final && g.counts && plays(g, x.team));
  const missed = x.since ? done.filter((g) => dayOf(g.time) >= x.since).length : null; // 不知道從哪天開始缺，就不打折
  return { full: outLoss([x], x.team), left: outLoss([x], x.team) * (1 - reflected(missed || 0, done.length, x.gp)), missed, guess: x.guess, dpm: x.dpm, min: x.min, day: x.day, auto: x.auto };
}
const hurtFor = (g, id) => roster().filter((x) => x.team === id && outOn(x, dayOf(g.time)));
const teamLoss = (g, id) => sum(hurtFor(g, id).map((x) => lossOf(x).left));
const backText = (x) => x.status === 'season' ? '本季報銷' : x.back ? `預計 ${short(x.back)} 復出` : '復出時間未定';

const bigNames = (g, id) => { const a = hurtFor(g, id).map((x) => [x, lossOf(x).left]).filter(([, v]) => v >= 0.3).sort((p, q) => q[1] - p[1]).slice(0, 4); return a.length ? `（影響較大：${a.map(([x]) => esc(x.name)).join('、')}）` : ''; };
function injuryHint(g, fixed) {
  const list = [g.away, g.home].filter((id) => hurtFor(g, id).length), own = sheet.games[g.id]?.injury, auto = autoOf(g).injury;
  // 出賽存疑的主力不計分，但要講清楚，才不會以為漏算
  const maybe = roster().filter((x) => (x.team === g.away || x.team === g.home) && !x.gone && x.status === 'gtd' && (!x.since || dayOf(g.time) >= x.since) && lossOf(x).full >= 1).sort((a, b) => lossOf(b).full - lossOf(a).full).slice(0, 5);
  return (own !== undefined ? `<b class="neg">目前用你手動填的 ${own.toFixed(1)} 比 ${(10 - own).toFixed(1)}</b>，自動分數是 ${auto.toFixed(1)} 比 ${(10 - auto).toFixed(1)}。 <button data-autoinj="${g.id}">改回自動分數</button><br>` : '')
    + (list.length ? `自動（傷兵頁）：${list.map((id) => `${nameOf(id)}缺 ${hurtFor(g, id).length} 人${bigNames(g, id)}，約再少 ${teamLoss(g, id).toFixed(1)} 分`).join('；')}。` : fixed)
    + (maybe.length ? `<br>出賽存疑、還沒扣分：${maybe.map((x) => `${esc(x.name)}（${nameOf(x.team)}）`).join('、')}` : '');
}

function hurtBox(g) { // 賽程頁：這場預計缺陣的人
  const day = dayOf(g.time);
  const more = (id) => { const a = hurtFor(g, id).filter((x) => x.id < 0).map((x) => [x, lossOf(x)]).sort((p, q) => q[1].left - p[1].left), some = a.some(([, l]) => l.day || l.auto); return a.length ? `<small>另外缺陣（${some ? '＊是估計 DPM' : '用估計 DPM 計分'}）：${a.map(([x, l]) => `${esc(x.name)}${l.left >= 0.05 ? ` ${l.left.toFixed(1)} 分${some && l.guess ? '＊' : ''}` : ''}`).join('、')}</small>` : ''; };
  const line = (id) => {
    const out = hurtFor(g, id).filter((x) => x.id > 0), maybe = hurt.filter((x) => x.team === id && !x.gone && x.status !== 'season' && (x.status === 'gtd' || (x.back && day >= x.back)));
    return `<div><b>${nameOf(id)}</b><ul>${out.map((x) => `<li>${esc(x.name)}${x.reason ? `（${esc(x.reason)}）` : ''}，${backText(x)}</li>`).join('')}${maybe.map((x) => `<li>${esc(x.name)}${x.reason ? `（${esc(x.reason)}）` : ''}：${x.status === 'gtd' ? '出賽存疑' : '已到預計復出日，請確認'}</li>`).join('')}${out.length + maybe.length ? '' : '<li>自己的名單沒有人缺陣</li>'}</ul>${more(id)}</div>`;
  };
  return `<div class="hurtbox"><h3>預計缺陣</h3><div class="hurts">${line(g.away)}${line(g.home)}</div><a href="#injury">編輯傷兵名單</a>${[g.away, g.home].some((id) => hurtFor(g, id).some((x) => lossOf(x).auto)) ? ` <small>${credit()}</small>` : ''}</div>`;
}

const stamp = (t) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
function othersBox() { // 自動名單裡還沒填數據的人，依球隊排好，收合起來
  const extra = new Map(roster().filter((x) => x.id < 0).map((x) => [-x.id, x])), a = others(), loss = new Map(a.map((f) => [f.id, extra.has(f.id) ? lossOf(extra.get(f.id)) : {}])), score = (f) => f.status === 'gtd' ? 0 : loss.get(f.id).left || 0;
  const about = (f) => { const l = loss.get(f.id), cut = score(f) >= 0.05 ? `每場再少 ${score(f).toFixed(1)} 分` : ''; return l.min === undefined ? '本季沒有出賽數據，不扣分' : l.day || l.auto ? `DPM ${signed(l.dpm)}${l.auto ? '' : `（${short(l.day)} 貼上）`}${cut ? `，${cut}` : ''}` : cut && `估計${cut}`; };
  if (!a.length) return '';
  const real = (f) => loss.get(f.id).min !== undefined && (loss.get(f.id).auto || loss.get(f.id).day);
  const li = (f) => `<li><span><b>${esc(f.name)}</b>${f.part ? `（${esc(partText(f.part))}）` : ''}：${STATUS[f.status]}${f.status === 'season' ? '' : f.back ? `，預計 ${short(f.back)}` : f.game ? `（${short(f.game)} 的比賽）` : ''}${about(f) ? `<br><small>${about(f)}</small>` : ''}</span><button data-hadd="${+f.id}" aria-label="填寫${esc(f.name)}的資料">填資料</button></li>`;
  return `<section><details class="card pad others"><summary>其他傷兵 ${a.length} 人（自動名單，${a.some((f) => real(f)) ? `${a.filter(real).length} 人用 databallr 的 DPM，其他用估計值` : '用估計 DPM 扣分'}）</summary>${info.dpm ? `<p class="hint">${credit()}</p>` : ''}<div class="teams2">${IDS.filter((id) => a.some((f) => f.team === id)).map((id) => `<div><h3>${nameOf(id)}</h3><ul>${a.filter((f) => f.team === id).sort((p, q) => score(q) - score(p)).map(li).join('')}</ul></div>`).join('')}</div><p class="hint">估計 DPM 由本季基本數據推算，和真的 DPM 平均差約 1，防守型球員和中鋒誤差較大。要換成真的 DPM，可以用上面的「貼上 DPM」一次補上，或按「填資料」逐一輸入。資料來源：BALLDONTLIE。</p></details></section>`;
}

// 貼上 DPM：讀完馬上存、清空輸入框，可以接著貼下一段
function pasteDpms(text) {
  const { rows, ...rest } = readDpms(text, info.season ? info.season + 1 : 0), day = dayOf(Date.now()), before = dpms.length;
  dpmMsg = { ...rest, rows };
  if (rows.length) { setDpms(addDpms(dpms, rows.map((x) => ({ ...x, team: TEAMS[x.team] ? x.team : '', day })))); dpmMsg.fresh = dpms.length - before; saveDpms(); }
  render();
}
const nameList = (a, n) => a.slice(0, n).map((x) => esc(x.name ?? x)).join('、') + (a.length > n ? `等 ${a.length} 人` : '');
function dpmBox() {
  const list = roster().filter((x) => !x.gone && !TRADED.test(x.reason || '')).map((x) => ({ name: x.name, filled: Number.isFinite(x.dpm), x, l: lossOf(x) })).map((x) => ({ ...x, own: x.filled && !x.l.auto }));
  const own = list.filter((x) => x.own), kept = list.filter((x) => x.filled && x.l.auto), auto = list.filter((x) => x.l.auto && x.l.min !== undefined), real = list.filter((x) => x.l.day && x.l.min !== undefined), rough = list.filter((x) => x.l.guess), none = list.filter((x) => !x.own && x.l.min === undefined);
  const big = rough.filter((x) => x.l.left >= 0.5).sort((a, b) => b.l.left - a.l.left), differ = own.filter((x) => { const r = realOf(x.x); return r && Math.abs(r.dpm - x.x.dpm) >= 0.05; });
  const last = dpms.map((x) => x.day).sort().at(-1), old = dpms.filter((x) => Date.now() - Date.parse(x.day) > 15 * 864e5).length, m = dpmMsg;
  const now = m?.rows.length ? list.filter((x) => m.rows.some((r) => sameName(r.name, x.name))) : [];
  const result = !m ? '' : `<div class="dpmout" role="status">${m.rows.length
    ? `<p><b class="pos">讀到 ${m.rows.length} 人，已經存好。</b>新增 ${m.fresh} 人、更新 ${m.rows.length - m.fresh} 人${m.total ? `，全部 ${m.total} 人目前存了 ${dpms.length} 人` : ''}。</p><p>${now.length ? `其中 ${now.length} 人在傷兵名單：${nameList(now, 12)}。` : '這一段沒有傷兵名單裡的人。'}</p><p>這一段最後一位是 <b>${esc(m.rows.at(-1).name)}</b>。要繼續的話，在 Databallr 往下捲到他，再複製貼上一次。</p>`
    : `<p><b class="neg">沒有讀到 DPM，原本的資料沒有變動。</b>${m.old ? '' : '請確認 Databallr 的表格有 DPM 這一欄，用 Cmd + A 全選後再複製。'}</p>`}${m.old ? `<p class="neg">有 ${m.old} 人是其他球季的數據，沒有採用。請把球季選成 ${info.season + 1}。</p>` : ''}${m.bad.length ? `<p>${nameList(m.bad, 5)}的 DPM 讀不到，已略過。</p>` : ''}${m.full ? '<p class="neg">瀏覽器空間不足，重新整理後這次的資料會不見。</p>' : ''}</div>`;
  return `<section><details class="card pad paste" ${m ? 'open' : ''}><summary>貼上 DPM（從 Databallr 一次補上）</summary>
      <label for="h-dpms">在 ${DATABALLR('stats', 'Databallr 球員數據')}按 Cmd + A 全選、Cmd + C 複製，再點下面的框按 Cmd + V</label><textarea id="h-dpms" rows="3" placeholder="貼在這裡，貼上後會自動讀取" autocomplete="off" spellcheck="false"></textarea>
      ${info.dpm ? '<p class="hint">傷兵的 DPM 已經會自動抓，平常不用貼。貼上的只用在自動抓不到的人。</p>' : ''}<p class="hint">Databallr 一次只會載入一部分球員，所以要往下捲、分幾次貼。每次都會累加，不會蓋掉前面貼的人。</p>${result}
      <h3>目前狀況</h3><ul><li>傷兵 ${list.length} 人：${info.dpm ? `自動抓的 ${auto.length} 人、` : ''}自己填 DPM ${own.length} 人、用貼上的 ${real.length} 人、用估計值 ${rough.length} 人、沒有數據 ${none.length} 人</li>
      ${big.length ? `<li>還在用估計值、影響較大的：<b>${nameList(big, 8)}</b></li>` : ''}
      ${none.length ? '<li>沒有數據的人本季還沒有出賽紀錄，沒有上場分鐘，所以就算貼了 DPM 也不會扣分</li>' : ''}
      ${kept.length ? `<li>你填過 DPM、但現在採用 databallr 的：${nameList(kept, 8)}。你填的數字還留著，databallr 沒有資料時才會用</li>` : ''}
      ${differ.length ? `<li>自己填的和貼上的不同，以自己填的為準：${differ.slice(0, 8).map((x) => `${esc(x.name)}（填 ${signed(x.x.dpm)}，貼上 ${signed(realOf(x.x).dpm)}）`).join('、')}${differ.length > 8 ? `等 ${differ.length} 人` : ''}</li>` : ''}
      ${dpms.length ? `<li>共存了 ${dpms.length} 名球員，最近一次在 ${short(last)} 貼上${old ? `，<b class="neg">其中 ${old} 人已超過兩週，建議重貼</b>` : ''}。以後有人受傷會自動套用</li>` : ''}</ul>
      ${dpms.length ? '<div class="row left"><button id="dpm-clear" data-dpmclear="1">清除貼上的 DPM</button></div>' : ''}</details></section>`;
}

const focusHurt = () => document.getElementById(document.getElementById('hurt-add').open ? 'h-name' : 'h-open').focus(); // 表單收起來時，改停在標題上

function injuryPage() {
  const today = dayOf(Date.now()), e = hurt.find((x) => x.id === editing) || draft || {};
  const field = (key, label, attrs, hint = '') => `<label>${label}<input id="h-${key}" name="${key}" ${attrs} value="${esc(e[key] ?? (key === 'since' && !editing ? today : ''))}">${hint ? `<small>${hint}</small>` : ''}</label>`;
  const row = (x) => {
    const next = games.filter((g) => !g.final && plays(g, x.team) && dayOf(g.time) >= today);
    const miss = next.filter((g) => outOn(x, dayOf(g.time))), first = x.back && next.find((g) => dayOf(g.time) >= x.back), l = lossOf(x);
    const gtd = x.status === 'gtd', season = x.status === 'season', due = !gtd && !season && !x.gone && x.back && x.back <= today, old = Math.round((Date.parse(today) - Date.parse(x.updated)) / 864e5);
    return `<tr><th scope="row">${nameOf(x.team)}</th><td class="tl"><b>${esc(x.name)}</b>${x.reason ? `<br><small>${esc(x.reason)}</small>` : ''}</td><td>${x.since ? `${short(x.since)}<br><small>已缺 ${l.missed} 場</small>` : '沒填'}</td>
      <td title="${esc(x.note || '')}">${x.gone ? '<b>已不在傷兵名單</b><br><small>可能已復出</small>' : due ? '<b class="neg">請確認是否復出</b>' : gtd ? `出賽存疑${x.back ? `<br><small>預估 ${short(x.back)}</small>` : ''}` : season ? '本季報銷' : x.back ? short(x.back) : '未定'}</td><td>${due || x.gone ? '—' : gtd ? '賽前決定' : season ? `${miss.length} 場` : x.back ? `${miss.length} 場` : '未定'}${first && !due && !x.gone && !gtd && !season ? `<br><small>最快 ${short(dayOf(first.time))} 對${nameOf(first.away === x.team ? first.home : first.away)}</small>` : ''}</td>
      <td>${x.gone ? '不扣分' : l.full ? `${l.left.toFixed(1)} 分${l.guess ? ' <span class="tag">估計</span>' : l.auto ? ` <span class="tag">${DATABALLR('', 'databallr')}</span>` : l.day ? ` <span class="tag">${short(l.day)} 貼上</span>` : ''}<br><small>原本 ${l.full.toFixed(1)} 分</small>` : '沒填'}</td><td>${short(x.updated)}${old >= 7 ? `<br><small class="neg">${old} 天沒更新</small>` : ''}</td>
      <td><button data-hedit="${x.id}" aria-label="編輯${esc(x.name)}">編輯</button> <button data-hdel="${x.id}" aria-label="移除${esc(x.name)}">移除</button></td></tr>`;
  };
  const list = [...hurt].sort((a, b) => IDS.indexOf(a.team) - IDS.indexOf(b.team) || (a.back || '9').localeCompare(b.back || '9'));
  return `<div class="head"><div><h1>傷兵名單</h1><p>${info.injuries ? `自動更新：${stamp(info.injuries.updated)}。出賽狀態會自動改，復出日有新消息才改，${info.dpm ? `DPM 先用自動抓的，抓不到才依序用你填的、貼上的、估計值。${credit()}` : '沒填 DPM 的球員先用貼上的 DPM，沒貼過就用估計值'}` : '輸入預計復出日，網站會算出會缺席幾場，並帶進評分表'}</p></div></div>
    <section><h2>目前名單</h2>${list.length ? `<div class="card scroll"><table class="wide sm hurt"><thead><tr><th scope="col">球隊</th><th scope="col" class="tl">球員</th>${['開始缺陣', '預計復出', '預計缺席', '每場再少', '更新', '操作'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : '<p class="note">還沒有資料。按下面的「新增球員」輸入第一名，就會看到他預計缺席幾場。</p>'}</section>
    <section><details id="hurt-add" class="card pad paste" ${adding || editing || draft ? 'open' : ''}><summary id="h-open">${editing ? '編輯球員' : '新增球員'}</summary><form id="hurt-form" class="hform">
      <label>球隊<select id="h-team" name="team">${['東區', '西區'].map((c) => `<optgroup label="${c}">${IDS.filter((id) => TEAMS[id][1] === c).map((id) => `<option value="${id}" ${id === (e.team || state.favs[0]) ? 'selected' : ''}>${nameOf(id)}</option>`).join('')}</optgroup>`).join('')}</select></label>
      ${field('name', '球員', 'type="text" maxlength="30" required autocomplete="off"')}${field('reason', '傷勢（選填）', 'type="text" maxlength="40" placeholder="例如 膝蓋" autocomplete="off"')}
      <label>狀態<select id="h-status" name="status">${Object.entries(STATUS).map(([k, t]) => `<option value="${k}" ${k === (e.status || 'out') ? 'selected' : ''}>${t}</option>`).join('')}</select><small>出賽存疑不會影響評分</small></label>
      ${field('since', '開始缺陣日（選填）', 'type="date"', '第一場沒打的日期')}${field('back', '預計復出日', 'type="date"', '不知道就留空白')}
      ${field('dpm', 'DPM（選填）', 'type="number" min="-15" max="15" step="0.1" inputmode="decimal"')}${field('min', '平均分鐘（選填）', 'type="number" min="0" max="48" step="0.1" inputmode="decimal"')}${field('gp', '本季出賽場數（選填）', 'type="number" min="0" max="82" step="1" inputmode="numeric"', '季中缺過好幾段的要填')}
      <div class="row left"><button id="h-save" class="on" type="submit">${editing ? '儲存修改' : '加入名單'}</button>${editing || draft ? '<button id="h-cancel" type="button" data-hcancel="1">取消</button>' : ''}</div><p id="h-msg" class="err" role="alert"></p>
      <p class="hint">日期請用台灣日期：美國新聞寫的日期通常要加 1 天。${players().length ? '平均分鐘、出賽場數和開始缺陣日會自動更新，DPM 先用自動抓的，這裡填的只在抓不到時使用。真的 DPM ' : 'DPM 和分鐘'}可到 ${DATABALLR('stats', 'Databallr 球員數據')}${players().length ? '查' : '查，兩個都填才會影響評分表'}。</p></form></details></section>
    <section><details class="card pad paste" ${pasted ? 'open' : ''}><summary>貼上整份名單（一次匯入多人）</summary>
      <label for="h-paste">從表格複製後貼上，欄位順序：球隊、球員、傷勢、狀態與復出時間（前面多一欄類別也可以）</label><textarea id="h-paste" rows="6">${esc(pasted?.text || '')}</textarea>
      <label class="check"><input id="h-us" type="checkbox" ${pasted?.us === false ? '' : 'checked'}> 名單寫的是美國日期（自動加 1 天）</label>
      <div class="row left"><button id="h-read" data-hread="1">檢查內容</button>${pasted?.rows.length ? `<button id="h-import" class="on" data-himport="1">匯入 ${pasted.rows.length} 人</button>` : ''}</div>
      ${pasted ? `<p aria-live="polite">讀到 ${pasted.rows.length} 人${pasted.bad.length ? `，<b class="neg">看不懂 ${pasted.bad.length} 行</b>：${pasted.bad.slice(0, 3).map((t) => esc(t.slice(0, 40))).join('；')}` : ''}。請確認下面的狀態和日期，再按匯入。</p><ul>${pasted.rows.map((x) => `<li>${nameOf(x.team)} <b>${esc(x.name)}</b>：${STATUS[x.status]}${x.status === 'season' ? '' : x.back ? `，預計 ${short(x.back)} 復出` : '，復出時間未定'}</li>`).join('')}</ul>` : ''}</details></section>
    ${dpmBox()}
    ${othersBox()}
    <p class="foot">「每場再少」已扣掉球隊成績反映過的部分：缺席越久，要再扣的越少。自己填的名單和貼上的 DPM 只存在這個瀏覽器，朋友看不到；在模擬頁開啟自動存檔後，會一起存進檔案。復出日是預估，開賽前請再確認官方名單。</p>`;
}

// 把貼上的表格變成名單。日期只認「至、預估、最快」後面的，範圍取較晚的一天
let pasted = null;
const newId = () => Math.max(Date.now(), ...hurt.map((x) => x.id + 1));
function readPaste(text, us) {
  const rows = [], bad = [], today = dayOf(Date.now()), alias = { '76人': 'PHI', 塞爾蒂克: 'BOS', 速龍: 'TOR', 鵜鶘: 'NOP' };
  const teamOf = (t) => IDS.find((id) => t === nameOf(id) || t.toUpperCase() === id) || alias[t];
  for (const line of text.split('\n').filter((t) => t.trim())) {
    const c = line.split('\t').map((t) => t.trim()), i = c.findIndex(teamOf);
    if (c.includes('球員')) continue; // 標題列
    if (i < 0 || !c[i + 1]) { bad.push(line.trim()); continue; }
    const kind = c.slice(0, i).join(''), note = c[i + 3] || '', all = kind + note;
    const status = /報銷|本季剩餘|賽季結束/.test(all) ? 'season' : /賽前決定|每日觀察|存疑/.test(note) && !/中長期/.test(kind) ? 'gtd' : 'out';
    const m = note.match(/(?:至|預估|預計|最快|最慢)[^，。（）]*?(\d{1,2}\/\d{1,2}(?:\s*[～~\-–]\s*\d{1,2}\/\d{1,2})?)/), d = m?.[1].match(/\d{1,2}\/\d{1,2}/g)?.at(-1).split('/').map(Number);
    let back = '';
    if (d && status !== 'season') {
      const y = +today.slice(0, 4) + (d[0] < 7 && +today.slice(5, 7) > 7 ? 1 : 0), iso = `${y}-${String(d[0]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`;
      if (Number.isFinite(Date.parse(iso))) back = us ? shift(iso, 1) : iso;
    }
    rows.push({ team: teamOf(c[i]), name: c[i + 1].slice(0, 30), reason: (c[i + 2] || '').slice(0, 40), status, back, note: note.slice(0, 100) });
  }
  return { text, us, rows, bad };
}
function importPaste() { // 已經在名單裡的人只更新傷勢、狀態和日期，保留原本填的 DPM、分鐘、場數、開始缺陣日
  for (const r of pasted.rows) {
    const old = hurt.find((x) => samePlayer(x, r));
    const item = { since: '', ...old, ...r, id: old?.id || newId(), updated: dayOf(Date.now()) };
    delete item.gone;
    hurt = [...hurt.filter((x) => x !== old), item];
  }
  pasted = null; editing = null; saveHurt(); render();
}

function saveInjury(form) {
  const v = Object.fromEntries(new FormData(form)), num = (t) => t === '' ? undefined : parseFloat(t);
  const msg = (t) => { document.getElementById('h-msg').textContent = t; };
  const name = v.name.trim();
  if (!name) return msg('請輸入球員名字。');
  if (v.back && v.since && v.back <= v.since) return msg('預計復出日要晚於開始缺陣日。');
  if (hurt.some((x) => x.id !== editing && x.team === v.team && x.name.toLowerCase() === name.toLowerCase())) return msg('這名球員已經在名單裡，請按「編輯」修改。');
  const item = { note: '', id: editing || newId(), status: v.status, team: v.team, name, reason: v.reason.trim(), since: v.since, back: v.back, dpm: num(v.dpm), min: num(v.min), gp: num(v.gp), updated: dayOf(Date.now()) };
  const f = findFeed(feed(), item);
  if (f) item.fed = feedKey(f); // 記下目前的自動名單，之後有新消息才會改掉自己填的內容
  hurt = [...hurt.filter((x) => x.id !== item.id), item]; editing = draft = null;
  saveHurt(); render(); focusHurt();
}

// 換算器每一列：{ team, pid 傷兵名單裡的編號（'other' 表示自己輸入）, name, dpm, min }
const linked = (o) => roster().find((x) => x.id === o.pid && x.team === o.team);
// 從名單挑的球員會扣掉球隊成績已反映的部分；自己輸入的照原本數字算
const manualLoss = (g, id) => sum(outsOf(g).filter((o) => o.team === id).map((o) => { const x = linked(o); return x ? lossOf({ ...x, dpm: o.dpm, min: o.min, typed: true }).left : outLoss([o], id); }));
const rowOf = (raw) => { const x = known(raw); return { team: x.team, pid: x.id, name: x.name, dpm: x.dpm, min: x.min }; };

function playerPick(g, o, i) {
  const list = roster().filter((x) => x.team === o.team && !x.gone), taken = outsOf(g).filter((y) => y !== o).map((y) => y.pid), own = o.pid === 'other' || (!linked(o) && !!o.name) || !list.length;
  const input = own ? `<input id="o-${i}-name" data-out="${i}" data-key="name" type="text" maxlength="30" placeholder="球員名字（選填）" aria-label="球員名字" value="${esc(o.name ?? '')}">` : '';
  return `<div class="outname">${list.length ? `<label>球員<select id="o-${i}-pid" data-out="${i}" data-key="pid"><option value="">請選擇球員</option>${list.map((x) => `<option value="${x.id}" ${x.id === o.pid ? 'selected' : ''} ${taken.includes(x.id) ? 'disabled' : ''}>${esc(x.name)}（${STATUS[x.status] || STATUS.out}）</option>`).join('')}<option value="other" ${own ? 'selected' : ''}>其他球員，自己輸入</option></select></label>` : '<span class="olabel">球員（傷兵名單沒有這隊的人）</span>'}${input}</div>`;
}

function outsBox(g) {
  const outs = outsOf(g), L = [g.away, g.home].map((id) => manualLoss(g, id));
  const field = (o, i, key, label, attrs) => `<label>${label}<input id="o-${i}-${key}" data-out="${i}" data-key="${key}" ${attrs} value="${esc(o[key] ?? '')}"></label>`;
  return `${outs.map((o, i) => `<div class="out"><b>${nameOf(o.team)}</b>${playerPick(g, o, i)}${field(o, i, 'dpm', 'DPM', 'type="number" min="-15" max="15" step="0.1"')}${field(o, i, 'min', '平均分鐘', 'type="number" min="0" max="48" step="0.1"')}
      <button data-delout="${i}" aria-label="移除第 ${i + 1} 名">移除</button></div>`).join('')}
    <div class="row left"><button id="add-away" data-addout="${g.away}">加${nameOf(g.away)}缺陣球員</button><button id="add-home" data-addout="${g.home}">加${nameOf(g.home)}缺陣球員</button></div>
    <p id="outs-sum" aria-live="polite">${outsSum(g, L)}</p>`;
}
const outsSum = (g, L) => outsOf(g).length ? `缺陣影響：${nameOf(g.away)}每場約少 <b>${L[0].toFixed(1)}</b> 分，${nameOf(g.home)}約少 <b>${L[1].toFixed(1)}</b> 分` : '';

const complete = (o) => Number.isFinite(o.dpm) && Number.isFinite(o.min);
// 缺陣名單有變動時，重新算傷兵分數並移動滑桿
function applyOuts(g) {
  const mine = (sheet.games[g.id] ??= {}), outs = mine.outs || [];
  const L = [g.away, g.home].map((id) => manualLoss(g, id));
  if (outs.some(complete)) mine.injury = Math.round(injuryScore(...L) * 10) / 10; else { delete mine.injury; if (!outs.length) delete mine.outs; } // 還沒選球員時維持自動分數
  document.getElementById('s-injury').value = 10 - (mine.injury ?? autoOf(g).injury);
  document.getElementById('outs-sum').innerHTML = outsSum(g, L);
}

function sheetNow(g) {
  const v = { ...autoOf(g), ...sheet.games[g.id] };
  return { v, s: sheetScore(stats[g.away], stats[g.home], { ...v, fa: stats[g.away].four || sheet.teams[g.away], fh: stats[g.home].four || sheet.teams[g.home] }) };
}

function sheetResult(g) {
  const { s } = sheetNow(g), even = Math.abs(s.home - s.away) < 0.005;
  return `<div class="sum"><span>${nameOf(g.away)} <b>${s.away.toFixed(2)}</b></span><span><b>${s.home.toFixed(2)}</b> ${nameOf(g.home)}</span></div>
    <p><b>${even ? '完全平手' : `看好${nameOf(s.home > s.away ? g.home : g.away)}，領先 ${s.gap.toFixed(2)} 分`}</b>　${LEVELS[s.level]}</p>`;
}

function restText(g) {
  const say = (id, d) => `${nameOf(id)}${d === 1 ? '背靠背（前一天才打）' : d > 1 ? `休 ${d - 1} 天` : '本季第一場'}`;
  const [a, h] = pred.rest.get(g.id) || [];
  return `自動：${say(g.away, a)}，${say(g.home, h)}`;
}

const fourTable = (g) => `<details><summary>看四大要素數字</summary><div class="fgrid"><span></span><b>${nameOf(g.away)}</b><b>${nameOf(g.home)}</b>${FACTORS.map((f) => `<span>${f.name}${f.low ? '<small>（越低越好）</small>' : ''}</span>${[g.away, g.home].map((id) => `<span class="num">${stats[id].four[f.key].toFixed(1)}</span>`).join('')}`).join('')}</div>
      <p class="hint">用本季每場的球員數據加總算出，每次更新都會重算。</p></details>`;

function sheetBox(g) {
  const { v, s } = sheetNow(g);
  const two = (a) => `<span class="num">${a.toFixed(1)}</span><span class="num r">${(10 - a).toFixed(1)}</span>`;
  const auto = (key, name, w, hint) => `<div class="srow"><div class="sname">${name}　<small>${percent(w)}</small></div><div class="spair" data-pair="${key}">${two(s.parts[key])}</div><small class="shint">${hint}</small></div>`;
  const slide = ([key, name, fixed]) => { const hint = key === 'rest' ? restText(g) : key === 'injury' ? injuryHint(g, fixed) : key === 'court' ? `自動：${nameOf(g.away)}客場 ${wl(stats[g.away].awayRec)}，${nameOf(g.home)}主場 ${wl(stats[g.home].homeRec)}` : fixed; return `<div class="srow"><label class="sname" for="s-${key}">${name}　<small>${percent(WEIGHTS[key === 'court' ? 'home' : key])}</small></label>
    <div class="spair" data-pair="${key}">${two(v[key])}</div><input id="s-${key}" type="range" min="0" max="10" step="${key === 'rest' ? 0.5 : 0.1}" value="${10 - v[key]}" data-slide="${key}" aria-label="${name}，往右偏向${nameOf(g.home)}"><small class="shint" ${key === 'injury' ? 'id="inj-hint"' : ''}>${hint}</small>${key === 'injury' ? `<details ${outsOf(g).length ? 'open' : ''}><summary>用傷兵換算器自動計算</summary><div id="outs">${outsBox(g)}</div>
      <p class="hint">選單只列出該隊在傷兵名單裡的球員，選了會帶入 DPM 和分鐘。填了這裡，就會取代傷兵頁的自動分數。DPM 和上場分鐘可到 ${DATABALLR('stats', 'Databallr 球員數據')}查。只填最近才缺陣的球員；已經休息很久的，球隊近況早就反映了，再填會重複扣分。</p></details>` : ''}</div>`; };
  const cell = (id, f) => `<input type="number" inputmode="decimal" min="0" max="100" step="0.1" id="q-${id}-${f.key}" data-team="${id}" data-factor="${f.key}" value="${sheet.teams[id]?.[f.key] ?? ''}" aria-label="${nameOf(id)}${f.name}">`;
  const rate = ([hit, n]) => n ? pct(hit / n) : '累積中';
  return `<div class="sheet" data-game-id="${g.id}"><h3>賽前評分表</h3><div id="sheet-out" aria-live="polite">${sheetResult(g)}</div>
    <div class="shead"><span>${nameOf(g.away)}</span><span class="r">${nameOf(g.home)}</span></div>
    ${auto('net', '淨效率基本盤', WEIGHTS.net, '自動：本季淨勝分 65%，近 10 場 35%')}
    ${auto('four', '四大要素綜合', WEIGHTS.four, stats[g.away].four && stats[g.home].four ? '自動：本季每場數據加總' : '沒有填數字時以 5 比 5 計算')}
    ${stats[g.away].four && stats[g.home].four ? fourTable(g) : `<details><summary>填寫四大要素（選填）</summary><div class="fgrid"><span></span><b>${nameOf(g.away)}</b><b>${nameOf(g.home)}</b>${FACTORS.map((f) => `<span>${f.name}${f.low ? '<small>（越低越好）</small>' : ''}</span>${cell(g.away, f)}${cell(g.home, f)}`).join('')}</div>
      <p class="hint">填百分比數字，例如 56.2。兩隊都填才會計分；每隊填一次，之後的比賽會沿用。數字可到 ${DATABALLR('teams', 'Databallr 球隊數據')}按 Offense 查；它只有 TS%，沒有 eFG%，兩隊都用 TS% 就能比較。</p></details>`}
    ${SLIDERS.map(slide).join('')}
    <div class="row"><button id="sheet-reset" data-reset="${g.id}">恢復傷兵、體能、主客場的自動值</button></div>
    <p class="hint">你調整的分數只存在自己的瀏覽器。只用自動項目回測本季 ${sheetRec.all[1]} 場，猜對 ${rate(sheetRec.all)}；其中明顯優勢局 ${sheetRec.high[1]} 場，猜對 ${rate(sheetRec.high)}。</p></div>`;
}

// 拉動時只更新數字，不重畫整頁，滑桿才不會中斷
function sheetInput(t) {
  const box = t.closest('.sheet'), g = games.find((x) => x.id === +box.dataset.gameId);
  if (t.dataset.out) {
    const o = outsOf(g)[t.dataset.out];
    if (t.dataset.key === 'pid') { // 選了球員就帶入 DPM 和分鐘，並重畫這一區
      const x = roster().find((y) => y.id === +t.value);
      for (const k of ['pid', 'name', 'dpm', 'min']) delete o[k];
      Object.assign(o, x ? rowOf(x) : t.value === 'other' ? { pid: 'other' } : {});
      document.getElementById('outs').innerHTML = outsBox(g);
      document.getElementById(x && known(x).dpm === undefined ? `o-${t.dataset.out}-dpm` : t.value === 'other' ? `o-${t.dataset.out}-name` : t.id)?.focus();
    } else if (t.dataset.key === 'name') o.name = t.value;
    else { const n = parseFloat(t.value), ok = n >= +t.min && n <= +t.max; if (ok) o[t.dataset.key] = n; else delete o[t.dataset.key]; t.setAttribute('aria-invalid', t.value !== '' && !ok); }
    applyOuts(g);
  } else if (t.dataset.slide) (sheet.games[g.id] ??= {})[t.dataset.slide] = 10 - t.value;
  else {
    const team = (sheet.teams[t.dataset.team] ??= {}), n = parseFloat(t.value);
    if (t.value !== '' && n >= 0 && n <= 100) team[t.dataset.factor] = n; else delete team[t.dataset.factor];
  }
  for (const id of Object.keys(sheet.games)) if (games.find((x) => x.id === +id)?.final !== false) delete sheet.games[id]; // 打完的比賽不用留
  sheetRefresh(g, box);
}

function sheetRefresh(g, box) {
  saveSheet();
  const { v, s } = sheetNow(g), now = { ...s.parts, ...v };
  document.getElementById('sheet-out').innerHTML = sheetResult(g);
  document.getElementById('inj-hint').innerHTML = injuryHint(g, SLIDERS.find(([key]) => key === 'injury')[2]);
  for (const el of box.querySelectorAll('[data-pair]')) { const a = now[el.dataset.pair]; el.children[0].textContent = a.toFixed(1); el.children[1].textContent = (10 - a).toFixed(1); }
}

// ---- 投注紀錄：假錢（模擬）和真錢（自己去買，這裡只記帳），都只存在自己的瀏覽器 ----
// 真錢的紀錄多一個 real: true；沒有這個標記的一律是假錢，所以以前的紀錄不用改
const BETS = 'nba-bets';
const readSim = () => { try { const s = JSON.parse(localStorage.getItem(BETS)) || {}; return { budget: s.budget || 500, bets: Array.isArray(s.bets) ? s.bets : [] }; } catch { return { budget: 500, bets: [] }; } };
const sim = readSim();
const saveSim = () => { try { localStorage.setItem(BETS, JSON.stringify(sim)); } catch {} autoSave(); };
addEventListener('storage', (e) => { if (e.key === BETS) { Object.assign(sim, readSim()); if (['sim', 'real'].includes(page())) render(); } }); // 同時開兩個分頁時，紀錄保持一致
const odds = {}; // 輸入中的賠率：{ 比賽編號: { 球隊: 賠率 } }
const gameOf = (id) => games.find((g) => g.id === id);
const money = (v) => Math.round(Math.abs(v)).toLocaleString('en-US');
const plus = (v) => (Math.round(v) < 0 ? '−' : Math.round(v) > 0 ? '+' : '') + money(v);
const betGames = (b) => legsOf(b).map((x) => gameOf(x.game));
const firstGame = (b) => betGames(b).filter(Boolean).sort((x, y) => x.time.localeCompare(y.time))[0]; // 過關算在最早開打那場的日期
const refunded = (b) => betGames(b).every((g) => g?.postponed);
const isReal = (b) => b.real === true;
const started = (g) => Date.now() >= Date.parse(g.time);
let kind = 'fake'; // 賽程頁現在要記哪一種；每次打開網站都從假錢開始，避免誤記成真錢
const realNow = () => page() === 'real' || (page() !== 'sim' && kind === 'real'); // 在模擬頁、真錢頁就固定是那一種
const kindPick = (at) => `<div class="days kinds" role="group" aria-label="這筆是真錢還是假錢">${[['fake', '假錢（模擬）'], ['real', '真錢（已去買）']].map(([v, t]) => `<button id="${at}-${v}" data-kind="${v}" class="${kind === v ? 'on' : ''}" aria-pressed="${kind === v}">${t}</button>`).join('')}</div>`;
const minStake = (real) => real ? 10 : 100;
const paid = (day) => sum(sim.bets.filter((b) => { const g = firstGame(b); return isReal(b) && g && dayOf(g.time) === day && !refunded(b); }).map((b) => b.stake)); // 當天記了多少真錢
const spent = (day) => sum(sim.bets.filter((b) => { const g = firstGame(b); return !isReal(b) && g && dayOf(g.time) === day && !refunded(b); }).map((b) => b.stake)); // 每天預算只算假錢
const product = (a) => a.reduce((x, y) => x * y, 1);
// 開打後收合的區塊（賽前分析 pre、補記投注 late），在 state.folds 記住使用者開關過哪些；重畫、換比賽再回來都不會變
const fold = (key, name, title, body, open = false) => `<details class="${name}" data-fold="${key}" ${state.folds[key] ?? open ? 'open' : ''}><summary id="fold-${key}">${title}</summary>${body}</details>`;
app.addEventListener('toggle', (e) => { if (e.target.dataset.fold) state.folds[e.target.dataset.fold] = e.target.open; }, true);
const minLegs = {}; // 每場的「過關數」：運彩賽事編號旁的小數字，1 可單場買，2、3 要湊滿關數
const SLIP = 'nba-slip'; // 還沒買的過關單，重新整理後還在
let slip = (() => { try { const a = JSON.parse(localStorage.getItem(SLIP)); return Array.isArray(a) ? a.filter((x) => TEAMS[x?.team] && x.odds > 1 && [1, 2, 3].includes(x.min)) : []; } catch { return []; } })();
const saveSlip = () => { try { localStorage.setItem(SLIP, JSON.stringify(slip)); } catch {} };
const chance = (g, id) => { const p = pred.home.get(g.id); return id === g.home ? p : 1 - p; };
// 有把握：評分表是明顯優勢局，而且買的就是看好的那隊
const isSure = (g, id) => { const { s } = sheetNow(g); return s.level === 2 && id === (s.home > s.away ? g.home : g.away); };

function verdict(g, id) {
  const o = odds[g.id]?.[id];
  if (!o) return '輸入賠率後，這裡會顯示划不划算';
  const back = chance(g, id) * o;
  return `預測勝率 ${pct(chance(g, id))}，賠率要高於 <b>${(1 / chance(g, id)).toFixed(2)}</b> 才划算。每投 100 元平均拿回 <b class="${back >= 1 ? 'pos' : 'neg'}">${Math.round(back * 100)} 元</b>，${back >= 1 ? '划算' : '不划算'}`;
}

function betBox(g) {
  const late = started(g), real = late || realNow(); // 開打後只能補記真錢，假錢不能補，這樣模擬才公平
  const day = dayOf(g.time), left = Math.max(0, sim.budget - spent(day)), mineBets = sim.bets.filter((b) => legsOf(b).some((x) => x.game === g.id)), need = minLegs[g.id];
  const side = (id) => `<div class="betside"><label for="odd-${id}"><b>${nameOf(id)}</b>賠率${!g.final && isSure(g, id) ? '<span class="tag">有把握</span>' : ''}</label>
      <input id="odd-${id}" type="number" inputmode="decimal" min="1.01" max="50" step="0.01" placeholder="例如 1.75" data-odd="${id}" value="${odds[g.id]?.[id] ?? ''}">
      <p class="hint" id="ev-${id}" aria-live="polite">${verdict(g, id)}</p>${need === 1 ? `<button id="buy-${id}" data-buy="${id}">${real ? `記下真錢買${nameOf(id)}` : `單場模擬買${nameOf(id)}`}</button>` : ''}<button id="leg-${id}" data-leg="${id}">把${nameOf(id)}加入過關單</button></div>`;
  const had = (name, list) => list.length ? `<p>${name}：${list.map((b) => b.legs ? `${b.legs.length} 關（${b.legs.map((x) => nameOf(x.team)).join('、')}）${money(b.stake)} 元` : `${nameOf(b.team)} ${money(b.stake)} 元（${b.odds.toFixed(2)}）`).join('、')}。<a href="${isReal(list[0]) ? '#real' : '#sim'}">看全部紀錄</a></p>` : '';
  return `<div class="bet${real ? ' real' : ''}" data-game-id="${g.id}"><h3>${late ? '補記真錢投注' : real ? '記錄真錢投注' : '模擬投注（假錢）'}</h3>
    ${late ? `<p class="hint">比賽已經開打，不能再模擬投注。如果開賽前已經用真錢買了，可以在這裡補記。</p>` : kindPick('kind')}
    <p class="hint">${real ? `這裡只記帳，不會幫你下注。請先到台灣運彩買好，再照彩券上的賠率和金額填。${short(day)} 已記真錢 ${money(paid(day))} 元。` : `照台灣運彩「不讓分」的賠率輸入。${short(day)} 還可以用 ${money(left)} 元。`}</p>
    <label class="stake need" for="need">過關數 <select id="need" data-need="1"><option value="">請選擇</option>${[[1, '1（可單場買）'], [2, '2（至少兩場一起買）'], [3, '3（至少三場一起買）']].map(([v, t]) => `<option value="${v}" ${need === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <p class="hint">看運彩賽事編號旁邊的小數字。${need > 1 ? `這場不能單買，要和其他比賽湊滿 ${need} 場，全部猜對才算贏。` : ''}</p>
    <div class="betsides">${side(g.away)}${side(g.home)}</div>
    ${need === 1 ? `<label class="stake" for="stake">${real ? '真錢金額' : '單場金額'} <input id="stake" type="number" inputmode="numeric" min="${minStake(real)}" step="10" value="${real ? '' : Math.min(100, left)}"> 元</label>` : ''}
    <p id="bet-msg" class="err" role="alert"></p>
    ${had('已模擬買（假錢）', mineBets.filter((b) => !isReal(b)))}${had('已記真錢', mineBets.filter(isReal))}</div>`;
}

const betFacts = (g, id) => ({ p: chance(g, id), ...(g.final ? { sure: false, late: true } : { sure: isSure(g, id) }) }); // 打完才補記的，評分表已經變了，不能算「有把握」

function buy(g, id) {
  const msg = (t) => { document.getElementById('bet-msg').textContent = t; };
  const real = started(g) || realNow(), o = odds[g.id]?.[id], stake = parseFloat(document.getElementById('stake').value), left = sim.budget - spent(dayOf(g.time));
  if (real !== !!document.querySelector('.bet.real #stake')) return render(); // 畫面停在開打前那一種（例如剛好開賽），先重畫，不要記錯
  if (!o) return msg(`請先輸入${nameOf(id)}的賠率，要大於 1。`);
  if (!(stake >= minStake(real))) return msg(`請填金額，至少 ${minStake(real)} 元。`);
  if (!real && stake > left) return msg(`超過當天預算，還可以用 ${money(Math.max(0, left))} 元。想省著用是好事，不必每天花完。`);
  sim.bets.push({ id: Date.now(), game: g.id, team: id, odds: o, stake, ...betFacts(g, id), min: 1, ...(real ? { real: true } : {}) });
  saveSim(); render();
}

// 過關單：先把每場加進來，湊滿關數再一起買，全部猜對才贏
function addLeg(g, id) {
  const msg = (t) => { document.getElementById('bet-msg').textContent = t; }, o = odds[g.id]?.[id];
  const late = started(g);
  if (late && !document.querySelector('.bet.real[data-game-id]')) return render();
  if (!minLegs[g.id]) { msg('請先選過關數（運彩賽事編號旁邊的小數字）。'); document.getElementById('need').focus(); return; }
  if (!o) return msg(`請先輸入${nameOf(id)}的賠率，要大於 1。`);
  if (slip.length >= 8 && !slip.some((x) => x.game === g.id)) return msg('過關單最多放 8 場。');
  slip = [...slip.filter((x) => x.game !== g.id), { game: g.id, team: id, odds: o, min: minLegs[g.id] }]; // 同一場只能選一隊
  if (late) kind = 'real';
  saveSlip(); render();
}
const slipNow = () => slip.map((x) => ({ ...x, g: gameOf(x.game) })).filter((x) => x.g);

function slipBox() {
  const legs = slipNow(), real = realNow();
  if (!legs.length) return '';
  const need = slipNeed(legs), rate = product(legs.map((x) => x.odds)), p = product(legs.map((x) => chance(x.g, x.team))), back = p * rate, day = dayOf([...legs].sort((a, b) => a.g.time.localeCompare(b.g.time))[0].g.time), left = Math.max(0, sim.budget - spent(day));
  return `<div class="bet slip${real ? ' real' : ''}"><h3>過關單（${real ? '真錢' : '假錢'}）</h3>${['sim', 'real'].includes(page()) ? '' : kindPick('slip')}<ul>${legs.map((x) => `<li><span><b>${nameOf(x.team)}</b> ${x.odds.toFixed(2)}${isSure(x.g, x.team) ? '<span class="tag">有把握</span>' : ''}<br><small>${short(dayOf(x.g.time))} ${timeOf(x.g)} ${nameOf(x.g.away)}對${nameOf(x.g.home)}，過關數 ${x.min}${Date.now() >= Date.parse(x.g.time) ? '，<b class="neg">已開打</b>' : ''}</small></span><button data-unleg="${x.game}" aria-label="把${nameOf(x.team)}移出過關單">移除</button></li>`).join('')}</ul>
    ${legs.length < need ? `<p>還差 <b>${need - legs.length}</b> 場才能買，請到賽程頁再加其他比賽。</p>` : `<p>總賠率 <b>${rate.toFixed(2)}</b>，${legs.length} 場全對的機率約 ${pct(p)}。每投 100 元平均拿回 <b class="${back >= 1 ? 'pos' : 'neg'}">${Math.round(back * 100)} 元</b>，${back >= 1 ? '划算' : '不划算'}</p>
    <label class="stake" for="slip-stake">金額 <input id="slip-stake" type="number" inputmode="numeric" min="${minStake(real)}" step="10" value="${real ? '' : Math.min(100, left)}"> 元</label><p class="hint">${real ? `只記帳，不會幫你下注。${short(day)} 已記真錢 ${money(paid(day))} 元。` : `算在 ${short(day)} 的預算，還可以用 ${money(left)} 元。`}錯一場就全輸。</p>
    <button data-buyslip="1">${real ? `記下真錢買 ${legs.length} 關` : `模擬買 ${legs.length} 關`}</button>`}<p id="slip-msg" class="err" role="alert"></p></div>`;
}

function buySlip() {
  const msg = (t) => { document.getElementById('slip-msg').textContent = t; }, legs = slipNow(), real = realNow();
  if (!real && legs.some((x) => started(x.g) || x.g.final)) return msg('有比賽已經開打，請先移除那一場。');
  if (legs.some((x) => x.g.postponed)) return msg('有比賽延期，請先移除那一場。');
  const id = Date.now(), stake = parseFloat(document.getElementById('slip-stake').value), b = { id, stake, legs: legs.map(({ g, ...x }) => ({ ...x, ...betFacts(g, x.team) })), ...(real ? { real: true } : {}) }, left = sim.budget - spent(dayOf(firstGame(b).time));
  if (!(stake >= minStake(real))) return msg(`請填金額，至少 ${minStake(real)} 元。`);
  if (!real && stake > left) return msg(`超過當天預算，還可以用 ${money(Math.max(0, left))} 元。想省著用是好事，不必每天花完。`);
  sim.bets.push(b); slip = []; saveSlip(); saveSim(); render();
}

// ---- 紀錄備份：自動存成電腦裡的檔案（只有電腦版 Chrome、Edge 支援），也可手動匯出匯入 ----
// state：off 還沒設定、on 自動存檔中、ask 等你按允許、differ 檔案裡有這裡沒有的紀錄、lost 檔案不見了
const backup = { state: 'off', file: null, at: '', msg: '' };
const canAuto = 'showSaveFilePicker' in window;

// 檔案位置要記在瀏覽器的小資料庫（IndexedDB），localStorage 只能存文字
const store = (mode, run) => new Promise((ok, no) => {
  const open = indexedDB.open('nba-backup', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const tx = open.result.transaction('kv', mode), q = run(tx.objectStore('kv')); tx.oncomplete = () => { open.result.close(); ok(q.result); }; tx.onerror = () => no(tx.error); };
});

function backupText() { // 比賽、結果、拿回 只是方便你打開檔案時看，匯入時不會用到
  const bets = sim.bets.map((b) => {
    const back = settle(b, gameOf);
    return { ...b, 類型: isReal(b) ? '真錢' : '假錢', 比賽: betGames(b).map((g) => g ? `${dayOf(g.time)} ${nameOf(g.away)}對${nameOf(g.home)}` : '').join('、'), 結果: back === null ? '等待結果' : refunded(b) ? '延期退回' : back > 0 ? '贏' : '輸', 拿回: back };
  });
  return JSON.stringify({ type: 'nba-bets', version: 1, saved: new Date().toISOString(), budget: sim.budget, bets, injuries: hurt, dpms }, null, 2);
}

// 檔案可能被改過，每一筆都檢查，不合格的略過
function parseBackup(text) {
  const d = JSON.parse(text);
  if (d?.type !== 'nba-bets' || !Array.isArray(d.bets)) throw new Error('格式不符');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const okLeg = (x) => x && num(x.game) && TEAMS[x.team] && num(x.odds) && x.odds > 1 && x.odds <= 50 && num(x.p) && x.p >= 0 && x.p <= 1;
  const leg = ({ game, team, odds, p, sure, min, late }) => ({ game, team, odds, p, sure: sure === true, ...(late === true ? { late: true } : {}), ...([1, 2, 3].includes(min) ? { min } : {}) });
  const bets = d.bets.filter((b) => b && num(b.id) && num(b.stake) && b.stake >= minStake(isReal(b)) && (b.legs === undefined ? okLeg(b) : Array.isArray(b.legs) && b.legs.length >= 2 && b.legs.length <= 8 && b.legs.every(okLeg)))
    .map((b) => ({ id: b.id, stake: b.stake, ...(isReal(b) ? { real: true } : {}), ...(b.legs ? { legs: b.legs.map(leg) } : leg(b)) }));
  const day = (t) => /^\d{4}-\d\d-\d\d$/.test(t) ? t : '', str = (t, n) => typeof t === 'string' ? t.slice(0, n) : '', opt = (v) => num(v) ? v : undefined;
  const all = Array.isArray(d.injuries) ? d.injuries : []; // 舊的存檔沒有傷兵名單
  const injuries = all.filter((x) => x && num(x.id) && TEAMS[x.team] && str(x.name, 30))
    .map((x) => ({ id: x.id, team: x.team, name: str(x.name, 30), reason: str(x.reason, 40), status: STATUS[x.status] ? x.status : 'out', since: day(x.since), back: day(x.back), ...(x.gone === true ? { gone: true } : {}), ...(typeof x.fed === 'string' ? { fed: x.fed.slice(0, 40) } : {}), note: str(x.note, 100), dpm: opt(x.dpm), min: opt(x.min), gp: opt(x.gp), updated: day(x.updated) || dayOf(Date.now()) }));
  return { budget: num(d.budget) && d.budget >= 100 ? d.budget : 500, bets, injuries, dpms: cleanDpms(d.dpms), skipped: d.bets.length - bets.length + all.length - injuries.length };
}
const extra = (file) => { const have = new Set(sim.bets.map((b) => b.id)); return file.bets.filter((b) => !have.has(b.id)); };
const samePlayer = (a, b) => a.team === b.team && a.name.toLowerCase() === b.name.toLowerCase();
const extraHurt = (file) => file.injuries.filter((x) => !hurt.some((y) => sameName(x.name, y.name) && TRADED.test(x.reason) === TRADED.test(y.reason || '')));
const extraDpm = (file) => file.dpms.filter((x) => { const y = realOf(x); return !y || y.day < x.day; }); // 這裡沒有，或檔案裡的比較新
function merge(file) {
  const add = extra(file), more = extraHurt(file), dpm = extraDpm(file);
  if (!sim.bets.length) sim.budget = file.budget;
  sim.bets = [...sim.bets, ...add].sort((a, b) => a.id - b.id);
  for (const x of more) hurt = [...hurt, { ...x, id: hurt.some((y) => y.id === x.id) ? newId() : x.id }];
  if (dpm.length) setDpms(addDpms(dpms, dpm));
  saveSim(); saveHurt(); saveDpms();
  return `已加入 ${add.length} 筆紀錄${more.length ? `、${more.length} 名傷兵` : ''}${dpm.length ? `、${dpm.length} 名球員的 DPM` : ''}${file.skipped ? `，略過 ${file.skipped} 筆格式不對的` : ''}。`;
}

const showBackup = () => { const box = document.getElementById('backup'); if (box) box.innerHTML = backupBox(); };
const nowText = () => new Date().toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });
function backupFail(err) {
  if (err.name === 'NotFoundError') backup.state = 'lost';
  else if (err.name === 'NotAllowedError') backup.state = 'ask';
  else { backup.state = 'ask'; backup.msg = '剛才沒有存成功，請再按一次。'; console.error(err); }
  showBackup();
}

let writing = Promise.resolve();
function autoSave() { // 排隊寫入，避免連續下注時互相蓋到
  if (backup.state !== 'on') return writing;
  return writing = writing.then(async () => {
    if (backup.state !== 'on') return;
    await backup.file.getFile(); // 檔案被刪或移走時，這裡會先發現
    const out = await backup.file.createWritable();
    await out.write(backupText()); await out.close();
    backup.at = nowText(); backup.msg = ''; showBackup();
  }).catch(backupFail);
}

// 開始存檔前先看檔案：如果檔案裡有這裡沒有的紀錄，先問，不直接蓋掉
async function startBackup() {
  try {
    const text = await (await backup.file.getFile()).text();
    const file = text.trim() ? parseBackup(text) : null;
    if (file && (extra(file).length || extraHurt(file).length || extraDpm(file).length)) { backup.state = 'differ'; showBackup(); return; }
    backup.state = 'on'; await autoSave();
  } catch (err) {
    if (err instanceof SyntaxError || err.message === '格式不符') { backup.state = 'lost'; showBackup(); } else backupFail(err);
  }
}

async function resumeBackup() { // 打開網站時接回上次的檔案
  if (!canAuto) return;
  try {
    backup.file = await store('readonly', (s) => s.get('file')) || null;
    if (!backup.file) return;
    if (await backup.file.queryPermission({ mode: 'readwrite' }) === 'granted') await startBackup();
    else { backup.state = 'ask'; showBackup(); }
  } catch (err) { console.error(err); }
}

function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' }));
  a.download = `NBA投注紀錄-${dayOf(Date.now())}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function backupAction(act) {
  backup.msg = '';
  try {
    if (act === 'export') return download();
    if (act === 'import') return document.getElementById('bk-file').click();
    if (act === 'pick') {
      const file = await showSaveFilePicker({ suggestedName: `NBA投注紀錄-${dayOf(Date.now())}.json`, startIn: 'documents', types: [{ description: '投注紀錄', accept: { 'application/json': ['.json'] } }] });
      backup.file = file; backup.state = 'on';
      await store('readwrite', (s) => s.put(file, 'file'));
      return autoSave();
    }
    if (act === 'allow') {
      if (await backup.file.requestPermission({ mode: 'readwrite' }) === 'granted') return startBackup();
      backup.msg = '還沒有允許，所以目前沒有自動存檔。';
    }
    if (act === 'restore') { const file = parseBackup(await (await backup.file.getFile()).text()); backup.state = 'on'; const msg = merge(file); await writing; if (backup.state === 'on') backup.msg = msg; render(); return; }
    if (act === 'keep') { if (!confirm('檔案裡多出來的紀錄會被蓋掉，確定嗎？')) return; backup.state = 'on'; return autoSave(); }
    if (act === 'stop') { backup.state = 'off'; backup.file = null; await store('readwrite', (s) => s.delete('file')); backup.msg = '已停止自動存檔，原本的檔案還在。'; }
  } catch (err) { if (err.name !== 'AbortError') { console.error(err); backup.msg = '沒有成功，請再試一次。'; } }
  showBackup();
}

function backupBox() {
  const btn = (act, text, on) => `<button id="bk-${act}" data-backup="${act}"${on ? ' class="on"' : ''}>${text}</button>`;
  const pick = btn('pick', '選擇自動存檔位置', true), manual = btn('export', '匯出紀錄') + btn('import', '匯入紀錄');
  const [text, buttons] = !canAuto ? ['這個瀏覽器不支援自動存檔，請改用電腦版 Chrome，或定期按「匯出紀錄」。', ''] : {
    off: [`還沒有開啟自動存檔。選一次位置（建議放「文件」資料夾），之後每次下注或修改傷兵名單都會自動存檔。${sim.bets.length ? '' : '如果以前存過檔，請先按「匯入紀錄」。'}`, pick],
    on: [`<b class="pos">自動存檔中</b>${backup.at ? `，上次存檔 ${backup.at}` : ''}`, btn('stop', '停止自動存檔')],
    ask: ['<b class="neg">自動存檔暫停中。</b>瀏覽器重新打開後，需要你按一次允許才能繼續存檔。', btn('allow', '允許並繼續存檔', true)],
    differ: ['<b class="neg">存檔裡有一些紀錄，這個瀏覽器沒有。</b>先選要怎麼處理，才會繼續自動存檔。', btn('restore', '還原存檔裡的紀錄', true) + btn('keep', '以目前畫面為準')],
    lost: ['<b class="neg">找不到存檔，或檔案內容壞了。</b>紀錄還在這個瀏覽器裡，請重新選一個存檔位置。', pick],
  }[backup.state];
  return `<p>${text}</p><div class="row left">${buttons}${manual}</div>${backup.msg ? `<p class="hint">${backup.msg}</p>` : ''}`;
}

function betsPage(real) { // 模擬頁和真錢頁用同一個版面，但只拿自己那一種紀錄來算
  const rows = sim.bets.filter((b) => isReal(b) === real).map((b) => { const legs = legsOf(b); return { ...b, g: firstGame(b), back: settle(b, gameOf), off: refunded(b), odds: product(legs.map((x) => x.odds)), p: product(legs.map((x) => x.p)), sure: legs.every((x) => x.sure), late: legs.some((x) => x.late) }; }).sort((a, b) => (b.g?.time || '').localeCompare(a.g?.time || '') || b.id - a.id);
  const total = (list) => {
    const done = list.filter((b) => b.back !== null && !b.off), put = sum(done.map((b) => b.stake)), net = sum(done.map((b) => b.back)) - put;
    return { n: done.length, put, net, hit: done.filter((b) => b.back > 0).length, rate: put ? (put + net) / put : 0 };
  };
  const all = total(rows), color = (v) => v < 0 ? 'neg' : 'pos';
  const tile = (name, big, small, cls = '') => `<div class="card tile"><span>${name}</span><strong class="${cls}">${big}</strong><small>${small}</small></div>`;
  const line = (name, list) => { const t = total(list); return `<tr><th scope="row">${name}</th><td>${t.n}</td><td>${t.n ? pct(t.hit / t.n) : '—'}</td><td>${money(t.put)}</td><td class="${color(t.net)}">${t.n ? plus(t.net) : '—'}</td><td>${t.n ? pct(t.rate) : '—'}</td></tr>`; };
  const bet = (b) => {
    if (!b.g) return '';
    const res = b.off ? '延期退回' : b.back === null ? '等待結果' : b.back > 0 ? '贏' : '輸', open = b.back === null && Date.now() < Date.parse(b.g.time);
    const legs = legsOf(b).map((x) => ({ ...x, g: gameOf(x.game) })).filter((x) => x.g), each = (f) => legs.map((x) => `<div class="legrow">${f(x)}</div>`).join('');
    const sign = (x) => !b.legs || (!x.g.final && !x.g.postponed) ? '' : x.g.postponed ? ' 延期' : x.team === (x.g.hs > x.g.as ? x.g.home : x.g.away) ? ' <span class="pos">✓</span>' : ' <span class="neg">✗</span>';
    const kind = b.legs ? `${b.legs.length} 關` : b.min === 1 ? '單場' : '沒填';
    return `<tr><th scope="row">${short(dayOf(b.g.time))}</th><td class="tl">${each((x) => `<button class="plain" data-goto="${x.g.id}">${nameOf(x.g.away)}對${nameOf(x.g.home)}</button>`)}</td><td class="tl">${each((x) => `<b>${nameOf(x.team)}</b>${x.sure ? '<span class="tag">有把握</span>' : ''}${b.legs ? ` <small>${x.odds.toFixed(2)}</small>` : ''}${sign(x)}`)}</td><td>${kind}</td><td>${b.odds.toFixed(2)}</td><td>${money(b.stake)}</td><td>${res}</td><td class="${b.back === null ? '' : color(b.back - b.stake)}">${b.back === null ? (open && !real ? `<button data-unbet="${b.id}">取消</button>` : '—') : plus(b.back - b.stake)}</td>${real ? `<td><button data-unbet="${b.id}" aria-label="刪除${short(dayOf(b.g.time))}${legs.map((x) => nameOf(x.team)).join('、')}這筆真錢紀錄">刪除</button></td>` : ''}</tr>`;
  };
  const note = real ? (!all.n ? '還沒有已結算的真錢紀錄。先自己到台灣運彩買好，再到賽程頁點那場比賽，選「真錢（已去買）」記下來。'
      : `${all.n < 30 ? `目前只有 ${all.n} 筆，輸贏多半是運氣。` : ''}到目前為止，真錢${all.net < 0 ? `虧了 ${money(all.net)} 元` : all.net > 0 ? `賺了 ${money(all.net)} 元，但不代表之後也會賺` : '不賺不賠'}。`)
    : !all.n ? '還沒有結算的紀錄。到賽程頁選一場還沒打的比賽，輸入運彩賠率就能開始。'
    : all.n < 30 ? `目前只有 ${all.n} 筆，輸贏多半是運氣。至少累積 30 筆再看，100 筆以上才比較可靠。`
    : all.net < 0 ? '照這個結果，用真錢會虧損。' : '目前是賺的，但運氣成分仍然很大，不代表用真錢也會賺。';
  return `${real ? '<div class="head realhead"><div><h1>真錢投注</h1><p>自己到台灣運彩買的，這裡只記帳，不會幫你下注</p></div></div>' : `<div class="head"><div><h1>模擬投注</h1><p>全部是假錢，用來驗證預測在真實賠率下會不會賺</p></div>
      <label class="stake" for="budget">每天預算 <input id="budget" type="number" inputmode="numeric" min="100" step="100" value="${sim.budget}"> 元</label></div>`}
    <div class="tiles">${tile('結算輸贏', all.n ? plus(all.net) + ' 元' : '—', '已結算的比賽', all.n ? color(all.net) : '')}${tile('回收率', all.n ? pct(all.rate) : '—', '100% 才保本')}${tile('猜對', all.n ? pct(all.hit / all.n) : '—', `${all.n} 筆中 ${all.hit} 筆`)}${tile('等待結果', rows.filter((b) => b.back === null && b.g).length + ' 筆', `共 ${money(sum(rows.filter((b) => b.back === null && b.g).map((b) => b.stake)))} 元`)}</div>
    <p class="note">${note}</p>
    ${slip.length ? `<section><h2>${real ? '還沒記下的過關單' : '還沒買的過關單'}</h2><div class="card pad">${slipBox()}</div></section>` : ''}
    ${rows.length ? `<section><h2>哪一種投法比較好</h2><div class="card scroll"><table class="wide sm"><thead><tr>${['投法', '筆數', '猜對', '投入', '輸贏', '回收率'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>
      ${line('單場', rows.filter((b) => !b.legs && b.min === 1))}${line('過關（全對才贏）', rows.filter((b) => b.legs))}${rows.some((b) => !b.legs && b.min !== 1) ? line('沒填過關數（不確定能不能單買）', rows.filter((b) => !b.legs && b.min !== 1)) : ''}${line('有把握的比賽', rows.filter((b) => b.sure && !b.late))}${line('其他比賽', rows.filter((b) => !b.sure && !b.late))}${line('划算（勝率 × 賠率 ≥ 1）', rows.filter((b) => b.p * b.odds >= 1))}${line('不划算', rows.filter((b) => b.p * b.odds < 1))}</tbody></table></div></section>
    <section><h2>全部紀錄</h2><div class="card scroll"><table class="wide sm"><thead><tr><th scope="col">日期</th><th scope="col" class="tl">比賽</th><th scope="col" class="tl">買的球隊</th>${['過關數', '賠率', '金額', '結果', '輸贏', ...(real ? ['修改'] : [])].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(bet).join('')}</tbody></table></div></section>
    <div class="row left"><button id="wipe" data-wipe="${real ? 'real' : 'fake'}">清除全部${real ? '真錢' : '模擬'}紀錄</button></div>` : ''}
    <section><h2>紀錄備份（真錢、假錢、傷兵名單和貼上的 DPM 存在同一個檔案）</h2><div class="card pad"><div id="backup" aria-live="polite">${backupBox()}</div><input id="bk-file" type="file" accept=".json,application/json" aria-label="選擇要匯入的紀錄檔" hidden></div></section>
    <p class="foot">紀錄存在這個瀏覽器，換裝置時請用匯出和匯入搬過去。過關的每一場都要猜對才算贏，延期的那場賠率算 1。${real ? '填錯了就按「刪除」再重記一次。' : '開賽後不能補下或取消。'}比賽打完後，下一次更新就會自動結算。未滿 18 歲不得購買運動彩券。</p>`;
}

function scoreboard() {
  const tile = (name, [hit, n]) => `<div class="card tile"><span>${name}</span><strong>${n ? pct(hit / n) : '累積中'}</strong><small>${n ? `${n} 場猜對 ${hit} 場` : ''}</small></div>`;
  const s = pred.score;
  return `<section><h2>預測成績單</h2><div class="tiles three">${tile('本季全部', s.all)}${tile('有把握（勝率 60% 以上）', s.sure)}${tile('五五波（不到 60%）', s.toss)}</div>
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
      <div class="cell"><small>下一場</small><b>${next ? liveOf(next) ? `${vs(next)}　${liveOf(next).as} : ${liveOf(next).hs}（${periodText(liveOf(next))}）` : `${short(dayOf(next.time))} ${timeOf(next)} ${vs(next)}` : '目前沒有排定'}</b></div></div>`;
  };
  return `<section><h2>我的球隊</h2><div class="card">${state.favs.map(row).join('')}</div></section>`;
}

function detail(g) {
  const c = colorOf(g.home);
  const live = liveOf(g);
  const mid = g.final ? `${g.as} : ${g.hs}` : live ? `${live.as} : ${live.hs}` : g.postponed ? '延期' : timeOf(g);
  let body = `<p class="note">${g.postponed ? '這場比賽延期，新的時間確定後會自動更新。' : live ? `${liveBadge} ${periodText(live)}。比分在早上 6 點到下午 4 點約每 5 分鐘更新一次，網頁開著就會自動換上最新的。` : '比賽結束後，比分會在下一次更新時出現。'}</p>`;
  if (live && [...live.aq, ...live.hq].some((x) => x != null)) {
    const n = Math.max(live.aq.length, live.hq.length);
    const names = Array.from({ length: n }, (_, i) => i < 4 ? `第${'一二三四'[i]}節` : n === 5 ? '延長' : `延長${i - 3}`);
    const line = (id, q, t) => `<tr><th scope="row">${nameOf(id)}</th>${names.map((_, i) => `<td>${i < live.period ? q[i] ?? '—' : '—'}</td>`).join('')}<td><b>${t}</b></td></tr>`; // 還沒打的節次不要顯示 0
    body = `<div class="scroll"><table><thead><tr><th scope="col">各節得分</th>${names.map((x) => `<th scope="col">${x}</th>`).join('')}<th scope="col">目前</th></tr></thead>
      <tbody>${line(g.away, live.aq, live.as)}${line(g.home, live.hq, live.hs)}</tbody></table></div>` + body;
  }
  if (live) body = liveWinBox(g, live) + body;
  if (!g.postponed && !g.final && !live) body = forecastBox(g) + marketBox(g) + hurtBox(g) + sheetBox(g) + betBox(g) + slipBox() + body;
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
  } else if (g.final) body = '<p class="note">這場比賽沒有提供各節得分。</p>';
  // 開打後先看比分和球員數據，賽前分析收起來，想看再打開
  let after = '';
  if (live || g.final) {
    const f = forecast(g);
    // 評分表和預計缺陣是用「現在」的戰績和傷兵算的，打完後已經不是賽前的樣子，所以只在比賽中保留
    const pre = (g.final && f ? `<p>賽前預測：${nameOf(f.pick)} ${f.top}%${f.toss ? '（五五波）' : ''}，${guessed(g, f) ? '猜對' : '猜錯'}</p>` : '') + forecastBox(g) + marketBox(g) + (live ? hurtBox(g) + sheetBox(g) : '');
    if (pre) after += `<div class="card pad">${fold(`pre-${g.id}`, 'pre', `看賽前分析（${live ? '預測勝率、賠率、缺陣、評分表' : '預測勝率、賠率'}）`, `<div class="prebody">${pre}</div>`)}</div>`;
    // 開賽前已經在填賠率的話，開打後直接展開，填過的才不會像不見了
    if (pred.home.has(g.id)) after += `<div class="card pad">${fold(`late-${g.id}`, 'late', '補記這場的真錢投注', betBox(g) + slipBox(), !!live && Object.values(odds[g.id] || {}).some(Boolean))}</div>`;
  }
  return `<div class="detail"><div class="card"><div class="score" style="background:${c}">
      <div><small>客隊　${rec(g.away)}</small><strong>${nameOf(g.away)}</strong></div><div class="big">${mid}${live ? `<small class="live-line">${liveBadge} ${periodText(live)}</small>` : ''}</div><div class="r"><small>主隊　${rec(g.home)}</small><strong>${nameOf(g.home)}</strong></div>
    </div><div class="body">${body}</div></div>${boxCard(g)}${after}<button class="tolist" data-tolist="1">回到比賽列表</button></div>`;
}

// ---- 即時勝率儀表板：只有進行中的比賽才有，終場後自動消失 ----
function liveWinBox(g, live) {
  const m = market(g), own = pred.home.get(g.id), pre = m?.p ?? own ?? 0.5; // 賽前勝率優先用國際賠率：回測猜對 68.6%，本站公式 65.4%
  const left = timeLeft(live, g.lb), lead = live.hs - live.as;
  const show = (p) => Math.min(99, Math.max(1, Math.round(p * 100))); // 還沒打完就不顯示 0% 或 100%
  const h = show(winNow(pre, lead, left.total)), a = 100 - h, at = Date.parse(info.updated);
  const name = live.period <= 4 ? `第${'一二三四'[live.period - 1]}節` : live.period === 5 ? '延長賽' : `延長賽${live.period - 4}`;
  const over = left.sure && !left.part, done = over && live.period >= 4 && lead;
  const when = live.half ? '中場休息' : over ? `${name}結束` : left.sure ? `${name}約剩 ${clockOf(left.part)}` : `${name}（沒收到剩餘時間，先粗估）`;
  const score = lead ? `${nameOf(lead > 0 ? g.home : g.away)}領先 ${Math.abs(lead)} 分` : '兩隊平手';
  const top = h >= a ? g.home : g.away, best = Math.max(h, a), was = top === g.home ? show(pre) : 100 - show(pre);
  const change = best === was ? '和開賽前一樣' : `開賽前是 ${was}%`;
  const path = winPath(pre, live, left), end = Math.max(2880, path.at(-1)?.at || 0), side = (p) => top === g.home ? show(p) : 100 - show(p);
  const label = (n) => n === 0 ? '開賽前' : n === 'now' ? '現在' : n === 2 ? '半場' : n <= 4 ? `第${'一二三四'[n - 1]}節後` : `延長${n - 4}後`;
  const plot = path.length < 3 ? '' : `<div class="winplot"><h4>${nameOf(top)}的勝率走勢</h4>${chart('win', { label: `${nameOf(top)}勝率走勢圖`, xs: path.map((x) => x.at / end), lines: [{ color: '#2563EB', ys: path.map((x) => side(x.p)) }], ref: [50], ticks: [0, 50, 100], fmt: (v) => `${v}%`,
    marks: [[0, '開賽'], [1440 / end, '半場'], [2880 / end, '第四節末']],
    tips: path.map((x) => [label(x.n), [[`${nameOf(top)}勝率`, `${side(x.p)}%`, '#2563EB'], ...(x.n === 0 ? [] : [['分差', x.lead ? `${nameOf(x.lead > 0 ? g.home : g.away)} +${Math.abs(x.lead)}` : '平手', 'transparent']])]]) })}</div>`;
  const how = `<div class="how"><p>把三件事放在一起算：目前差幾分、比賽還剩多久、開賽前誰比較強。剩越久，賽前強弱越重要；剩越少，目前分差越重要。</p>
    <p>賽前勝率：${m ? `用開賽前的國際賠率換算（${nameOf(g.home)} ${m.h100}%），因為過去比本站公式準` : own != null ? `這場沒有國際賠率，改用本站預測（${nameOf(g.home)} ${show(own)}%），準度差一點` : '這場沒有賽前資料，從五五波開始算'}。</p>
    <p>剩餘時間：${live.clock || live.half ? '用比賽時鐘。' : left.sure ? '由球員上場時間推算，可能差幾秒。' : '這次沒有收到，先當作這一節打到一半，所以會比較不準。'}</p>
    <p>檢驗：拿本季每節結束時的比分回頭測，算出 70 到 80% 的隊伍實際約八成贏，90% 以上的約 97% 贏。第四節進行中沒有歷史比分可以檢驗。沒有算進場上傷兵、犯規和球權。</p></div>`;
  return `<section class="winbox" aria-label="即時勝率"><h3>即時勝率</h3>
    <div class="odds"><span class="${a > h ? 'up' : ''}">${nameOf(g.away)}<b>${a}%</b></span><span class="${h > a ? 'up' : ''}">${nameOf(g.home)}<b>${h}%</b></span></div>
    <div class="oddsbar" aria-hidden="true"><i style="width:${a}%;background:${colorOf(g.away)}"></i><i style="width:${h}%;background:${colorOf(g.home)}"></i></div>
    <p>${done ? `${score}，時間已經到了，等正式結果。` : `${when}，${score}。${best <= 52 ? '現在勢均力敵。' : `${nameOf(top)}較可能贏，${change}。`}`}</p>
    <p class="hint">用 ${clock(at)} 收到的比分計算，不是逐球即時${Date.now() - at > 15 * 6e4 ? '，<b>現在可能已經差很多</b>' : ''}。${!done && live.period >= 4 && left.total <= 300 ? '比賽快結束了，幾球就可能翻盤，請以轉播為準。' : ''}</p>
    ${plot}${fold(`win-${g.id}`, 'pre', '這個勝率怎麼算的', how)}</section>`;
}

// 國際賠率（The Odds API，歐洲各家平均）。沒有資料，或未開打卻超過一天沒更新，就不顯示
function market(g) {
  const old = (liveOf(g) || g.final) && g.o, m = old || info.odds?.list?.[g.id], at = Date.parse(old ? old.at : info.odds?.updated); // 開打後用開賽前最後存下的那一次
  if (!m || g.postponed || (g.final && !old) || (Date.now() < Date.parse(g.time) && Date.now() - at > 864e5)) return null;
  const h = Math.round(m.p * 100);
  return { ...m, h100: h, a100: 100 - h, at };
}
const marketLine = (g) => { const m = !g.final && market(g); return m ? `<span class="mark">國際賠率 ${nameOf(g.away)} <b class="num">${m.a.toFixed(2)}</b>${nameOf(g.home)} <b class="num">${m.h.toFixed(2)}</b></span>` : ''; };
function marketBox(g) {
  const m = market(g), f = forecast(g);
  if (!m) return '';
  const fav = m.p >= 0.5 ? g.home : g.away, top = Math.max(m.h100, m.a100);
  const ours = f && (fav === g.home ? f.h : f.a), gap = f && ours - top;
  const compare = !f ? '' : Math.abs(gap) < 5 ? `和本站預測差不多（本站 ${ours}%）。` : `本站預測${nameOf(fav)} ${ours}%，比市場${gap > 0 ? '高' : '低'} ${Math.abs(gap)} 個百分點，可能是傷兵等本站沒算進去的因素，也可能是本站估錯。`;
  const side = (id, o, w) => `<span><b>${nameOf(id)}</b> ${o.toFixed(2)}<small>換算勝率 ${w}%</small></span>`;
  return `<div class="market"><h3>國際平均賠率</h3><div class="odds">${side(g.away, m.a, m.a100)}${side(g.home, m.h, m.h100)}</div>
    <p>${top <= 52 ? '市場認為兩隊勢均力敵。' : `市場看好${nameOf(fav)}（${top}%）。`}${compare}</p>
    <p class="hint">${m.n} 家國際莊家的平均，${short(dayOf(m.at))} ${clock(m.at)} 更新${Date.now() >= Date.parse(g.time) ? '（開賽前最後一次）' : ''}。勝率已扣掉莊家抽水。只供對照，記錄投注仍要填台灣運彩的賠率。</p></div>`;
}

// ---- 單場球員數據：每天一個小檔，看到那天的比賽才下載 ----
const boxDays = {}; // 日期 → 'wait' 下載中、'none' 還沒有、'fail' 網路失敗，或那天的數據
async function loadBox(day) {
  boxDays[day] = 'wait';
  try {
    const res = await fetch(`data/box/${day}.json`, { cache: 'no-cache' });
    boxDays[day] = res.ok ? await res.json() : res.status === 404 ? 'none' : 'fail';
  } catch { boxDays[day] = 'fail'; }
  showBox(); showBest(day);
}
function showBox() { // 只重畫這一塊，其他正在輸入的東西不會被清掉
  const el = document.getElementById('box'), g = el && gameOf(+el.dataset.gameId);
  if (g) el.innerHTML = boxInner(g);
}
const clockOf = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function boxInner(g) {
  const day = dayOf(g.time), data = g.final ? boxDays[day] : 'none', real = data?.[g.id], box = real || g.lb; // lb：比賽進行中，或剛打完、正式數據還沒到時的數據
  const teams = [g.away, g.home], id = state.box?.game === g.id ? state.box.team : [g.home, g.away].find(isFav) || g.home; // 喜好球隊最優先，沒有（或兩隊都是）就先看主隊；按過按鈕只影響這一場
  const pick = teams.map((t) => `<button id="box-${t}" data-box="${t}" aria-pressed="${t === id}" class="${t === id ? 'on' : ''}">${nameOf(t)}</button>`).join('');
  const head = `<div class="boxhead"><h3>球員數據</h3><div class="days" role="group" aria-label="選擇球隊">${pick}</div></div>`;
  if (!box && (data === undefined || data === 'wait')) return `${head}<p class="hint boxmsg">球員數據讀取中…</p>`;
  if (!box && data === 'fail') return `${head}<p class="boxmsg"><span class="hint">球員數據讀取失敗，請檢查網路。</span> <button data-boxretry="${day}">再試一次</button></p>`;
  if (!g.final && !box?.[id]?.length) return `${head}<p class="hint boxmsg">球員數據還沒有傳來，通常開打幾分鐘後的更新就會出現。</p>`;
  if (!box?.[id]?.length) return `${head}<p class="hint boxmsg">這場的球員數據還沒有整理好，會在之後的更新補上。</p>`;
  const note = real || data === 'wait' ? '' : `<p class="boxmsg">${g.final ? '比賽剛結束，正式數據還在核對，先顯示最後收到的。' : `${liveBadge} 這是 ${clock(Date.parse(info.updated))} 更新時的數據，比賽還在進行，加總可能和比分差一點。`}</p>`;
  return `${head}${note}${boxTable(box[id], id)}`;
}
function boxTable(rows, id) { // 欄位順序和 update.mjs 的 LINE 一致
  const names = ['時間', '得分', '籃板', '助攻', '抄截', '阻攻', '失誤', '投籃', '三分', '罰球', '正負值'];
  // 全名和短名都放進去，由 style.css 依螢幕寬度決定顯示哪一個，轉橫向時不用重畫；螢幕閱讀器一律念全名
  const brief = shortNames(rows.map(([name]) => name));
  const both = (name) => `<span class="full">${esc(name)}</span><span class="brief" aria-hidden="true">${esc(brief.get(name))}</span>`;
  const link = (name) => { const p = finder({ name, team: id }); return p ? `<a class="team" href="#player/${p.id}" title="${esc(name)}"><b>${both(name)}</b></a>` : both(name); };
  const row = ([name, sec, pts, reb, ast, stl, blk, tov, fgm, fga, m3, a3, ftm, fta, pm]) => `<tr><th scope="row">${link(name)}</th><td>${clockOf(sec)}</td><td><b>${pts}</b></td>
    ${[reb, ast, stl, blk, tov, `${fgm}-${fga}`, `${m3}-${a3}`, `${ftm}-${fta}`].map((v) => `<td>${v}</td>`).join('')}<td>${plusMinus(pm)}</td></tr>`;
  return `<div class="scroll" tabindex="0" role="region" aria-label="${nameOf(id)}球員數據"><table class="pl boxt"><thead><tr><th scope="col">球員</th>${names.map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>
    <p class="hint boxmsg">依上場時間排序。投籃、三分、罰球是「投進-出手」；正負值是他在場時球隊贏或輸幾分。手機可以左右滑動表格看其他欄位。</p>`;
}
function boxCard(g) {
  if (!g.final && !liveOf(g)) return '';
  const day = dayOf(g.time);
  if (g.final && boxDays[day] === undefined) loadBox(day);
  return `<div id="box" class="card boxcard" data-game-id="${g.id}">${boxInner(g)}</div>`;
}

// ---- 看球推薦：只替還沒打完的比賽打分數 ----
let topFor = null, topList = [];
const stars = () => { if (topFor !== info) { topList = starList(players()); topFor = info; } return topList; };
function watch(g) {
  if (!whole || g.final || g.postponed || !pred.home.has(g.id)) return null;
  const mine = stars().filter((p) => p.team === g.away || p.team === g.home), day = dayOf(g.time);
  const listed = (p, test) => roster().some((x) => x.team === p.team && !x.gone && !TRADED.test(x.reason || '') && sameName(x.name, p.name) && test(x));
  const out = mine.filter((p) => listed(p, (x) => outOn(x, day))), here = mine.filter((p) => !out.includes(p)), maybe = here.filter((p) => listed(p, (x) => x.status === 'gtd'));
  return { g, out, here, maybe, ...watchScore(pred.home.get(g.id), [g.away, g.home].map((id) => pred.rating[id] ?? 1500), here.length) };
}
const watchLine = (g) => { const w = watch(g); return w ? `<span class="mark">看頭 <b class="num">${w.total}</b>分</span>` : ''; };
// 勝率接近不等於實力接近：強隊打客場或連兩天出賽，勝率也會被拉近，要分開講
function tossText(g) {
  const [a, h] = [g.away, g.home].map((id) => pred.rating[id] ?? 1500), [restA, restH] = pred.rest.get(g.id) || [];
  if (Math.abs(a - h) < 50) return '兩隊實力接近';
  const away = a > h, tired = away ? restA === 1 && restH !== 1 : restH === 1 && restA !== 1;
  return `${nameOf(away ? g.away : g.home)}實力較強，但${[away && '要打客場', tired && '連兩天出賽'].filter(Boolean).join('又')}，勝負還有懸念`;
}
function watchBox(day) {
  const list = games.filter((g) => dayOf(g.time) === day && !g.final && !g.postponed);
  if (!list.length) return '';
  const head = '<section aria-label="看球推薦"><h2>看球推薦</h2>';
  if (!whole) return `${head}<p class="note">${historyFailed ? '整季比賽沒有載入成功，現在算會不準。請檢查網路後重新整理。' : '計算中…'}</p></section>`;
  const best = list.map(watch).filter(Boolean).sort((a, b) => b.total - a.total || a.g.time.localeCompare(b.g.time)).slice(0, 3);
  const names = (w, a) => a.map((p) => playerLink(p) + (w.maybe.includes(p) ? '（出賽存疑）' : '')).join('、');
  const why = (w) => { const f = forecast(w.g), avg = w.strong / 30; return [f.toss ? tossText(w.g) : w.close >= 15 ? `${nameOf(f.pick)}稍微占優勢` : `${nameOf(f.pick)}明顯占優勢，可能一面倒`, avg >= 0.6 ? '兩隊平均實力很強' : avg <= 0.3 ? '兩隊平均實力偏弱' : ''].filter(Boolean).join('，'); };
  return `${head}<div class="best">${best.map((w, i) => `<div class="card pad"><h3>${i ? `第 ${i + 1} 推薦` : '最值得看'}</h3><p><strong>${w.total} 分</strong> <button class="plain" data-game="${w.g.id}">${nameOf(w.g.away)}對${nameOf(w.g.home)}</button> ${liveOf(w.g) ? liveBadge : timeOf(w.g)}</p>
    <small>${why(w)}。</small><small>${w.here.length ? `球星：${names(w, w.here)}` : '沒有球星預計上場'}</small>${w.out.length ? `<small>缺陣：${names(w, w.out)}</small>` : ''}</div>`).join('')}</div>
    <p class="foot gap">滿分 100 分：兩隊勝率越接近越高（最多 40）、兩隊實力越強越高（最多 30）、上場球星越多越高（最多 30，4 位滿分）。球星是場均得分加籃板加助攻全聯盟前 ${STARS} 名。傷兵名單常在開賽前才更新，球星會不會上場請再確認。</p></section>`;
}

// ---- 當天精彩：得分王、大三元、最接近的比賽、最大冷門，只看已經打完的比賽 ----
const doubles = ([, , pts, reb, ast, stl, blk]) => [pts, reb, ast, stl, blk].filter((v) => v >= 10).length;
function bestOf(day) {
  const done = games.filter((g) => g.final && dayOf(g.time) === day);
  if (!done.length) { // 今天還沒有打完的比賽：給一個捷徑看最近一天
    const wait = games.some((g) => !g.final && !g.postponed && dayOf(g.time) === day);
    return day === today() && wait && info.latest < day ? `<p class="note">今天的比賽打完後，這裡會出現得分王、大三元和最接近的比賽。 <button data-day="${info.latest}">看 ${short(info.latest)} 的精彩</button></p>` : '';
  }
  const data = boxDays[day];
  if (data === undefined) loadBox(day);
  const ready = data && typeof data === 'object', vs = (g) => `${nameOf(g.away)} ${g.as}:${g.hs} ${nameOf(g.home)}`;
  const see = (g) => `<button class="plain" data-game="${g.id}">${vs(g)}</button>`;
  const lines = !ready ? [] : done.flatMap((g) => Object.entries(data[g.id] || {}).flatMap(([team, rows]) => rows.map((row) => ({ g, team, row }))));
  const who = (x) => { const p = finder({ name: x.row[0], team: x.team }); return `${p ? playerLink(p) : `<b>${esc(x.row[0])}</b>`}（${nameOf(x.team)}）`; };
  const lack = ready ? done.filter((g) => !data[g.id]).length : 0, none = data === undefined || data === 'wait' ? '讀取中…' : ready || data === 'none' ? '球員數據還沒整理好' : '讀取失敗，請重新整理';
  const top = Math.max(0, ...lines.map((x) => x.row[2])), kings = lines.filter((x) => x.row[2] === top), triple = lines.filter((x) => doubles(x.row) >= 3).sort((a, b) => b.row[2] - a.row[2]);
  const gap = Math.min(...done.map((g) => Math.abs(g.as - g.hs))), close = done.filter((g) => Math.abs(g.as - g.hs) === gap);
  // 冷門要用開賽前算出的勝率；整季比賽到齊才算得準。不到 60% 的本來就是五五波，不算冷門
  const upset = whole ? done.map((g) => { const f = forecast(g); return f && !f.toss && !guessed(g, f) ? { g, f } : null; }).filter(Boolean).sort((a, b) => b.f.top - a.f.top)[0] : null;
  const card = (name, body) => `<div class="card pad"><h3>${name}</h3>${body}</div>`;
  return `<section aria-label="當天精彩"><h2>${day === today() ? '今日' : `${short(day)} `}精彩</h2><div class="best">
    ${card('得分王', lines.length ? kings.map((x) => `<p><strong>${top} 分</strong> ${who(x)}</p><small>${x.row[3]} 籃板、${x.row[4]} 助攻，${see(x.g)}</small>`).join('') : `<p>${none}</p>`)}
    ${card('大三元', !lines.length ? `<p>${none}</p>` : triple.length ? triple.map((x) => `<p>${who(x)}</p><small>${[['分', 2], ['籃板', 3], ['助攻', 4], ['抄截', 5], ['阻攻', 6]].filter(([, i], n) => n < 3 || x.row[i] >= 10).map(([t, i]) => `${x.row[i]} ${t}`).join('、')}</small>`).join('') : '<p>這天沒有人達成</p>')}
    ${card('最接近的比賽', close.map((g) => `<p><strong>差 ${gap} 分</strong> ${see(g)}</p>${g.aq.length > 4 ? `<small>打到${g.aq.length === 5 ? '延長賽' : `第 ${g.aq.length - 4} 次延長賽`}</small>` : ''}`).join(''))}
    ${card('最大冷門', !whole ? `<p>${historyFailed ? '整季比賽沒有載入成功，無法判斷' : '計算中…'}</p>` : upset ? `<p><strong>${nameOf(upset.f.pick === upset.g.home ? upset.g.away : upset.g.home)}贏球</strong> ${see(upset.g)}</p><small>賽前預測只有 ${100 - upset.f.top}% 會贏</small>` : '<p>沒有冷門，賽前明顯看好的隊都沒輸</p>')}
    </div><p class="foot gap">大三元是得分、籃板、助攻、抄截、阻攻中有三項達到 10。冷門看的是本站開賽前的預測，賽前看好 60% 以上的隊輸球才算。${lack ? `還有 ${lack} 場的球員數據沒整理好。` : ''}${games.some((g) => !g.final && !g.postponed && dayOf(g.time) === day) ? '還有比賽沒打完，結果可能會變。' : ''}</p></section>`;
}
const showBest = (day) => { const el = document.getElementById('best'); if (el && state.day === day) el.innerHTML = bestOf(day); };

const today = () => dayOf(Date.now()); // 台灣的今天，只看現在的時間，和資料有沒有更新無關

function gamesPage() {
  const day = state.day;
  const list = games.filter((g) => dayOf(g.time) === day).sort((a, b) => (isFav(b.away) || isFav(b.home)) - (isFav(a.away) || isFav(a.home)));
  const cur = list.find((g) => g.id === state.game) || list[0];
  const item = (g) => {
    const live = liveOf(g), on = g === cur, aw = g.final ? g.as > g.hs : live && live.as > live.hs, hw = g.final ? g.hs > g.as : live && live.hs > live.as;
    const right = g.postponed ? '延期' : timeOf(g), f = g.final || g.postponed || live ? null : forecast(g);
    return `<button id="g-${g.id}" class="game" data-game="${g.id}" aria-pressed="${on}" ${on ? `style="border-color:${colorOf(g.home)}"` : ''}>
      <span class="${aw ? 'win' : ''}">${nameOf(g.away)}</span><span class="num ${aw ? 'win' : ''}">${g.final ? g.as : live ? live.as : right}</span>
      <span class="${hw ? 'win' : ''}">${nameOf(g.home)}<i style="background:${colorOf(g.home)}">主場</i></span><span class="num ${hw ? 'win' : ''}">${g.final ? g.hs : live ? live.hs : f ? `<small>${f.toss ? '五五波' : `${nameOf(f.pick)} ${f.top}%`}</small>` : ''}</span>${live ? `<span class="mark">${liveBadge} <b>${periodText(live)}</b></span>` : mark(g) || watchLine(g) + marketLine(g)}</button>`;
  };
  return `<div class="head"><div><h1>${+day.slice(5, 7)} 月 ${+day.slice(8)} 日（${week(day)}）比賽</h1>
      <p>每天早上 6 點到下午 4 點約每 5 分鐘更新一次，晚上 6 點多、9 點多和半夜 12 點多也會更新。時間皆為台灣時間</p>
      <p class="fresh"><span>資料更新：<b>${info.updated ? `${short(dayOf(info.updated))} ${clock(info.updated)}` : '還沒有'}</b></span><a class="btn" href="${RUN}" target="_blank" rel="noopener" title="會開啟 GitHub，再按 Run workflow；只有站長的帳號可以執行">手動更新（站長用）</a></p>
      <p>網頁開著就好，每 5 分鐘會自動換上新資料，不用重新整理。<b id="hold" hidden>表單填到一半，先不換，免得清掉你填的內容。</b></p></div>
      <div class="days"><button id="prev" data-day="${shift(day, -1)}">前一天</button><input id="date" type="date" aria-label="選擇日期" value="${day}"><button id="next" data-day="${shift(day, 1)}">後一天</button><button id="today" class="${day === today() ? 'on' : ''}" data-day="${today()}">今天</button><button id="latest" class="${day === info.latest ? 'on' : ''}" data-day="${info.latest}">最新結果</button></div></div>
    ${mine()}
    ${watchBox(day)}
    <div id="best">${bestOf(day)}</div>
    ${cur ? `<section class="games" aria-label="比賽"><div class="list">${list.map(item).join('')}</div>${detail(cur)}</section>` : '<p class="note">這一天沒有比賽，可以按「前一天」或「後一天」看看。</p>'}
    ${scoreboard()}`;
}

let future = null; // 賽季末預估要算一下，第一次看到時才算，之後沿用
const ending = () => (future ??= projectSeason(games, stats, pred));
const odd = (p) => p <= 0 ? '0%' : p < 0.01 ? '不到 1%' : p >= 1 ? '100%' : p > 0.99 ? '超過 99%' : Math.round(p * 100) + '%';
const END_NOTE = '把剩下的例行賽照預測勝率模擬 3000 次算出來。常見範圍代表 10 次約有 8 次會落在裡面。不知道之後會有哪些傷兵和交易，只供看球參考。';

function endTable(conf) {
  const rows = Object.values(ending()).filter((t) => TEAMS[t.id][1] === conf).sort((a, b) => b.avg - a.avg);
  return `<section><h2>賽季末預估</h2><div class="card scroll"><table class="wide fix"><thead><tr>${['球隊', '目前', '預估戰績', '勝場常見範圍', '前 6 名', '附加賽', '進季後賽'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((t, i) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${i + 1}</span>${teamLink(t.id)}</th><td>${stats[t.id].w} 勝 ${stats[t.id].l} 敗</td><td><b>${t.w} 勝 ${t.l} 敗</b></td><td>${t.low} 到 ${t.high}</td><td>${odd(t.top6)}</td><td>${odd(t.playin)}</td><td><b>${odd(t.playoffs)}</b></td></tr>`).join('')}</tbody></table></div></section>
    <p class="foot">${END_NOTE}「附加賽」是排在第 7 到 10 名的機率，「進季後賽」已經包含打贏附加賽的情況。從本季較早的日期試算，之後約 12 到 23 場的勝場，平均每隊差約 2 場；離球季結束越久，誤差會越大。</p>`;
}

// 季後賽預測：上面是「照目前排名」的第一輪對戰，下面是把剩下的例行賽和季後賽一起模擬的晉級機率
function playoffPage() {
  if (!whole) return noPower();
  if (IDS.some((id) => !stats[id].n)) return '<p class="note">每一隊都打過比賽後，這裡才會出現對戰預測。</p>';
  const two = (p) => { const n = Math.max(1, Math.min(99, Math.round(p * 100))); return [n, 100 - n]; };
  const seed = (n, id) => `<span class="rank">${n}</span>${teamLink(id)} <small>${stats[id].w} 勝 ${stats[id].l} 敗</small>`;
  const match = (hi, lo, s) => {
    const [a, b] = two(s.win), sure = s.foes.length === 1, foe = s.foes[0].id;
    return `<div class="match"><div class="mrow"><span>${seed(hi, s.high)}</span><b class="num">${a}%</b></div>
      <div class="mrow"><span>${sure ? seed(lo, foe) : `<span class="rank">${lo}</span>還沒確定`}</span><b class="num">${b}%</b></div>
      <div class="oddsbar" aria-hidden="true"><i style="width:${a}%;background:var(--blue)"></i><i style="width:${b}%;background:#A9BCE0"></i></div>
      ${sure ? '' : `<p class="hint">附加賽打完才知道。可能是${s.foes.map((x) => `${nameOf(x.id)} ${odd(x.p)}`).join('、')}</p>`}</div>`;
  };
  const side = (conf) => {
    const f = firstRound(standings(stats, conf).map((t) => t.id), pred.rating), half = (a, b) => `<div class="half">${a}${b}<p class="hint">這兩組的贏家在第二輪碰頭</p></div>`;
    return `<section><h2>${conf}第一輪</h2><div class="card bracket">${half(match(1, 8, f.one), match(4, 5, f.four))}${half(match(2, 7, f.two), match(3, 6, f.three))}</div></section>`;
  };
  const rows = Object.values(ending()).sort((a, b) => b.champ - a.champ || b.finals - a.finals || b.semis - a.semis || b.second - a.second || b.playoffs - a.playoffs || b.avg - a.avg), over = rows.every((t) => !t.left);
  return `${over ? '<p class="note">例行賽已經打完。這一頁是季後賽開打前的預估，不會跟著季後賽的結果更新。</p>' : ''}
    <div class="two">${side('東區')}${side('西區')}</div>
    <p class="foot">百分比是贏下整個系列賽（七戰四勝，先贏 4 場）的機率。排名較高的隊在第 1、2、5、7 場主場。這是「如果今天就打季後賽」，排名每天會變。</p>
    <section><h2>各隊晉級機率</h2><div class="card scroll"><table class="wide fix"><thead><tr>${['球隊', '奪冠', '進總冠軍賽', '進分區冠軍賽', '進第二輪', '進季後賽', '分區', '目前'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((t, i) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${i + 1}</span>${teamLink(t.id)}</th><td><b>${odd(t.champ)}</b></td><td>${odd(t.finals)}</td><td>${odd(t.semis)}</td><td>${odd(t.second)}</td><td>${odd(t.playoffs)}</td><td>${TEAMS[t.id][1]}</td><td>${stats[t.id].w} 勝 ${stats[t.id].l} 敗</td></tr>`).join('')}</tbody></table></div></section>
    <p class="foot">這張表和上面不同：先把剩下的例行賽打完、排出最後名次，再打附加賽和季後賽，整個過程模擬 3000 次，數每一隊走到哪一步。「進季後賽」和「賽季末預估」是同一個數字。只看比分和主客場推算的實力，不知道之後的傷兵、交易，也沒有用過去的季後賽檢驗過準度，只供看球參考。</p>`;
}

// 點欄位名稱排序。cols：[代號, 欄位名稱, 取出數字的方法, 第一次點的標題, 再點一次的標題]，沒有後三項的欄位不能排
// state.sorts 記住每張表選了哪一欄、有沒有反過來，所以自動更新重畫後不會跳回預設；沒選過就用 first 那一欄
// 第一次點是數字大的在前；數字越小越好的欄位（例如排名）就取負數。一樣的話照原本順序
function sortBy(table, cols, rows, first) {
  const s = state.sorts[table] || { key: first }, [, , val, down, up] = cols.find(([k]) => k === s.key), way = s.flip ? -1 : 1;
  const head = cols.map(([k, name, can]) => {
    const on = k === s.key, big = (k === 'rank') === !!s.flip; // big：畫面上的數字由大到小
    return `<th scope="col"${on ? ` aria-sort="${big ? 'descending' : 'ascending'}"` : ''}>${can ? `<button id="s-${table}-${k}" class="sortby" data-table="${table}" data-sortby="${k}" data-first="${first}">${name}<span aria-hidden="true">${on ? (big ? '▼' : '▲') : '↕'}</span></button>` : name}</th>`;
  }).join('');
  return { head, title: s.flip ? up : down, rows: [...rows].sort((a, b) => way * (val(b) - val(a))) };
}
const highLow = (name) => [`依${name}，由高到低`, `依${name}，由低到高`], manyFew = (name) => [`依${name}，由多到少`, `依${name}，由少到多`];
const RECORD = ['record', '目前戰績', (t) => stats[t.id].pct, '依目前勝率，由高到低', '依目前勝率，由低到高'];

// 剩餘賽程強度：30 隊放在一起比，由難到輕鬆
const HARD = 0.01; // 對手平均勝率和五成差不到 1 個百分點，當作中等
const levelOf = (sos) => sos >= 0.5 + HARD ? '偏難' : sos <= 0.5 - HARD ? '偏輕鬆' : '中等';
function sosTable() {
  if (!whole) return historyFailed ? '<p class="note">整季比賽沒有載入成功，現在算會不準。請檢查網路後，再按一次「剩餘賽程」。</p>' : '<p class="note">正在讀取整季比賽，讀完就會顯示…</p>'; // 只有近 14 天時，對手勝率是錯的
  const all = restSchedule(games, stats, pred.rest), rows = all.filter((t) => t.left), short82 = all.filter((t) => t.missing > 0);
  if (!rows.length) return '<p class="note">例行賽已經全部打完，沒有剩下的比賽。</p>';
  const top = (name, list) => `<div class="card tile"><span>${name}</span><strong>${list.map((t) => nameOf(t.id)).join('、')}</strong><small>對手平均勝率 ${list.map((t) => pct(t.sos)).join('、')}</small></div>`;
  const table = sortBy('sos', [['team', '球隊'], ['sos', '對手平均勝率', (t) => t.sos, '由難到輕鬆', '由輕鬆到難'], ['level', '難度'], ['left', '剩餘場數', (t) => t.left, ...manyFew('剩餘場數')],
    ['strong', '對五成以上球隊', (t) => t.strong, ...manyFew('對五成以上球隊的場數')], ['home', '主場', (t) => t.home, ...manyFew('剩餘主場')], ['away', '客場', (t) => t.away, ...manyFew('剩餘客場')],
    ['b2b', '連兩天的第二場', (t) => t.b2b, ...manyFew('連兩天的第二場')], RECORD], rows, 'sos');
  return `<section><h2>誰的比賽比較難</h2><div class="tiles duo">${top('剩下的賽程最難', rows.slice(0, 3))}${top('剩下的賽程最輕鬆', rows.slice(-3).reverse())}</div></section>
    <section><h2>30 隊比較，${table.title}</h2><p class="hint sorttip">點有箭頭的欄位名稱，就依那一欄排名；再點一次反過來。</p><div class="card scroll"><table class="wide fix"><thead><tr>${table.head}</tr></thead><tbody>
    ${table.rows.map((t, i) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${i + 1}</span>${teamLink(t.id)}</th><td><b>${pct(t.sos)}</b></td><td class="${{ 偏難: 'neg', 偏輕鬆: 'pos' }[levelOf(t.sos)] || ''}">${levelOf(t.sos)}</td><td>${t.left}</td><td>${t.strong} 場</td><td>${t.home}</td><td>${t.away}</td><td>${t.b2b} 場</td><td>${stats[t.id].w} 勝 ${stats[t.id].l} 敗</td></tr>`).join('')}</tbody></table></div></section>
    ${short82.length ? `<p class="note">${short82.map((t) => `${nameOf(t.id)}少 ${t.missing} 場`).join('、')}：有比賽還沒排定日期，這裡先不算，排定後會自動加進來。</p>` : ''}
    <p class="foot">對手平均勝率是把剩下每一場對手的目前勝率加起來平均，同一隊還要打兩次就算兩次。${pct(0.5 + HARD)} 以上標偏難，${pct(0.5 - HARD)} 以下標偏輕鬆。排名只看對手強弱；主客場和連兩天出賽也會影響難度，列在旁邊一起參考。只算例行賽，每隊共 ${SEASON} 場。對手之後的傷兵和交易看不出來。</p>`;
}

// ---- 實力走勢：每場打完後的實力分（Elo），和預測勝率用的是同一套 ----
const DUO = ['#2563EB', '#D97706']; // 走勢圖固定用這兩色，有些球隊的代表色太接近，放在一起分不出來
const POWER_NOTE = '實力分每隊開季都是 1500 分，贏球加分、輸球扣分，贏強隊或贏很多分加得更多。兩隊差 100 分，在中立場地大約是 64% 對 36%。只看比分、主客場和是否連兩天出賽，不含傷兵；換過主力的隊，分數要打幾場才會跟上。';
const points = (v) => `<span class="${Math.round(v) > 0 ? 'pos' : Math.round(v) < 0 ? 'neg' : ''}">${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${Math.abs(Math.round(v))}</span>`;
const noPower = () => `<p class="note">${historyFailed ? '整季比賽沒有載入成功，現在算會不準。請檢查網路後重新整理。' : '正在讀取整季比賽，讀完就會顯示…'}</p>`;
function powerChart(ids) {
  if (!whole) return noPower();
  const all = ids.flatMap((id) => pred.track[id] || []).map((x) => x.day).sort();
  if (!all.length) return '<p class="note">還沒有打完的比賽。</p>';
  const days = [];
  for (let d = shift(all[0], -1); d <= all.at(-1); d = shift(d, 1)) days.push(d); // 開季前一天是起點 1500 分
  const lines = ids.map((id, i) => { let r = 1500; const at = new Map((pred.track[id] || []).map((x) => [x.day, x.r])); return { name: nameOf(id), color: DUO[i], ys: days.map((d) => (r = at.get(d) ?? r)) }; });
  const flat = lines.flatMap((l) => l.ys), xs = days.map((_, i) => i / (days.length - 1));
  const marks = days.flatMap((d, i) => d.endsWith('-01') && xs[i] > 0.02 && xs[i] < 0.98 ? [[xs[i], `${+d.slice(5, 7)} 月`]] : []);
  const ends = days.filter((d, i) => i === days.length - 1 || days[i + 1].endsWith('-01'));
  return `${legend([...lines.map((l) => [l.name, l.color]), ['聯盟平均 1500', 'var(--mute)', 'dash']])}
    ${chart('power', { label: `${ids.map(nameOf).join('和')}實力走勢圖`, xs, lines, ref: [1500], ticks: niceTicks(Math.min(1450, ...flat), Math.max(1550, ...flat)), marks, tips: days.map((d, i) => [short(d), lines.map((l) => [l.name, Math.round(l.ys[i]), l.color])]) })}
    <details class="more"><summary>看每個月底的分數</summary><div class="scroll"><table><thead><tr><th scope="col">日期</th>${lines.map((l) => `<th scope="col">${l.name}</th>`).join('')}</tr></thead><tbody>${ends.map((d) => `<tr><th scope="row">${short(d)}</th>${lines.map((l) => `<td>${Math.round(l.ys[days.indexOf(d)])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
function powerPage() { // 30 隊放在一起，最近 10 場進步最多的排前面
  if (!whole) return noPower();
  const rows = powerTable(pred.track), lo = Math.min(...rows.map((t) => t.low)), hi = Math.max(...rows.map((t) => t.high));
  const top = (name, list) => `<div class="card tile"><span>${name}</span><strong>${list.map((t) => nameOf(t.id)).join('、')}</strong><small>最近 10 場 ${list.map((t) => points(t.change)).join('、')} 分</small></div>`;
  const spark = (t) => `<svg class="spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="${(hi - 1500) / (hi - lo) * 100}" y2="${(hi - 1500) / (hi - lo) * 100}"/><polyline points="${t.all.map((r, i) => `${(i / Math.max(1, t.n) * 100).toFixed(1)},${((hi - r) / (hi - lo) * 100).toFixed(1)}`).join(' ')}"/></svg>`;
  const table = sortBy('power', [['team', '球隊'], ['change', '最近 10 場變化', (t) => t.change, '由進步最多到退步最多', '由退步最多到進步最多'], ['line', '開季到現在'], ['now', '目前實力分', (t) => t.now, ...highLow('目前實力分')],
    ['rank', '實力排名', (t) => -t.rank, '依實力排名，由第 1 名開始', '依實力排名，由最後一名開始'], ['high', '本季最高', (t) => t.high, ...highLow('本季最高分')], ['low', '本季最低', (t) => t.low, ...highLow('本季最低分')], RECORD], rows, 'change');
  return `<section><h2>誰正在變強</h2><div class="tiles duo">${top('最近變強最多', rows.slice(0, 3))}${top('最近變弱最多', rows.slice(-3).reverse())}</div></section>
    <section><h2>30 隊比較，${table.title}</h2><p class="hint sorttip">點有箭頭的欄位名稱，就依那一欄排名；再點一次反過來。</p><div class="card scroll"><table class="wide fix"><thead><tr>${table.head}</tr></thead><tbody>
    ${table.rows.map((t, i) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${i + 1}</span>${teamLink(t.id)}</th><td><b>${points(t.change)}</b></td><td>${spark(t)}</td><td>${Math.round(t.now)}</td><td>第 ${t.rank}</td><td>${Math.round(t.high)}</td><td>${Math.round(t.low)}</td><td>${stats[t.id].w} 勝 ${stats[t.id].l} 敗</td></tr>`).join('')}</tbody></table></div></section>
    <p class="foot">${POWER_NOTE}小圖的橫線是聯盟平均 1500 分，30 隊用同一個比例，可以直接比較。</p>`;
}
function powerBox(id) { // 球隊頁
  const t = whole && powerTable(pred.track).find((x) => x.id === id);
  return `<section><h2>實力走勢</h2><div class="card pad">${t ? `<p class="lead">目前 <b>${Math.round(t.now)}</b> 分，聯盟第 ${t.rank}；最近 10 場 ${points(t.change)} 分。</p>` : ''}${powerChart([id])}</div><p class="foot gap">線往上是變強，往下是變弱。${POWER_NOTE}</p></section>`;
}

function teamsPage() {
  const conf = state.conf || (state.favs[0] ? TEAMS[state.favs[0]][1] : '東區');
  const rows = standings(stats, conf);
  const tab = (c) => { const n = state.favs.filter((id) => TEAMS[id][1] === c).length; return `<button id="c-${c}" class="${c === conf ? 'on' : ''}" aria-pressed="${c === conf}" data-conf="${c}">${c}${n ? `（我的 ${n} 隊）` : ''}</button>`; };
  const part = (name, list) => `<section><h2>${name}</h2><div class="card scroll"><table class="wide fix"><thead><tr>${['球隊', '勝', '敗', '勝率', '勝差', '場均得分', '場均失分', '淨勝分', '近十場'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>
    ${list.map((t) => `<tr class="${isFav(t.id) ? 'hl' : ''}"><th scope="row"><span class="rank">${t.rank}</span>${teamLink(t.id)}</th><td>${t.w}</td><td>${t.l}</td><td><b>${pct(t.pct)}</b></td><td>${t.gb ? t.gb.toFixed(1) : '—'}</td><td>${t.ppg.toFixed(1)}</td><td>${t.opp.toFixed(1)}</td><td class="${t.net < 0 ? 'neg' : 'pos'}">${t.net < 0 ? '−' : '+'}${Math.abs(t.net).toFixed(1)}</td><td>${t.w10} 勝 ${t.l10} 敗</td></tr>`).join('')}</tbody></table></div></section>`;
  const views = `<div class="days view">${[['now', '目前排名'], ['end', '賽季末預估'], ['po', '季後賽預測'], ['sos', '剩餘賽程'], ['power', '實力走勢']].map(([v, t]) => `<button id="end-${v}" class="${state.view === v ? 'on' : ''}" aria-pressed="${state.view === v}" data-view="${v}">${t}</button>`).join('')}</div>`;
  if (state.view === 'sos') return `<div class="head"><div><h1>剩餘賽程強度</h1><p>看每一隊接下來到例行賽結束，要打的對手有多強。點球隊名稱看詳細數據</p></div></div>
    ${views}
    ${sosTable()}`;
  if (state.view === 'po') return `<div class="head"><div><h1>季後賽預測</h1><p>照目前排名看第一輪誰打誰，再估每一隊能走多遠。點球隊名稱看詳細數據</p></div></div>
    ${views}
    ${playoffPage()}`;
  if (state.view === 'power') return `<div class="head"><div><h1>球隊實力走勢</h1><p>看哪一隊最近變強、哪一隊變弱。點球隊名稱看完整的走勢圖</p></div></div>
    ${views}
    ${powerPage()}`;
  return `<div class="head"><div><h1>${conf}戰績排名</h1><p>點球隊名稱看詳細數據。前 6 名直接進季後賽，第 7 到 10 名要先打附加賽</p></div><div class="days">${tab('東區')}${tab('西區')}</div></div>
    ${views}
    ${state.view === 'end' ? endTable(conf) : `${part('季後賽區', rows.slice(0, 6))}${part('附加賽區', rows.slice(6, 10))}${part('第 11 名以後', rows.slice(10))}
    <p class="foot">勝差是落後分區第一名幾場。淨勝分是場均得分減場均失分，正數代表平均贏球。勝率相同時，順序依互相對戰、分區內勝率和淨勝分排列，可能和官方略有不同。</p>`}`;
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

// 從某一隊的角度顯示一場比賽，點了會跳到那場
function gameLine(g, id) {
  const home = g.home === id, foe = home ? g.away : g.home, live = liveOf(g), [m, o] = g.final ? (home ? [g.hs, g.as] : [g.as, g.hs]) : live ? (home ? [live.hs, live.as] : [live.as, live.hs]) : [], day = dayOf(g.time);
  const f = g.final || live ? null : forecast(g);
  return `<button class="line ${g.final ? '' : 'next'}" id="l-${g.id}" data-goto="${g.id}"><span class="when">${short(day)}（${week(day)}）</span><span>${home ? '主場' : '客場'}對${nameOf(foe)}</span>
    ${g.final ? `<b class="${m > o ? 'pos' : 'neg'}">${m > o ? '勝' : '敗'}</b><span class="num">${m} : ${o}</span>` : live ? `<span class="chance">${liveBadge} ${periodText(live)}</span><span class="num">${m} : ${o}</span>` : `<span class="chance">${f ? `勝率 ${home ? f.h : f.a}%` : ''}</span><span class="num">${timeOf(g)}</span>`}</button>`;
}

// ---- 球員數據：每次更新自動累加，這裡只算場均 ----
const players = () => info.players?.list || [];
const per = (k) => (p) => p[k] / p.gp, rate = (made, tried) => (p) => p[tried] ? p[made] / p[tried] : 0;
const plusMinus = (v) => Number.isFinite(v) ? `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}</span>` : '—'; // 正負值；還沒算好的顯示 —
const one = (v) => v.toFixed(1), hundred = (v) => (v * 100).toFixed(1) + '%';
// 名稱、算法、顯示方式、排行門檻（出手太少的命中率沒有意義）
const COLS = { pts: ['得分', per('pts'), one], reb: ['籃板', per('reb'), one], ast: ['助攻', per('ast'), one], stl: ['抄截', per('stl'), one], blk: ['阻攻', per('blk'), one], tov: ['失誤', per('tov'), one], pm: ['累計正負值', (p) => p.pm ?? -Infinity, plusMinus], min: ['分鐘', per('min'), one],
  fg: ['命中率', rate('fgm', 'fga'), hundred, (p) => p.fgm / p.gp >= 3], m3: ['三分進球', per('m3'), one], tp: ['三分命中率', rate('m3', 'a3'), hundred, (p) => p.m3 / p.gp >= 1], ft: ['罰球命中率', rate('ftm', 'fta'), hundred, (p) => p.ftm / p.gp >= 1.5],
  ts: ['真實命中率', (p) => p.fga + p.fta ? p.pts / (2 * (p.fga + 0.44 * p.fta)) : 0, hundred, (p) => p.pts / p.gp >= 8], gp: ['出賽', (p) => p.gp, (v) => v] };
function hurtTag(p) {
  const x = hurt.find((y) => !y.gone && !TRADED.test(y.reason || '') && y.team === p.team && sameName(y.name, p.name)) || feed().find((f) => f.team === p.team && sameName(f.name, p.name));
  return x ? ` <span class="tag">${STATUS[x.status]}</span>` : '';
}
const playerRow = (p, cols, rank, showTeam) => `<tr class="${showTeam && isFav(p.team) ? 'hl' : ''}"><th scope="row">${rank ? `<span class="rank">${rank}</span>` : ''}${playerLink(p)}${hurtTag(p)}</th>${showTeam ? `<td>${TEAMS[p.team] ? teamLink(p.team) : esc(p.team)}</td>` : ''}${cols.map((k, i) => `<td>${showTeam && !i ? `<b>${COLS[k][2](COLS[k][1](p))}</b>` : COLS[k][2](COLS[k][1](p))}</td>`).join('')}</tr>`;

// 近況：把最近幾場的明細加總成和整季一樣的格式，就能用同一套算法
const RECENT = ['fgm', 'fga', 'm3', 'a3', 'ftm', 'fta', 'orb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pts'];
function lately(p, n) {
  const rows = (p.r || []).slice(-n);
  return rows.length < n ? null : { ...p, gp: n, min: sum(rows.map((x) => x[1])), pm: sum(rows.map((x) => x.at(-1))), ...Object.fromEntries(RECENT.map((k, i) => [k, sum(rows.map((x) => x[i + 2]))])) };
}
const active = (p) => { const day = games.findLast((g) => g.final)?.time; return !!day && Date.parse(day) - Date.parse(p.last) < 14 * 864e5; }; // 兩週內有上場
function gapText(key, now, all) { // 和整季的差距；命中率用百分點
  const v = Math.round((now - all) * (COLS[key][2] === hundred ? 1000 : 10)) / 10;
  return `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)}</span>`;
}

function recentTable() {
  const f = state.pl, n = f.span, q = f.q.trim().toLowerCase(), key = f.sort === 'gp' ? 'pts' : f.sort, [name, val, show, enough] = COLS[key];
  const total = key === 'pm', order = total ? 'value' : f.order; // 累計是加總，5 場和整季不能直接比，所以不列「和本季差」
  const half = (p) => p.gp >= (stats[p.team]?.n || 0) / 2;
  const rows = players().filter((p) => (f.team === 'all' || p.team === f.team) && (f.all || f.team !== 'all' || q || (half(p) && active(p))))
    .map((p) => ({ p, now: lately(p, n) })).filter((x) => x.now && (f.all || f.team !== 'all' || q || !enough || (enough(x.now) && enough(x.p))))
    .map((x) => ({ ...x, v: val(x.now), gap: val(x.now) - val(x.p) }));
  rows.sort((a, b) => (order === 'up' ? b.gap - a.gap : order === 'down' ? a.gap - b.gap : b.v - a.v) || b.now.min - a.now.min);
  const found = rows.map((x, i) => ({ ...x, rank: i + 1 })).filter((x) => !q || x.p.name.toLowerCase().includes(q)), cols = Object.keys(COLS).filter((k) => k !== key && k !== 'gp');
  if (!found.length) return `<p class="note">${players().some((p) => p.r) ? `找不到符合的球員。請用英文名字搜尋，而且本季至少要出賽 ${n} 場。` : '下一次自動更新完成後，這裡就會出現近況。'}</p>`;
  return `<p class="foot gap0" aria-live="polite">最近 ${n} 場，依${name}${{ value: '', up: '增加最多', down: '減少最多' }[order]}排序，共 ${found.length} 人</p>
    <div class="card scroll"><table class="wide pl"><thead><tr><th scope="col">球員</th><th scope="col">球隊</th><th scope="col">${name}</th>${total ? '' : '<th scope="col">和本季差</th><th scope="col">本季</th>'}${cols.map((k) => `<th scope="col"><button class="plain" data-plsort="${k}">${COLS[k][0]}</button></th>`).join('')}</tr></thead><tbody>
    ${found.slice(0, f.more).map(({ p, now, v, rank }) => `<tr class="${isFav(p.team) ? 'hl' : ''}"><th scope="row">${q ? '' : `<span class="rank">${rank}</span>`}${playerLink(p)}${hurtTag(p)}</th><td>${TEAMS[p.team] ? teamLink(p.team) : esc(p.team)}</td><td><b>${show(v)}</b></td>${total ? '' : `<td>${gapText(key, v, val(p))}</td><td>${show(val(p))}</td>`}${cols.map((k) => `<td>${COLS[k][2](COLS[k][1](now))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${found.length > f.more ? `<div class="row left"><button data-plmore="1">再顯示 50 人</button></div>` : ''}`;
}

function playersTable() {
  if (state.pl.span) return recentTable();
  const f = state.pl, q = f.q.trim().toLowerCase(), key = f.sort, [name, val, , enough] = COLS[key];
  const half = (p) => p.gp >= (stats[p.team]?.n || 0) / 2; // 出賽達球隊一半場次才列入排行
  const pool = players().filter((p) => (f.team === 'all' || p.team === f.team) && (f.all || f.team !== 'all' || q || (half(p) && (!enough || enough(p)))));
  const sorted = pool.sort((a, b) => val(b) - val(a) || b.min - a.min), found = sorted.map((p, i) => [p, i + 1]).filter(([p]) => !q || p.name.toLowerCase().includes(q));
  const cols = [key, ...Object.keys(COLS).filter((k) => k !== key)], show = found.slice(0, f.more);
  return `<p class="foot gap0" aria-live="polite">依${name}排序，共 ${found.length} 人</p>${show.length ? `<div class="card scroll"><table class="wide pl"><thead><tr><th scope="col">球員</th><th scope="col">球隊</th>${cols.map((k) => `<th scope="col" ${k === key ? 'aria-sort="descending"' : ''}><button class="plain" data-plsort="${k}">${COLS[k][0]}${k === key ? ' ▼' : ''}</button></th>`).join('')}</tr></thead><tbody>${show.map(([p, r]) => playerRow(p, cols, q ? 0 : r, true)).join('')}</tbody></table></div>` : '<p class="note">找不到符合的球員，請用英文名字搜尋。</p>'}
    ${found.length > f.more ? `<div class="row left"><button data-plmore="1">再顯示 50 人</button></div>` : ''}`;
}

// 近期爆發榜：和自己平常比，變化夠大才列出來
function hotPage() {
  if (!whole) return noPower();
  const time = new Map(games.map((g) => [g.id, g.time])), all = formList(players().filter(active), (id) => time.get(id));
  const both = (k) => (x) => { const [name, val, show] = COLS[k]; return `<td>${show(val(x.now))}<br><small>平常 ${show(val(x.base))}</small></td>`; };
  const tags = (x) => [x.rest >= HOT.rest ? `中間停了 ${x.rest} 天` : '', x.more >= HOT.min ? '上場變多' : x.more <= -HOT.min ? '上場變少' : '', x.p.tg < x.p.gp && x.p.tg <= 10 ? '剛換隊' : ''].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');
  const row = (x, i) => `<tr class="${isFav(x.p.team) ? 'hl' : ''}"><th scope="row"><span class="rank">${i + 1}</span>${playerLink(x.p)}${hurtTag(x.p)}${tags(x)}</th><td><b>${gapText('pts', x.change, 0)}</b></td>${['pts', 'reb', 'ast', 'fg', 'min'].map((k) => both(k)(x)).join('')}<td>${TEAMS[x.p.team] ? teamLink(x.p.team) : esc(x.p.team)}</td></tr>`;
  const part = (title, list, none) => `<section><h2>${title}</h2>${list.length ? `<div class="card scroll"><table class="wide pl hot"><thead><tr>${['球員', '表現變化', '得分', '籃板', '助攻', '命中率', '分鐘', '球隊'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>` : `<p class="note">${none}</p>`}</section>`;
  return `${part('突然變好', all.filter((x) => x.change >= HOT.gap).slice(0, 10), '目前沒有人比平常好很多。')}
    ${part('突然變差', all.filter((x) => x.change <= -HOT.gap).reverse().slice(0, 10), '目前沒有人比平常差很多。')}
    <p class="foot">大字是最近 5 場的場均，小字「平常」是本季在這 5 場以前的場均。「表現變化」是把得分、籃板、助攻、抄截、阻攻加起來，再扣掉失誤、投籃沒進和罰球沒進，比平常每場多或少幾分；已經換算成一樣的上場時間，所以單純多打幾分鐘不會上榜。</p>
    <p class="foot">只列兩週內有上場、平常每場至少打 ${HOT.baseMin} 分鐘、最近至少 ${HOT.nowMin} 分鐘、之前打過 ${HOT.base} 場以上的球員，變化超過 ${HOT.gap} 分才上榜，各取前 10 名。「中間停了幾天」可能是受傷或輪休，剛回來的表現先別當真。5 場很短，運氣成分大：用本季較早的比賽試算，上榜的人接下來 5 場平均只剩約三成的變化，多數會慢慢回到平常水準。</p>`;
}

function playersPage() {
  if (!players().length) return '<h1>球員數據</h1><p class="note">下一次自動更新完成後，這裡就會出現球員數據。</p>';
  const f = state.pl, tabs = `<div class="days view">${[['rank', '球員排行'], ['hot', '近期爆發榜']].map(([v, t]) => { const on = (f.tab || 'rank') === v; return `<button id="tab-${v}" class="${on ? 'on' : ''}" aria-pressed="${on}" data-pltab="${v}">${t}</button>`; }).join('')}</div>`;
  if (f.tab === 'hot') return `<div class="head"><div><h1>近期爆發榜</h1><p>最近 5 場和平常的自己比，看誰突然變好、誰突然變差。點名字看他每場的表現</p></div></div>
    ${tabs}
    ${hotPage()}`;
  return `<div class="head"><div><h1>球員數據</h1><p>點球員名字看他每場的表現和走勢。例行賽場均，每次更新自動計算；累計正負值是加總，不是場均</p></div></div>
    ${tabs}
    <div class="card pad plform"><label>搜尋球員<input id="pl-q" type="search" placeholder="英文名字，例如 Doncic" autocomplete="off" value="${esc(f.q)}"></label>
      <label>球隊<select id="pl-team"><option value="all">全部球隊</option>${IDS.map((id) => `<option value="${id}" ${f.team === id ? 'selected' : ''}>${nameOf(id)}</option>`).join('')}</select></label>
      <label>期間<select id="pl-span">${[[0, '本季'], [10, '最近 10 場'], [5, '最近 5 場']].map(([v, t]) => `<option value="${v}" ${f.span === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>排行項目<select id="pl-sort">${Object.entries(COLS).filter(([k]) => !f.span || k !== 'gp').map(([k, c]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>${c[0]}</option>`).join('')}</select></label>
      ${f.span && f.sort !== 'pm' ? `<label>排序方式<select id="pl-order">${[['value', '數值最高'], ['up', '比本季增加最多'], ['down', '比本季減少最多']].map(([v, t]) => `<option value="${v}" ${f.order === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
      <label class="check"><input id="pl-all" type="checkbox" ${f.all ? 'checked' : ''}> 包含出賽較少的球員</label></div>
    <div id="pl-out">${playersTable()}</div>
    <p class="foot">${f.span ? `只算球員自己有上場的最近 ${f.span} 場，預設只列兩週內有上場、出賽達球隊一半場次的球員。本季數字包含這幾場。場次少時，命中率高低多半是運氣；分鐘變化比較能看出球隊有沒有重用他。` : '排行預設只列出賽達球隊一半場次的球員；命中率另外要求每場至少投進 3 球、三分 1 球或罰球 1.5 球，真實命中率要場均 8 分。真實命中率把三分和罰球一起算進去。轉隊球員的數據是整季合計。'} 累計正負值是把每場「他在場時球隊贏或輸幾分」加起來，${f.span ? `這裡只加最近 ${f.span} 場` : '轉隊球員包含前一隊的比賽'}；它也受隊友強弱影響，不能只看它判斷個人能力。</p>`;
}

// ---- 球員個人頁：整季每場紀錄（data/log/球隊.json），一隊一個小檔，點進來才下載 ----
const playerLink = (p) => `<a class="team" href="#player/${p.id}"><b>${esc(p.name)}</b></a>`;
const logs = {}; // 球隊 → 'wait' 下載中、'fail' 失敗，或 { 球員編號: 每場紀錄 }
async function loadLog(team) {
  logs[team] = 'wait';
  try {
    const res = await fetch(`data/log/${team}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    logs[team] = await res.json();
  } catch (err) { console.error(err); logs[team] = 'fail'; }
  if (page() === 'player' || page() === 'team') refresh();
}
// 每場紀錄要配上整季比賽才知道對手和比分，兩個都到齊才能用；還沒好就回傳要顯示的文字
function logOf(team) {
  if (logs[team] === undefined) loadLog(team);
  if (historyFailed || logs[team] === 'fail') return { wait: `<p class="note">每場紀錄沒有載入成功，請檢查網路。 <button data-logretry="${team}">再試一次</button></p>` };
  if (!whole || logs[team] === 'wait') return { wait: '<p class="note">正在讀取整季每場紀錄…</p>' };
  return { list: logs[team] };
}
const LOG = ['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'm3', 'a3', 'ftm', 'fta', 'pm']; // 順序和 update.mjs 的 LINE 一致
function playerLog(rows) { // 換成有欄位名稱的格式，並找出那場比賽
  const find = new Map(games.map((g) => [g.id, g]));
  return (rows || []).map(([id, home, sec, ...v]) => {
    const g = find.get(id);
    return g?.final && { g, home: !!home, team: home ? g.home : g.away, foe: home ? g.away : g.home, mine: home ? g.hs : g.as, theirs: home ? g.as : g.hs, sec, min: sec / 60, ...Object.fromEntries(LOG.map((k, i) => [k, v[i]])) };
  }).filter(Boolean);
}
// 把幾場加總成和整季一樣的格式，就能沿用 COLS 的算法
const addUp = (rows) => ({ gp: rows.length, min: sum(rows.map((x) => x.min)), ...Object.fromEntries(LOG.map((k) => [k, sum(rows.map((x) => x[k]))])) });

// ---- 走勢圖：線用 SVG，文字用一般網頁文字，手機上才不會縮得太小 ----
// xs：每個點的左右位置（0 到 1）；lines：[{ name, color, ys, xs? }]；bars：每場一根長條；tips：指到某一點時顯示的文字 [標題, [[名稱, 數字, 顏色], …]]
const charts = {};
function chart(id, { label, xs, lines = [], bars, ref, ticks, marks, tips, fmt = (v) => v }) {
  const lo = ticks[0], hi = ticks.at(-1), y = (v) => (hi - v) / (hi - lo) * 100, w = bars ? Math.min(3, 70 / xs.length) : 0;
  charts[id] = { xs, tips };
  return `<div class="plot" data-chart="${id}" tabindex="0" role="group" aria-label="${label}，可用左右方向鍵逐點查看">
    <div class="yaxis" aria-hidden="true">${ticks.map((t) => `<span style="top:${y(t)}%">${fmt(t)}</span>`).join('')}</div>
    <div class="area"><div class="grid" aria-hidden="true">${ticks.map((t) => `<i class="${bars && t === 0 ? 'zero' : ''}" style="top:${y(t)}%"></i>`).join('')}${ref ? `<i class="ref" style="top:${y(ref[0])}%"></i>` : ''}</div>
      ${bars ? `<div class="cols" aria-hidden="true">${bars.map((v, i) => `<i style="left:${xs[i] * 100 - w / 2}%;width:${w}%;top:${y(Math.max(0, v))}%;height:${Math.abs(y(v) - y(0))}%"></i>`).join('')}</div>` : ''}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.map((l) => `<polyline points="${l.ys.map((v, i) => `${((l.xs || xs)[i] * 100).toFixed(2)},${y(v).toFixed(2)}`).join(' ')}" stroke="${l.color}"/>`).join('')}</svg>
      <i class="cross" hidden></i><div class="tip" hidden></div></div>
    <div class="xaxis" aria-hidden="true">${marks.map(([x, t]) => `<span style="left:${x * 100}%">${t}</span>`).join('')}</div></div><p class="sr" aria-live="polite" id="say-${id}"></p>`;
}
const legend = (items) => `<div class="legend">${items.map(([name, color, kind]) => `<span><i class="${kind || ''}" style="background:${color}"></i>${name}</span>`).join('')}</div>`;
function niceTicks(lo, hi) { // 座標軸用整數間隔，大約 4 到 6 格
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => (hi - lo) / s <= 5) || 500, out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(v); if (v >= hi && out.length > 1) return out; }
}
function point(el, i, speak) { // 顯示第 i 個點的數字
  const c = charts[el.dataset.chart], tip = el.querySelector('.tip'), cross = el.querySelector('.cross'), off = i == null;
  tip.hidden = cross.hidden = off;
  if (off) return;
  el.dataset.at = i;
  const x = c.xs[i], [title, rows] = c.tips[i];
  tip.innerHTML = `<small>${title}</small>${rows.map(([name, v, color]) => `<div>${color ? `<i style="background:${color}"></i>` : ''}<b>${v}</b> ${name}</div>`).join('')}`;
  cross.style.left = `${x * 100}%`;
  const room = el.querySelector('.area').clientWidth, half = tip.offsetWidth / 2;
  tip.style.left = `${Math.max(half, Math.min(room - half, x * room))}px`;
  if (speak) document.getElementById(`say-${el.dataset.chart}`).textContent = `${title}，${rows.map(([name, v]) => `${name} ${v}`).join('，')}`;
}
const nearest = (el, clientX) => { const r = el.querySelector('.area').getBoundingClientRect(), x = (clientX - r.left) / r.width, { xs } = charts[el.dataset.chart]; return xs.reduce((best, v, i) => Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best, 0); };
for (const type of ['pointermove', 'pointerdown']) app.addEventListener(type, (e) => {
  const el = e.target.closest('.plot');
  for (const other of document.querySelectorAll('.plot')) if (other !== el && !other.matches(':focus-visible')) point(other, null);
  if (el) point(el, nearest(el, e.clientX));
});
app.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && !e.relatedTarget?.closest?.('.plot')) document.querySelectorAll('.plot').forEach((el) => point(el, null)); });
app.addEventListener('focusout', (e) => { if (e.target.matches('.plot')) point(e.target, null); });
app.addEventListener('keydown', (e) => {
  const el = e.target.matches('.plot') && e.target, move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!el || !move) return;
  e.preventDefault();
  const n = charts[el.dataset.chart].xs.length, at = el.querySelector('.tip').hidden ? (move > 0 ? -1 : n) : +el.dataset.at;
  point(el, Math.max(0, Math.min(n - 1, at + move)), true);
});

const STATS = { pts: '得分', reb: '籃板', ast: '助攻', m3: '三分進球', min: '分鐘', pm: '正負值' };
const FORM = '#1E40AF', EACH = '#A9BCE0';
function formChart(rows) { // 每場長條＋近 5 場平均線
  const k = STATS[state.stat] ? state.stat : 'pts', name = STATS[k], n = rows.length;
  const v = rows.map((x) => x[k]), avg = v.map((_, i) => sum(v.slice(Math.max(0, i - 4), i + 1)) / Math.min(5, i + 1));
  const xs = v.map((_, i) => (i + 0.5) / n), show = (x) => k === 'pm' ? signed(x).replace('.0', '') : k === 'min' ? one(x) : x;
  const marks = [], step = Math.ceil(n / 5);
  for (let i = 0; i < n; i += step) marks.push([xs[i], short(dayOf(rows[i].g.time))]);
  const tips = rows.map((x, i) => [`${short(dayOf(x.g.time))} ${x.home ? '主場' : '客場'}對${nameOf(x.foe)}（${x.mine > x.theirs ? '勝' : '敗'}）`, [[name, show(x[k]), EACH], [`近 ${Math.min(5, i + 1)} 場平均`, k === 'pm' ? signed(avg[i]) : one(avg[i]), FORM]]]);
  return `<div class="days stats" role="group" aria-label="選擇走勢圖項目">${Object.entries(STATS).map(([s, t]) => `<button id="st-${s}" data-stat="${s}" class="${s === k ? 'on' : ''}" aria-pressed="${s === k}">${t}</button>`).join('')}</div>
    ${legend([[`每場${name}`, EACH, 'box'], ['近 5 場平均', FORM]])}
    ${chart('form', { label: `每場${name}走勢圖`, xs, bars: v, lines: [{ color: FORM, ys: avg }], ticks: niceTicks(Math.min(0, ...v), Math.max(1, ...v)), marks, tips })}`;
}

const LINK_ONLY = '這只是兩種比賽的成績差別，不代表都是他造成的：對手強弱、主客場、其他人受傷都會影響。';
const unsure = '<span class="tag">僅供參考</span>';
function absence(p, rows) { // 球員頁：他有打和沒打
  const x = withWithout(games, stats, p.team, rows);
  if (!x) return '';
  const head = '<section><h2>他有打和沒打</h2>', line = (name, t) => `<tr><th scope="row"><b>${name}</b></th><td>${t.n}</td><td>${t.w} 勝 ${t.l} 敗</td><td>${pct(t.pct)}</td><td>${signed(t.diff)}</td><td>${pct(t.foe)}</td></tr>`;
  if (!x.off.n) return `${head}<p class="note">他在${nameOf(p.team)}從第一次上場到現在每場都有打，沒有可以比較的比賽。</p></section>`;
  const d = Math.round((x.on.pct - x.off.pct) * 100), say = `他有打時，${nameOf(p.team)}勝率${d ? `${d > 0 ? '高' : '低'} ${Math.abs(d)} 個百分點` : '一樣'}，平均分差${Math.abs(x.gap) < 0.05 ? '一樣' : `${x.gap > 0 ? '好' : '差'} ${Math.abs(x.gap).toFixed(1)} 分`}。`;
  return `${head}<div class="card"><p class="pad say">${say}${x.few ? unsure : ''}</p><div class="scroll"><table class="wide sm"><thead><tr>${['', '場數', '戰績', '勝率', '平均分差', '對手平均勝率'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${line('有打', x.on)}${line('沒打', x.off)}</tbody></table></div></div>
    <p class="foot gap">${x.few ? `有打或沒打不到 ${FEW} 場，幾場輸贏就會差很多，請不要當真。` : ''}${LINK_ONLY}只算他在${nameOf(p.team)}第一次上場以後的比賽，沒打包含受傷、輪休和教練沒派他上場。</p></section>`;
}
function absenceTable(id) { // 球隊頁：主要輪換球員放在一起比
  const title = '<section><h2>缺陣影響</h2>', { wait, list } = logOf(id);
  if (wait) return `${title}${wait}</section>`;
  const rows = players().filter((p) => p.team === id && p.min / p.gp >= 15).map((p) => ({ p, x: withWithout(games, stats, id, playerLog(list[p.id])) })).filter(({ x }) => x?.off.n).sort((a, b) => a.x.few - b.x.few || b.p.min / b.p.gp - a.p.min / a.p.gp);
  if (!rows.length) return `${title}<p class="note">主要球員到現在每場都有打，沒有可以比較的比賽。</p></section>`;
  const cell = (t) => `<td>${t.w} 勝 ${t.l} 敗</td><td>${signed(t.diff)}</td>`;
  return `${title}<div class="card scroll"><table class="wide pl"><thead><tr>${['球員', '有打', '平均分差', '沒打', '平均分差', '有打減沒打', '可信度'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${rows.map(({ p, x }) => `<tr><th scope="row">${playerLink(p)}${hurtTag(p)}</th>${cell(x.on)}${cell(x.off)}<td><b class="${x.gap > 0 ? 'pos' : 'neg'}">${signed(x.gap)}</b></td><td>${x.few ? unsure : '場數較多'}</td></tr>`).join('')}</tbody></table></div>
    <p class="foot gap">「有打減沒打」是正數，代表他上場的比賽球隊贏得比較多。有打或沒打不到 ${FEW} 場會標「僅供參考」。${LINK_ONLY}只列平均上場 15 分鐘以上、至少缺過一場的球員，從他在這隊第一次上場以後算起。</p></section>`;
}

// ---- 球員基本資料（data/bio.json）：點進個人頁才下載；沒有的項目直接不列 ----
let bios; // undefined 還沒下載、'wait' 下載中、'fail' 失敗，或 { 球員編號: 資料 }
async function loadBio() {
  bios = 'wait';
  try { bios = (await getJson('data/bio.json')).list; } catch (err) { console.error(err); bios = 'fail'; }
  if (page() === 'player') refresh();
}
const LANDS = { USA: '美國', Canada: '加拿大', France: '法國', Australia: '澳洲', Germany: '德國', Serbia: '塞爾維亞', Spain: '西班牙', Slovenia: '斯洛維尼亞', Greece: '希臘', Nigeria: '奈及利亞', Cameroon: '喀麥隆', Lithuania: '立陶宛', Latvia: '拉脫維亞', Croatia: '克羅埃西亞', Turkey: '土耳其', Türkiye: '土耳其', Turkiye: '土耳其', Italy: '義大利', Japan: '日本', China: '中國', Israel: '以色列', Brazil: '巴西', Argentina: '阿根廷', Bahamas: '巴哈馬', 'Dominican Republic': '多明尼加', 'Puerto Rico': '波多黎各', Jamaica: '牙買加', Haiti: '海地', Mexico: '墨西哥', 'United Kingdom': '英國', England: '英國', Switzerland: '瑞士', Austria: '奧地利', Belgium: '比利時', Netherlands: '荷蘭', Portugal: '葡萄牙', Sweden: '瑞典', Finland: '芬蘭', Denmark: '丹麥', Poland: '波蘭', 'Czech Republic': '捷克', Czechia: '捷克', Ukraine: '烏克蘭', Russia: '俄羅斯', Georgia: '喬治亞', Montenegro: '蒙特內哥羅', 'Bosnia and Herzegovina': '波士尼亞與赫塞哥維納', 'North Macedonia': '北馬其頓', Senegal: '塞內加爾', Mali: '馬利', 'South Sudan': '南蘇丹', Sudan: '蘇丹', DRC: '剛果民主共和國', 'Democratic Republic of the Congo': '剛果民主共和國', Congo: '剛果', Gabon: '加彭', Guinea: '幾內亞', Angola: '安哥拉', Egypt: '埃及', 'New Zealand': '紐西蘭', Philippines: '菲律賓', 'South Korea': '南韓', 'Saint Lucia': '聖露西亞' };
function bioBox(p) {
  if (bios === undefined) loadBio();
  const head = '<section id="bio"><h2>個人資料</h2>';
  if (bios === 'wait') return `${head}<p class="note">正在讀取個人資料…</p></section>`;
  if (bios === 'fail') return `${head}<p class="note">個人資料沒有載入成功，請檢查網路。 <button data-bioretry="1">再試一次</button></p></section>`;
  const b = bios[p.id] || {};
  const rows = [['身高', b.cm && `${b.cm} 公分`], ['體重', b.kg && `${b.kg} 公斤`], ['背號', b.no && `${b.no} 號`], ['國籍', b.country && (LANDS[b.country] || esc(b.country))],
    ['學校／先前球隊', b.school && esc(b.school)], ['選秀', b.draft && `${b.draft[0]} 年第 ${b.draft[1]} 輪，第 ${b.draft[2]} 順位`]].filter((r) => r[1]);
  return rows.length ? `${head}<dl class="card bio">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>` : ''; // 完全沒有資料的人不顯示這一區
}

function playerPage() {
  const p = players().find((x) => x.id === playerId()), back = '<a class="back" href="#players">回球員數據</a>';
  if (!p) return `${back}<h1>找不到這名球員</h1><p class="note">他本季可能還沒有出賽紀錄。請回球員數據頁搜尋其他人。</p>`;
  const tile = (k) => `<div class="card tile"><span>${COLS[k][0]}</span><strong>${COLS[k][2](COLS[k][1](p))}</strong></div>`;
  const spot = { G: '後衛', F: '前鋒', C: '中鋒' }, pos = [...(p.pos || '')].filter((c) => spot[c]).map((c) => spot[c]).join('／');
  const { wait, list } = logOf(p.team), rows = list ? playerLog(list[p.id]) : [];
  const body = () => {
    if (wait) return wait;
    if (!rows.length) return '<p class="note">他的每場紀錄還沒有整理好，會在之後的更新補上。</p>';
    const cols = ['gp', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fg', 'tp', 'ft', 'ts'];
    const line = (name, part) => { const a = addUp(part); return part.length ? `<tr><th scope="row"><b>${name}</b></th>${cols.map((k) => `<td>${COLS[k][2](COLS[k][1](a))}</td>`).join('')}<td>${signed(a.pm / a.gp)}</td></tr>` : ''; };
    const home = rows.filter((x) => x.home), away = rows.filter((x) => !x.home), few = Math.min(home.length, away.length) < 10;
    const newest = [...rows].reverse(), shown = state.logAll ? newest : newest.slice(0, 10), moved = rows.some((x) => x.team !== p.team);
    const game = (x) => `<tr><th scope="row"><button class="plain" data-goto="${x.g.id}">${short(dayOf(x.g.time))} ${x.home ? '主' : '客'} ${nameOf(x.foe)}</button></th><td><span class="${x.mine > x.theirs ? 'pos' : 'neg'}">${x.mine > x.theirs ? '勝' : '敗'}</span> ${x.mine}:${x.theirs}</td>${moved ? `<td>${nameOf(x.team)}</td>` : ''}<td>${clockOf(x.sec)}</td><td><b>${x.pts}</b></td>${['reb', 'ast', 'stl', 'blk', 'tov'].map((k) => `<td>${x[k]}</td>`).join('')}<td>${x.fgm}-${x.fga}</td><td>${x.m3}-${x.a3}</td><td>${x.ftm}-${x.fta}</td><td>${plusMinus(x.pm)}</td></tr>`;
    return `<section><h2>每場走勢</h2><div class="card pad">${formChart(rows)}</div><p class="foot gap">只列有上場的比賽，由左到右是開季到現在。深色線往上，代表最近的表現比前一陣子好。用滑鼠或手指指著圖，可以看那一場的數字。</p></section>
      <section><h2>主場、客場和近況</h2><div class="card scroll"><table class="wide pl"><thead><tr><th scope="col">情況</th>${cols.map((k) => `<th scope="col">${COLS[k][0]}</th>`).join('')}<th scope="col">平均正負值</th></tr></thead><tbody>${line('本季', rows)}${line('主場', home)}${line('客場', away)}${rows.length > 10 ? line('最近 10 場', rows.slice(-10)) : ''}${rows.length > 5 ? line('最近 5 場', rows.slice(-5)) : ''}</tbody></table></div>
        <p class="foot gap">出賽以外都是場均。${few ? '主場或客場還不到 10 場，差距多半是運氣，僅供參考。' : '差距小的時候多半是運氣，差很多才值得注意。'}</p></section>
      ${absence(p, rows)}
      <section><h2>每場紀錄</h2><div class="card scroll"><table class="wide pl"><thead><tr><th scope="col">比賽</th>${['結果', ...(moved ? ['球隊'] : []), '時間', '得分', '籃板', '助攻', '抄截', '阻攻', '失誤', '投籃', '三分', '罰球', '正負值'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${shown.map(game).join('')}</tbody></table></div>
        ${rows.length > 10 ? `<div class="row left"><button id="log-all" data-logall="1">${state.logAll ? '只看最近 10 場' : `看全部 ${rows.length} 場`}</button></div>` : ''}<p class="foot">點比賽可以看那一場的比分和全隊數據。投籃、三分、罰球是「投進-出手」。只計例行賽。</p></section>`;
  };
  return `${back}<div class="hero" style="background:${colorOf(p.team)}"><div><h1>${esc(p.name)}</h1><p><a href="#team/${p.team}">${nameOf(p.team)}</a>${pos ? `　${pos}` : ''}　出賽 ${p.gp} 場${hurtTag(p)}</p></div></div>
    ${bioBox(p)}
    <section><h2>本季場均</h2><div class="tiles">${['pts', 'reb', 'ast', 'min', 'fg', 'tp', 'ts', 'pm'].map(tile).join('')}</div></section>
    ${body()}`;
}

function teamPlayers(id) {
  const list = players().filter((p) => p.team === id).sort((a, b) => b.min / b.gp - a.min / a.gp);
  const cols = ['gp', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fg', 'tp', 'ft', 'ts', 'pm'], near = list.some((p) => p.r);
  const last5 = (p, k) => { const now = lately(p, 5), val = COLS[k][1]; return `<td>${now ? `${one(val(now))} ${gapText(k, val(now), val(p))}` : '—'}</td>`; };
  return list.length ? `<section><h2>球員場均數據</h2><div class="card scroll"><table class="wide pl"><thead><tr><th scope="col">球員</th>${near ? '<th scope="col">近 5 場分鐘</th><th scope="col">近 5 場得分</th>' : ''}${cols.map((k) => `<th scope="col">${COLS[k][0]}</th>`).join('')}</tr></thead><tbody>${list.map((p) => playerRow(p, cols, 0, false).replace('</th>', `</th>${near ? last5(p, 'min') + last5(p, 'pts') : ''}`)).join('')}</tbody></table></div>${near ? '<p class="foot">近 5 場是球員自己有上場的最近 5 場，後面的數字是和本季平均的差距。</p>' : ''}<p class="foot">累計正負值是整季加總，不是場均；轉隊球員包含前一隊的比賽。</p></section>` : '';
}

function endTiles(id) {
  const t = ending()[id];
  if (!t.left) return '';
  const tile = (name, big, small) => `<div class="card tile"><span>${name}</span><strong>${big}</strong><small>${small}</small></div>`;
  return `<section><h2>賽季末預估</h2><div class="tiles">${tile('預估戰績', `${t.w} 勝 ${t.l} 敗`, `還剩 ${t.left} 場`)}${tile('勝場常見範圍', `${t.low} 到 ${t.high}`, '10 次約有 8 次')}${tile('平均名次', `第 ${t.rank.toFixed(1)} 名`, TEAMS[id][1])}${tile('進季後賽', odd(t.playoffs), `前 6 名 ${odd(t.top6)}`)}</div><p class="foot">${END_NOTE}</p></section>`;
}

function teamPage() {
  const id = teamId(), t = stats[id], conf = TEAMS[id][1];
  const rank = standings(stats, conf).find((x) => x.id === id).rank;
  const streak = t.streak ? `${Math.abs(t.streak)} 連${t.streak > 0 ? '勝' : '敗'}` : '還沒有比賽';
  const tiles = [['主場', t.homeRec], ['客場', t.awayRec], ['5 分內的比賽', t.close], ['連兩天出賽的第二場', t.b2b], ['半場領先時', t.ahead], ['半場落後時', t.behind], ['對東區', t.vs.東區], ['對西區', t.vs.西區]];
  const order = [0, 1, 2, 3].sort((a, b) => t.quarters[b].net - t.quarters[a].net), cn = (i) => `第${'一二三四'[i]}節`;
  const all = games.filter((g) => g.home === id || g.away === id);
  const past = all.filter((g) => g.final).slice(-10).reverse();
  const next = all.filter((g) => !g.final && !g.postponed && Date.parse(g.time) > Date.parse(info.updated) - 6 * 36e5).slice(0, 5);
  const row = (g) => gameLine(g, id);
  return `<a class="back" href="#teams">回球隊排名</a>
    <div class="hero" style="background:${colorOf(id)}"><div><h1>${nameOf(id)}</h1><p>${conf}第 ${rank} 名　${t.w} 勝 ${t.l} 敗（${pct(t.pct)}）</p></div>
      <div class="now"><small>目前</small><strong>${streak}</strong></div>
      <button id="star" data-star="${id}" aria-pressed="${isFav(id)}">${isFav(id) ? '取消喜好球隊' : '加入喜好球隊'}</button></div>
    <section><h2>各種情況的戰績</h2><div class="tiles">${tiles.map(([name, x]) => `<div class="card tile"><span>${name}</span><strong>${wl(x)}</strong><small>${x.n ? `勝率 ${pct(x.pct)}` : ''}</small></div>`).join('')}</div></section>
    ${powerBox(id)}
    ${endTiles(id)}
    <section><h2>四節強弱</h2><div class="card pad"><p>${t.n ? `${cn(order[0])}表現最好，${cn(order[3])}最弱。` : ''}長條往右代表平均贏分，往左代表平均輸分。</p>${quarterChart([id])}</div></section>
    ${teamPlayers(id)}
    ${absenceTable(id)}
    <div class="two"><section><h2>最近 10 場</h2><div class="card">${past.map(row).join('') || '<p class="pad">還沒有比賽</p>'}</div></section>
    <section><h2>接下來 5 場</h2><div class="card">${next.map(row).join('') || '<p class="pad">目前沒有排定</p>'}</div></section></div>
    <p class="foot">點任何一場可以看該場比分。戰績只計例行賽。勝率是依過去比分推算的預測，不含傷兵與輪休。</p>`;
}

// 對戰參考：分區戰績與本季交手，只顯示、不計入評分
function matchup(L, R) {
  const cL = TEAMS[L][1], cR = TEAMS[R][1], a = stats[L].vs[cR], b = stats[R].vs[cL], h = stats[L].against(R);
  const met = games.filter((g) => (g.home === L && g.away === R) || (g.home === R && g.away === L));
  const past = met.filter((g) => g.final).reverse(), next = met.filter((g) => !g.final && !g.postponed);
  const row = (x, name, y) => `<div class="vals"><span>${x}</span><em>${name}</em><span class="r">${y}</span></div>`;
  return `<section><h2>對戰參考</h2><div class="card"><div class="pad refs">
      ${row(wl(a), cL === cR ? `對${cR}球隊` : `${nameOf(L)}對${cR}　${nameOf(R)}對${cL}`, wl(b))}
      ${row(h.n ? `${h.w} 勝` : '—', '本季交手', h.n ? `${h.l} 勝` : '—')}</div>
      ${past.map((g) => gameLine(g, L)).join('')}${next.slice(0, 3).map((g) => gameLine(g, L)).join('')}</div>
    <p class="foot gap">${past.length ? past.filter((g) => !g.counts).map((g) => `${short(dayOf(g.time))} 那場是錦標賽冠軍戰或季後賽，不計入例行賽戰績。`).join('') : '兩隊本季還沒交手。'}比賽以${nameOf(L)}的角度顯示。這些只供參考，不計入評分，因為場次少，實測加進去不會更準。</p></section>`;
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
    <section><h2>實力走勢</h2><div class="card pad">${powerChart([L, R])}</div><p class="foot gap">線往上是變強，往下是變弱。${POWER_NOTE}</p></section>
    <section><h2>四節比較</h2><div class="card pad"><p>長條往右代表那一節平均贏分，往左代表平均輸分。</p>${quarterChart([L, R])}</div></section>
    ${matchup(L, R)}
    <p class="foot">場均失分越低越好，所以粗體標在數字較小的一方。主場、客場和 5 分內的比賽依勝率比較。</p></div>`;
}

function render() {
  const id = document.activeElement?.id;
  const top = document.querySelector('.panel')?.scrollTop;
  for (const el of document.querySelectorAll('[data-fold]')) state.folds[el.dataset.fold] = el.open; // 剛按開就遇到重畫也不會漏記
  const p = page();
  const body = !games.length ? '<h1>還沒有比賽資料</h1><p class="note">第一次自動更新完成後，這裡就會出現比賽。</p>' : p === 'team' ? teamPage() : p === 'teams' ? teamsPage() : p === 'compare' ? comparePage() : p === 'sim' || p === 'real' ? betsPage(p === 'real') : p === 'injury' ? injuryPage() : p === 'players' ? playersPage() : p === 'player' ? playerPage() : gamesPage();
  const when = info.updated ? new Date(info.updated).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short', hour12: false }) : '';
  app.innerHTML = `${header()}<main>${body}</main><footer>${when ? `資料更新：${when}　` : ''}數據來源：BALLDONTLIE${info.odds ? '、The Odds API（國際賠率）' : ''}。本站為個人製作，與 NBA 官方無關。</footer>`;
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
  const d = b.dataset, bet = d.buy || d.buyslip;
  if (!(bet || d.hadd || d.hedit || d.addout || d.delout || d.backup === 'export')) return press(b);
  whenWhole(b, (ok) => {
    if (ok || !bet) return press(b);
    document.getElementById(d.buy ? 'bet-msg' : 'slip-msg').textContent = '舊比賽沒有載入成功，現在記會存到不準的勝率。請檢查網路後再按一次。';
  });
});
function press(b) {
  const d = b.dataset;
  if (d.tolist) { // 手機上看完詳細內容，回到清單裡剛才那一場
    const on = document.querySelector('.list [aria-pressed="true"]');
    on.focus({ preventScroll: true });
    on.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return;
  }
  if (d.plsort) { Object.assign(state.pl, { sort: d.plsort, more: 50 }); render(); return; }
  if (d.sortby) { // 點同一欄就反過來，點別欄就換欄；用 redraw 才不會讓手機上左右滑的位置跳掉
    const s = state.sorts[d.table] || { key: d.first };
    state.sorts[d.table] = { key: d.sortby, flip: s.key === d.sortby && !s.flip };
    redraw(b);
    return;
  }
  if (d.view) { state.view = d.view; if ((['sos', 'power', 'po'].includes(d.view)) && historyFailed) { historyFailed = false; loadHistory(); } render(); return; }
  if (d.pltab) { state.pl.tab = d.pltab; if (historyFailed) { historyFailed = false; loadHistory(); } render(); return; }
  if (d.plmore) { state.pl.more += 50; render(); return; }
  if (d.leg) { addLeg(gameOf(+b.closest('.bet').dataset.gameId), d.leg); return; }
  if (d.unleg) { slip = slip.filter((x) => x.game !== +d.unleg); saveSlip(); render(); return; }
  if (d.buyslip) { buySlip(); return; }
  if (d.buy) { buy(gameOf(+b.closest('.bet').dataset.gameId), d.buy); return; }
  if (d.kind) { kind = d.kind; render(); return; }
  if (d.unbet) { if (isReal(sim.bets.find((x) => x.id === +d.unbet) || {}) && !confirm('確定刪除這筆真錢紀錄嗎？刪除後無法復原。')) return; sim.bets = sim.bets.filter((x) => x.id !== +d.unbet); saveSim(); }
  if (b.type === 'submit' && b.form) return; // 由表單的 submit 處理
  if (d.hdel) { const x = hurt.find((y) => y.id === +d.hdel); if (!x || !confirm(`確定把 ${x.name} 移出名單嗎？`)) return; hurt = hurt.filter((y) => y !== x); if (editing === x.id) editing = null; saveHurt(); render(); return; }
  if (d.hread) { pasted = readPaste(document.getElementById('h-paste').value, document.getElementById('h-us').checked); render(); return; }
  if (d.himport) { importPaste(); return; }
  if (d.dpmclear) { if (!confirm(`確定清除貼上的 ${dpms.length} 名球員 DPM 嗎？自己填的 DPM 和傷兵名單不受影響。`)) return; setDpms([]); dpmMsg = null; saveDpms(); render(); return; }
  if (d.hadd) { const f = feed().find((y) => y.id === +d.hadd); editing = null; draft = { ...f, reason: partText(f.part), since: '', back: f.back || (f.game && f.status === 'out' ? shift(f.game, 1) : '') }; delete draft.id; draft = fillHurt([draft], players(), games, whole).list[0]; render(); document.getElementById('h-dpm').focus(); return; }
  if (d.hedit || d.hcancel) { draft = null; editing = d.hedit ? +d.hedit : null; render(); focusHurt(); return; }
  if (d.backup) { backupAction(d.backup); return; }
  if (d.wipe) { const real = d.wipe === 'real', name = real ? '真錢' : '模擬'; if (!confirm(`確定清除全部${name}投注紀錄嗎？${real ? '模擬' : '真錢'}紀錄和傷兵名單不受影響。${backup.state === 'on' ? `存檔裡的${name}紀錄也會一起清空。` : ''}清除後無法復原，想保留請先匯出。`)) return; sim.bets = sim.bets.filter((b) => isReal(b) !== real); saveSim(); }
  if (d.addout || d.delout) {
    const box = b.closest('.sheet'), g = games.find((x) => x.id === +box.dataset.gameId), mine = (sheet.games[g.id] ??= {});
    const outs = (mine.outs ??= []);
    if (d.addout) {
      if (!outs.length) outs.push(...[g.away, g.home].flatMap((id) => hurtFor(g, id)).map(known).filter((x) => x.dpm !== undefined && x.min !== undefined && lossOf(x).left >= 0.05).map(rowOf)); // 先帶入已自動計算的人，才不會漏掉
      outs.push({ team: d.addout });
    } else outs.splice(+d.delout, 1);
    document.getElementById('outs').innerHTML = outsBox(g);
    applyOuts(g); sheetRefresh(g, box);
    (document.getElementById(d.addout ? `o-${outs.length - 1}-pid` : 'add-away') || document.getElementById(`o-${outs.length - 1}-name`))?.focus();
    return;
  }
  if (d.act === 'open') { state.open = !state.open; if (!state.open) { render(); document.getElementById('favs').focus(); return; } }
  if (d.act === 'clear') setFavs([]);
  if (d.day) Object.assign(state, { day: d.day, game: null });
  if (d.box) { state.box = { game: +b.closest('#box').dataset.gameId, team: d.box }; showBox(); document.getElementById(`box-${d.box}`)?.focus({ preventScroll: true }); return; }
  if (d.stat) { state.stat = d.stat; render(); return; }
  if (d.logall) { state.logAll = !state.logAll; render(); return; }
  if (d.bioretry) { bios = undefined; render(); return; }
  if (d.logretry) { if (historyFailed) { historyFailed = false; loadHistory(); } if (logs[d.logretry] === 'fail') delete logs[d.logretry]; render(); return; }
  if (d.boxretry) { loadBox(d.boxretry); showBox(); return; }
  if (d.game) state.game = +d.game;
  if (d.star) setFavs(isFav(d.star) ? state.favs.filter((x) => x !== d.star) : [...state.favs, d.star]);
  if (d.autoinj) { const mine = sheet.games[d.autoinj]; if (mine) { delete mine.injury; delete mine.outs; } saveSheet(); render(); document.getElementById('s-injury')?.focus(); return; }
  if (d.reset) { delete sheet.games[d.reset]; saveSheet(); }
  if (d.goto) { const g = games.find((x) => x.id === +d.goto); Object.assign(state, { day: dayOf(g.time), game: g.id, open: false }); location.hash = '#games'; return; }
  if (d.conf) state.conf = d.conf;
  render();
  // 手機上比分在清單下方，點了比賽就捲過去
  if (d.game) {
    const box = document.querySelector('.detail');
    if (box.getBoundingClientRect().top > document.querySelector('.list').getBoundingClientRect().bottom - 1) box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}
app.addEventListener('click', (e) => { if (e.target.closest('#h-open')) adding = !document.getElementById('hurt-add').open; });
// 表格比畫面寬時，才顯示「可以左右滑」
const markWide = () => document.querySelectorAll('.scroll').forEach((x) => x.classList.toggle('more', x.scrollWidth > x.clientWidth + 1));
new MutationObserver(markWide).observe(app, { childList: true, subtree: true });
addEventListener('resize', markWide);
app.addEventListener('submit', (e) => { if (e.target.id === 'hurt-form') { e.preventDefault(); saveInjury(e.target); } });
app.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'h-dpms') { if (t.value.trim().length > 1) pasteDpms(t.value); return; } // 貼上就直接讀，單一個字不理會
  if (t.id === 'pl-q') { Object.assign(state.pl, { q: t.value, more: 50 }); document.getElementById('pl-out').innerHTML = playersTable(); return; } // 只重畫表格，輸入才不會中斷
  if (t.closest('.sheet')) {
    if (t.dataset.out && !whole) { whenWhole(t, () => sheetTyped(t)); return; }
    sheetTyped(t);
  } else if (t.dataset.odd) {
    const g = gameOf(+t.closest('.bet').dataset.gameId), n = parseFloat(t.value);
    (odds[g.id] ??= {})[t.dataset.odd] = n > 1 && n <= 50 ? n : undefined;
    document.getElementById(`ev-${t.dataset.odd}`).innerHTML = verdict(g, t.dataset.odd);
  }
});
function sheetTyped(t) {
  const g = gameOf(+t.closest('.sheet').dataset.gameId); // 選球員會重畫這一區，所以要先記下是哪場
  sheetInput(t);
  for (const id of [g.away, g.home]) { // 評分改變時，「有把握」標記跟著更新
    const label = document.querySelector(`label[for="odd-${id}"]`);
    label?.querySelector('.tag')?.remove();
    if (label && !g.final && isSure(g, id)) label.insertAdjacentHTML('beforeend', '<span class="tag">有把握</span>');
  }
}
app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'bk-file') {
    t.files[0]?.text().then((text) => { backup.msg = merge(parseBackup(text)); }).catch(() => { backup.msg = '這個檔案不是投注紀錄，沒有匯入。'; }).then(async () => { const m = backup.msg; await writing; backup.msg = m; render(); });
    return;
  }
  if (t.dataset.need) { minLegs[+t.closest('.bet').dataset.gameId] = +t.value || undefined; render(); return; }
  if (t.closest('.sheet, .bet, .hform, .paste')) return;
  if (t.id === 'pl-q') return;
  if (t.closest('.plform')) Object.assign(state.pl, { team: document.getElementById('pl-team').value, sort: document.getElementById('pl-sort').value, span: +document.getElementById('pl-span').value, order: document.getElementById('pl-order')?.value || 'value', all: document.getElementById('pl-all').checked, more: 50 });
  else if (t.id === 'budget') { const n = parseFloat(t.value); if (n >= 100) { sim.budget = n; saveSim(); } }
  else if (t.dataset.fav) setFavs(t.checked ? [...state.favs, t.dataset.fav] : state.favs.filter((x) => x !== t.dataset.fav));
  else if (t.id === 'date') { if (!t.value) return; Object.assign(state, { day: t.value, game: null }); }
  else if (t.id === 'left' || t.id === 'right') { state.left = document.getElementById('left').value; state.right = document.getElementById('right').value; }
  render();
});
app.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) { state.open = false; render(); document.getElementById('favs').focus(); } });
let opened = ''; // 目前當作「今天」的日期
// 分頁開著過夜：如果還停在昨天那個「今天」，就換到新的今天；自己選了別天就不動
function rollDay() {
  if (!opened || opened === today()) return false;
  const follow = state.day === opened;
  opened = today();
  if (follow) Object.assign(state, { day: opened, game: null });
  return follow && page() === 'games';
}

const PLACE = 'nba-place';
function reloadPage() { // 網站程式有新版時才真的重新整理，並回到剛才看的地方
  const { day, game, view, conf, left, right, pl, stat, box, logAll, folds, sorts } = state;
  try { sessionStorage.setItem(PLACE, JSON.stringify({ state: { ...(day === today() ? {} : { day }), game, view, conf, left, right, pl, stat, box, logAll, folds, sorts }, y: scrollY })); } catch {}
  location.reload();
}
function restorePlace() { // 只用一次，之後自己重新整理仍然從今天開始
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(PLACE)); sessionStorage.removeItem(PLACE); } catch {}
  if (saved?.state) Object.assign(state, saved.state);
  return saved?.y || 0;
}
addEventListener('hashchange', () => { state.open = false; state.logAll = false; render(); scrollTo(0, 0); });

// 首頁瘦身：主檔只含近 14 天已結束的比賽與球員總計，先畫出來；
// 14 天前以前的比賽（data/archive/）和球員近 10 場明細（data/players-recent.json）
// 背景載入，合併後重算戰績、排名與預測再重畫。正在輸入時不重畫，下次切頁自然會是完整的。
let whole = false, historyFailed = false, history = null; // whole：舊比賽已合併，games 是完整的
const waiting = new Set(); // 正在等舊比賽的按鈕或欄位；同一個連按只算一次
const refresh = () => { if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) render(); };
const loadHistory = () => (history ??= fetchHistory().then((ok) => { if (!ok) history = null; return ok; })); // 失敗的話，下次需要時再試
// 會把計算結果存起來的操作，要等 games 完整才做，否則存到的是用近 14 天算的數字
function whenWhole(el, run) {
  if (whole) return run(true);
  if (waiting.has(el)) return;
  waiting.add(el);
  loadHistory().then((ok) => { waiting.delete(el); if (el.isConnected) run(ok); else if (ok) refresh(); });
}
const getJson = async (path) => { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); };
// 優先讀含即時比分的網站版（部署時產生、不進 repo），沒有就退回 repo 版
const getMain = () => getJson('data/games-live.json').catch(() => getJson('data/games.json'));
// 幫一份主檔補上舊比賽和球員近 10 場，回傳整季比賽；任何一個檔案失敗就整份不用
async function fullGames(main) {
  const [archived, recent] = await Promise.all([
    Promise.all((main.archive || []).map((m) => getJson(`data/archive/games-${m}.json`))).then((a) => a.flat()),
    main.recent ? getJson('data/players-recent.json') : null,
  ]);
  const have = new Set(main.games.map((g) => g.id));
  if (recent?.list) { const r = new Map(recent.list); for (const p of main.players?.list || []) if (r.has(p.id)) p.r = r.get(p.id); }
  return [...archived.filter((g) => !have.has(g.id)), ...main.games].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id);
}
// 比賽換成新的一份之後，把所有由比賽算出來的東西重算
function recount() {
  stats = buildStats(games);
  pred = buildPredictions(games);
  sheetRec = sheetRecord(games, pred.rest);
  future = null;
  finder = playerFinder(players()); guess = estimateDpm(players(), games);
  rosterFor = null;
  const last = games.filter((g) => g.final).at(-1) || games[0];
  info.latest = last ? dayOf(last.time) : dayOf(Date.now());
}
async function fetchHistory() {
  try {
    const main = info, all = await fullGames(main);
    if (main !== info) return whole; // 等待時已經被更新的整季資料取代
    games = all;
    recount();
    whole = true;
    // 現在才看得到整季比賽：重算開始缺陣日（以前存錯的也會更正），自動名單也要重做
    const filled = fillHurt(hurt, players(), games);
    if (filled.changed) { hurt = filled.list; saveHurt(); } else autoSave(); // 存檔裡的舊投注結果也跟著補齊
    if (!waiting.size) refresh(); // 有操作在等時先不重畫，免得清掉剛輸入的金額
    return true;
  } catch (err) { console.error('舊比賽載入失敗，排名與預測只用近 14 天資料', err); historyFailed = true; refresh(); return false; }
}

// ---- 網頁開著時自動更新：每 5 分鐘在背景問一次有沒有新資料，有才換上並重畫，不是整頁重新整理 ----
// 分頁在背後時不問，切回來時如果超過 5 分鐘就馬上問
const EVERY = 5 * 6e4, QUIET = 4e3;
const VERSION = +new URL(import.meta.url).searchParams.get('v');
let checked = Date.now(), checking = false, touched = 0; // touched：最後一次點、捲、打字的時間
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']) addEventListener(type, () => { touched = Date.now(); }, { passive: true, capture: true });
// 重畫會清掉、又還沒存起來的內容：傷兵表單、貼上的文字、投注金額。賠率、評分表、搜尋字重畫後都還在，不算
const unsaved = () => [...app.querySelectorAll('.hform :is(input, select, textarea), .paste :is(input, textarea), .stake input')].some((el) =>
  el.tagName === 'SELECT' ? el.selectedIndex !== Math.max(0, [...el.options].findIndex((o) => o.defaultSelected)) : el.type === 'checkbox' ? el.checked !== el.defaultChecked : el.value !== el.defaultValue);
const busy = () => document.hidden || waiting.size > 0 || Date.now() - touched < QUIET || unsaved();
// 重新整理會多清掉這些，有的話就先用舊程式，只換資料
const canReload = () => kind === 'fake' && !state.open && !pasted && !draft && !editing && !dpmMsg && !Object.keys(odds).length && !Object.keys(minLegs).length;

function redraw(keep) { // keep：指定哪個元素不能移位，沒給就用畫面最上面那個。重畫，但畫面位置、展開或收合的區塊、表格左右捲到哪、游標都留在原處
  const name = (d) => d.querySelector('summary')?.textContent.split(/[\d（]/)[0];
  const open = new Map([...app.querySelectorAll('details')].map((d) => [name(d), d.open]));
  const slid = [...app.querySelectorAll('.scroll')].map((x) => x.scrollLeft);
  const at = keep || [...app.querySelectorAll('main [id]')].find((el) => { const r = el.getBoundingClientRect(); return r.height && r.top >= 0 && r.top < innerHeight; }), top = at?.getBoundingClientRect().top;
  const el = document.activeElement, caret = el?.type === 'search' || el?.type === 'text' ? [el.selectionStart, el.selectionEnd] : null;
  render();
  for (const d of app.querySelectorAll('details')) if (open.has(name(d))) d.open = open.get(name(d));
  markWide(); // 「左右滑動」的提示先補回來，下面算位置才會準
  const now = [...app.querySelectorAll('.scroll')];
  if (now.length === slid.length) now.forEach((x, i) => { x.scrollLeft = slid[i]; });
  const same = at && document.getElementById(at.id);
  if (same && (keep || scrollY > 0)) scrollBy({ top: same.getBoundingClientRect().top - top, behavior: 'instant' });
  if (caret && document.activeElement?.id === el.id) document.activeElement.setSelectionRange(...caret);
}

// 已經下載過的單場數據和每場紀錄也要換新；失敗就沿用舊的
async function newDetails() {
  const days = Object.keys(boxDays).filter((d) => boxDays[d] !== 'wait' && (typeof boxDays[d] === 'string' || d >= shift(today(), -2)));
  const teams = Object.keys(logs).filter((t) => logs[t] !== 'wait');
  const load = (keys, path) => Promise.all(keys.map((k) => getJson(path(k)).then((v) => [k, v], () => null))).then((a) => Object.fromEntries(a.filter(Boolean)));
  const [box, log, bio] = await Promise.all([load(days, (d) => `data/box/${d}.json`), load(teams, (t) => `data/log/${t}.json`), bios?.constructor === Object ? getJson('data/bio.json').then((x) => x.list, () => null) : null]);
  return () => { Object.assign(boxDays, box); Object.assign(logs, log); if (bio) bios = bio; };
}

async function check() {
  if (!busy() && rollDay()) redraw();
  const due = Date.now() - checked >= EVERY, hold = document.getElementById('hold');
  if (hold) hold.hidden = !(due && unsaved());
  if (!due || checking || !info.updated || (history && !whole) || busy()) return; // 整季資料還在路上就等它
  checking = true;
  try {
    const html = await fetch(location.pathname, { cache: 'no-cache' }).then((r) => r.ok ? r.text() : '').catch(() => '');
    if (+html.match(/app\.js\?v=(\d+)/)?.[1] > VERSION && canReload() && !busy()) { reloadPage(); return; }
    const main = await getMain();
    if (main.updated > info.updated || (main.updated === info.updated && !whole)) { // 只換更新的，避免拿到較舊的快取
      const [all, details] = await Promise.all([fullGames(main), newDetails()]);
      if (busy()) return; // 下載時開始操作了，等停下來再換
      const done = (a) => a.filter((g) => g.final).length, more = done(all) !== done(games);
      info = main; games = all; whole = true; historyFailed = false; history = Promise.resolve(true);
      details();
      recount();
      const synced = syncHurt(hurt, feed(), dayOf(Date.now())), filled = fillHurt(synced.list, players(), games);
      if (synced.changed || filled.changed) { hurt = filled.list; saveHurt(); } else if (more) autoSave(); // 有比賽打完，存檔裡的投注結果跟著補
      redraw();
    }
    checked = Date.now();
  } catch (err) { console.error('自動更新失敗，一分鐘後再試', err); checked = Date.now() - EVERY + 6e4; } finally { checking = false; }
}
setInterval(check, 5e3);
document.addEventListener('visibilitychange', check);

try {
  info = await getMain();
  games = info.games;
  recount();
  state.day = opened = today(); // 打開網站先看今天；要看最近打完的，按「最新結果」
  for (const x of Object.values(sheet.games)) if (x.outs && !x.outs.some(complete)) { delete x.outs; delete x.injury; } // 舊版留下的空白列會蓋掉自動分數
  const synced = syncHurt(hurt, feed(), dayOf(Date.now()));
  const filled = fillHurt(synced.list, players(), games, false); // 舊比賽還沒到，開始缺陣日先不動，等 loadHistory
  if (synced.changed || filled.changed) { hurt = filled.list; try { localStorage.setItem(HURT, JSON.stringify(hurt)); } catch {} }
  const y = restorePlace();
  render();
  if (y) scrollTo(0, y);
  loadHistory(); // 背景補齊封存的舊比賽與球員近況，到了再重算排名與預測
  resumeBackup(); // 接回自動存檔，順便把新的比賽結果寫進檔案
} catch (err) {
  console.error(err);
  app.innerHTML = '<main><h1>資料讀取失敗</h1><p class="note">請檢查網路後重新整理頁面。</p></main>';
}
