// zzz1365 — Home Top catalysts: a mix of catalyst kinds, results at most 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { catTypeOf, pickDiverseCatalysts } from '../home-catalysts';

test('catalyst types from family, tool and wording', () => {
  assert.equal(catTypeOf({ family: 'EARNINGS', line: 'STRONG Q2' }), 'RESULTS');
  assert.equal(catTypeOf({ family: 'EVENT', tool: 'Order book', line: 'order received — x' }), 'ORDER');
  assert.equal(catTypeOf({ family: 'EVENT', tool: 'Signals', line: 'USFDA approval for ANDA' }), 'APPROVAL');
  assert.equal(catTypeOf({ family: 'EVENT', tool: 'Special Situations', line: 'Demerger — scheme' }), 'DEAL');
  assert.equal(catTypeOf({ family: 'FLOW', line: 'X bought ₹5 Cr' }), 'INSIDER');
  assert.equal(catTypeOf({ family: 'SETUP', line: 'cup' }), null);
});

test('results capped at 2 and kinds mixed', () => {
  const rows = [
    ...[90, 89, 88, 87].map((s, i) => ({ key: `r${i}`, score: s, evidence: [{ family: 'EARNINGS', line: 'STRONG', points: 20 }] })),
    { key: 'o', score: 60, evidence: [{ family: 'EVENT', tool: 'Order book', line: 'order received', points: 10 }, { family: 'EARNINGS', line: 'STRONG', points: 20 }] },
    { key: 'g', score: 55, evidence: [{ family: 'GUIDANCE', line: 'raised', points: 12 }] },
  ];
  const out = pickDiverseCatalysts(rows, 8, 2);
  assert.equal(out.filter((r) => r.cat.type === 'RESULTS').length, 2);
  assert.deepEqual(out.map((r) => r.key).sort(), ['g', 'o', 'r0', 'r1']);
  assert.equal(out.find((r) => r.key === 'o')!.cat.type, 'ORDER');
  assert.deepEqual(out.find((r) => r.key === 'o')!.cat.others, ['RESULTS']);
});

test('secured new orders is an order win', () => {
  assert.equal(catTypeOf({ family: 'EVENT', tool: 'Transformational Gainers', line: 'reported revenue up 23% and secured new orders worth over ₹1,000 crore' }), 'ORDER');
});
