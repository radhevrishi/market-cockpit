import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionPulse } from '../screener/decision-pulse';
import type { ScreenRow } from '../screener/types';
const now = new Date('2026-06-15T23:00Z'),
  session = '2026-06-15';
const row = (t: string, patch: Record<string, unknown> = {}) =>
  ({
    t,
    px: 999,
    scanPx: 90,
    ema200: 100,
    sec: 'Manufacturing',
    scan: { st: 'ready', asOf: session, session: 'completed' },
    ipoCross: { session, state: 'checked' },
    ...patch,
  }) as ScreenRow;
test('breadth uses the session close and excludes stale, duplicate, unavailable and conflicting observations', () => {
  const rows = [
    row('A'),
    row('B', { scanPx: 101 }),
    row('C', { scanPx: 100 }),
    row('B'),
    row('D', { ema200: null }),
    row('E', { pxConflict: true }),
    row('F', { scan: { st: 'ready', asOf: '2026-06-12' } }),
    row('G', { scan: { st: 'ready', asOf: session, session: 'provisional' } }),
  ];
  const p = decisionPulse(rows, 'US', null, now);
  assert.deepEqual([p.total, p.observed, p.above, p.checked, p.active, p.leading], [7, 3, 1, 6, 0, null]);
});
test('sector ranks require ten observations and IPO reclaims do not require EMA', () => {
  const hit = {
    previous: '2026-06-12',
    day: session,
    previousClose: 90,
    previousVwap: 95,
    close: 102,
    vwap: 98,
    lastClose: 102,
    lastVwap: 98,
    anchor: '2025-03-05',
    source: 'Yahoo daily',
    crossings: 1,
  };
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => row('A' + i, { scanPx: i < 6 ? 102 : 90 })),
    row('B', { sec: 'Small', scanPx: 105 }),
    row('IPO', { ema200: null, ipoCross: { state: 'checked', session, hit } }),
  ];
  const p = decisionPulse(rows, 'US', null, now);
  assert.deepEqual(p.leading, { name: 'Manufacturing', observed: 10, above: 6 });
  assert.equal(p.latest?.ticker, 'IPO');
  assert.deepEqual(p.sessionReclaims.map(h => h.t), ['IPO']);
  assert.equal(p.active, 1);
  assert.equal(decisionPulse(rows, 'US', null, new Date('2026-06-16T22:00Z')).observed, 0);
});
test('India uses the Command Center sector classification when raw sector is empty',()=>{
  const rows=Array.from({length:10},(_,i)=>row('Stock'+i,{sec:null,tvSec:'Finance',scanPx:i<7?101:99}));
  assert.deepEqual(decisionPulse(rows,'IN',null,now).leading,{name:'Finance',observed:10,above:7});
});

test('Home includes KARAMTARA on the actual NSE reclaim day without a stage or 200 EMA, then only in the 30 day screen', () => {
  const hit = {day:'2027-01-01',vwap:369.481571080639,close:385.9,anchor:'2026-09-17',source:'Yahoo daily + NSE',
    lastVwap:369.481571080639,previous:'2026-12-31',crossings:1,lastClose:385.9,previousVwap:369.44310867767314,previousClose:351.15};
  const ipo = row('KARAMTARA',{ema200:null,twSt:null,ipoCross:{state:'checked',session:hit.day,hit}});
  const after = new Date('2027-01-01T13:00:00Z');
  const p = decisionPulse([ipo,ipo], 'IN', null, after);
  assert.equal(p.observed,0);
  assert.equal(p.active,1);
  assert.deepEqual(p.sessionReclaims.map(h => [h.t,h.close,h.vwap,h.previousClose,h.pct.toFixed(2)]),
    [['KARAMTARA',385.9,hit.vwap,351.15,'4.44']]);
  assert.equal(decisionPulse([ipo],'IN',null,new Date('2027-01-01T07:00Z')).sessionReclaims.length,0);
  assert.equal(decisionPulse([{...ipo,pxConflict:1}],'IN',null,after).sessionReclaims.length,0);
  const next = new Date('2027-01-04T13:00Z');
  const later = decisionPulse([row('KARAMTARA',{ipoCross:{state:'checked',session:'2027-01-04',hit}})],'IN',null,next);
  assert.equal(later.active,1);
  assert.equal(later.sessionReclaims.length,0);
  assert.equal(decisionPulse([ipo],'IN',null,next).sessionReclaims.length,0);
});
