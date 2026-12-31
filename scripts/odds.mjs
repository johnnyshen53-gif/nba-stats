// 國際賠率：向 The Odds API 拿歐洲各家的「猜勝負」賠率，只留平均值和換算勝率
// 由 update.mjs 呼叫。沒有金鑰或抓取失敗時沿用舊的，不影響比分更新
const HOUR = 36e5;
const GAP = 55 * 60e3; // 免費方案每月 500 點、抓一次 1 點，所以約一小時抓一次
const LOW = 20; // 剩不到 20 點就改成一天最多一次
const MIN_BOOKS = 3; // 少於 3 家時平均沒有代表性，不顯示

// 用英文隊名最後一個字對應縮寫，不怕「LA Clippers」「Los Angeles Clippers」兩種寫法
const LAST = { cavaliers: 'CLE', knicks: 'NYK', celtics: 'BOS', pistons: 'DET', magic: 'ORL', bucks: 'MIL', hawks: 'ATL', heat: 'MIA', '76ers': 'PHI', raptors: 'TOR', bulls: 'CHI', pacers: 'IND', hornets: 'CHA', nets: 'BKN', wizards: 'WAS',
  thunder: 'OKC', nuggets: 'DEN', spurs: 'SAS', rockets: 'HOU', lakers: 'LAL', timberwolves: 'MIN', suns: 'PHX', warriors: 'GSW', blazers: 'POR', mavericks: 'DAL', grizzlies: 'MEM', clippers: 'LAC', kings: 'SAC', jazz: 'UTA', pelicans: 'NOP' };
export const teamOf = (name) => LAST[String(name || '').trim().toLowerCase().split(/\s+/).pop()];

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

// 一場比賽：各家先各自扣掉抽水換成勝率，再平均
export function average(event, away, home) {
  const rows = [];
  for (const book of event.bookmakers || []) {
    const out = book.markets?.find((m) => m.key === 'h2h')?.outcomes || [];
    const price = (id) => Number(out.find((o) => teamOf(o.name) === id)?.price);
    const a = price(away), h = price(home);
    if (out.length !== 2 || !(a > 1) || !(h > 1)) continue;
    const total = 1 / a + 1 / h; // 兩隊機率相加，超過 1 的部分就是莊家抽水
    if (total < 0.97 || total > 1.2) continue; // 抽水不合理，多半是報價有誤
    rows.push([a, h, 1 / h / total]);
  }
  if (rows.length < MIN_BOOKS) return null;
  return { a: round(mean(rows.map((r) => r[0])), 2), h: round(mean(rows.map((r) => r[1])), 2), p: round(mean(rows.map((r) => r[2])), 3), n: rows.length }; // p：主隊勝率，n：幾家
}

// 把賠率對到我們的比賽：兩隊相同，開賽時間差 12 小時內
export function matchOdds(events, games, now) {
  const list = {};
  for (const e of events) {
    const x = teamOf(e.home_team), y = teamOf(e.away_team), t = Date.parse(e.commence_time);
    if (!x || !y || !(t > now)) continue; // 已開打的是場中賠率，不能當賽前參考
    const g = games.filter((k) => !k.final && !k.postponed && Date.parse(k.time) > now && [k.away, k.home].includes(x) && [k.away, k.home].includes(y) && Math.abs(Date.parse(k.time) - t) < 12 * HOUR)
      .sort((p, q) => Math.abs(Date.parse(p.time) - t) - Math.abs(Date.parse(q.time) - t))[0];
    const avg = g && average(e, g.away, g.home);
    if (avg) list[g.id] = avg;
  }
  return list;
}

// 比賽開打後，把開賽前最後一次的平均賠率記在那場比賽上（g.o），之後回測才有真實賠率可用。
// old 是上一次存檔：開打後第一次更新時，上一次存的賠率就是「開賽前最後一次」
export function keepPregame(games, old, now = Date.now()) {
  const before = new Map((old?.games || []).map((g) => [g.id, g.o])), at = old?.odds?.updated;
  for (const g of games) {
    const start = Date.parse(g.time), last = old?.odds?.list?.[g.id];
    if (g.postponed || start > now) continue; // 延期改時間的比賽要等真正開打再記
    const saved = before.get(g.id);
    if (saved && Date.parse(saved.at) < start) g.o = saved;
    else if (last && Date.parse(at) < start) g.o = { ...last, at };
  }
}

export async function updateOdds(old, games, { key, now = Date.now(), base = 'https://api.the-odds-api.com/v4' } = {}) {
  key = key?.trim();
  if (!key) { console.log('國際賠率：沒有設定 ODDS_API_KEY，略過'); return old; }
  const wait = old?.left != null && old.left < LOW ? 23 * HOUR : GAP;
  if (old && now - Date.parse(old.updated) < wait) { console.log('國際賠率：還沒到下次抓取時間，沿用上次的'); return old; }
  try {
    const q = new URLSearchParams({ apiKey: key, regions: 'eu', markets: 'h2h', oddsFormat: 'decimal' });
    const res = await fetch(`${base}/sports/basketball_nba/odds?${q}`, { signal: AbortSignal.timeout(20000) });
    const body = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(body)) throw new Error(`回覆 ${res.status} ${/^\w+$/.test(body?.error_code) ? body.error_code : ''}`); // 不印整段回覆，避免金鑰出現在紀錄裡
    const list = matchOdds(body, games, now);
    for (const g of games) if (!g.final && !g.postponed && Date.parse(g.time) <= now && old?.list?.[g.id]) list[g.id] = old.list[g.id]; // 正在打的比賽保留開賽前最後一次
    const head = res.headers.get('x-requests-remaining'), left = head === null || !Number.isFinite(+head) ? undefined : +head;
    console.log(`國際賠率：拿到 ${body.length} 場，對上 ${Object.keys(list).length} 場，本月剩 ${left ?? '未知'} 點`);
    if (body.length) console.log('國際賠率來源：', [...new Set(body.flatMap((e) => (e.bookmakers || []).map((b) => b.key)))].join('、'));
    return { updated: new Date(now).toISOString(), left, list };
  } catch (e) {
    console.log(`國際賠率沒有拿到，沿用上次的：${e.name === 'Error' ? e.message : e.name}`);
    return old;
  }
}
