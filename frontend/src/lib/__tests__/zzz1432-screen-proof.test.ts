import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judge, rangeOf, weighted, type Basket } from '../screen-proof';
import { BUILT_IN_PINE_SCREENS } from '../screener/pine-presets';
import { PRESETS } from '../rs-scanner/core';
import { CC_SCREENS } from '../command-center/screens';

const mk = (f: (i: number) => number, n = 24, names = 12): Basket[] => Array.from({ length: n }, (_, i) => ({ d: `2025-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + i).padStart(2, '0')}`, n: names, x: f(i), over: 6 }));
test('verdicts: steady gain helped, steady loss hurt, noise is no edge, few dates or names are too early', () => {
  assert.equal(judge(mk((i) => 2 + (i % 3)), []).s, 'HELPED'); assert.equal(judge(mk((i) => -2 - (i % 3)), []).s, 'HURT'); assert.equal(judge(mk((i) => (i % 2 ? 4 : -4)), []).s, 'NONE');
  assert.equal(judge(mk(() => 5, 10), []).s, 'EARLY'); assert.equal(judge(mk(() => 5, 24, 2), []).s, 'EARLY'); assert.deepEqual(judge([], []).x20, null);
});
test('a date with one name weighs less than a date with ten or more; the range is repeatable', () => {
  assert.equal(weighted([{ d: 'a', n: 1, x: 100, over: 1 }, { d: 'b', n: 50, x: 0, over: 1 }]), 100 / 11); assert.deepEqual(rangeOf(mk((i) => i)), rangeOf(mk((i) => i))); assert.equal(rangeOf(mk(() => 1, 4)), null);
});
test('stored test: every list exists in the live code, figures are inside their range, and the verdict follows the rule', () => {
  const f = JSON.parse(readFileSync('src/data/screen-proof.json', 'utf8')), ids = new Set([...BUILT_IN_PINE_SCREENS.map((s) => `pine:${s.id}`), ...PRESETS.map((p) => `rs:${p.id}`), ...CC_SCREENS.map((s) => `cc:${s.id}`)]);
  for (const m of ['IN', 'US']) { const q = f.markets[m]; assert.ok(q.dates >= 30 && q.companies >= 500); for (const [id, l] of Object.entries<any>(q.lists)) { assert.ok(ids.has(id), id); assert.ok(l.lo <= l.x20 && l.x20 <= l.hi, id); if (l.s === 'HELPED') assert.ok(l.lo >= 0 && l.h1 > 0 && l.h2 > 0, id); if (l.s === 'HURT') assert.ok(l.hi <= 0 && l.h1 < 0 && l.h2 < 0, id); } }
});
