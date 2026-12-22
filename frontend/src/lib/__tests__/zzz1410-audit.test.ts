import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardTrackOf, type TrackRow } from '../transformational/track';
import { staleApproval } from '../transformational/core';
import { blockbusterGate } from '../us-earnings-core';

test('zzz1410 track record: excess over the index by band, and the plain verdict', () => {
  const rows: TrackRow[] = [];
  for (let i = 0; i < 20; i++) rows.push({ market: 'IN', score: 70, pct: -8, index: 2, sessions: 30 }, { market: 'IN', score: 30, pct: 1, index: 2, sessions: 30 });
  const t = boardTrackOf(rows, 'x').markets[0];
  assert.equal(t.n, 40); assert.equal(t.excess, -5.5); assert.equal(t.beat, 0);
  assert.equal(t.bands[0].excess, -10); assert.match(t.verdict, /lagged the index/); assert.match(t.verdict, /WORSE/);
  assert.match(boardTrackOf(rows, 'x').markets[1].verdict, /Too few/);
});

test('zzz1410 an approval dated long before the session is old news', () => {
  assert.equal(staleApproval('Approved by the U.S. Food and Drug Administration on Sep. 20, 2024, MIPLYFFA (arimoclomol) increased', '2026-11-04'), '2024-09-20');
  assert.equal(staleApproval('FDA approved DRUGX on October 28, 2026', '2026-11-04'), null);
  assert.equal(staleApproval('Received USFDA approval for Metformin', '2026-11-04'), null);
});

test('zzz1410 unconfirmed free cash flow is not called weak cash', () => {
  const base: any = { salesY: 366, opm: 82.9, opmPrev: 44.9, epsPrev: 4.6, niP: 5e9, niC: 47e9, revC: 64e9, cashKnown: true, cfoToNi: 1.02, isFinancial: false, confirmations: ['a', 'b'] };
  assert.ok(blockbusterGate({ ...base, fcf: null }).misses.includes('free cash flow not confirmed yet'));
  assert.ok(blockbusterGate({ ...base, fcf: -1 }).misses.includes('cash does not fully back the profit'));
});

import { trackRecord as eoTrack, firstPerQuarter } from '../eo-track-record';
import { dayRatiosOf } from '../screener/in-build';
test('earnings track record: a result filed long before the first price file is never measured from a later day', () => {
  const ses = Array.from({ length: 8 }, (_, i) => ({ d: `2026-12-${String(8 + i).padStart(2, '0')}`, r: { AAA: 1.01, NIFTYBEES: 1, HDFCSML250: 1.005 } }));
  const ev = (fd: string, mc: number) => ({ t: 'AAA', tier: 'STRONG' as const, fd, mc, q: 'Q2 FY27' });
  const old = eoTrack([ev('2026-10-20', 900)], ses);
  assert.equal(old.priced, 0); assert.equal(old.beforeData, 1);
  const small = eoTrack([ev('2026-12-07', 900)], ses).byTier.STRONG[5].avgEx!, large = eoTrack([ev('2026-12-07', 90_000)], ses).byTier.STRONG[5].avgEx!;
  assert.equal(large, 4.7);   // zzz1414: after the 0.4% trading cost (5.1 before)
  assert.ok(small < large);   // small caps against the small-cap index
  assert.deepEqual(firstPerQuarter([ev('2026-12-07', 1), ev('2026-11-02', 1)]).map((e) => e.fd), ['2026-11-02']);
  assert.deepEqual(dayRatiosOf({ AAA: [110, 100, 5] as any, BAD: [0, 10, 1] as any }), { AAA: 1.1 });
});

import { ratiosFromBars, TR_RULES } from '../eo-track-record';
import { pendingDayIsOld, settledPendingWhy, pendingReasonWord } from '../eo-pending-reason';
test('US track record uses its own indices and limits; an old pending day is not "retrying"', () => {
  const day = (n: number) => Date.UTC(2026, 10, n) ;
  const bars = [2, 3, 4, 5, 6, 9, 10].map((n, i) => ({ t: day(n), c: 100 * 1.02 ** i }));
  const r = ratiosFromBars(bars, '2026-11-03');
  assert.equal(r.length, 6); assert.equal(r[0][0], '2026-11-03');
  const ses = r.map(([d, x]) => ({ d, r: { AAA: x, IWM: 1.01, SPY: 1 } }));
  const ev = { t: 'AAA', tier: 'STRONG' as const, fd: '2026-11-02', mc: 500, q: 'Q3' };
  const small = eoTrack([ev], ses, TR_RULES.US).byTier.STRONG.react.avgEx, big = eoTrack([{ ...ev, mc: 20_000 }], ses, TR_RULES.US).byTier.STRONG.react.avgEx;
  assert.equal(small, 1); assert.equal(big, 2);
  const now = Date.parse('2026-12-22T00:00:00Z');
  assert.equal(pendingDayIsOld('2026-12-01', now), true); assert.equal(pendingDayIsOld('2026-12-21', now), false);
  assert.equal(settledPendingWhy(pendingReasonWord('', true)).word, 'no figures found');
  assert.match(settledPendingWhy(pendingReasonWord('late filing of Q1')).word, /old quarter/);
});
