import test from 'node:test';
import assert from 'node:assert/strict';
import { prevTradingDay } from '../exchange-calendar';
import {
  canCheckCompleted, canCheckReclaim, completedReclaim, liveReclaim, reclaimFields, validReclaimQuote,
  type ReclaimQuote,
} from '../screener/ema-reclaim';
import { strongCloseFigures, strongCloseRowFields } from '../screener/strong-close';
import { techEntry } from '../screener/pine';
import { adjustIndiaGapsDaily, barsFromYahoo, emaOf, overlayNse, type DailyBars } from '../screener/tech';
import type { ScreenMarket, ScreenRow } from '../screener/types';

const session = '2026-12-21'; // Monday
const today = new Date(session + 'T15:00:00Z');
const quote: ReclaimQuote = { price: 105, dayHigh: 106, dayLow: 100, prevClose: 100, volume: 3e6, marketTime: today.getTime() };
function history(m: ScreenMarket = 'US', until = session, count = 280): DailyBars {
  const d = [until];
  for (let i = 1; i < count; i++) d.unshift(prevTradingDay(m, d[0]));
  return { d, c: d.map(() => 100), h: d.map(() => 101), l: d.map(() => 99), o: d.map(() => 100), v: d.map(() => 3e6) };
}
function complete(m: ScreenMarket = 'US', date = session, count = 280): DailyBars {
  const b = history(m, date, count);
  const i = b.d.length - 1;
  b.c[i] = 105; b.h[i] = 106; b.l[i] = 100;
  return b;
}
function row(b: DailyBars, market: ScreenMarket = 'US', stage = 2): ScreenRow {
  const f = { ...strongCloseFigures(b, market), ...reclaimFields(b, market, stage) };
  return { t: 'TEST', n: 'Test issuer', ...strongCloseRowFields(f) } as ScreenRow;
}
function priorRow(): ScreenRow {
  return row(history('US', prevTradingDay('US', session), 279));
}

test('a same-day touch of both EMAs produces one hit, even without yesterday matching Strong Closes', () => {
  const prior = priorRow();
  assert.equal(prior.sesChg, 0);
  assert.ok(canCheckReclaim(prior, 'US', session));
  const live = liveReclaim(prior, 'US', session, quote, today);
  assert.deepEqual(live?.lines, [50, 200]);
  assert.equal(live?.stage, '2');
  assert.equal(live?.adv, 300.75);
  const closed = row(complete());
  assert.equal(canCheckCompleted(closed, 'US', session), true);
  assert.deepEqual(live, completedReclaim(closed, 'US', session));
  assert.equal(completedReclaim({ ...closed, pxConflict: 1 }, 'US', session), null);
  assert.equal(completedReclaim({ ...closed, sesC: 99 }, 'US', session), null);
  assert.equal(completedReclaim(closed, 'US', '2026-12-22'), null);
});

test('raising the EMA at the end of the session must not manufacture a touch', () => {
  const b = complete();
  b.l[b.c.length - 1] = 100.01;
  const r = row(b);
  assert.ok(emaOf(b.c, 50)! > 100.01 && emaOf(b.c, 200)! > 100.01);
  assert.ok(canCheckCompleted(r, 'US', session));
  assert.equal(completedReclaim(r, 'US', session), null);
  const q = { ...quote, dayLow: 100.01 };
  assert.ok(validReclaimQuote(priorRow(), 'US', session, q, today));
  assert.equal(liveReclaim(priorRow(), 'US', session, q, today), null);
});

test('50-only and 200-only reclaims, including recovery from below yesterday', () => {
  const rising = complete();
  const i = rising.c.length - 1;
  for (let j = 0; j < i; j++) rising.c[j] = 80 + j * 20 / (i - 1);
  rising.l[i] = 98;
  assert.deepEqual(completedReclaim(row(rising), 'US', session)?.lines, [50]);
  const r = priorRow();
  const s = r.reclaimSeed!;
  assert.deepEqual(liveReclaim({ ...r, reclaimSeed: { ...s, ema50: 108, ema200: 102 } }, 'US', session, quote, today)?.lines, [200]);
  assert.equal(liveReclaim({ ...r, reclaimSeed: { ...s, ema200: 105 } }, 'US', session, quote, today), null);
  assert.equal(liveReclaim({ ...r, reclaimSeed: { ...s, ema200: 110 } }, 'US', session, quote, today), null);
});

test('canonical Home conditions apply to the current session, including 2A SMA, DCR, change and market liquidity', () => {
  const b = complete();
  assert.equal(completedReclaim(row(b, 'US', 1), 'US', session)?.stage, '2A');
  assert.equal(completedReclaim(row(b, 'US', 3), 'US', session), null);
  const r = priorRow(), s = r.reclaimSeed!;
  assert.equal(liveReclaim({ ...r, reclaimSeed: { ...s, stage: 1, sum49: 105 * 49 } }, 'US', session, quote, today), null);
  assert.equal(liveReclaim({ ...r, reclaimSeed: { ...s, past30w: 105 } }, 'US', session, quote, today), null);
  assert.equal(liveReclaim(r, 'US', session, { ...quote, price: 104, dayHigh: 105 }, today), null); // exactly 80% DCR
  assert.ok(liveReclaim(r, 'US', session, { ...quote, price: 104, dayHigh: 104 }, today));
  assert.equal(liveReclaim(r, 'US', session, { ...quote, price: 103.99, dayHigh: 104 }, today), null);
  b.v.fill(1e5);
  assert.equal(completedReclaim(row(b), 'US', session), null);
  const india = complete('IN');
  india.v.fill(1e6);
  assert.equal(completedReclaim(row(india, 'IN'), 'IN', session), null);
  india.v.fill(2e6);
  assert.equal(completedReclaim(row(india, 'IN'), 'IN', session)?.adv, 20.05);
});

