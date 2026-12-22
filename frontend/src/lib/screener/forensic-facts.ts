// zzz1426 — yearly accounts for the forensic score from ONE company's own SEC file (companyfacts), for the companies SEC's
// "frames" leave out or leave half empty: foreign companies (IFRS accounts, euros / Canadian dollars / yen …), companies without
// sales, partnerships, new holding companies, odd year-ends. Pure: the build downloads the file (lib/screener/us-build.ts).
// Nothing is estimated: a line that is not filed stays unknown, and the same rules as for every other company turn the lines into a year.
import type { FrYear } from '../forensic-risk';
import { forensicYears, type FrameData } from './sec-assemble';

export const FORENSIC_FACTS_VERSION = 1;
/** What is stored per company (screener_store, kind 'frc'). `cur` = the currency of the figures (millions). */
export interface FrFacts { ver: number; read: string; at: string | null; cur: string | null; years: Array<FrYear | null> }

/** The company moved to a new SEC number; its yearly accounts are still under the old one (both checked on SEC's site). */
export const OLD_CIK: Record<string, number> = { XOM: 34088, SYY: 96021 };

interface Fact { start?: string; end: string; val: number; filed?: string; form?: string }
type Units = Record<string, Fact[]>;

// our line → the names it is filed under. All names inside a group go to the reader under the first name; a later group is used only
// when no name of the earlier groups is filed for that date.
const same = (...c: string[]) => c.map((x) => [x]);
const GAAP: Array<[line: string, names: string[][]]> = [
  ['Assets', same('Assets', 'LiabilitiesAndStockholdersEquity')],
  ['Liabilities', same('Liabilities')],
  ['StockholdersEquity', same('StockholdersEquity')],
  ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', same('StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest', 'PartnersCapital', 'MembersEquity', 'LimitedLiabilityCompanyLLCMembersEquityIncludingPortionAttributableToNoncontrollingInterest')],
  ['NetIncomeLoss', same('NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLoss')],
  ['OperatingIncomeLoss', same('OperatingIncomeLoss')],
  ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', [['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments']]],
  ['InterestExpense', same('InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt', 'InterestAndDebtExpense', 'InterestExpenseOperating', 'InterestPaidNet', 'InterestPaid')],
  ['DepreciationDepletionAndAmortization', same('DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'Depreciation')],
  ['NetCashProvidedByUsedInOperatingActivities', same('NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations')],
  ['PaymentsToAcquirePropertyPlantAndEquipment', same('PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets', 'PaymentsToAcquireOtherPropertyPlantAndEquipment', 'PaymentsForCapitalImprovements', 'PaymentsToAcquireMachineryAndEquipment', 'PaymentsToAcquireOilAndGasPropertyAndEquipment')],
  ...['LongTermDebt', 'LongTermDebtNoncurrent', 'LongTermDebtCurrent', 'DebtCurrent', 'ShortTermBorrowings', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermDebtAndCapitalLeaseObligationsCurrent',
    'CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash', 'CashCashEquivalentsAndShortTermInvestments', 'ShortTermInvestments', 'MarketableSecuritiesCurrent',
    'AvailableForSaleSecuritiesDebtSecuritiesCurrent', 'AssetsCurrent', 'LiabilitiesCurrent'].map((c): [string, string[][]] => [c, [[c]]]),
];
const IFRS: Array<[string, string[][]]> = [
  ['Assets', same('Assets', 'EquityAndLiabilities')], ['Liabilities', same('Liabilities')],
  ['StockholdersEquity', same('EquityAttributableToOwnersOfParent')], ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', same('Equity')],
  ['NetIncomeLoss', same('ProfitLossAttributableToOwnersOfParent', 'ProfitLoss')],
  ['OperatingIncomeLoss', same('ProfitLossFromOperatingActivities')],
  ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', same('ProfitLossBeforeTax')],
  ['InterestExpense', same('InterestExpense', 'InterestExpenseOnBorrowings', 'FinanceCosts', 'InterestPaidClassifiedAsOperatingActivities', 'InterestPaidClassifiedAsFinancingActivities')],
  ['DepreciationDepletionAndAmortization', same('DepreciationAndAmortisationExpense', 'AdjustmentsForDepreciationAndAmortisationExpense', 'DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss', 'AdjustmentsForDepreciationExpense', 'DepreciationExpense')],
  ['NetCashProvidedByUsedInOperatingActivities', same('CashFlowsFromUsedInOperatingActivities', 'CashFlowsFromUsedInOperatingActivitiesContinuingOperations')],
  ['PaymentsToAcquirePropertyPlantAndEquipment', same('PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 'PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets')],
  ['LongTermDebt', same('Borrowings')], ['LongTermDebtNoncurrent', same('LongtermBorrowings')],
  ['DebtCurrent', same('CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings')], ['LongTermDebtCurrent', same('CurrentPortionOfLongtermBorrowings')], ['ShortTermBorrowings', same('ShorttermBorrowings')],
  ['CashAndCashEquivalentsAtCarryingValue', same('CashAndCashEquivalents')], ['ShortTermInvestments', same('CurrentInvestments')],
  ['AssetsCurrent', same('CurrentAssets')], ['LiabilitiesCurrent', same('CurrentLiabilities')],
];
/** a line of this name with an amount means the company does owe money, even when none of our debt lines is filed */
const OWES = /^(?!.*(?:Issuance|Fair|Unamortized|Discount|Maximum|Capacity|Remaining|Face|Receivable|Securities|Maturit|Extinguish|Lease)).*(?:Debt|Borrowings|NotesPayable|LoansPayable|LineOfCredit|ConvertibleNotes|SeniorNotes|SecuredDebt|Bonds)/;
const DAY = 86_400_000;
const span = (f: Fact) => (f.start ? (Date.parse(f.end) - Date.parse(f.start)) / DAY : 0);
const isYear = (f: Fact) => { const d = span(f); return d > 340 && d < 385; };
const near = (a: string, b: string, d = 10) => Math.abs(Date.parse(a) - Date.parse(b)) <= d * DAY;

/** Pure: SEC companyfacts → up to three fiscal years (newest first) in one accounting standard and one currency; null when the file holds no full year. */
export function forensicFromFacts(j: any): Pick<FrFacts, 'at' | 'cur' | 'years'> | null {
  let best: { ends: string[]; tax: any; ifrs: boolean; cur: string } | null = null;
  for (const [name, profit] of [['us-gaap', ['NetIncomeLoss', 'ProfitLoss', 'NetCashProvidedByUsedInOperatingActivities']], ['ifrs-full', ['ProfitLoss', 'CashFlowsFromUsedInOperatingActivities', 'ProfitLossBeforeTax']]] as const) {
    const tax = j?.facts?.[name];
    const assets: Units = tax?.Assets?.units || {};
    for (const cur of Object.keys(assets)) {
      const at = new Set(assets[cur].map((f) => f.end));
      // a fiscal year-end = the end of a full year of profit or cash flow that also has a balance sheet
      const years = [...new Set(profit.flatMap((c) => ((tax[c]?.units?.[cur] || []) as Fact[]).filter((f) => isYear(f) && at.has(f.end)).map((f) => f.end)))].sort().reverse();
      if (!years.length) continue;
      // a trailing twelve months in a quarterly report is not a fiscal year: keep the year-ends that repeat the filed annual report's date
      const filed = new Set(((tax.Assets.units[cur]) as Fact[]).filter((f) => /^(10-K|20-F|40-F)/.test(f.form || '')).map((f) => f.end));
      const ends = years.filter((e) => !filed.size || filed.has(e));
      if (!ends.length) continue;
      // newest year wins; for the same year the currency / standard with more years (some companies add dollars for the last year only)
      if (!best || ends[0] > best.ends[0] || (ends[0] === best.ends[0] && ends.length > best.ends.length)) best = { ends, tax, ifrs: name === 'ifrs-full', cur };
    }
  }
  if (!best) return null;
  const { tax, cur, ifrs } = best, at = best.ends[0];
  const back = (n: number) => { const d = new Date(`${at}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - n); const t = d.toISOString().slice(0, 10); return n ? best!.ends.find((e) => near(e, t)) ?? null : at; };
  const ends = [back(0), back(1), back(2)];
  const pick = (concept: string, end: string): number | null => {
    const all = ((tax[concept]?.units?.[cur] || []) as Fact[]).filter((f) => f.end === end && (!f.start || isYear(f)) && Number.isFinite(f.val));
    // the newest filing's figure (a restated year replaces the first one)
    return all.length ? all.reduce((a, b) => ((b.filed || '') >= (a.filed || '') ? b : a)).val : null;
  };
  const fd: FrameData = {};
  const Y = ['CY2003', 'CY2002', 'CY2001'], I = ['CY2003Q4I', 'CY2002Q4I', 'CY2001Q4I'];   // stand-in labels: the reader steps back a year at a time
  const flow = new Set(['NetIncomeLoss', 'OperatingIncomeLoss', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'InterestExpense', 'DepreciationDepletionAndAmortization', 'NetCashProvidedByUsedInOperatingActivities', 'PaymentsToAcquirePropertyPlantAndEquipment']);
  ends.forEach((end, k) => {
    if (!end) return;
    for (const [line, groups] of ifrs ? IFRS : GAAP) {
      for (const g of groups) {
        const v = g.map((c) => pick(c, end)).find((x) => x != null);
        if (v != null) { ((fd[line] ||= {})[flow.has(line) ? Y[k] : I[k]] ||= {})[1] = { v }; break; }
      }
    }
  });
  const debtLines = ['LongTermDebt', 'LongTermDebtNoncurrent', 'LongTermDebtCurrent', 'DebtCurrent', 'ShortTermBorrowings', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermDebtAndCapitalLeaseObligationsCurrent'];
  const years = forensicYears(fd, 1, Y[0], I[0]).map((y, k) => {
    if (!y || !ends[k]) return null;
    // "no debt" only when nothing in the file says otherwise
    const filed = debtLines.some((c) => fd[c]?.[I[k]]?.[1]);
    if (y.debt === 0 && !filed && (ifrs || Object.keys(tax).some((c) => OWES.test(c) && !!pick(c, ends[k]!)))) return { ...y, debt: null };
    return y;
  });
  return { at, cur, years };
}

/** Pure: which reading of the accounts to score. The newer year wins; for the same year the one with more checks known (frames on a tie). */
export function betterForensic<T extends { at: string | null }>(frames: T | null, file: T | null, known: (x: T) => number): T | null {
  if (!frames?.at || !file?.at) return file?.at ? file : frames;
  const d = (Date.parse(file.at) - Date.parse(frames.at)) / DAY;
  if (Math.abs(d) > 30) return d > 0 ? file : frames;
  return known(file) > known(frames) ? file : frames;
}
/** Pure: is a company's own file worth reading now? At most every two weeks, at once after a rule change. */
export const factsDue = (c: Pick<FrFacts, 'ver' | 'read'> | undefined, now = Date.now()): boolean => !c || c.ver !== FORENSIC_FACTS_VERSION || now - Date.parse(c.read) > 14 * DAY;
/** Pure: market cap ($ million) in the currency of the accounts; null (= that check is not read) without a rate. */
export function capIn(mc: number | null, cur: string | null | undefined, usdPer: ReadonlyMap<string, number>): number | null {
  if (mc == null || !cur || cur === 'USD') return mc;
  const r = usdPer.get(cur);
  return r ? mc / r : null;
}
