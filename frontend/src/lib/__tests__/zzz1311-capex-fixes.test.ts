import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productOf } from '../capex/extract';
import { isLender } from '../capex/core';

test('zzz1311 — a clause is not a product name', () => {
  assert.equal(productOf('the company plans to expand capacity for it double the capacity by FY28'), null);
  assert.equal(isLender({ industry: 'Small Finance Bank', sector: null }), true);
  assert.equal(isLender({ industry: 'Auto Components & Equipments', sector: 'Automobile' }), false);
});
