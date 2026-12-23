// zzz1447 — faults found on 23 Dec 2026 with the owner's real book open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropSeriesTwins, isSeriesTwin } from '../holding-twins';
import { reconcileIndiaSnapshot } from '../broker-snapshot';
import { planAutoSnapshot } from '../zerodha-auto-plan';
import { groupRefs } from '../india-basis-server';
import { barsFromYahoo } from '../screener/tech';
import { exitHomeLine } from '../exit-home';
import { lensSummary } from '../us-book/market-lens';
import { guideLine } from '../us-guide-line';
import { mbLabel, topMultibaggers } from '../command-center/control';

const row = (symbol: string, quantity = 166, entryPrice = 726.87) => ({ symbol, quantity, entryPrice, weight: 2, addedAt: '2026-11-29T00:00:00.000Z', notes: symbol.includes('-') ? '' : 'kept' });

test('the same shares under two series labels count once; different positions stay', () => {
  const got = dropSeriesTwins([row('AAA'), row('KABRAEXTRU'), row('KABRAEXTRU-BE', 166, 726.867469)]);
  assert.deepEqual(got.map((h) => h.symbol), ['AAA', 'KABRAEXTRU']);
  assert.equal(dropSeriesTwins([row('ABC'), row('ABC-BE', 50)]).length, 2);
  assert.equal(isSeriesTwin(row('ABC', 0), row('ABC-BE', 0)), false);
  const same = [row('AAA'), row('BBB')]; assert.equal(dropSeriesTwins(same), same);
});
test('a broker that renames a share updates its row and clears an old twin', () => {
  const pos = [{ symbol: 'KABRAEXTRU-BE', exchange: 'NSE' as const, quantity: 170, entryPrice: 730 }];
  const a = reconcileIndiaSnapshot([row('KABRAEXTRU')], pos, 'now');
  assert.deepEqual(a.holdings.map((h) => [h.symbol, h.quantity, h.notes]), [['KABRAEXTRU', 170, 'kept']]);
  assert.deepEqual([a.added, a.absent, a.relabeled], [[], [], ['KABRAEXTRU']]);
  const b = reconcileIndiaSnapshot([row('KABRAEXTRU'), row('KABRAEXTRU-BE')], [{ ...pos[0], quantity: 166, entryPrice: 726.87 }], 'now');
  assert.deepEqual(b.holdings.map((h) => h.symbol), ['KABRAEXTRU-BE']);
  // both labels really listed by the broker: both stay
  const c = reconcileIndiaSnapshot([row('ABC'), row('ABC-BE', 10)], [{ ...pos[0], symbol: 'ABC' }, { ...pos[0], symbol: 'ABC-BE', quantity: 10 }], 'now');
  assert.equal(c.holdings.length, 2);
});
test('a renamed holding is not taken for a sale by the next checks, a real sale still is', () => {
  const T = Date.parse('2026-12-23T07:00:00Z'), iso = (t: number) => new Date(t).toISOString().replace('.000Z', 'Z');
  const csv = (syms: string[], t: number) => ['symbol,exchange,quantity,average_price,as_of', ...syms.map((s) => `${s},NSE,10,100,${iso(t)}`)].join('\n');
  const others = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG', 'HHH'];
  let s: any = { holdings: [], version: 0 };
  const step = (syms: string[], t: number) => { const p = planAutoSnapshot(s, csv(syms, t), 'acc', 'me', t); s = { holdings: p.holdings, version: s.version + 1, snapshotCursor: p.cursor, autoScope: p.scope }; return p; };
  step([...others, 'KABRAEXTRU'], T);
  for (let i = 1; i <= 3; i++) step([...others, 'KABRAEXTRU-BE'], T + i * 20 * 60_000);
  assert.equal(s.holdings.filter((h: any) => h.symbol.startsWith('KABRA')).length, 1);
  step(others, T + 5 * 20 * 60_000); step(others, T + 6 * 20 * 60_000);
  assert.equal(s.holdings.some((h: any) => h.symbol.startsWith('KABRA')), false);
});
test('the group accounts are read from the rows the database answers with', async () => {
  const q = { headers: ['Sep 2026'], rows: { sales: [973] } };
  const refs = await groupRefs(['bls'], (async () => [{ ticker: 'BLS', q, basis: 'consolidated' }]) as any);
  assert.deepEqual(refs.get('BLS'), { q, basis: 'consolidated' });
  assert.equal((await groupRefs(['bls'], (async () => { throw new Error('down'); }) as any)).size, 0);
});
test('a finished day missing from the daily bars is taken from the quote, never during trading', () => {
  const day = (d: string, h = '14:30') => Date.parse(`${d}T${h}:00Z`) / 1000;
  const chart = (meta: object) => ({ chart: { result: [{ timestamp: [day('2026-12-21'), day('2026-12-22')], meta: { gmtoffset: -18000, regularMarketPrice: 27.64, regularMarketTime: day('2026-12-22', '21:00'), regularMarketDayHigh: 28.9, regularMarketDayLow: 27.4, regularMarketVolume: 5_000_000, ...meta },
    indicators: { quote: [{ open: [28, 28.7], high: [29, null], low: [27.5, null], close: [28.73, null], volume: [4e6, null] }] } }] } });
  const got = barsFromYahoo(chart({}))!.bars;
  assert.deepEqual([got.d.at(-1), got.o.at(-1), got.h.at(-1), got.l.at(-1), got.c.at(-1), got.v.at(-1)], ['2026-12-22', 28.7, 28.9, 27.4, 27.64, 5_000_000]);
  const now = Date.now() / 1000;
  assert.equal(barsFromYahoo(chart({ currentTradingPeriod: { regular: { start: now - 60, end: now + 60 } } }))!.bars.d.at(-1), '2026-12-21');
  assert.equal(barsFromYahoo(chart({ regularMarketVolume: undefined }))!.bars.d.at(-1), '2026-12-21');
  assert.equal(barsFromYahoo(chart({ regularMarketTime: day('2026-12-18', '21:00') }))!.bars.d.at(-1), '2026-12-21');
});
test('today is one figure: gain over the value at the last close', () => {
  const base = { key: '', ticker: '', name: '', weightPct: 0, pnlPct: null, perf3M: null, perf1Y: null, rs: null, stage: null, vs50: null, vs200: null, offHigh: null, trend: 'unknown', inData: false };
  const s = lensSummary([{ ...base, mvUsd: 110, dayPct: 10 }, { ...base, mvUsd: 90, dayPct: -10 }] as any, -0.42);
  assert.equal(s.wDay, 0); assert.equal(s.vsSp, 0.42);
});
test('website code and analyst targets are not guidance, a company target and a cut are', () => {
  const g = (quote: string, direction = 'maintained') => guideLine({ guide_check: { source: 'call-coverage', direction, lowered: direction === 'lowered', quote, what: quote } });
  assert.doesNotMatch(g("Asset->js('assets/js/cookie-banner', null, false) }}\" as=\"script\">--> Analog Devices keeps UBS target despite softer earnings guidance").text, /cookie|UBS/);
  assert.match(g('The company maintained its revenue target of $5 billion for 2027').text, /Guidance kept/);
  assert.equal(g('Management lowered its full-year outlook; analysts cut the price target', 'lowered').direction, 'lowered');
});
test('a company known by its number is shown by name, the better grade first', () => {
  const r = topMultibaggers([{ symbol: 'BSE:514280', company: 'Some Mills', score: 100, grade: 'B+', marketCapCr: 500 }, { symbol: 'LCL', company: 'Lohia Corp', score: 100, grade: 'A', marketCapCr: 900 }], 'IN');
  assert.deepEqual(r.map(mbLabel), ['LCL', 'Some Mills']);
});
test('a price under the sell level is said to be under it', () => {
  const r = { status: 'TOUCHED', level: 2374, touchedAt: '2026-12-22', refValue: 2426, live: 2370, price: 2370, close: 2370, ref: 'EMA200', count: 0 };
  const sub = exitHomeLine(r as any, (v) => `₹${v}`).sub;
  assert.doesNotMatch(sub, /-0\.2% above/);
});
