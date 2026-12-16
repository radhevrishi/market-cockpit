import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadMoney, deadMoneyLine, weeklyCloses } from '../dead-money';

const DAY = 86_400_000;
const start = Date.UTC(2022, 0, 3);   // a Monday
function series(f: (week: number) => number, weeks = 170) {
  const out: Array<{ t: number; c: number }> = [];
  for (let w = 0; w < weeks; w++) for (let d = 0; d < 5; d++) out.push({ t: start + (w * 7 + d) * DAY + 4 * 3600_000, c: f(w + d / 5) });
  return out;
}
const money = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v)}`);

test('weekly closes keep the last close of each week', () => {
  const w = weeklyCloses(series((x) => 100 + x, 3));
  assert.equal(w.length, 3); assert.equal(Math.round(w[0].c), 101);
});

test('sideways 3 years with a falling 40-week line = dead money', () => {
  // drifts 100 → 130 → 95 (falling for the last year), never 2.2x range
  const r = deadMoney(series((x) => x < 80 ? 100 + x * 0.375 : 130 - (x - 80) * 0.4));
  assert.equal(r.checked, true); assert.equal(r.falling, true);
  assert.equal(r.tier, 'DEAD');
  const l = deadMoneyLine(r, money, 'IN')!;
  assert.match(l.head, /dead money/); assert.match(l.sub, /3 years ago/); assert.match(l.hist, /became 3×/);
});

test('a stock that doubled is not dead money, even if it has been flat for a year', () => {
  const r = deadMoney(series((x) => x < 110 ? 100 + x * 1.1 : 221 - (x - 110) * 0.1));
  assert.equal(r.tier, null);
});

test('sideways but the 40-week line rising = no flag (a base, not dead money)', () => {
  const r = deadMoney(series((x) => 100 + 10 * Math.sin(x / 9) + (x > 140 ? (x - 140) * 0.8 : 0)));
  assert.equal(r.falling, false); assert.equal(r.tier, null);
});

test('2 years sideways only = slow money', () => {
  // big run-up 3 years ago, then 2 years sideways drifting down
  const r = deadMoney(series((x) => x < 50 ? 40 + x * 1.6 : 120 - (x - 50) * 0.18));
  assert.equal(r.tier, 'SLOW');
  assert.match(deadMoneyLine(r, money, 'US')!.head, /slow money/);
});

test('too little history or a split jump is never judged', () => {
  assert.equal(deadMoney(series(() => 100, 60)).checked, false);
  const r = deadMoney(series((x) => x < 100 ? 100 : 30));
  assert.equal(r.checked, false); assert.equal(r.tier, null);
});
