// zzz1500 — NSE repeats the day before under a closed day's address: no reader may take it for a session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isFileOf, isNseSession, nseFileDate } from '../nse-day-file';
import { completeStockWeeks, jCurvePrices } from '../screener/j-curve';
import { earlyEmaFields, emptyTrendText, trendInputs } from '../screener/fresh-trends';
import { buildSecurityLookups, resolveSpecSitIssuer } from '../special-sit-final';
import { addDays, isTradingDay } from '../exchange-calendar';
import type { DailyBars } from '../screener/tech';

const csv = 'SYMBOL, SERIES, DATE1, PREV_CLOSE\n20MICRONS, EQ, 24-Dec-2026, 169.98\n';
test('the file of 24 December is not the file of 25 December', () => {
  assert.equal(nseFileDate(csv), '2026-12-24');
  assert.equal(isFileOf(csv, '2026-12-24'), true);
  assert.equal(isFileOf(csv, '2026-12-25'), false);
  assert.equal(isFileOf('SYMBOL,SERIES\nA,EQ', '2026-12-25'), true);
  assert.equal(isNseSession('2026-12-25'), false);
  assert.equal(isNseSession('2026-12-24'), true);
});

const now = new Date('2026-12-29T17:00:00Z');
function series(closed: string[]): DailyBars {
  const b: DailyBars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  for (let d = '2025-12-01', i = 0; d <= '2026-12-29'; d = addDays(d, 1)) {
    if (!isTradingDay('IN', d) && !closed.includes(d)) continue;
    const c = 100 + i++ * 0.2;
    b.d.push(d); b.o.push(c); b.h.push(c + 1); b.l.push(c - 1); b.c.push(c); b.v.push(1000);
  }
  return b;
}
test('a bar on the Christmas holiday or a Sunday Muhurat hour does not break the completed weeks', () => {
  const bench = new Map(series([]).d.map((d, i) => [d, 1000 + i]));
  const clean = completeStockWeeks(series([]), 'IN', now)!;
  for (const closed of [['2026-12-25'], ['2026-11-08'], ['2026-12-25', '2026-11-24']]) {
    const bars = series(closed);
    assert.equal(completeStockWeeks(bars, 'IN', now)?.length, clean.length);
    assert.equal(completeStockWeeks(bars, 'IN', now)?.at(-1)?.last, '2026-12-24');
    assert.ok(earlyEmaFields(bars, bench, 'IN', now).etRs26 != null);
    assert.ok(jCurvePrices(bars, '2026-11-12', now, 'IN')?.stop);
  }
});
test('a real missing last session still ends the weeks', () => {
  const b = series([]), i = b.d.indexOf('2026-12-24');
  for (const k of ['d', 'o', 'h', 'l', 'c', 'v'] as const) (b[k] as unknown[]).splice(i, 1);
  assert.equal(completeStockWeeks(b, 'IN', now), null);
});

test('an empty list says whether the data or the rules are the reason', () => {
  const rows = (n: number) => Array.from({ length: 100 }, (_, i) => ({ t: 'A' + i, sma200: 1, ...(i < n ? { etSession: 1 } : {}) })) as any[];
  assert.equal(trendInputs(rows(3), 'early-stage2-ema')?.ok, false);
  assert.match(emptyTrendText(rows(3), 'early-stage2-ema')!, /missing \(3 of 100/);
  assert.match(emptyTrendText(rows(97), 'early-stage2-ema')!, /No company passes every rule/);
  assert.equal(trendInputs(rows(3), 'all-time-high'), null);
});

test('a listed company named in a headline is found in our own company list', () => {
  const lk = buildSecurityLookups({ nseRows: [{ symbol: 'SENCO', name: 'Senco Gold Limited' }], usRows: [{ ticker: 'COF', name: 'Capital One Financial Corporation' }] });
  const r = resolveSpecSitIssuer({ name: 'Senco Gold', title: 'Senco Gold to acquire 68 per cent stake in August Jewellery for Rs 68 crore', region: 'IN' }, lk);
  assert.deepEqual([r.state, r.ticker, r.market], ['RESOLVED', 'SENCO', 'IN']);
});

test('every reader of the daily price file checks its date', () => {
  for (const f of ['screener/in-build.ts', 'nse-bhavcopy.ts']) assert.match(fs.readFileSync(`src/lib/${f}`, 'utf8'), /isFileOf\(/);
  for (const f of ['india-bhav-fill.ts', 'india-coverage-server.ts', 'nse-bhavcopy.ts', 'screener/in-build.ts']) assert.match(fs.readFileSync(`src/lib/${f}`, 'utf8'), /isNseSession\(/);
});
