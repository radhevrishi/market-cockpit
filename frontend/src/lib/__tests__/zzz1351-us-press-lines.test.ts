import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usPressLines } from '../transformational/next-pgel-server';

test('zzz1351 US press release: keeps business sentences, drops boilerplate', () => {
  const text = 'Acme Corp Reports Third Quarter Results. Revenue grew 42% to $81.2 million, a record for the company. '
    + 'Backlog increased to $310 million, more than three times annual revenue. We are raising full-year guidance to $300 million. '
    + 'This press release contains forward-looking statements that involve risks and uncertainties about our growth. '
    + 'A reconciliation of non-GAAP measures to GAAP measures is provided below and shows growth. The call is at 5 pm.';
  const lines = usPressLines(text);
  assert.ok(lines.some((l) => /Backlog increased/.test(l)));
  assert.ok(lines.some((l) => /raising full-year guidance/.test(l)));
  assert.ok(!lines.some((l) => /forward-looking|reconciliation/.test(l)));
  assert.ok(!lines.some((l) => /call is at/.test(l)));
  assert.equal(usPressLines('').length, 0);
});
