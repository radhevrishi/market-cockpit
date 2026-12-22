// Made-up companies in the exact shape of SEC's companyfacts files.
const M = 1e6, Y = ['2025', '2024', '2023'];
const inst = (cur: string, v: number[], form = '10-K') => ({ units: { [cur]: v.map((x, i) => ({ end: `${Y[i]}-12-31`, val: x * M, filed: `${+Y[i] + 1}-02-20`, form })) } });
const flow = (cur: string, v: number[], extra: object[] = [], form = '10-K') => ({ units: { [cur]: [...v.map((x, i) => ({ start: `${Y[i]}-01-01`, end: `${Y[i]}-12-31`, val: x * M, filed: `${+Y[i] + 1}-02-20`, form })), ...extra] } });
const usd = {
  Assets: { units: { USD: [...inst('USD', [1000, 900, 800]).units.USD, { end: '2026-09-30', val: 1100 * M, filed: '2026-11-01', form: '10-Q' }] } },
  StockholdersEquity: inst('USD', [500, 450, 400]),
  NetIncomeLoss: flow('USD', [60, 50, 40], [
    { start: '2024-01-01', end: '2024-12-31', val: 45 * M, filed: '2026-02-20', form: '10-K' },
    { start: '2025-10-01', end: '2026-09-30', val: 70 * M, filed: '2026-11-01', form: '10-Q' }]),
  NetCashProvidedByUsedInOperatingActivities: flow('USD', [100, 90, 80]), PaymentsToAcquirePropertyPlantAndEquipment: flow('USD', [30, 30, 30]),
};
export const FACTS = {
  gaap: { facts: { 'us-gaap': { ...usd, LongTermDebtNoncurrent: inst('USD', [300, 280, 260]) } } },
  odd: { facts: { 'us-gaap': { ...usd, OtherNotesPayable: inst('USD', [90, 80, 70]) } } },
  none: { facts: { 'us-gaap': usd } },
  ifrs: { facts: { 'ifrs-full': {
    Assets: inst('EUR', [1000, 900, 800], '20-F'), Equity: inst('EUR', [400, 380, 360], '20-F'), Borrowings: inst('EUR', [200, 190, 180], '20-F'),
    ProfitLoss: flow('EUR', [60, 50, 40], [], '20-F'), CashFlowsFromUsedInOperatingActivities: flow('EUR', [100, 90, 80], [], '20-F') } } },
};
