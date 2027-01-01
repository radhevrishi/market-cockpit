import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supportDigest } from '../command-center/support-digest';
import { researchSnapshot, runResearchLens } from '../command-center/research-lenses';
import { cleanLayout, trendGate } from '../command-center/screens';
import type { ScreenMarket, ScreenRow } from '../screener/types';

const session = '2026-12-03';
const row = (t: string, patch: Partial<ScreenRow> = {}) => ({
  t, n: t + ' Ltd', px: 101, sma50: 100, sma200: 80, scanAt: session,
  ema50:95, ema200:75, revQYoY:25, mc:1000, 'adv$':20, ...patch,
} as ScreenRow);
const snapshot = (rows: ScreenRow[], market: ScreenMarket = 'IN', builtAt = '2026-12-03T22:00:00Z') => ({ market, builtAt, rows });

test('unfiltered support email matches both Command Center lenses at the close for both markets', () => {
  const rows = Array.from({ length: 950 }, (_, i) => row('S' + i, {
    px: 77 + i % 31, sma50: 98 + i % 7, sma200: 80 + i % 22,
    stage: i % 5, twSt: i % 4, distWarn: i % 19 === 0 ? 1 : undefined,
    ema200: i % 2 ? 110 : 40, ema50: i % 3 ? 100 : 75,
  }));
  for (const market of ['IN', 'US'] as const) {
    const s = snapshot(rows, market);
    const ctx = { market, now: new Date(s.builtAt), sessionDone: 1, smallMid: false, liquidOnly: false };
    const digest = supportDigest(s, session, {smallMid:false, liquidOnly:false, above200:false, bothEMA:false, salesOnly:false});
    const scan = researchSnapshot(rows, market, s.builtAt);
    for (const [lens, list] of [['support:50', digest.fifty], ['support:200', digest.twoHundred]] as const) {
      const expected = runResearchLens(rows, lens, ctx, scan).filter(r => trendGate(r) !== 'stretched');
      assert.ok(expected.length > 10);
      assert.deepEqual(list.map(m => m.ticker), expected.map(r => r.t));
    }
  }
});

test('original single-pivot choice stays on 50DMA, and tests from 3% under through 5% over use the original SMA', () => {
  const data = supportDigest(snapshot([
    row('LOW', { px: 97 }), row('HIGH', { px: 105 }), row('BOTH', { sma200: 100 }),
    row('ABOVE', { px: 105.01 }), row('BELOW', { px: 96.99 }),
    row('LOST', { px: 96.99, sma50: 97, sma200: 100 }), row('NO200', { sma200: null }),
  ]), session);
  assert.deepEqual(data.fifty.map(m => [m.ticker, m.average, m.gapPct]), [['HIGH', 100, 5], ['LOW', 100, -3]]);
  assert.deepEqual(data.twoHundred.map(m => [m.ticker, m.price, m.gapPct]), [['BOTH', 101, 1]]);
});

test('stale prices, live quotes, conflicting vendors and unfinished bars stay out', () => {
  const prior = '2026-12-02';
  const excluded: Partial<ScreenRow>[] = [
    { scanAt: undefined }, { pxAt: prior }, { scanAt: prior, pxAt: session },
    { scanAt: '2026-12-04' }, { pxConflict: 1 }, { cc: {} }, { pxLive: 1 }, { px: NaN },
    { scan: { st: 'ready', v: 6, session: 'provisional' } },
    { scan: { st: 'ready', v: 6, asOf: prior } },
    { scanLive: { st: 'ready', v: 6, session: 'open', at: session, asOf: session, px: 101 } },
  ];
  const rows = [...excluded.map((r, i) => row('X' + i, r)), row('CURRENT', { pxAt: session })];
  const digest = supportDigest(snapshot(rows), session);
  assert.equal(digest.fresh, 1);
  assert.equal(digest.total, rows.length);
  assert.deepEqual(digest.fifty.map(m => m.ticker), ['CURRENT']);
});

