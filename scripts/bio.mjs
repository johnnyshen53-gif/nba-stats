// 球員基本資料（身高、體重、背號、學校、國籍、選秀），存成 data/bio.json，球員個人頁點進去才下載。
// 這些很少變動：每個台灣日期只整批更新一次（約 6 次詢問），其他時候只補新出現的球員。
import { readFile, writeFile, rename } from 'node:fs/promises';

const text = (v) => { const s = String(v ?? '').trim(); return /^(none|null|n\/?a|unknown|-+)$/i.test(s) ? '' : s; };
const whole = (v) => { const n = Number(text(v)); return Number.isInteger(n) && n > 0 ? n : 0; };

// API 給的是英制：身高「6-11」（呎-吋）、體重「245」（磅）。換成公分、公斤；看不懂或明顯不合理就不放，不猜
export function tidyBio(x) {
  const h = text(x.height).match(/^(\d)\s*[-']\s*(\d{1,2})"?$/), inch = h && +h[2] < 12 ? +h[1] * 12 + +h[2] : 0;
  const lb = Number(text(x.weight).replace(/\s*lbs?\.?$/i, '')) || 0, year = whole(x.draft_year), round = whole(x.draft_round), pick = whole(x.draft_number);
  const num = text(x.jersey_number);
  return {
    ...(inch >= 60 && inch <= 96 ? { cm: Math.round(inch * 2.54) } : {}),
    ...(lb >= 120 && lb <= 400 ? { kg: Math.round(lb * 0.45359237) } : {}),
    ...(/^\d{1,2}$/.test(num) ? { no: num } : {}), // 留文字，因為 0 號和 00 號不同
    ...(text(x.college) ? { school: text(x.college) } : {}),
    ...(text(x.country) ? { country: text(x.country) } : {}),
    ...(year && round && pick ? { draft: [year, round, pick] } : {}), // 沒有順位時分不出是落選還是缺資料，所以不放
  };
}

// ask：向 API 詢問的函式；ids：本季有數據的球員編號；day：台灣日期。失敗就沿用舊檔，不影響比分更新
export async function updateBio(ids, { ask, file, day }) {
  let old = null;
  try { old = JSON.parse(await readFile(file, 'utf8')); } catch {} // 第一次還沒有檔案
  const list = { ...old?.list }, need = old?.day === day ? ids.filter((id) => !list[id]) : ids;
  if (!need.length) return;
  try {
    for (let i = 0; i < need.length; i += 100) {
      const part = need.slice(i, i + 100), { data } = await ask('players', new URLSearchParams([...part.map((id) => ['player_ids[]', id]), ['per_page', 100]]));
      for (const x of data) if (part.includes(x.id)) list[x.id] = tidyBio(x);
      for (const id of part) list[id] ??= {}; // API 沒有這個人：記成空的，今天不再問
    }
  } catch (e) { console.log(`沒有拿到球員基本資料，下次再試：${e.message}`); return; }
  const tmp = new URL(`${file.href}.tmp`);
  await writeFile(tmp, JSON.stringify({ day, list }).replaceAll('},"', '},\n"') + '\n');
  await rename(tmp, file);
  console.log(`球員基本資料：更新 ${need.length} 人，有身高 ${Object.values(list).filter((b) => b.cm).length} 人`);
}
