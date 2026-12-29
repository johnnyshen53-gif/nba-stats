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

export function buildStats(games) {
  const s = Object.fromEntries(IDS.map((id) => [id, { id, w: 0, l: 0, pf: 0, pa: 0, cw: 0, cl: 0, log: [], beat: {} }]));
  for (const g of games) {
    if (!g.final || !g.counts || !s[g.away] || !s[g.home]) continue;
    const same = TEAMS[g.away][1] === TEAMS[g.home][1];
    for (const [me, foe, mine, theirs] of [[g.away, g.home, g.as, g.hs], [g.home, g.away, g.hs, g.as]]) {
      const t = s[me], win = mine > theirs;
      win ? t.w++ : t.l++;
      if (same) win ? t.cw++ : t.cl++;
      t.pf += mine; t.pa += theirs; t.log.push(win);
      if (win) t.beat[foe] = (t.beat[foe] || 0) + 1;
    }
  }
  for (const t of Object.values(s)) {
    const n = t.w + t.l;
    t.n = n; t.pct = n ? t.w / n : 0; t.cpct = t.cw + t.cl ? t.cw / (t.cw + t.cl) : 0;
    t.ppg = n ? t.pf / n : 0; t.opp = n ? t.pa / n : 0; t.net = t.ppg - t.opp;
    const last = t.log.slice(-10);
    t.w10 = last.filter(Boolean).length; t.l10 = last.length - t.w10;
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
