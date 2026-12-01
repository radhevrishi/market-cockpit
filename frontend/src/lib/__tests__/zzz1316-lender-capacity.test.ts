import test from 'node:test';
import assert from 'node:assert/strict';
import { nonEventReason } from '../transformational/core';
test('a bank opening branches is not capacity commissioned', () => {
  assert.match(String(nonEventReason({ kind: 'CAPACITY', headline: 'ESAF Small Finance Bank commissioned 25 new branches, expanding its branch network', whatChanged: '', quote: '' } as any)), /lender/);
  assert.equal(nonEventReason({ kind: 'CAPACITY', headline: 'Company commissioned its new 50,000 tonnes plant at Hosur', whatChanged: '', quote: '' } as any), null);
});
