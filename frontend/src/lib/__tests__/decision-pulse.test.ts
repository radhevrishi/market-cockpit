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
  assert.equal(p.active, 1);
  assert.equal(decisionPulse(rows, 'US', null, new Date('2026-06-16T22:00Z')).observed, 0);
});
test('India uses the Command Center sector classification when raw sector is empty',()=>{
  const rows=Array.from({length:10},(_,i)=>row('Stock'+i,{sec:null,tvSec:'Finance',scanPx:i<7?101:99}));
  assert.deepEqual(decisionPulse(rows,'IN',null,now).leading,{name:'Finance',observed:10,above:7});
});
