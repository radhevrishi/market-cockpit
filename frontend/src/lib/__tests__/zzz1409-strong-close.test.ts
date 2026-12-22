// zzz1409 — Strong closes (Home) + the Nasdaq quote that is a session behind when both closes are almost equal
import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyClosingRange, strongCloseFigures, strongCloseRowFields, strongCloseList, strongStage, STRONG_CLOSE_VERSION } from '../screener/strong-close';
import { resolveUsQuote, techEntry } from '../screener/pine';
import { CC_SCREENS, runCc } from '../command-center/screens';
import type { ScreenRow } from '../screener/types';

const D = 20808;   // 2026-12-21
// ticker, high, low, close, shares, change %, weekly stage, 30-week distance %, 30-week slope %, sma50 — the 21 Dec 2026 session
const REAL: Array<[string, number, number, number, number, number, number, number, number, number]> = [
  ['CDNA', 93.525, 89.295, 92.885, 1633032, 5.43, 2, 14.9, 1.0, 77.6], ['CSGP', 33.435, 30.45, 33.13, 6257565, 8.77, 1, 4.6, -0.5, 31.61],
  ['SAIL', 28.9, 27.7, 28.73, 7359414, 4.89, 2, 23.1, 5.2, 22.03], ['GTLB', 54.2, 51.01, 53.65, 3950962, 4.3, 2, 10.5, -0.1, 50.75],
  ['HPQ', 31.12, 29.655, 31.09, 9974102, 4.15, 2, 5.3, 0.1, 30.07], ['CHWY', 28.305, 26.16, 28.1, 13577165, 6.8, 1, 24.7, 2.8, 22.1],
  ['RBRK', 139.8297, 133.02, 139.4, 5308865, 6.21, 2, 24.7, 1.5, 115.19], ['NET', 398, 377.85, 398, 4466322, 6.18, 2, 22.1, 5.5, 316.5],
  ['SHOP', 174.32, 164.28, 173.65, 22324141, 4.79, 1, 17.4, 2.3, 154.8],
  // left out: weekly Stage 3, falling 30-week average, closed under 80% of the range
  ['GM', 91.9999, 86.38, 91.43, 14463292, 7.44, 3, 8.7, -0.9, 83.78], ['CLF', 12.52, 11.91, 12.5, 23320885, 4.95, 2, 7.5, -2.2, 12.28],
  ['RBLX', 79.62, 72.79, 78.08, 19856934, 8.67, 2, 32.2, 7.8, 55.48], ['VST', 150.01, 144.51, 148.9, 8883211, 6.46, 1, 14.6, 1.3, 135.1],
];
const rows = REAL.map(([t, h, l, c, v, chg, tw, p, s, sma50]) => ({ t, n: t, px: c, mc: 5000, sma50, sma200: c * 0.8, twSt: tw, 'adv$': 200, ind: null,
  sesD: D, sesC: c, sesChg: chg, sesV: (c * v) / 1e6, dcr: dailyClosingRange(h, l, c, c / (1 + chg / 100)), ma30P: p, ma30S: s } as unknown as ScreenRow));

