import test from 'node:test';
import assert from 'node:assert/strict';
import { summaryRank } from '../capex/summary-rank';
const base = { composite: 70, veto: false, call: '🎯 PRIME', decision: 'CORE BUY', entryShort: 'BUY — RAMP AHEAD', stage: 'B', mbScore: 75, fxGrade: 'CLEAN', newsScore: 70, taGrade: null, taPhase: null };
test('news and an open window lift the fused verdict', () => {
  const r = summaryRank(base);
  assert.equal(r.overall, 84); assert.equal(r.tier, 'TOP');
});
test('vetoed and data-less names never rank', () => {
  assert.equal(summaryRank({ ...base, veto: true, call: '☠ DO NOT TOUCH' }).overall, null);
  assert.equal(summaryRank({ ...base, call: '🧩 NEEDS DATA' }).blocked, 'not enough figures');
});
test('Stage F costs points', () => { assert.equal(summaryRank({ ...base, stage: 'F', newsScore: null, entryShort: 'WAIT' }).overall, 64); });