test('the market calendar distinguishes post-close builds, UTC rollover and early holidays', () => {
  const after = (m: ScreenMarket, time: string, day = session) =>
    supportDigest(snapshot([row('A', { scanAt: day })], m, time), day).fresh;
  assert.equal(after('IN', '2026-12-03T09:59:00Z'), 0);
  assert.equal(after('IN', '2026-12-03T10:01:00Z'), 1);
  assert.equal(after('US', '2026-12-03T20:59:00Z'), 0);
  assert.equal(after('US', '2026-12-04T01:00:00Z'), 1);
  assert.equal(after('US', '2026-12-04T22:00:00Z'), 0);
  assert.equal(after('US', '2026-11-27T18:05:00Z', '2026-11-27'), 1);
  assert.equal(after('US', '2026-11-26T23:59:00Z', '2026-11-26'), 0);
  assert.equal(after('US', 'invalid'), 0);
});

test('same-day conflicts are withheld and repeated listings count once regardless of order', () => {
  const rows = [
    row(''), row(' a '), row('NSE:A'), row('A.NS', { scanAt: '2026-12-02' }),
    row('B'), row('B', { px: 80 }), row('C'), row('C', { twSt: 4 }),
  ];
  for (const list of [rows, [...rows].reverse()]) {
    const digest = supportDigest(snapshot(list), session);
    assert.equal(digest.total, 3);
    assert.equal(digest.fresh, 3);
    assert.deepEqual(digest.fifty.map(m => m.ticker), ['A']);
    assert.equal(digest.twoHundred.length, 0);
  }
});

test('support filters follow the saved layout, with strict EMA and sales checks', () => {
  const s = snapshot([
    row('SMALL', { mc: 550, ema200: 98, 'adv$': 5 }),
    row('LARGE', { mc: 65000 }), row('THIN', { 'adv$': 1 }),
    row('NOEMA', {ema200:null}), row('BELOW50',{ema50:101}), row('SLOW',{revQYoY:20}),
  ]);
  const names=(options = {})=>supportDigest(s,session,options).fifty.map(x=>x.ticker);
  assert.deepEqual(names(),['SMALL']);
  assert.deepEqual(names({smallMid:false}),['SMALL','LARGE']);
  assert.deepEqual(names({liquidOnly:false}),['SMALL','THIN']);
  assert.deepEqual(names({salesOnly:false}),['SMALL','SLOW']);
  assert.deepEqual(names({bothEMA:false}),['SMALL','BELOW50']);
  const layout=cleanLayout({support:{bothEMA:false,above200:false,salesOnly:true}});
  assert.deepEqual(names(layout.support),['SMALL','NOEMA','BELOW50']);
  assert.deepEqual(cleanLayout(JSON.parse(JSON.stringify(layout))).support,layout.support);
});
test('rejected names use the right market and journal overrides legacy review status',()=>{
  const rows=[row('A'),row('B'),row('C')];
  const options={reviews:{'IN:B':{rejected:true},'IN:C':{rejected:true}},decisions:{
    A:{market:'IN',symbol:'A',date:session,reason:'private',status:'REJECTED'},
    B:{market:'IN',symbol:'B',date:session,reason:'private',status:'WATCH'},
    'US:C':{market:'US',symbol:'C',date:session,reason:'private',status:'REJECTED'},
  }} as const;
  const india=supportDigest(snapshot(rows),session,options);
  assert.deepEqual(india.fifty.map(x=>x.ticker),['B']);
  assert.doesNotMatch(JSON.stringify(india),/private/);
  assert.deepEqual(supportDigest(snapshot(rows,'US'),session,options).fifty.map(x=>x.ticker),['A','B']);
});
test('200DMA includes qualifying 50DMA names and reports its own gaps',()=>{
  const d=supportDigest(snapshot([row('ANURAS',{px:1306.20,sma50:1291.18,sma200:1267.25,ema50:1290,ema200:1253.20}),
    row('PNBHOUSING',{px:1113.70,sma50:1121.94,sma200:1063.74,ema50:1095,ema200:1072.90})]),session);
  assert.equal(d.unique,2);assert.equal(d.fifty.length,2);assert.equal(d.twoHundred.length,2);
  assert.deepEqual(d.twoHundred.map(r=>r.average),[1267.25,1063.74]);
  assert.deepEqual(d.fifty.map(r=>r.average),[1291.18,1121.94]);
});