test('zzz1409 the 21 Dec 2026 reference list: the same nine names in the same order', () => {
  const r = strongCloseList(rows, 'US');
  assert.equal(r.session, '2026-12-21');
  assert.deepEqual(r.rows.map((x) => x.t), ['SHOP', 'NET', 'RBRK', 'CHWY', 'HPQ', 'GTLB', 'SAIL', 'CSGP', 'CDNA']);
  assert.deepEqual(r.rows.filter((x) => x.stage === '2A').map((x) => x.t), ['SHOP', 'CHWY', 'CSGP']);
});
test('zzz1409 closing range: ends, a day locked at one price, bad data', () => {
  assert.equal(dailyClosingRange(110, 100, 108, 100), 80);
  assert.equal(dailyClosingRange(105, 105, 105, 100), 100);
  assert.equal(dailyClosingRange(95, 95, 95, 100), 0);
  assert.equal(dailyClosingRange(100, 100, 100, 100), null);
  assert.equal(dailyClosingRange(0, 0, 5, 4), null);
});
test('zzz1409 one session only: a few rows of a newer or older day never mix in', () => {
  const early = { ...rows[0], t: 'EARLY', sesD: D + 1 } as ScreenRow, late = { ...rows[0], t: 'LATE', sesD: D - 1 } as ScreenRow;
  const r = strongCloseList([...rows, early, late], 'US');
  assert.equal(r.session, '2026-12-21');
  assert.ok(!r.rows.some((x) => x.t === 'EARLY' || x.t === 'LATE'));
  assert.equal(strongCloseList([{ t: 'A' } as ScreenRow], 'IN').session, null);
});
test('zzz1409 stage: 3 and 4 never pass, 2A needs the 50-day average', () => {
  const b = { twSt: 1, ma30P: 5, ma30S: 0, sesC: 100, sma50: 90 } as unknown as ScreenRow;
  assert.equal(strongStage(b), '2A');
  assert.equal(strongStage({ ...b, sma50: 105 } as ScreenRow), null);
  assert.equal(strongStage({ ...b, twSt: 4 } as ScreenRow), null);
  assert.equal(strongStage({ ...b, twSt: null } as ScreenRow), null);
  assert.equal(strongStage({ ...b, twSt: 2, ma30P: -1 } as ScreenRow), null);
});
test('zzz1409 figures come from completed sessions and carry a version', () => {
  const d: string[] = [], o: number[] = [], h: number[] = [], l: number[] = [], c: number[] = [], v: number[] = [];
  for (let t = Date.UTC(2025, 9, 1); d.length < 300; t += 864e5) { const w = new Date(t).getUTCDay(); if (w === 0 || w === 6) continue;
    const x = 100 + d.length * 0.2; d.push(new Date(t).toISOString().slice(0, 10)); o.push(x); h.push(x + 1); l.push(x - 1); c.push(x + 0.5); v.push(1e6); }
  const f = strongCloseFigures({ d, o, h, l, c, v }, 'US');
  assert.equal(f.dcr, 75); assert.ok(f.ma30P! > 0 && f.ma30S! > 0); assert.equal(f.sesVer, STRONG_CLOSE_VERSION);
  assert.deepEqual(strongCloseRowFields({ ...f, sesVer: 0 }), {});
  // the last bar's day is still trading at `now`: the session before it is described
  const live = techEntry({ d, o, h, l, c, v }, null, false, null, { market: 'US', now: new Date(`${d[299]}T15:00:00Z`) } as any);
  assert.equal(live.sesD, Math.floor(Date.parse(d[298]) / 864e5));
});
test('zzz1409 Command Center screen 11 uses the same rule', () => {
  const s = CC_SCREENS.find((x) => x.id === 'strong-close')!;
  const got = runCc(rows.map((r) => ({ ...r, avgVol10: 2e6 } as ScreenRow)), s, { market: 'US', now: new Date('2026-12-22T01:00:00Z'), liquidOnly: true, sessionDone: 1, smallMid: false });
  assert.equal(got[0].t, 'SHOP'); assert.equal(got.length, 9);
});
test('zzz1409 a quote one session behind is replaced also when both closes are nearly equal', () => {
  const night = new Date('2026-12-22T01:00:00Z');
  const tf = { close: 119.34, prevClose: 119.17, prev2Close: 112.42, scanPx: 119.34, scanAt: '2026-12-21' };
  const r = resolveUsQuote({ px: 119.17, chg: 6.004 }, tf, night);   // AKAM, 21 Dec 2026
  assert.equal(r.px, 119.34); assert.equal(r.chg, 0.14);
  assert.equal(resolveUsQuote({ px: 119.34, chg: 0.143 }, tf, night).src, 'nasdaq');   // up to date: kept
  assert.equal(resolveUsQuote({ px: 119.17, chg: 0.14 }, tf, night).src, 'nasdaq');    // the change disagrees: kept
});
