// Databallr 的 DPM：只取傷兵名單上的人，交給 update.mjs 放進部署網站的 games-live.json
// 條款（databallr.com/terms-of-service，2027-01-01 版）：可以在網站顯示、要附來源連結；不可公開存下來的副本、不可提供整份資料。
// 所以不寫進 data/（公開的 GitHub），也不放沒受傷的人。沒有金鑰或抓取失敗時沿用舊的，不影響比分更新
import { plain } from '../stats.js';

const GAP = 3 * 36e5 - 5 * 60e3; // 約 3 小時抓一次、一次 1 點；免費方案每月 2,000 點，這樣約用 200 點
const SITE = 'https://johnnyshen53-gif.github.io/nba-stats/';

// 兩邊寫法不同的人：傷兵名單的名字 → Databallr 的名字（2027-01-02 在 databallr.com 查過，球隊、出賽場數和分鐘都相符）
const ALIAS = { airiousbailey: 'acebailey', hansenyang: 'yanghansen' };
const RULE = 2; // 改了配對規則或對照表就加 1，下次更新會馬上重抓，不等 3 小時

// 用名字把 DPM 對到傷兵。同名不同人就跳過，不猜（網頁會改用貼上的或估計值）
export function pickDpm(rows, hurt, year) {
  const found = new Map();
  for (const r of rows) {
    if (r?.year !== year || !r.player_name || !Number.isFinite(r.dpm) || Math.abs(r.dpm) > 15) continue;
    const k = plain(r.player_name);
    found.set(k, (found.get(k) || new Map()).set(r.nba_id, r.dpm)); // 同一人重複列只留一筆
  }
  return hurt.flatMap(({ name, team }) => {
    const k = plain(name), same = found.get(ALIAS[k] || k);
    return same?.size === 1 ? [{ name, team, dpm: Math.round([...same.values()][0] * 10) / 10 }] : [];
  });
}

// 更新程式每次都在全新的機器上跑，又不能把 DPM 存進 GitHub，所以從目前網站讀回上一次的
export async function lastSite(site, now) {
  try {
    const res = await fetch(new URL(`data/games-live.json?t=${now}`, site || SITE), { signal: AbortSignal.timeout(20000) });
    return res.ok ? await res.json() : undefined;
  } catch { return undefined; }
}

export async function updateDpm(hurt, { key, season, now = Date.now(), base, site } = {}) {
  key = key?.trim();
  if (!key) { console.log('Databallr DPM：沒有設定 DATABALLR_API_KEY，略過'); return undefined; }
  if (!hurt?.length) return undefined;
  const last = (await lastSite(site, now))?.dpm, here = new Set(hurt.map((x) => plain(x.name)));
  const old = last?.season === season && Array.isArray(last.list) ? { ...last, list: last.list.filter((x) => here.has(plain(x.name))) } : undefined;
  if (old?.v === RULE && now - Date.parse(old.updated) < GAP) { console.log('Databallr DPM：還沒到下次抓取時間，沿用上次的'); return old; }
  try {
    const q = new URLSearchParams({ field_name: 'dpm', year: season + 1, limit: 1000 });
    const res = await fetch(`${base || 'https://api.databallr.com'}/v1/nba/players/impact?${q}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000) });
    const body = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(body)) throw Object.assign(new Error(), { safe: `回覆 ${res.status} ${/^[A-Z_]+$/.test(body?.error) ? body.error : ''}` });
    const list = pickDpm(body, hurt, season + 1);
    console.log(`Databallr DPM：收到 ${body.length} 人，傷兵 ${hurt.length} 人中對到 ${list.length} 人`);
    if (!list.length) throw Object.assign(new Error(), { safe: '沒有對到任何傷兵' });
    return { updated: new Date(now).toISOString(), season, v: RULE, list };
  } catch (e) { // 只印安全的內容：原始錯誤訊息可能帶著金鑰
    console.log(`Databallr DPM：這次沒拿到，${old ? '沿用上次的' : '先用估計值'}（${e.safe || e.name}）`);
    return old;
  }
}
