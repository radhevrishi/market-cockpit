// zzz1470 — backup for the India results list: NSE's public RSS feed of results filings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResultsFeed, rowFromXbrl, feedResultsOn, collectResultsFeed, RESULTS_FEED_URL, RESULTS_FEED_KEY } from '../nse-results-feed';
import { readNseResults, NSE_RESULTS_DAY_KEY } from '../nse-results-store';

const now = new Date('2026-12-24T14:00:00Z');
const url = (id: string, kind = 'INDAS') => `https://nsearchives.nseindia.com/corporate/xbrl/INTEGRATED_FILING_${kind}_${id}_24122026045818_WEB.xml`;
const item = (id: string, filed: string, kind = 'Original', name = 'Siti Networks Limited') => `<item><title>${name}</title><link>${url(id)}</link><description><![CDATA[Integrated Filing- Financials|${kind}|]]></description><pubDate>${filed}</pubDate></item>`;
const rss = (...i: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>NSE News</title>${i.join('')}</channel></rss>`;
const xbrl = (o: Record<string, string> = {}) => {
  const f: Record<string, string> = { Symbol: 'SITINET', ISIN: 'INE965H01011', NameOfTheCompany: 'SITI NETWORKS &amp; CO LIMITED', DateOfBoardMeetingWhenFinancialResultsWereApproved: '2026-12-24', DateOfEndOfReportingPeriod: '2025-12-31', NatureOfReportStandaloneConsolidated: 'Consolidated', ...o };
  return `<?xml version="1.0"?><xbrli:xbrl xmlns:in-capmkt="x"><in-capmkt:MSEISymbol contextRef="OneD">NOTLISTED</in-capmkt:MSEISymbol>${Object.entries(f).map(([k, v]) => `<in-capmkt:${k} contextRef="OneD">${v}</in-capmkt:${k}>`).join('')}
<in-capmkt:RevenueFromOperations contextRef="FourD" decimals="-4" unitRef="INR">8230120000</in-capmkt:RevenueFromOperations>
<in-capmkt:RevenueFromOperations contextRef="OneD" decimals="-4" unitRef="INR">2562330000</in-capmkt:RevenueFromOperations><in-capmkt:ProfitLossForPeriod contextRef="OneD" decimals="-4" unitRef="INR">-298070000</in-capmkt:ProfitLossForPeriod></xbrli:xbrl>`;
};
const memKv = () => { const m = new Map<string, any>(); return { m, get: async <T,>(k: string) => (m.has(k) ? structuredClone(m.get(k)) as T : null), set: async (k: string, v: any) => { m.set(k, structuredClone(v)); } }; };

test('the feed: entries are read, a refusal page is not "no filings"', () => {
  const r = parseResultsFeed(rss(item('1768306', '24-Dec-2026 16:58:07'), item('1768208', '24-Dec-2026 15:42:21', 'Revision')))!;
  assert.deepEqual(r.map((x) => [x.id, x.kind]), [['1768306', 'Original'], ['1768208', 'Revision']]);
  assert.equal(parseResultsFeed(rss(`<item><title>x</title><link>${url('1768209', 'NBFC_INDAS')}</link><description>a|Original|</description><pubDate>24-Dec-2026 15:42:21</pubDate></item>`))![0].id, '1768209');
  assert.deepEqual(parseResultsFeed(rss()), []);
  assert.equal(parseResultsFeed('<html><body>Access Denied</body></html>'), null);
  assert.equal(parseResultsFeed(rss(item('1768306', '24-Dec-2026 16:58:07').replace('nsearchives.nseindia.com', 'evil.test')))!.length, 0);
});

const it = { id: '1768306', company: 'Siti', link: url('1768306'), kind: 'Original', filed: '24-Dec-2026 16:58:07' };
test('the results file: symbol, quarter and the quarter\'s own figures (not the nine months)', () => {
  const r: any = rowFromXbrl(xbrl(), it);
  assert.deepEqual([r.symbol, r.companyName, r.period_end, r.toDate, r.sales_cr, r.profit_cr, r.broadCastDate], ['SITINET', 'SITI NETWORKS & CO LIMITED', '2025-12-31', '31-Dec-2025', 256.23, -29.81, '24-Dec-2026 16:58:07']);
  assert.equal(rowFromXbrl(xbrl({ Symbol: 'NOTLISTED' }), it), null);
  assert.equal(rowFromXbrl(xbrl({ Symbol: '3IINFOLTD' }), it)!.symbol, '3IINFOLTD');
});
test('a file sent days after the announcement stands on the day the board approved the results', () => {
  const r: any = rowFromXbrl(xbrl({ DateOfBoardMeetingWhenFinancialResultsWereApproved: '2026-12-21' }), it);
  assert.equal(r.broadCastDate, '21-Dec-2026'); assert.equal(r.approved, '2026-12-21'); assert.equal(r.filed_at, it.filed);
  for (const bad of ['2027-12-21', '2025-11-01', '']) assert.equal((rowFromXbrl(xbrl({ DateOfBoardMeetingWhenFinancialResultsWereApproved: bad }), it) as any).approved, null, bad);
  assert.equal(feedResultsOn([r], '2026-12-24').length, 0); assert.equal(feedResultsOn([r], '2026-12-21').length, 1);
  assert.equal(feedResultsOn([{ ...r, source: undefined }], '2026-12-21').length, 0, 'rows of the old list are not a result of their own');
  assert.equal(feedResultsOn([{ ...r, consolidated: 'Standalone' }, r], '2026-12-21')[0].consolidated, 'Consolidated');
});

test('a pass stores new filings once, leaves revisions out, never marks a day as fully read and tries a failed file again', async () => {
  const kv = memKv(); let down = true; const asked: string[] = [];
  const feed = rss(item('1768306', '24-Dec-2026 16:58:07'), item('1768208', '24-Dec-2026 15:42:21', 'Revision'), item('1768100', '24-Dec-2026 13:00:00'));
  const get = async (u: string) => { asked.push(u); if (u === RESULTS_FEED_URL) return { ok: true, status: 200, text: feed }; if (u === url('1768100') && down) return { ok: false, status: 503, text: '' }; return { ok: true, status: 200, text: xbrl(u === url('1768100') ? { Symbol: 'MATANGI' } : {}) }; };
  const a = await collectResultsFeed(kv, get, now);
  assert.deepEqual([a.error, a.items, a.stored, a.waiting], [null, 3, 1, 1]);
  down = false; await collectResultsFeed(kv, get, now); await collectResultsFeed(kv, get, now);
  assert.equal(kv.m.get(NSE_RESULTS_DAY_KEY('2026-12-24')).rows.length, 2);
  assert.equal(asked.filter((u) => u === url('1768306')).length, 1); assert.equal(asked.filter((u) => u === url('1768208')).length, 0);
  const got = await readNseResults(kv, '2026-12-24', '2026-12-24');
  assert.equal(got.rows.length, 2); assert.deepEqual(got.daysMissing, ['2026-12-24']);
});
test('a refused feed is an error, keeps what is stored and is not hidden', async () => {
  const kv = memKv();
  await collectResultsFeed(kv, async (u) => ({ ok: true, status: 200, text: u === RESULTS_FEED_URL ? rss(item('1768306', '24-Dec-2026 16:58:07')) : xbrl() }), now);
  const b = await collectResultsFeed(kv, async () => ({ ok: false, status: 403, text: 'Access Denied' }), new Date(now.getTime() + 600_000));
  assert.equal(b.error, 'HTTP 403'); assert.equal(b.okAt, now.toISOString()); assert.equal(kv.m.get(NSE_RESULTS_DAY_KEY('2026-12-24')).rows.length, 1);
  assert.ok(kv.m.get(RESULTS_FEED_KEY).seen['1768306']);
});
test('when every entry of the short feed is new, the pass says that filings may have passed unseen', async () => {
  const kv = memKv(); const pass = (at: number, ...ids: string[]) => collectResultsFeed(kv, async (u) => ({ ok: true, status: 200, text: u === RESULTS_FEED_URL ? rss(...ids.map((id) => item(id, '24-Dec-2026 16:58:07'))) : xbrl() }), new Date(now.getTime() + at * 60_000));
  assert.equal((await pass(0, '1768306')).gapAt, null);
  assert.equal((await pass(5, '1768306', '1768307')).gapAt, null);
  const c = await pass(10, '1768400', '1768401'); assert.equal(c.gapAt, c.at);
  assert.equal((await pass(15, '1768400')).gapAt, c.at);
});
