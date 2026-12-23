import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayFromBars, isSessionBefore, missingDays } from '../missing-day';
import { fillMissingSessions, type DailySeries } from '../chart-data';
import { barsFromYahoo, restoreQuoteBar } from '../screener/tech';

const days = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-23'];
test('zzz1457 a missing finished session is found, weekends and holidays are not', () => {
  assert.deepEqual(missingDays('US', days), ['2026-12-22']);
  assert.deepEqual(missingDays('US', ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28']), []);   // 25 Dec
  assert.equal(isSessionBefore('US', '2026-12-22', '2026-12-23'), true);
  assert.equal(isSessionBefore('US', '2026-12-21', '2026-12-23'), false);
});
const b = (s: string, o: number, h: number, l: number, c: number, v: number) => ({ t: 0, o, h, l, c, v, s });
const recent = { bars: [b('2026-12-21', 99, 101, 98, 100, 50), b('2026-12-22', 101, 104, 100, 103, 30), b('2026-12-22', 103, 105, 102, 104, 30)], prevClose: 104.5, quoteDay: '2026-12-23' };
test('zzz1457 the day is built with the official close and a scaled volume', () => {
  assert.deepEqual(dayFromBars(recent, '2026-12-22', { d: '2026-12-21', c: 100, v: 100 }, true), { d: '2026-12-22', o: 101, h: 105, l: 100, c: 104.5, v: 120 });
  assert.equal(dayFromBars(recent, '2026-12-22', { d: '2026-12-21', c: 1000, v: 100 }, true), null);   // another price basis
  assert.equal(dayFromBars(recent, '2026-12-17', null, false), null);
});
test('zzz1457 the chart gets the day in its place, and stays as it is when the feed has nothing', async () => {
  const s = { symbol: 'X', bars: days.map((d) => ({ t: Date.parse(d), o: 100, h: 100, l: 100, c: 100, v: 100 })) } as unknown as DailySeries;
  const r = await fillMissingSessions(s, async (_s, _m, d, before) => dayFromBars(recent, d, before, true));
  assert.deepEqual([r.bars.length, r.bars[5].c, r.filledFrom15m], [7, 104.5, ['2026-12-22']]);
  assert.equal(await fillMissingSessions(s, async () => null), s);
});
test('zzz1457 the screener keeps the day it took from the quote and puts it back during the next session', () => {
  const at = Date.parse('2026-12-22T21:00:00Z') / 1000, ts = ['2026-12-18', '2026-12-21', '2026-12-22'].map((d) => Date.parse(`${d}T14:30:00Z`) / 1000);
  const got = barsFromYahoo({ chart: { result: [{ timestamp: ts, meta: { regularMarketPrice: 12, regularMarketTime: at, regularMarketDayHigh: 13, regularMarketDayLow: 11, regularMarketVolume: 500 }, indicators: { quote: [{ close: [10, 11, null], open: [10, 11, 11.5], high: [10, 11, null], low: [10, 11, null], volume: [1, 1, null] }] } }] } })!;
  assert.deepEqual(got.quoteBar, ['2026-12-22', 11.5, 13, 11, 12, 500]);
  const next = { d: ['2026-12-21', '2026-12-23'], o: [11, 12], h: [11, 12], l: [11, 12], c: [11, 12.5], v: [1, 1] };
  assert.deepEqual(restoreQuoteBar(next, got.quoteBar).c, [11, 12, 12.5]);
  assert.equal(restoreQuoteBar(next, undefined), next);
  assert.equal(restoreQuoteBar({ ...next, c: [100, 101] }, got.quoteBar).d.length, 2);
});
