import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isTradingDay, lastCompletedSession } from '../exchange-calendar';
import { J_CURVE_ID, jCurvePrices, jCurveQuarter, jCurveSnapshotFields, linkIndiaQuarter, weeklyVolatilityStop } from '../screener/j-curve';
import { ATH_ID, coversListing, earlyEmaFields, EARLY_EMA_ID, latestRecord, recordFields, recordIsFresh, trendScreenId, trendSnapshotFields, weeksSinceCross } from '../screener/fresh-trends';
import { BUILT_IN_SCREENS, runScreen } from '../screener/filters';
import { inFiguresFromRaw, type InRaw } from '../screener/in-assemble';
import { buildLatestResultIndex } from '../screener/latest-result';
import { slimDay } from '../screener/latest-result-server';
import type { DailyBars } from '../screener/tech';
import type { ScreenMarket, ScreenRow } from '../screener/types';

const now = new Date('2026-12-18T22:00:00Z');
const filings = { ticker: 'A', tier: 'STRONG', filing_date: '2026-12-01', period_end: '2026-09-30',
  revenue_curr_musd: 120, revenue_prev_musd: 100, net_income_curr_musd: 26, net_income_prev_musd: 20,
  opm_pct: -9, opm_prev_pct: -10, opm_basis: 'reported' };
const quarter = jCurveQuarter(filings, '2026-12-18')!;
function history(market: ScreenMarket): DailyBars {
  const d: string[] = [];
  for (let date = '2025-01-02'; date <= '2026-12-24'; date = addDays(date, 1)) if (isTradingDay(market, date)) d.push(date);
  const c = d.map((_, i) => 100 + i * .1);
  return { d, c, o: [...c], h: c.map(p => p + .5), l: c.map(p => p - .5), v: d.map(() => 1000) };
}
const preset = (id: Parameters<typeof trendScreenId>[0], market: ScreenMarket) => BUILT_IN_SCREENS.find(p => p.id === trendScreenId(id, market))!;
function expectFilters(id: Parameters<typeof trendScreenId>[0], market: ScreenMarket, passing: Partial<ScreenRow>, rejected: Array<Partial<ScreenRow>>) {
  const rows = [passing, ...rejected.map(patch => ({ ...passing, ...patch }))].map((r, i) => ({ t: String(i), ...r } as ScreenRow));
  assert.deepEqual(runScreen(rows, preset(id, market).filters, now).map(r => r.t), ['0']);
}

test('US J-Curve uses a single dated report and keeps improving negative operating margins', () => {
  assert.deepEqual([quarter.jcRevenue, quarter.jcIncome, quarter.jcMargin, quarter.jcMarginGrowth], [20, 30, -9, 10]);
  assert.equal(jCurveQuarter({ ...filings, opm_pct: -11 }, '2026-12-18')?.jcMarginGrowth, -10);
  assert.equal(jCurveQuarter({ ...filings, opm_prev_pct: 0 }, '2026-12-18')?.jcMarginGrowth, undefined);
  assert.equal(jCurveQuarter({ ...filings, opm_basis: 'pretax' }, '2026-12-18')?.jcMarginGrowth, undefined);
  assert.equal(quarter.jcMarginPp, 1);
  // zzz1403 — a year-ago loss turned into a profit is the classic J-curve: growth vs the size of the loss, flagged jcTurn
  const turn = jCurveQuarter({ ...filings, net_income_prev_musd: -20 }, '2026-12-18');
  assert.equal(turn?.jcTurn, 1);
  assert.equal(turn?.jcIncome, 230);
  assert.equal(jCurveQuarter({ ...filings, net_income_prev_musd: -20, net_income_curr_musd: -5 }, '2026-12-18'), undefined);
  assert.equal(jCurveQuarter({ ...filings, net_income_prev_musd: 0 }, '2026-12-18'), undefined);
  assert.equal(jCurveQuarter({ ...filings, opm_prev_pct: 0 }, '2026-12-18')?.jcMarginPp, -9);
  assert.equal(jCurveQuarter({ ...filings, filing_date: '2026-12-19' }, '2026-12-18'), undefined);
  const payload = (r: unknown) => slimDay({ by_tier: { STRONG: [r] } }, true);
  const idx = buildLatestResultIndex({ today: '2026-12-18', days: [{ date: '2026-12-01', payload: payload(filings) }] }).index;
  assert.deepEqual(idx.A.j, quarter);
  const fresh = buildLatestResultIndex({ today: '2026-12-18', days: [{ date: '2026-12-01', payload: payload(filings) },
    { date: '2026-12-17', payload: payload({ ticker: 'A', tier: 'STRONG', filing_date: '2026-12-17' }) }] }).index;
  assert.equal(fresh.A.j, undefined);
});

