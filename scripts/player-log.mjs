// 球員個人頁用的「整季每場紀錄」：把 data/box/ 的單場數據依球員重新整理，一隊一個小檔
// 只在部署時寫進 _site/data/log/球隊.json，不進 repo（內容都能從 data/box/ 重算，放進去只會讓紀錄變肥）
import { mkdir, writeFile } from 'node:fs/promises';

// games：整季比賽、boxes：日期 → 那天的單場數據、players：球員本季總計
// 回傳 { 球隊: { 球員編號: [[比賽編號, 是否主場, 上場秒數, 得分…正負值], …] } }，每人依時間排序；換過隊的人整季都放在目前球隊
export function buildLogs(games, boxes, players) {
  const known = new Map(games.map((g) => [g.id, g])), lines = new Map(); // 名字 → [[球隊, 比賽, 數據], …]
  for (const day of boxes) for (const [id, box] of Object.entries(day)) {
    const g = known.get(+id);
    if (!g?.final || !g.counts) continue; // 和本季場均一致，只算例行賽
    for (const [team, rows] of Object.entries(box)) for (const [name, ...stat] of rows) {
      if (!lines.has(name)) lines.set(name, []);
      lines.get(name).push([team, g, stat]);
    }
  }
  const same = new Map();
  for (const p of players) same.set(p.name, (same.get(p.name) || 0) + 1);
  const out = {};
  for (const p of players) {
    // 單場檔只有名字。同名的人只取目前球隊的比賽，才不會把別人的數據算進來
    const mine = (lines.get(p.name) || []).filter(([team]) => same.get(p.name) === 1 || team === p.team).sort((a, b) => a[1].time.localeCompare(b[1].time));
    if (mine.length) (out[p.team] ??= {})[p.id] = mine.map(([team, g, stat]) => [g.id, team === g.home ? 1 : 0, ...stat]);
  }
  return out;
}

export async function saveLogs(logs, dir) {
  await mkdir(dir, { recursive: true });
  for (const [team, list] of Object.entries(logs)) await writeFile(new URL(`${team}.json`, dir), JSON.stringify(list) + '\n');
}
