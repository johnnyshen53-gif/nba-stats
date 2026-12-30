// 一次性測試：GitHub 主機能不能讀到運彩官網的 NBA 賽事（不重試、不繞過驗證）
const endpoint = 'https://www-talo-ssb-pr.sportslottery.com.tw/services/content/get';
const day = (off) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(Date.now() + off * 864e5);
for (const [i, d] of [day(0), day(1)].entries()) {
  if (i) await new Promise((r) => setTimeout(r, 6000));
  const body = JSON.stringify({ contentId: { type: 'eventListBySportTypeDay', id: `BKB/${d.replaceAll('-', '')}/0/500/D` }, clientContext: { language: 'ZH', ipAddress: '0.0.0.0' } });
  try {
    const res = await fetch(endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*', Origin: 'https://www-talo-ssb-pr.sportslottery.com.tw', Referer: 'https://www-talo-ssb-pr.sportslottery.com.tw/daily-coupons' }, body });
    const text = await res.text();
    console.log(d, 'HTTP', res.status, 'cf-mitigated=', res.headers.get('cf-mitigated'), 'type=', res.headers.get('content-type'), 'len=', text.length);
    let j; try { j = JSON.parse(text); } catch { console.log('不是 JSON，開頭：', text.slice(0, 120).replace(/\s+/g, ' ')); continue; }
    console.log('errorType=', j.errorType, 'data 筆數=', Array.isArray(j.data) ? j.data.length : typeof j.data);
    const nba = (j.data || []).filter((e) => /美國職籃|NBA/.test(e.tournamentname || ''));
    console.log('聯賽：', [...new Set((j.data || []).map((e) => String(e.tournamentname).trim()))].join(' | '));
    for (const e of nba.slice(0, 20)) {
      const ml = (e.markets || []).filter((m) => /不讓分|Winner/.test(m.name || ''));
      console.log(' ', e.idfoeventtype, e.tsstart, JSON.stringify(e.participantname_away), '@', JSON.stringify(e.participantname_home), '|', ml.map((m) => `${String(m.name).trim()} main=${m.ismainline} run=${m.is4inrunning} trad=${m.istradable} st=${m.idfobolifestate} ref=${m.externalreference} :: ` + (m.selections || []).map((s) => `${String(s.name).trim()}(${s.externalreference},h=${s.hadvalue},c=${s.competitornumber})=${s.price ?? (s.currentpriceup + '/' + s.currentpricedown)}`).join(' ; ')).join(' || '));
    }
    if (nba[0]) console.log('第一場欄位：', Object.keys(nba[0]).join(','));
  } catch (e) { console.log(d, '連線失敗', e.name, e.message); }
}
