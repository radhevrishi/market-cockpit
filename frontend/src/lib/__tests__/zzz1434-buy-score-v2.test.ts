import test from 'node:test';
import assert from 'node:assert/strict';
import { buyScore, BUY_MAX, partsText } from '@/lib/command-center/buy-score';
import { SCORE_HISTORY_KIND } from '@/lib/command-center/score-history';
import proof from '@/data/buy-score-proof.json';

const base: any = { t: 'X', px: 98, hi52: 100, sma50: 95, sma200: 80, ema200: 82, twSt: 2, twH: 2, twWk: 12, sata: 9, adrP: 3, x10A: 0.5, x50A: 1, rslG: -2 };
test('zzz1434: RS line far under its high earns less than one close to it (the old sign error gave every company the points)', () => {
  const near = buyScore(base, 80), far = buyScore({ ...base, rslG: -24 }, 80);
  assert.ok(near.parts.rs - far.parts.rs >= 10, `${near.parts.rs} vs ${far.parts.rs}`);
});
test('zzz1434: parts stay within their maximum, add up to 100, and an unknown figure never earns full points', () => {
  assert.equal(Object.values(BUY_MAX).reduce((a, b) => a + b, 0), 100);
  const b = buyScore({ ...base, px: 100, rslG: 0, rslD: 0 }, 99);
  for (const k of Object.keys(BUY_MAX) as (keyof typeof BUY_MAX)[]) assert.ok(b.parts[k] >= 0 && b.parts[k] <= BUY_MAX[k], k);
  const blank = buyScore({ t: 'Y', px: 10 } as any, null);
  assert.ok(blank.parts.entry <= 13); assert.equal(blank.parts.rs, 0); assert.ok(blank.score < 45);
  assert.match(partsText(b.parts), /Leadership \d+\/35 · Trend \d+\/25 · Entry \d+\/25 · Base \d+\/10 · Volume \d+\/5/);
});
test('zzz1434: a calm stock beats a wild one; stretched over the 10-day costs points', () => {
  const calm = buyScore(base, 80).score;
  assert.ok(calm > buyScore({ ...base, adrP: 7 }, 80).score); assert.ok(calm > buyScore({ ...base, x10A: 3.5 }, 80).score);
});
test('zzz1434: old and new daily records are kept apart; the past test is stored for both markets', () => {
  assert.equal(SCORE_HISTORY_KIND, 'cc-score-v2');
  for (const k of ['IN60', 'US60'] as const) { assert.ok((proof.now as any)[k].dates >= 30); assert.ok((proof.other as any)[k].grades.D.n > 1000); }
});
