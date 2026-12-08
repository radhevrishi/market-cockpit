import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namesOtherCompany } from '../transformational/core';

const LT = 'Larsen & Toubro Limited has informed the Exchange about Bagging/Receiving of orders/contracts';

test('zzz1347 another company\'s filing subject is not this company\'s event', () => {
  assert.equal(namesOtherCompany(LT, 'BLS Polymers', 'BLSPOLY'), true);
  assert.equal(namesOtherCompany(LT, 'Hy-Tech Engineers', 'HTEL'), true);
  assert.equal(namesOtherCompany(LT, 'Larsen & Toubro Ltd', 'LT'), false);
  assert.equal(namesOtherCompany(LT, 'Larsen and Toubro', 'LT'), false);
  assert.equal(namesOtherCompany('BLS Polymers Limited has informed the Exchange about Bagging/Receiving of orders', 'BLS Polymers', 'BLSPOLY'), false);
  assert.equal(namesOtherCompany('Timex Group India Limited has informed the Exchange about a new order', 'Timex Group India', 'TIMEX'), false);
  assert.equal(namesOtherCompany('USFDA final approval for Olopatadine', 'Alembic Pharma', 'APLLTD'), false);
  assert.equal(namesOtherCompany('The Company has informed the Exchange about a board meeting', 'Anything', 'X'), false);
  assert.equal(namesOtherCompany(null, 'Anything', 'X'), false);
});
