import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pricedUsOffering, usOfferingIndex } from '../screener/us-ipo-history';
import { US_OFFERINGS } from '../screener/us-ipo-events';
import { REVIEWED_OPENINGS, restoreUsOpening, type Opening } from '../screener/us-ipo-open';
import { buildIpoCross } from '../screener/ipo-cross-build';
import type { DailyBars } from '../screener/tech';

const seconds = (day: string) => Date.parse(day + 'T14:30Z') / 1000;
function bars(d: string[], v = d.map(() => 10)): DailyBars {
  const c = d.map(() => 100);
  return { d, c, o: [...c], h: [...c], l: [...c], v };
}
function raw(b: DailyBars, volume: (number | null)[] = b.v) {
  return { chart: { result: [{ meta: { dataGranularity: '1d' }, timestamp: b.d.map(seconds),
    indicators: { quote: [{ open: b.o, close: b.c, high: b.h, low: b.l, volume }] } }] } };
}
const security = { t: 'DOCU', n: 'DocuSign Inc.', ipoYear: 1989 };
const sec = new Map([['DOCU', 1261333]]);
const day = '2018-04-27';
const candidate = { security, date: day, cik: 1261333 };
const deal = { proposedTickerSymbol: 'DOCU', pricedDate: '4/27/2018', companyName: 'DOCUSIGN, INC.',
  proposedExchange: 'NASDAQ Global Select', dealID: '591934-86425', dealStatus: 'Priced' };
const calendar = (...rows: unknown[]) => ({ data: { priced: { rows } } });

test('DOCU uses a dated IPO when Nasdaq screener reports 1989. Name, SEC identity and first date must agree', () => {
  const b = bars([day, '2018-04-30']);
  const idx = usOfferingIndex([security], sec);
  assert.deepEqual(idx.anchor('DOCU', seconds(day), b), { date: day, deal: deal.dealID });
  assert.equal(idx.anchor('DOCU', seconds('2018-04-26'), b), undefined);
  assert.equal(idx.anchor('DOCU', seconds(day), bars(['2018-04-26', day])), undefined);
  assert.equal(usOfferingIndex([{ ...security, n: 'DocuSign Holdings Inc.' }], sec).anchor('DOCU', seconds(day), b), undefined);
  assert.equal(usOfferingIndex([security], new Map([['DOCU', 999]])).anchor('DOCU', seconds(day), b), undefined);
  assert.equal(usOfferingIndex([], sec).anchor('DOCU', seconds(day), b), undefined);
  for (const ft of [null, 0, NaN, -2000, Infinity]) assert.equal(idx.anchor('DOCU', ft, b), undefined);
});

test('Stock Analysis supplements the calendar only with explicit IPO date and current SEC issuer', () => {
  const d = '1996-11-01', b = bars([d]);
  const stock = { t: 'UNFI', n: 'United Natural Foods Inc.', ipoYear: 1997 };
  for (const cik of [1020859, 17]) {
    const idx = usOfferingIndex([stock], new Map([['UNFI', cik]]));
    assert.equal(idx.anchor('UNFI', seconds(d), b)?.deal, cik === 1020859 ? 'cik-1020859' : undefined);
    assert.equal(idx.anchor('UNFI', seconds('1996-10-31'), b), undefined);
  }
  assert.equal(new Set(US_OFFERINGS.map(e => e[0])).size, US_OFFERINGS.length);
});

test('GDDY starts at the priced IPO after documented indicative rows only', () => {
  const idx = usOfferingIndex([{ t: 'GDDY', n: 'GoDaddy Inc.', ipoYear: 2015 }], new Map([['GDDY', 1609711]]));
  const first = '2015-03-31', date = '2015-04-01';
  const b = bars([first, date], [0, 100]);
  const match = (data: DailyBars, source = raw(data)) => idx.anchor('GDDY', seconds(data.d[0]), data, undefined, source);
  assert.equal(match(b)?.date, date);
  assert.equal(match(b, raw(b, [null, 100])), undefined);
  assert.equal(match({ ...b, h: [102, 100] }), undefined);
  assert.equal(match({ ...b, v: [1, 100] }), undefined);
  assert.equal(match({ ...b, d: ['2015-03-30', date] }), undefined);
  assert.equal(match({ ...b, v: [0, 0] }), undefined);
  const clipped = bars(['2026-01-02']);
  assert.equal(idx.anchor('GDDY', seconds(first), clipped), undefined);
  const prior = idx.anchor('GDDY', seconds(first), clipped, date);
  assert.equal(prior?.date, date);
  assert.equal(idx.anchor('GDDY', seconds('2007-09-11'), clipped, date), undefined);
  assert.equal(buildIpoCross(clipped, 'US', clipped.d[0], prior?.date).ipoCross?.reason, 'truncated');
});

test('expected deals, secondary venues, acquisitions, ambiguous offerings and nearby dates do not qualify', () => {
  assert.equal(pricedUsOffering(calendar(deal), candidate)?.[4], deal.dealID);
  assert.equal(pricedUsOffering(calendar(deal, deal), candidate), undefined);
  assert.equal(pricedUsOffering({ data: { upcoming: { rows: [deal] } } }, candidate), undefined);
  for (const patch of [{ dealStatus: 'Expected' }, { proposedTickerSymbol: 'DOCUW' }, { companyName: 'DocuSign Enterprises' },
    { proposedExchange: 'OTC' }, { pricedDate: '4/26/2018' }, { dealID: 'bad' }, { companyName: null }]) {
    assert.equal(pricedUsOffering(calendar({ ...deal, ...patch }), candidate), undefined);
  }
  const n = 'DocuSign Acquisition Corp';
  assert.equal(pricedUsOffering(calendar({ ...deal, companyName: n }), { ...candidate, security: { ...security, n } }), undefined);
});

