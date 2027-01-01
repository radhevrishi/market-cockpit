import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observeSetups, setupsInWindow, type SetupSource } from '../command-center/new-setups';
import { reviewMatches } from '../command-center/review';
import { ccDatedSignals } from '../command-center/dated-setups';
import { datedShortlistEntries, evidenceDate, rankRadarShortlist, rankTechnicalShortlist } from '../command-center/research-shortlists';
import { chartFundamentals, dayChangeStat } from '../command-center/chart-fundamentals';
import type { LabCard } from '../company-lab/server';
import type { ScreenRow } from '../screener/types';

const source = (id: string, ...tickers: string[]): SetupSource => ({ id, name: id, tickers });
test('New Stocks distinguishes a baseline, a new screen entry and an unchanged membership', () => {
  const baseline = observeSetups(null, [source('ipo', 'A'), source('prime', 'B')], '2026-12-14', '2026-12-14T20:00:00Z', 'a');
  assert.deepEqual(baseline.entries, []);
  const next = observeSetups(baseline, [source('ipo', 'A', 'B'), source('prime', 'B')], '2026-12-15', '2026-12-15T20:00:00Z', 'b');
  assert.deepEqual(next.entries, [{ ticker: 'B', source: 'ipo', date: '2026-12-15' }]);
  assert.equal(observeSetups(next, [], '2026-12-14', '2026-12-14T22:00:00Z', 'c'), next);
  assert.deepEqual(setupsInWindow(next.entries, '2026-12-21'), next.entries);
  assert.deepEqual(setupsInWindow(next.entries, '2026-12-22'), []);
});

test('same-day events are unique by ticker and source; reentries restart the window', () => {
  let records = observeSetups(null, [source('breakout')], '2026-12-16', '1', 'a');
  records = observeSetups(records, [source('breakout', 'A', 'A')], '2026-12-16', '2', 'b');
  records = observeSetups(records, [source('breakout')], '2026-12-16', '3', 'c');
  records = observeSetups(records, [source('breakout', 'A')], '2026-12-17', '4', 'b');
  assert.deepEqual(records.entries, [{ ticker: 'A', source: 'breakout', date: '2026-12-17' }]);
});

test('screen review filters distinguish colors and rejected names', () => {
  assert.equal(reviewMatches('active', 'REJECTED', 3), false);
  assert.equal(reviewMatches('3', 'REJECTED', 3), false);
  assert.equal(reviewMatches('rejected', 'REJECTED', 3), true);
  assert.equal(reviewMatches('all', 'REJECTED', 3), true);
  assert.equal(reviewMatches('4', 'WATCH', 4), true);
  assert.equal(reviewMatches('4', 'WATCH', 1), false);
  assert.equal(reviewMatches('unflagged', 'NEUTRAL'), true);
});

test('chart fundamentals label comparable periods, operating margin points and same-year cash conversion', () => {
  const row = { revQYoY: 23, epsQYoY: 15, gpQYoY: -9, pe: 21.22, ps: 3.42 } as ScreenRow;
  const lab = { rows: [{ end: '2026-03-31', label: 'Mar 2026', cfo: 200, netIncome: 100 }],
    quarter: { basis: 'quarterly', om: { now: 14.5, yearAgo: 16, label: 'Sep 2026' }, points: [] } } as unknown as LabCard;
  assert.deepEqual(chartFundamentals(row, lab).map(s => s.v), ['+23.0%', '+15.0%', '-9.0%', '2.00×', '—', '14.5% · ↓ 1.5 pp YoY', '21.2×', '3.4×']);
  assert.equal(chartFundamentals(null)[3].v, '—');
  assert.equal(chartFundamentals({ ...row, pe: -9 })[6].v, '—');
  assert.equal(chartFundamentals(row, { ...lab, rows: [{ ...lab.rows[0], netIncome: -10 }] })[3].v, 'n/m · loss Mar 2026');
});

