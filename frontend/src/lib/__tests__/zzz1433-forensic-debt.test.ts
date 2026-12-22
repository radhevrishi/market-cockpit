// zzz1433 — "no debt line found" was read as "no debt" (Ford, $1.25 billion interest, passed its debt checks), and debt filed only
// under the name of the instrument (convertible notes, bank loans) stayed unknown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betterForensic, forensicFromFacts } from '../screener/forensic-facts';
import { forensicYears, type FrameData } from '../screener/sec-assemble';
import { FACTS } from './fixtures/zzz1426-facts';

const M = 1e6, Y = ['2025', '2024', '2023'];
const at = (v: Array<number | null>) => ({ units: { USD: v.flatMap((x, i) => (x == null ? [] : [{ end: `${Y[i]}-12-31`, val: x * M, filed: `${+Y[i] + 1}-02-20`, form: '10-K' }])) } });
const year = (v: number[]) => ({ units: { USD: v.map((x, i) => ({ start: `${Y[i]}-01-01`, end: `${Y[i]}-12-31`, val: x * M, filed: `${+Y[i] + 1}-02-20`, form: '10-K' })) } });
const debt = (lines: object) => forensicFromFacts({ facts: { 'us-gaap': { ...FACTS.none.facts['us-gaap'], ...lines } } })!.years.map((y) => y!.debt);

test('zzz1433 debt filed by instrument is added up, each kind once, the same way every year', () => {
  assert.deepEqual(debt({ ConvertibleDebtNoncurrent: at([200, 150, 0]), ConvertibleDebtCurrent: at([50, 0, 0]), ConvertibleDebt: at([250, 150, 0]), LongTermLineOfCredit: at([30, 20, 10]) }), [280, 170, 10]);
  assert.deepEqual(debt({ DebtInstrumentCarryingAmount: at([260, 160, 40]), ConvertibleDebtNoncurrent: at([200, 150, 0]) }), [260, 160, 40]);
  // a standard debt line stays the first choice; more debt than liabilities (500) = the lines overlap, unknown
  assert.deepEqual(debt({ LongTermDebtNoncurrent: at([300, 280, 260]), ConvertibleDebt: at([90, 90, 90]) }), [300, 280, 260]);
  assert.equal(debt({ SeniorLongTermNotes: at([400, 1, 1]), NotesPayable: at([400, 1, 1]) })[0], null);
});
test('zzz1433 no debt line: a real interest bill means unknown, a tiny one means no debt', () => {
  assert.equal(debt({ InterestExpense: year([40, 40, 40]) })[0], null);
  assert.equal(debt({ InterestExpense: year([0.5, 0.5, 0.5]) })[0], 0);
  // cash-flow lines about debt do not say that debt is still owed
  assert.equal(debt({ RepaymentsOfDebt: year([10, 10, 10]) })[0], 0);
});
test('zzz1433 SEC frames that only assume "no debt" say so and never beat the company file', () => {
  const v = (x: number) => ({ 1: { v: x * M } });
  const fd = { Assets: { CY2025Q4I: v(1000) }, NetIncomeLoss: { CY2025: v(50) } } as unknown as FrameData;
  const y = forensicYears(fd, 1, 'CY2025', 'CY2025Q4I')[0]!;
  assert.equal(y.debt, 0); assert.equal(y.debtAssumed, true);
  const filed = forensicYears({ ...fd, LongTermDebt: { CY2025Q4I: v(100) } } as unknown as FrameData, 1, 'CY2025', 'CY2025Q4I')[0]!;
  assert.equal(filed.debtAssumed, undefined);
  const frames = { at: '2025-12-31', years: [y], n: 12 }, file = { at: '2025-12-31', years: [{ ...y, debt: null }], n: 8 };
  assert.equal(betterForensic(frames, file, (x) => x.n), file);
  assert.equal(betterForensic({ ...frames, years: [filed] }, file, (x) => x.n)!.n, 12);
  assert.ok(forensicFromFacts(FACTS.none)!.years.every((x) => !x || !('debtAssumed' in x)));
});