test('ignore malformed ranges, stale bases, stale days, missing bars, young listings and price conflicts', () => {
  const r = priorRow();
  for (const changes of [{ dayHigh: 104 }, { dayLow: null }, { dayLow: 0 }, { volume: 0 }, { prevClose: 99 }, { marketTime: null },
    { marketTime: today.getTime() - 21 * 60_000 }, { marketTime: today.getTime() + 61_000 }]) {
    assert.equal(validReclaimQuote(r, 'US', session, { ...quote, ...changes }, today), false);
  }
  assert.equal(canCheckReclaim({ ...r, pxConflict: 1 }, 'US', session), false);
  assert.equal(canCheckReclaim({ ...r, sesD: r.sesD! - 1 }, 'US', session), false);
  assert.equal(canCheckReclaim(r, 'US', '2026-12-22'), false);
  assert.equal(canCheckCompleted(row(complete('US', session, 200)), 'US', session), false);
  assert.ok(completedReclaim(row(complete('US', session, 201)), 'US', session));
  const b = complete();
  b.d[b.d.length - 2] = b.d[b.d.length - 3];
  assert.deepEqual(reclaimFields(b, 'US', 2), {});
  const bad = complete();
  bad.v[bad.v.length - 1] = NaN;
  assert.equal(canCheckCompleted(row(bad), 'US', session), false);
});

test('live session checks use the exchange clock, including short NYSE sessions and Indian trading hours', () => {
  const day = '2026-11-27';
  const us = row(history('US', prevTradingDay('US', day)));
  for (const [time, expected] of [['14:25', false], ['17:59', true], ['18:00', false]] as const) {
    const now = new Date(day + 'T' + time + ':00Z');
    assert.equal(validReclaimQuote(us, 'US', day, { ...quote, marketTime: now.getTime() }, now), expected);
  }
  const india = row(history('IN', prevTradingDay('IN', session)), 'IN');
  const now = new Date(session + 'T04:30:00Z');
  assert.ok(liveReclaim(india, 'IN', session, { ...quote, marketTime: now.getTime() }, now));
  assert.equal(liveReclaim(india, 'IN', session, quote, today), null);
});

test('a fabricated high cannot turn an ordinary bar into a top-fifth close, and official NSE data repairs it', () => {
  const b = complete('IN');
  const high: Array<number | null> = b.h.slice();
  high[high.length - 1] = null;
  const parsed = barsFromYahoo({ chart: { result: [{ timestamp: b.d.map(d => Date.parse(d) / 1000),
    indicators: { quote: [{ high, low: b.l, open: b.o, close: b.c, volume: b.v }] } }] } })!.bars;
  assert.equal(canCheckCompleted(row(adjustIndiaGapsDaily(parsed).bars, 'IN'), 'IN', session), false);
  const fixed = overlayNse(parsed, [{ date: session, day: [105, 100, 3e6, 100, 106, 100] }]);
  assert.ok(completedReclaim(row(fixed, 'IN'), 'IN', session));
  const invalid = overlayNse(fixed, [{ date: session, day: [105, 100, 3e6, 100, 104, 100] }]);
  assert.equal(canCheckCompleted(row(invalid, 'IN'), 'IN', session), false);
  assert.equal(canCheckCompleted(row(parsed, 'IN'), 'IN', session), false);
});

test('snapshot build excludes partial candles from both the confirmed reading and live inputs', () => {
  const b = complete();
  const live = techEntry(b, null, true, null, { market: 'US', now: today });
  assert.equal(live.reclaimClose?.session, prevTradingDay('US', session));
  assert.equal(live.reclaimClose?.hit, undefined);
  assert.equal(live.reclaimSeed?.prev, 100);
  const closed = techEntry(b, null, false, null, { market: 'US', now: new Date(session + 'T22:00:00Z') });
  const result = strongCloseRowFields(closed);
  assert.equal(result.reclaimClose?.session, session);
  assert.equal(result.reclaimSeed?.prev, 105);
  const old = strongCloseRowFields({ ...closed, sesVer: 1 });
  assert.equal(old.reclaimClose, undefined);
  assert.equal(old.sesC, 105);
});

test('a stale intraday quote cannot serve as a finished daily range or seed tomorrow', () => {
  const b = history('US', prevTradingDay('US', session));
  const read = (stamp: string) => barsFromYahoo({ chart: { result: [{
    meta: { regularMarketPrice: 105, regularMarketTime: Date.parse(session + 'T' + stamp + ':00Z') / 1000,
      regularMarketDayHigh: 106, regularMarketDayLow: 100, regularMarketVolume: 3e6 },
    timestamp: b.d.map(d => Date.parse(d) / 1000),
    indicators: { quote: [{ high: b.h, low: b.l, open: b.o, close: b.c, volume: b.v }] },
  }] } })!.bars;
  assert.deepEqual(reclaimFields(read('19:00'), 'US', 2), {});
  assert.deepEqual(completedReclaim(row(read('21:00')), 'US', session)?.lines, [50, 200]);
});