test('zzz1417: daily change prefers the live quote and names its session', () => {
  const now = new Date('2026-12-22T07:00:00Z');   // India open, New York still before the open
  const row = { chg: 1.234 } as ScreenRow;
  const at = (iso: string, chgPct: number | null) => ({ chgPct, marketTime: Date.parse(iso) });
  const pick = (s: ReturnType<typeof dayChangeStat>) => [s.k, s.v, s.tone];
  assert.deepEqual(pick(dayChangeStat(row, at('2026-12-22T06:59:00Z', 4.567), 'IN', now)), ['Daily change · today', '+4.57%', 'good']);
  assert.deepEqual(pick(dayChangeStat(row, at('2026-12-21T21:00:00Z', -2), 'US', now)), ['Daily change · 21 Dec', '-2.00%', 'bad']);
  assert.deepEqual(pick(dayChangeStat(row, at('2026-12-22T06:59:00Z', null), 'IN', now)), ['Daily change', '+1.23%', 'good']);
  assert.deepEqual(pick(dayChangeStat(row, at('2026-12-22T06:59:00Z', -0.001), 'IN', now)), ['Daily change · today', '0.00%', undefined]);
  assert.equal(dayChangeStat(null, undefined, 'US', now).v, '—');
});

test('dated shortlist evidence is market-local and excludes stale and future events', () => {
  const market = 'IN';
  const date = evidenceDate(market, '2026-12-17T20:00:00Z');
  assert.equal(date, '2026-12-18');
  assert.equal(evidenceDate('US', '2026-12-17T20:00:00Z'), '2026-12-17');
  assert.equal(evidenceDate('US', '2026-12-17T00:05:00'), '2026-12-17');
  assert.equal(evidenceDate('IN', '2026-02-31'), null);
  const hits = [{ ticker: 'A', date: '2026-12-23' }, { ticker: 'A', date: '2026-12-14' }, { ticker: 'A', date }, { ticker: 'B', date: '2026-12-22' }, { ticker: 'C', date: '2026-12-15' }];
  assert.deepEqual(datedShortlistEntries('filings', hits, '2026-12-21'), [
    { source: 'filings', ticker: 'A', date: '2026-12-18', basis: 'evidence' },
    { source: 'filings', ticker: 'C', date: '2026-12-15', basis: 'evidence' },
  ]);
  assert.equal(datedShortlistEntries('filings', hits, '2026-12-22').some(s => s.ticker === 'C'), false);
});

test('completed scans recover dated price signals over weekends using trading-session ages', () => {
  const row = { t: 'A', px: 120, sma50: 110, sma200: 100, gcD: 1, ppD: 0, 'adv$': 10, chg: 6,
    scanAt: '2026-12-18', scan: { session: 'completed', asOf: '2026-12-18' } } as ScreenRow;
  const ctx = { market: 'IN' as const, now: new Date('2026-12-20T12:00Z'), sessionDone: 1, smallMid: false, liquidOnly: false };
  assert.deepEqual(ccDatedSignals([row, { ...row, t: 'LIVE', pxLive: 1 }], ctx, '2026-12-20').map(e => [e.source, e.ticker, e.date]), [
    ['daily-gainers', 'A', '2026-12-18'], ['pocket-pivot', 'A', '2026-12-18'], ['golden-cross', 'A', '2026-12-17'],
  ]);
  assert.deepEqual(ccDatedSignals([row], ctx, '2026-12-25'), []);
  assert.deepEqual(rankTechnicalShortlist([row], new Set(['OTHER']), ctx.now), []);
});

test('Radar keeps confirmed changes first and only surfaces watch names with attributable material evidence', () => {
  const transformation = { tier: 'WATCH', state: 'EMERGING', stateWord: 'Emerging', confidence: 'HIGH', materiality: { level: 'LARGE' } };
  const watch = { symbol: 'WATCH', company_name: 'Watch Ltd', filing_datetime: '2026-12-17', scored_from: 'PDF',
    caution_level: 0, quote_role: 'MANAGEMENT', evidence_record: { quote_quality: 'USABLE' }, insight: { transformation } };
  const confirmed = { ...watch, symbol: 'CONFIRMED', insight: { transformation: { ...transformation, tier: 'CONFIRMED', state: 'COMMERCIAL', stateWord: 'Commercial' } } };
  const facts = rankRadarShortlist([watch, { ...watch, symbol: 'ANALYST', quote_role: 'ANALYST' },
    { ...watch, symbol: 'CAUTION', caution_level: 2 }, confirmed]);
  assert.deepEqual(facts.map(row => [row.ticker, row.detail]), [['CONFIRMED', 'Confirmed · Commercial'], ['WATCH', 'Watch · Emerging']]);
});
