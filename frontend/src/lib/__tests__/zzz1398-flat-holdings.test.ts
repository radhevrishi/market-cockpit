import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadMoney, deadMoneyLine, weeklyCloses } from '../dead-money';

const DAY = 86_400_000;
// one bar per week (Friday-ish), from a list of weekly closes
const bars = (cl: number[]) => cl.map((c, k) => ({ t: Date.UTC(2020, 0, 3) + k * 7 * DAY, c }));
const money = (v: any) => (v == null ? '—' : `₹${Math.round(v)}`);
// 3+ years swinging between lo and hi, then a tail
const wave = (weeks: number, lo: number, hi: number) => Array.from({ length: weeks }, (_, k) => lo + (hi - lo) * (0.5 + 0.5 * Math.sin(k / 9)));

test('weekly closes keep the last close of each week', () => {
  const b = [{ t: Date.UTC(2026, 0, 5), c: 1 }, { t: Date.UTC(2026, 0, 7), c: 2 }, { t: Date.UTC(2026, 0, 12), c: 3 }];
  assert.deepEqual(weeklyCloses(b).map((x) => x.c), [2, 3]);
});

test('breakout above a 3-year base is flagged as a breakout, never as sell', () => {
  const cl = [...wave(170, 90, 110), 112, 118, 121];
  const r = deadMoney(bars(cl));
  assert.equal(r.tier, 'BREAKOUT');
  const x = deadMoneyLine(r, money, 'IN')!;
  assert.match(x.head, /multi-year breakout/);
  assert.doesNotMatch(x.head + x.sub, /sell candidate/);
});

test('flat near the top of the base = breakout watch', () => {
  const cl = [...wave(170, 90, 110), 105, 106, 107];
  const r = deadMoney(bars(cl));
  assert.equal(r.flat, true);
  assert.equal(r.tier, 'BASE');
});

test('flat and sinking at the bottom under a falling 40-week average = review, not sell', () => {
  const cl = [...wave(150, 92, 112), ...Array.from({ length: 25 }, (_, k) => 100 - k * 0.3)];
  const r = deadMoney(bars(cl));
  assert.equal(r.tier, 'SINKING');
  const x = deadMoneyLine(r, money, 'IN')!;
  assert.match(x.hist, /Not a sell/);
});

test('a stock that doubled is not flat', () => {
  const cl = Array.from({ length: 180 }, (_, k) => 50 * Math.pow(1.005, k));
  const r = deadMoney(bars(cl));
  assert.equal(r.flat, false);
  assert.equal(r.tier, null);
});

test('short history or an unadjusted split is not judged', () => {
  assert.equal(deadMoney(bars(wave(100, 90, 110))).checked, false);
  const cl = [...wave(170, 90, 110)]; cl[160] = cl[160] * 3;
  assert.equal(deadMoney(bars(cl)).checked, false);
});
