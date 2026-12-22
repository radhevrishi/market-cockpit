// zzz1414 — entry status, grade record after costs, pledged promoter shares.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryStatus, readyStage2 } from '../entry-status';
import { trackRecord, TR_RULES } from '../eo-track-record';
import { trackRows, boardTrackOf } from '../transformational/track';
import { parsePledge, rawFromHtml, inFiguresFromRaw } from '../screener/in-assemble';
import { compileQuery } from '../screener/screenerin-query';
import { withDebtEquity } from '../use-debt-equity';

const up = { px: 100, ema21: 98, sma50: 93, sma200: 80, atrP: 3, twSt: 2 };
test('entry status: the five states', () => {
  assert.equal(entryStatus(up).state, 'ENTRY');
  assert.equal(entryStatus({ ...up, ema21: 90, sma50: 85 }).state, 'EXTENDED');
  assert.equal(entryStatus({ ...up, twSt: 4 }).state, 'NO');
  assert.equal(entryStatus({ ...up, twSt: 3 }).state, 'NO');
  assert.equal(entryStatus({ ...up, sma200: 120 }).state, 'NO');
  assert.equal(entryStatus({ ...up, px: 91, ema21: 98, sma50: 96 }).state, 'BETWEEN');
  assert.equal(entryStatus(null).state, 'UNKNOWN');
  assert.equal(entryStatus({ px: 100 }).state, 'UNKNOWN');
});
test('the Earnings button: only confirmed weekly Stage 2 that is not extended; unknown never passes', () => {
  assert.equal(readyStage2(entryStatus(up)), true);
  assert.equal(readyStage2(entryStatus({ ...up, twSt: 1 })), false);
  assert.equal(readyStage2(entryStatus({ ...up, twSt: null })), false);
  assert.equal(readyStage2(entryStatus({ ...up, ema21: 90, sma50: 85 })), false);
  assert.equal(readyStage2(entryStatus(null)), false);
  for (const k of ['ema21', 'sma50', 'sma200', 'twSt'] as const) assert.equal(readyStage2(entryStatus({ ...up, stage: 2, [k]: null })), false, k);
  assert.equal(readyStage2(null), false);
});
test('the grade record takes the trading cost off the holding periods, not off the first-day reaction', () => {
  const sessions = Array.from({ length: 30 }, (_, i) => ({ d: `2026-10-${String(i + 1).padStart(2, '0')}`, r: { NIFTYBEES: 1, HDFCSML250: 1, AAA: 1 } as Record<string, number> }));
  const s = trackRecord([{ t: 'AAA', tier: 'STRONG', fd: '2026-10-01', mc: 800, q: 'Q2 FY27' }], sessions);
  assert.equal(s.byTier.STRONG[20].medEx, -TR_RULES.IN.cost);
  assert.equal(s.byTier.STRONG.react.medEx, 0);
  assert.equal(s.costPct, 0.4);
  const first = [{ market: 'US', ticker: 'AAA', sessionDate: '2026-11-01', signals: [], mb: { score: 50 } }] as any;
  const mv = { pct: 5, sessions: 20 } as any;
  const rows = trackRows(first, { 'US:AAA:2026-11-01': mv, 'US:IWM:2026-11-01': { ...mv, pct: 1 } });
  assert.equal(rows[0].pct, 4.8);
  assert.equal(boardTrackOf(rows, 'x').markets[1].costPct, 0.2);
});
test('pledged shares: read from the page remark, unknown stays unknown', () => {
  const html = '<h1>Test Ltd</h1><div class="cons"><ul><li>Promoters have pledged 30.0% of their holding.</li></ul></div>';
  assert.equal(parsePledge(html), 30);
  assert.equal(parsePledge('<li>Promoter holding is low: 30.0%</li>'), null);
  assert.equal(inFiguresFromRaw(rawFromHtml(html)).plg, 30);
  assert.equal(inFiguresFromRaw(rawFromHtml('<h1>Clean Ltd</h1>')).plg, undefined);
  const q = compileQuery('Pledged percentage < 0.5% AND OPM > 10');
  assert.equal(q.test({ OPM: 12, 'Pledged percentage': 30 }), false);
  assert.equal(q.test({ OPM: 12, 'Pledged percentage': null }), true);
  const [a, b] = withDebtEquity([{ ticker: 'AAA' }, { ticker: 'BBB' }] as any[], {}, {}, {}, { AAA: 30 });
  assert.equal(a.pledged_pct, 30); assert.equal('pledged_pct' in b, false);
});

import { overlayNse } from '../screener/tech';
test('a session Yahoo skips is filled from the NSE file, also when today is already in the list', () => {
  const b = { d: ['2026-12-17', '2026-12-18', '2026-12-22'], o: [100, 101, 104], h: [102, 103, 106], l: [99, 100, 103], c: [101, 102, 105], v: [5, 6, 1] };
  const day = (c: number) => [c, 102, 900, c - 1, c + 2, c - 2] as any;
  const r = overlayNse(b, [{ date: '2026-12-21', day: day(104) }]);
  assert.deepEqual(r.d, ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22']);
  assert.deepEqual([r.o[2], r.h[2], r.l[2], r.c[2], r.v[2]], [103, 106, 102, 104, 900]);
  assert.equal(overlayNse(b, [{ date: '2026-12-21', day: day(210) }]).d.length, 3, 'another price basis (split) is not mixed in');
  assert.equal(overlayNse(b, [{ date: '2026-11-02', day: day(100) }]).d.length, 3, 'old days are left alone');
});
