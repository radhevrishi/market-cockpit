import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWarrantRegister, filingRole, type RegisterFiling } from '../warrant-register';

const f = (o: Partial<RegisterFiling> & { d: string }): RegisterFiling => ({
  symbol: 'ABC', company_name: 'ABC Ltd', subject: 'General Updates', detail: '', filing_datetime: `${o.d}T10:00:00.000Z`,
  source_url: '', attachment_urls: [], ...o } as unknown as RegisterFiling);
const NOW = new Date('2026-12-22T00:00:00Z');

test('a monitoring report does not restart a converted issue, and alone it is not an issue', () => {
  const conv = f({ d: '2026-10-01', subject: 'Allotment', detail: 'Allotment of 100000 equity shares pursuant to conversion of warrants' });
  const rep = f({ d: '2026-11-12', subject: 'Monitoring Agency Report', detail: 'Report on the Preferential Issue of convertible warrants' });
  assert.equal(buildWarrantRegister([conv, rep], NOW)[0].stage, 'CONVERTED');
  assert.equal(buildWarrantRegister([rep], NOW).length, 0);
  assert.equal(filingRole('Outcome of Board Meeting', 'has submitted the financial results for the period ended'), 'RESULTS');
});

test('no balance is worked out when the total and warrants × price disagree', () => {
  const a = f({ d: '2026-08-25', subject: 'Allotment', detail: 'allotment of 7936507 convertible warrants', details: { issue_price: 1230, warrant_count: 7936507, total_size_cr: 200 } as never, price: { cmp: 2160, at_filing: 1300 } as never });
  const x = buildWarrantRegister([a], NOW)[0];
  assert.equal(x.balanceCr, null);
  assert.equal(Math.round(x.sizeConflict!.worked), 976);
  const ok = buildWarrantRegister([f({ ...a, d: '2026-08-25', details: { issue_price: 1230, warrant_count: 7936507, total_size_cr: 976 } as never })], NOW)[0];
  assert.equal(ok.balanceCr, 732);
});

test('an issue first seen at its lapse has no price at issue, and two different prices give none', () => {
  const l = (d: string, p: number) => f({ d, detail: 'Disclosure of lapse of 2260000 warrants', details: { issue_price: p } as never, price: { cmp: 35.8, at_filing: 25.5 } as never });
  const one = buildWarrantRegister([l('2026-11-23', 45)], NOW)[0];
  assert.equal(one.issuePrice, 45); assert.equal(one.premiumAtIssuePct, null); assert.equal(one.verdict, 'RISK');
  assert.equal(buildWarrantRegister([l('2026-11-23', 45), l('2026-11-24', 25)], NOW)[0].issuePrice, null);
});