test('scheduled discovery batches conflicting issuers by month, limits network work, retries later and uses validated results on next build', async () => {
  const stocks = Array.from({ length: 7 }, (_, i) => ({ t: 'TEST' + i, n: 'Testing ' + i + ' Inc.', ipoYear: 2020 }));
  const ciks = new Map(stocks.map((s, i) => [s.t, 200 + i]));
  const dates = stocks.map((_, i) => '2018-0' + Math.min(i + 1, 6) + '-01');
  const idx = usOfferingIndex(stocks, ciks);
  const lookup = (index: typeof idx, i: number) => index.anchor(stocks[i].t, seconds(dates[i]), bars([dates[i]]));
  for (let i = 0; i < stocks.length; i++) assert.equal(lookup(idx, i), undefined);
  const requests: string[] = [];
  const cache = await idx.discover(async month => {
    requests.push(month);
    if (month !== '2018-06') throw new Error('test outage');
    return calendar(...stocks.slice(5).map((s, i) => ({ ...deal, proposedTickerSymbol: s.t, companyName: s.n,
      pricedDate: '6/1/2018', dealID: '123-' + (50 + i) })));
  });
  assert.equal(requests.length, 4);
  assert.equal(cache?.events.length, 2);
  const next = usOfferingIndex(stocks, ciks, cache);
  assert.equal(lookup(next, 5)?.date, dates[5]);
  assert.equal(lookup(next, 6)?.deal, '123-51');
  assert.equal(lookup(next, 4), undefined);
  assert.equal(await next.discover(), undefined);
});

test('a negative lookup or transient outage for one stock cannot suppress a new issuer in the same month', async () => {
  const b = bars([day]);
  const stock = { ...security, n: 'New Company Inc.', t: 'NEW' };
  const old = usOfferingIndex([stock], new Map([['NEW', 123]]));
  old.anchor(stock.t, seconds(day), b);
  const saved = await old.discover(async () => calendar());
  const another = usOfferingIndex([stock], new Map([['NEW', 456]]), saved);
  another.anchor(stock.t, seconds(day), b);
  const next = await another.discover(async () => calendar({ ...deal, companyName: stock.n, proposedTickerSymbol: stock.t }));
  assert.equal(next?.events[0][3], 456);
});

function missingOpen(opening: Opening): DailyBars {
  const rows = opening[4].filter(r => r[0] >= opening[3]);
  return {
    d: rows.map(r => r[0]), o: rows.map(r => r[1]), h: rows.map(r => r[2]),
    l: rows.map(r => r[3]), c: rows.map(r => r[4]), v: rows.map((r, i) => i < rows.length - 3 ? 0 : r[5]),
  };
}

test('Nasdaq opening candles restore SCOR and AX only with corroborated dates, without altering Yahoo technical bars', () => {
  for (const opening of REVIEWED_OPENINGS) {
    const [t, n, cik, start, candles, dealId] = opening;
    const idx = usOfferingIndex([{ t, n }], new Map([[t, cik]]));
    const b = missingOpen(opening);
    const original = JSON.stringify(b);
    const evidence = idx.anchor(t, seconds(start), b);
    const restored = idx.recover(t, b);
    assert.notEqual(restored, b, t);
    assert.equal(JSON.stringify(b), original, t);
    assert.deepEqual(restored.d, candles.map(r => r[0]), t);
    assert.deepEqual(restored.v, candles.map(r => r[5]), t);
    if (dealId) assert.deepEqual(evidence, { date: candles[0][0], deal: dealId });
    const final = restored.d[restored.d.length - 1];
    assert.equal(buildIpoCross(restored, 'US', final, evidence?.date ?? start).ipoCross?.state, 'checked', t);
    const wrong = usOfferingIndex([{ t, n }], new Map([[t, cik + 7]]));
    wrong.anchor(t, seconds(start), b);
    assert.equal(wrong.recover(t, b), b);
  }
});

test('reject Nasdaq chart joins with short overlap, split conflicts, changed turnover, gaps, or existing executions', () => {
  const sample = REVIEWED_OPENINGS.find(r => r[0] === 'SCOR')!;
  const b = missingOpen(sample);
  for (const patch of [
    { d: [b.d[0], '2007-06-29', ...b.d.slice(2)] }, { v: b.v.slice(0, -1) },
    { v: b.v.map(v => v / 2) }, { v: [1, ...b.v.slice(1)] }, { l: b.l.map(v => 2 * v) },
    { c: [b.c[0] * 2, ...b.c.slice(1)] },
  ]) {
    const conflict = { ...b, ...patch };
    assert.equal(restoreUsOpening(conflict, sample), conflict);
  }
});

test('future non-flat zero-turnover openings are discovered on a scheduled build and rechecked against new bars', async () => {
  const [, , , date, candles] = REVIEWED_OPENINGS.find(r => r[0] === 'TDC')!;
  const stock = { t: 'NEW', n: 'New Corp', ipoYear: Number(date.slice(0, 4)) };
  const cik = new Map([[stock.t, 777]]);
  const sample: Opening = [stock.t, stock.n, 777, date, candles];
  const b = missingOpen(sample);
  const old = usOfferingIndex([stock], cik);
  old.anchor(stock.t, seconds(date), b);
  assert.equal(old.recover(stock.t, b), b);
  const saved = await old.discover(async () => null, async () => sample);
  const next = usOfferingIndex([stock], cik, saved);
  next.anchor(stock.t, seconds(date), b);
  assert.equal(next.recover(stock.t, b).v[0], candles[0][5]);
  const rebased = { ...b, c: b.c.map(c => c * 2) };
  next.anchor(stock.t, seconds(date), rebased);
  assert.equal(next.recover(stock.t, rebased), rebased);
});