test('India reads same-quarter sales, PAT and OPM and requires a filing tied to that quarter', () => {
  const raw = { T: { q: { headers: ['Sep 2025', 'Sep 2026'], rows: {
    Sales: [100, 120], 'Net Profit': [20, 26], 'Operating Profit': [10, 13.2],
  } }, a: null, bs: null, cf: null, r: null }, ann: [], cash: {}, cogsQ: {}, cogsA: {} } as unknown as InRaw;
  const result = inFiguresFromRaw(raw).trendQuarter;
  assert.ok(result);
  assert.deepEqual([result.jcRevenue, result.jcIncome], [20, 30]);
  assert.equal(result.jcMarginGrowth, 10);
  assert.equal(linkIndiaQuarter(result, '2026-12-01', '2026-06-30', '2026-12-18')?.jcFiling, undefined);
  assert.equal(linkIndiaQuarter(result, '2026-12-01', '2026-09-30', '2026-12-18')?.jcFiling, quarter.jcFiling);
  const date = '2026-11-13';
  const compact = slimDay({ by_tier: { STRONG: [{ ticker: 'NIDHGRN', tier: 'STRONG', filing_date: date,
    grade_input: { latest_quarter_end_iso: '2026-09-30', financials_source: 'exchange filing' } }] } });
  const filed = buildLatestResultIndex({ today: '2026-12-18', days: [{ date, payload: compact }] }).index.NIDHGRN;
  assert.equal(filed.periodEnd, '2026-09-30');
  assert.equal(linkIndiaQuarter(result, filed.d, filed.periodEnd, '2026-12-18')?.jcFiling, Date.parse(date) / 86_400_000);
  // zzz1403 — not graded on Earnings Opportunities: the screener.in page's results date, only just after the quarter end
  assert.equal(linkIndiaQuarter(result, null, undefined, '2026-12-18', '2026-11-10')?.jcFiling, Date.parse('2026-11-10') / 86_400_000);
  assert.equal(linkIndiaQuarter(result, null, undefined, '2026-12-18', '2026-09-30')?.jcFiling, undefined);
  assert.equal(linkIndiaQuarter(result, null, undefined, '2026-12-18', '2026-12-20')?.jcFiling, undefined);
  assert.equal(linkIndiaQuarter(result, null, undefined, '2027-03-30', '2026-12-20')?.jcFiling, undefined);
  assert.equal(linkIndiaQuarter(result, '2026-12-01', '2026-09-30', '2026-12-18', '2026-11-10')?.jcFiling, quarter.jcFiling);
});

test('earnings return uses known completed closes and a holiday-aware confirmed weekly stop', () => {
  for (const market of ['US', 'IN'] as const) {
    const bars = history(market);
    const i = bars.d.indexOf('2026-12-18');
    const k = bars.d.indexOf(filings.filing_date);
    const p = jCurvePrices(bars, filings.filing_date, now, market);
    assert.ok(p);
    assert.ok(Math.abs(p.reaction - 100 * (bars.c[i] - bars.c[k]) / bars.c[k]) < 1e-10);
    assert.ok(p.close > p.stop);
    assert.equal(jCurvePrices(bars, '2026-12-18', now, market), null);
    const monday = new Date('2026-12-21T18:00:00Z');
    assert.equal(weeklyVolatilityStop(bars, monday, market), p.stop);
    assert.deepEqual(jCurveSnapshotFields(quarter, { ...p, filing: '2026-12-02' }, p.session, market), quarter);
    for (const series of Object.values(bars)) series.splice(i, 1);
    assert.equal(weeklyVolatilityStop(bars, now, market), null);
  }
  const short = history('US');
  const before = new Date('2026-12-24T17:59:00Z');
  const after = new Date('2026-12-24T18:00:00Z');
  assert.equal(lastCompletedSession('US', after), '2026-12-24');
  assert.notEqual(weeklyVolatilityStop(short, before), weeklyVolatilityStop(short, after));
});

