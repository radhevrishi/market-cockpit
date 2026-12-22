// zzz1409b — the Transformation screen reads each company's own text
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickLines, stepLine } from '../ai-screeners/text-store';
import { screenTI, screenRC, runAll, type AsInput, type EvidenceLine } from '../ai-screeners/core';
const L = (family: string, line: string): EvidenceLine => ({ family, tool: 'x', line, date: '2026-11-10' });
const own = [
  L('GUIDANCE', 'revenue FY27: we expect revenue growth of 30% in FY27'),
  L('RADAR', 'We have commissioned the new facility at Dahej and it is now operational.'),
  L('RADAR', 'The company has received an order worth ₹120 crore from a new export customer.'),
  L('RADAR', 'Our product mix has shifted towards value-added products, which now contribute 40% of sales.'),
  L('RADAR', 'Exports have grown to 35% of revenue this year.'),
  L('RADAR', 'Our order book stands at ₹900 crore.'),
];
const base: AsInput = { m: 'IN', t: 'X', n: 'X Ltd', ind: 'Industrial Machinery', rs: 70, evidence: [], held: false, rejected: false,
  r: { t: 'X', mc: 3000, px: 100, avgVol30: 1e6, revQYoY: 35, revAYoY: 20, opmTTM: 18, opmFY: 15, fcfmTTM: 4, roceTTM: 22, roceP: 19, pe: 30, epsTTMYoY: 40, twSt: 2 } };
test('zzz1409b own text proves steps for the Transformation screen only', () => {
  assert.equal(screenTI(base).pass, false);
  const r = screenTI({ ...base, own });
  assert.equal(r.pass, true, r.headline); assert.ok(r.stage! >= 3 && r.stage! <= 7);
  assert.deepEqual(screenRC({ ...base, own }), screenRC(base));   // the other screens are unchanged
  assert.ok(runAll({ ...base, own })!.passes.includes('TI'));
});
test('zzz1409b a line that proves nothing is not stored; every step keeps a line before repeats', () => {
  assert.deepEqual(stepLine('We thank all our employees for their dedication this quarter.'), []);
  const many = [...Array(30)].map((_, i) => L('EVENT', `Received order worth ₹${i + 1} crore from a customer.`));
  const got = pickLines([...many, own[1], L('EVENT', 'Board meeting on Friday to consider the results.')], 5);
  assert.equal(got.length, 5); assert.ok(got.some((e) => /Dahej/.test(e.line))); assert.ok(!got.some((e) => /Board meeting/.test(e.line)));
});
