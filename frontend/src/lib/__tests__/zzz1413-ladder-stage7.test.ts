// zzz1413 — "Revenue accelerates" only when it does, and glued slide text ("croreto be commercialized") stays a plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ladderStage, figs, type AsInput } from '../ai-screeners/core';
import { clausesOf, proved, STAGE_RE } from '../ai-screeners/proof';

const co = (r: Record<string, any>, line: string) => ({ m: 'US', t: 'X', n: 'X', r, evidence: [{ family: 'EVENT', tool: 'Filing', line, date: '2026-12-01' }] }) as unknown as AsInput;
const stage = (r: Record<string, any>, line: string) => { const x = co(r, line); return ladderStage(x, figs(x)).stage; };
const DONE = 'The company secured an order worth $40 million from a new customer.';

test('slowing revenue with a better margin is not stage 7', () => {
  assert.notEqual(stage({ revQYoY: 40, revAYoY: 81, opmTTM: 30, opmFY: 20 }, DONE), 7);
  assert.ok(stage({ revQYoY: 40, revAYoY: 81, opmTTM: 30, opmFY: 20 }, DONE) >= 5);
});
test('accelerating revenue on top of a finished step is stage 7', () => assert.equal(stage({ revQYoY: 40, revAYoY: 12 }, DONE), 7));
test('accelerating revenue on top of a plan stays a plan', () => assert.ok(stage({ revQYoY: 40, revAYoY: 12 }, 'The company announced a capex of $40 million.') <= 2));
test('"croreto be commercialized" is a plan', () => {
  assert.equal(proved(clausesOf(['Investor Presentation: 50 Croreto be commercialized in Q4FY27 HFL s Project Update commenced production']), STAGE_RE[6]), null);
});