test('ATH uses the first day of a record and excludes cut histories', () => {
  const bars = history('US');
  const i = bars.d.indexOf('2026-12-18');
  bars.h[i - 1] = 160;
  bars.h[i] = 160;
  bars.h[i + 1] = 300;
  bars.c[i] = 152;
  const high = latestRecord(bars, '2026-12-18');
  assert.equal(high?.date, '2026-12-17');
  assert.ok(recordIsFresh(high));
  assert.equal(recordFields(high).athGap, 5);
  assert.equal(coversListing(bars, Date.parse(bars.d[0]) / 1000), true);
  assert.equal(coversListing(bars, Date.parse('1999-01-01') / 1000), false);
  assert.equal(recordIsFresh({ ...high!, date: '2026-11-17' }), false);
  assert.equal(trendSnapshotFields({ ath: high! }, '2026-12-24', 'US').athDate, undefined);
});

test('Early Stage 2 uses completed 30W/40W EMAs and exact same-week benchmark closes', () => {
  for (const market of ['US', 'IN'] as const) {
    const bars = history(market);
    const benchmark = new Map(bars.d.map((d, i) => [d, bars.c[i]]));
    const r = earlyEmaFields(bars, benchmark, market, now);
    assert.equal(r.etRs26, 0);
    assert.ok(r.etEma30! > r.etEma40!);
    assert.ok(r.etGap! > 0 && r.etGap! < 5);
    assert.equal(r.etCross, undefined);   // above since the first comparable week: an old uptrend, never "early"
    benchmark.delete('2026-12-18');
    assert.equal(earlyEmaFields(bars, benchmark, market, now).etRs26, undefined);
    const shorter = Object.fromEntries(Object.entries(bars).map(([k, v]) => [k, v.slice(-12)])) as unknown as DailyBars;
    assert.deepEqual(earlyEmaFields(shorter, benchmark, market, now), {});
  }
});

test('every threshold is inclusive and independently gates results across both markets', () => {
  for (const market of ['US', 'IN'] as const) {
    const cap = market === 'US' ? 110 : 1000;
    expectFilters(J_CURVE_ID, market, { mc: cap, ...quarter, jcClose: 100, jcStop: 100, jcReaction: 5, perf1Y: 199.99 },
      [{ mc: cap - .01 }, { jcRevenue: 19.99 }, { jcIncome: 29.99 }, { jcMarginPp: .99 }, { jcMarginPp: undefined }, { jcReaction: 4.99 },
        { jcStop: 100.01 }, { jcStop: undefined }, { perf1Y: 200 }, { perf1Y: undefined }]);
    expectFilters(ATH_ID, market, { mc: cap, athDays: 30, athGap: 5 },
      [{ mc: cap - .01 }, { athDays: 31 }, { athGap: 5.01 }, { athDays: undefined }]);
    const early = { mc: cap / 2, jcRevenue: 15, jcIncome: 20, roceFY: 12, etDebtEquity: 1.2, etGap: 5, etEma30: 100, etEma40: 100, etRs26: 0, etCross: 26 };
    expectFilters(EARLY_EMA_ID, market, early, [{ mc: cap / 2 - .01 }, { jcRevenue: 14.99 }, { jcIncome: 19.99 }, { roceFY: 11.99 },
      { etDebtEquity: 1.21 }, { etDebtEquity: undefined }, { etGap: -.01 }, { etGap: 5.01 }, { etEma40: 100.01 }, { etRs26: -.01 }, { etRs26: undefined },
      { etCross: 27 }, { etCross: undefined }]);
    assert.equal(runScreen([{ ...early, etGap: 0 } as ScreenRow], preset(EARLY_EMA_ID, market).filters, now).length, 1);
  }
});

test('weeksSinceCross counts weeks since the 30-week EMA last crossed above the 40-week EMA', () => {
  const down = Array.from({ length: 80 }, (_, i) => 200 - i);
  const up = Array.from({ length: 40 }, (_, i) => 121 + i * 3);
  const series = [...down, ...up];
  const age = weeksSinceCross(series, 30, 40);
  assert.ok(age !== null && age >= 0 && age < 40);
  // the cross week is where the fast EMA first sits at or above the slow one
  assert.equal(weeksSinceCross(series.slice(0, series.length - age!), 30, 40), 0);
  assert.equal(weeksSinceCross(down, 30, 40), null);
  assert.equal(weeksSinceCross(Array.from({ length: 80 }, (_, i) => 100 + i), 30, 40), null);
  assert.equal(weeksSinceCross(series.slice(0, 30), 30, 40), null);
});
