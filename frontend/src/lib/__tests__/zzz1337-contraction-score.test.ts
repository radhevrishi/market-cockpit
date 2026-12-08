// zzz1337 — Contraction (VCP) Score (lib/contraction-score).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { contractionScore, zigzag, type CBar } from '../contraction-score';
import { CC_SCREENS } from '../command-center/screens';
import { screenFamily } from '../command-center/convergence';

function build(legs: Array<[number, number, number, number]>, flat = 120): CBar[] {
  const out: CBar[] = []; let d = Date.parse('2025-01-01');
  const push = (c: number, v: number) => { out.push({ date: new Date(d).toISOString().slice(0, 10), open: c, high: c * 1.006, low: c * 0.994, close: c, volume: v }); d += 86_400_000; };
  for (let k = 0; k < flat; k++) push(50, 1000);
  for (const [a, b, n, v] of legs) for (let k = 1; k <= n; k++) push(a + ((b - a) * k) / n, v);
  return out;
}
describe('zzz1337 contraction score', () => {
  test('textbook 25% → 13% → 6% on drying volume = A, footprint "12W 25/6 3T"', () => {
    const r = contractionScore(build([[50, 100, 100, 1200], [100, 76, 15, 1300], [76, 98, 15, 900], [98, 86.2, 10, 800], [86.2, 97, 10, 700], [97, 92.2, 6, 500], [92.2, 96, 5, 450]]));
    assert.equal(r.grade, 'A'); assert.equal(r.count, 3); assert.equal(r.footprint, '12W 25/6 3T'); assert.ok((r.volDry ?? 9) < 0.7);
  });
  test('20% → 18% → 17% is not a VCP (nothing contracts)', () => {
    const r = contractionScore(build([[50, 100, 100, 1200], [100, 80, 12, 1000], [80, 99, 12, 1000], [99, 81.2, 12, 1000], [81.2, 98, 12, 1000], [98, 81.3, 12, 1000], [81.3, 95, 10, 1000]]));
    assert.ok((r.score ?? 0) <= 35); assert.ok(r.count < 2);
  });
  test('4 contractions score more than 2 (more contractions = better)', () => {
    const four = contractionScore(build([[50, 100, 100, 1200], [100, 76, 12, 1300], [76, 99, 12, 900], [99, 85, 10, 800], [85, 98, 10, 700], [98, 91, 8, 600], [91, 97.5, 8, 500], [97.5, 94, 5, 400], [94, 97, 4, 380]]));
    const two = contractionScore(build([[50, 100, 100, 1200], [100, 80, 15, 1300], [80, 98, 15, 900], [98, 92, 8, 600], [92, 96.5, 5, 500]]));
    assert.ok(four.count >= 4, String(four.count)); assert.ok((four.parts[0].points) > (two.parts[0].points));
  });
  test('a fresh new high has no base yet', () => { assert.equal(contractionScore(build([[50, 100, 160, 1000]])).score, null); });
  test('zigzag turns only on a move of the threshold', () => {
    const z = zigzag(build([[50, 100, 10, 1], [100, 98, 3, 1], [98, 90, 5, 1]], 0), 9, 0.05);
    assert.equal(z.filter((p) => !p.hi).length, 1);
  });
  test('Command Center screen 10 + Prime Setups family', () => {
    assert.ok(CC_SCREENS.some((s) => s.id === 'vcp')); assert.equal(screenFamily('vcp'), 'Setup');
  });
});

describe('zzz1337c review fixes', () => {
  const base: Array<[number, number, number, number]> = [[50, 100, 100, 1200], [100, 76, 15, 1300], [76, 98, 15, 900], [98, 86.2, 10, 800], [86.2, 97, 10, 700], [97, 92.2, 6, 500], [92.2, 96, 5, 450]];
  test('a dip after a breakout does not move the pivot or add a contraction', () => {
    const before = contractionScore(build(base));
    const r = contractionScore(build([...base, [96, 99.6, 3, 900], [99.6, 98.2, 2, 500]]));   // through the pivot, then a 1.4% dip
    assert.equal(r.count, 3); assert.equal(r.pivot, before.pivot); assert.ok((r.toPivot ?? 0) > 0, String(r.toPivot));
  });
  test('a bar with low 0 is dropped', () => {
    const b = build(base); b[230] = { ...b[230], low: 0 };
    assert.ok(Math.max(...contractionScore(b).depths) < 30);
  });
  test('2 contractions cannot be grade A', () => {
    const r = contractionScore(build([[50, 100, 100, 1200], [100, 80, 15, 1300], [80, 98, 15, 700], [98, 93, 8, 500], [93, 97, 4, 450]]));
    assert.equal(r.count, 2); assert.ok((r.score ?? 0) <= 79);
  });
});

// zzz1339 — a stock at a new high is scored on the base it broke out of
test('zzz1339 at new highs: scores the base it broke out of', () => {
  const bars: CBar[] = []; let p = 50; let d = Date.parse('2025-01-01');
  const push = (c: number) => { bars.push({ date: new Date(d).toISOString().slice(0, 10), open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1e6 }); d += 86_400_000; };
  for (let i = 0; i < 220; i++) push(p += 0.25);
  const top = p; for (let i = 0; i < 12; i++) push(p -= top * 0.02);
  for (let i = 0; i < 12; i++) push(p += (top - p) / 4);
  for (let i = 0; i < 8; i++) push(p -= top * 0.0125);
  for (let i = 0; i < 8; i++) push(p += (top - p) / 3);
  for (let i = 0; i < 4; i++) push(p -= top * 0.01);
  for (let i = 0; i < 4; i++) push(p += (top * 0.99 - p) / 2);
  for (let i = 0; i < 6; i++) push(p *= 1.015);
  const r = contractionScore(bars);
  assert.ok(r.score !== null, r.verdict);
  assert.ok(typeof r.brokeOutAgo === 'number');
  assert.match(r.verdict, /Broke out of this base/);
});
