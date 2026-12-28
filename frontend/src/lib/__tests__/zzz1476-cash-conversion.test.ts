import test from 'node:test';
import assert from 'node:assert/strict';
import { cashConversionFields as f, cpCell, cpSort } from '../cash-conversion';
import type { FrYear } from '../forensic-risk';
const now = Date.parse('2026-12-28');
const y = (cfo: number | null, profit: number | null) => ({ assets: 1, liab: 1, equity: 1, debt: 0, ebit: 1, ebitda: 1, interest: 0, fcf: null, cfo, profit }) as FrYear;
const o = { lender: false, now }, at = 'Mar 2026';

test('zzz1476 one year and three years together', () => {
  assert.deepEqual(f({ at, years: [y(85, 100), y(20, 100), y(120, 50)] }, o), { cpY: 0.85, cp3: 0.9, cpAt: at });
  assert.deepEqual(f({ at, years: [y(-30, 60), y(10, 10), null] }, o), { cpY: -0.5, cpAt: at });
});
test('zzz1476 a loss has no ratio, even with cash coming in; three years can still have one', () => {
  assert.deepEqual(f({ at, years: [y(20, -10), y(40, 50), y(30, 60)] }, o), { cpN: 'loss', cp3: 0.9, cpAt: at });
  assert.deepEqual(f({ at, years: [y(-20, -10), y(-4, -5), y(3, 6)] }, o), { cpN: 'loss', cpAt: at });
  assert.equal(f({ at, years: [y(5, 0)] }, o).cpY, undefined);
});
test('zzz1476 lenders, old accounts and missing lines say why', () => {
  assert.deepEqual(f({ at, years: [y(5, 5)] }, { lender: true, now }), { cpN: 'lender' });
  assert.deepEqual(f({ at: 'Mar 2024', years: [y(5, 5)] }, o), { cpN: 'old', cpAt: 'Mar 2024' });
  assert.deepEqual(f({ at, years: [y(null, 5)] }, o), { cpN: 'thin' });
  assert.deepEqual(f(null, o), { cpN: 'thin' });
});
test('zzz1476 the cell: colours, tiny profit, empty', () => {
  assert.deepEqual([0.8, 0.79, 0.5, 0.49, -0.2].map((v) => cpCell({ cpY: v }, 'year').tone), ['good', 'mid', 'mid', 'bad', 'bad']);
  assert.equal(cpCell({ cpY: 187 }, 'year').text, '>10');
  assert.deepEqual([187, 1.2, -0.4, undefined].map(cpSort), [null, 1.2, -0.4, null]);
  assert.equal(cpCell({ cpY: 187 }, 'year').tone, 'none');
  assert.equal(cpCell({ cpN: 'loss', cpAt: at }, 'year').text, 'loss');
  assert.equal(cpCell({ cpN: 'loss', cpAt: at }, 'three').text, '—');
  assert.equal(cpCell({ cpN: 'lender' }, 'three').text, 'n/a');
  assert.match(cpCell({}, 'year').tip, /next data update/);
});
