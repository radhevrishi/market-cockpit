import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namesOtherCompany, dropOtherCompany } from '../filing-leak';
import { pitEvents } from '../command-center/event-feed';

const LT = 'Larsen &amp; Toubro Limited has informed the Exchange about Bagging/Receiving of orders/contracts';
test('another company named as the filer is dropped (with and without the own name)', () => {
  assert.equal(namesOtherCompany(LT, 'Uttam Sugar Mills Limited', 'UTTAMSUGAR'), true);
  assert.equal(namesOtherCompany(LT, null, 'UTTAMSUGAR'), true);
  assert.equal(namesOtherCompany(LT, 'Larsen & Toubro Ltd', 'LT'), false);
  assert.equal(namesOtherCompany('Uttam Sugar Mills Limited has informed the Exchange about …', null, 'UTTAMSUGAR'), false);
  assert.equal(namesOtherCompany('Tata Consultancy Services Limited has informed the Exchange', null, 'TCS'), false);
  assert.equal(namesOtherCompany('Mahindra & Mahindra Limited has informed the Exchange', null, 'M&M'), false);
  assert.equal(namesOtherCompany('Order / contract received', null, 'UTTAMSUGAR'), false);
  const { kept, dropped } = dropOtherCompany([{ title: LT }, { title: 'Results filed' }], 'Uttam Sugar Mills Limited', 'UTTAMSUGAR');
  assert.equal(kept.length, 1); assert.equal(dropped.length, 1);
});

test('NSE insider-trading rows → one INSIDER event per day and direction', () => {
  const rows = [
    { symbol: 'ABC', acqName: 'X Holdings', personCategory: 'Promoter Group', secType: 'Equity Shares', secAcq: '100000', secVal: '25000000', tdpTransactionType: 'Buy', acqMode: 'Market Purchase', acqfromDt: '02-Dec-2026', date: '03-Dec-2026 18:10' },
    { symbol: 'ABC', acqName: 'Y', personCategory: 'Promoters', secType: 'Equity Shares', secAcq: '50000', secVal: '12500000', tdpTransactionType: 'Buy', acqMode: 'Market Purchase', date: '03-Dec-2026 19:00' },
    { symbol: 'ABC', acqName: 'Z', personCategory: 'Employees/Designated Employees', secType: 'Equity Shares', secAcq: '10', secVal: '2000', tdpTransactionType: 'Sell', acqMode: 'Market Sale', date: '05-Dec-2026 10:00' },
    { symbol: 'ABC', acqName: 'G', personCategory: 'Promoter Group', secType: 'Equity Shares', secAcq: '500', tdpTransactionType: 'Buy', acqMode: 'Inter-se-Transfer', date: '04-Dec-2026 10:00' },
  ];
  const ev = pitEvents(rows, 'ABC', '2026-01-01', '2026-12-31');
  const buy = ev.find((e) => e.date === '2026-12-03')!;
  assert.match(buy.title, /^Promoter group bought 1\.5 lakh shares \(₹3\.8 Cr\) · market purchase/);
  assert.equal(buy.tone, 'pos'); assert.equal(buy.importance, 2); assert.equal(buy.kind, 'INSIDER');
  assert.equal(ev.find((e) => e.date === '2026-12-05')!.importance, 1);
  assert.equal(ev.find((e) => e.date === '2026-12-04')!.importance, 0);
});
