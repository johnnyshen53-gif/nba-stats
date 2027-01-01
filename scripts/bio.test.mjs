import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tidyBio, updateBio } from './bio.mjs';

test('英制換成公分公斤，其他欄位照放', () => {
  assert.deepEqual(tidyBio({ height: '6-2', weight: '185', jersey_number: '30', college: 'Davidson', country: 'USA', draft_year: 2009, draft_round: 1, draft_number: 7 }),
    { cm: 188, kg: 84, no: '30', school: 'Davidson', country: 'USA', draft: [2009, 1, 7] });
  assert.equal(tidyBio({ jersey_number: '00' }).no, '00');
});

test('缺資料或看不懂就不放，不猜', () => {
  assert.deepEqual(tidyBio({ height: null, weight: '', jersey_number: null, college: 'None', country: null, draft_year: null }), {});
  assert.deepEqual(tidyBio({ height: '6-14', weight: '0', jersey_number: '8, 24', draft_year: 2024, draft_round: null, draft_number: null }), {});
});

test('一天只整批問一次，之後只補新球員；失敗時保留舊檔', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bio-')), file = pathToFileURL(join(dir, 'bio.json'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const asked = [], ask = async (path, p) => { const ids = p.getAll('player_ids[]').map(Number); asked.push(ids.length); return { data: ids.filter((id) => id !== 3).map((id) => ({ id, height: '6-6' })) }; };
  const ids = Array.from({ length: 150 }, (_, i) => i + 1), read = async () => JSON.parse(await readFile(file, 'utf8'));
  await updateBio(ids, { ask, file, day: '2027-01-01' });
  assert.deepEqual(asked, [100, 50]);
  assert.deepEqual((await read()).list[3], {}); // 查不到的人也記下來
  await updateBio(ids, { ask, file, day: '2027-01-01' });
  assert.equal(asked.length, 2);
  await updateBio([...ids, 999], { ask, file, day: '2027-01-01' });
  assert.deepEqual(asked, [100, 50, 1]);
  const before = await read();
  await updateBio(ids, { ask: async () => { throw new Error('壞了'); }, file, day: '2027-01-02' });
  assert.deepEqual(await read(), before);
});
