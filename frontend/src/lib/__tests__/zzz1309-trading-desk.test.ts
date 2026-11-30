import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTradingDesk } from '../deal-round-trip';

test('zzz1309 — trading desks are not company views; funds and promoters are', () => {
  assert.equal(isTradingDesk('GRAVITON RESEARCH CAPITAL LLP'), true);
  assert.equal(isTradingDesk('Junomoneta Finsol Private Limited'), true);
  assert.equal(isTradingDesk('QE SECURITIES LLP'), true);
  assert.equal(isTradingDesk('SBI MUTUAL FUND'), false);
  assert.equal(isTradingDesk('GOLDMAN SACHS (SINGAPORE) PTE'), false);
  assert.equal(isTradingDesk(null), false);
});
