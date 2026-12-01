// zzz1313 — CAPEX TRACKER WITHOUT UPLOADS. The capex engine (app/(dashboard)/capex-tracker) was built for the screener.in Excel
// "Data Sheet". Our own stock-screener build already keeps every India company's screener.in page (screener_store, kind 'fund',
// InRaw tables: yearly P&L, balance sheet, cash flow, ratios). This file lays those tables out as a Data Sheet and runs the SAME
// parser (parseScreenerWorkbook), so every tab — Scoreboard, Decision Board, Multibagger, Turnaround, Forensics, Verdict — works
// for all companies automatically. An uploaded file for a company still wins, field by field (the page merges).
//
// What the stored page does not have is left empty (the engine excludes a missing input and says so):
//   yearly prices (P/E vs its own history), dividends, cash from financing, raw-material cost.
// Worked out, not printed on the page (marked in 'Auto Notes'):
//   receivables = debtor days × sales ÷ 365; inventory = inventory days × cost of goods ÷ 365 (cost = sales × COGS %, else sales);
//   shares = latest net profit ÷ EPS, trend from equity capital (bonus issues taken out); tax = profit before tax × tax %.
import { parseScreenerWorkbook } from '@/app/(dashboard)/capex-tracker/helpers3';
import type { Row } from '@/app/(dashboard)/capex-tracker/types';

type Table = { headers: string[]; rows: Record<string, (number | null)[]> } | null | undefined;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const LAST_DAY: Record<string, string> = { '01': '31', '02': '28', '03': '31', '04': '30', '05': '31', '06': '30', '07': '31', '08': '31', '09': '30', '10': '31', '11': '30', '12': '31' };

/** "Mar 2026" → "2026-03-31"; anything else (TTM, blanks) → null. */
export function periodDate(h: string): string | null {
  const m = /^([A-Za-z]{3})\w*\s+(\d{4})$/.exec(String(h || '').trim());
  if (!m) return null;
  const mm = MON[m[1].toLowerCase()];
  return mm ? `${m[2]}-${mm}-${LAST_DAY[mm]}` : null;
}

function rowOf(t: Table, ...labels: string[]): (number | null)[] | null {
  if (!t) return null;
  for (const l of labels) { const k = Object.keys(t.rows).find((x) => norm(x) === norm(l)); if (k) return t.rows[k]; }
  return null;
}

/** The yearly columns shared by the tables: balance-sheet dates first (no TTM there), P&L dates added. Oldest first. */
function yearAxis(T: Record<string, Table>): string[] {
  const set = new Set<string>();
  for (const t of [T.bs, T.a, T.cf]) for (const h of t?.headers || []) { const d = periodDate(h); if (d) set.add(d); }
  return [...set].sort();
}
/** One table row laid on the shared year axis. */
function onAxis(t: Table, axis: string[], ...labels: string[]): (number | null)[] {
  const r = rowOf(t, ...labels);
  if (!t || !r) return axis.map(() => null);
  const byDate = new Map<string, number | null>();
  t.headers.forEach((h, i) => { const d = periodDate(h); if (d) byDate.set(d, fin(r[i]) ? (r[i] as number) : null); });
  return axis.map((d) => (byDate.has(d) ? byDate.get(d)! : null));
}

/** Share count by year. Net profit ÷ EPS is too noisy for a trend (consolidated profit includes minority interest; old EPS is
 *  not adjusted for bonus issues), so the TREND follows equity capital: a year where equity capital rose while reserves fell by
 *  about as much is a bonus issue and is taken out (earlier years are scaled up). The LEVEL is the latest net profit ÷ EPS.
 *  A split changes neither line, so it never shows as dilution. */
export function shareSeries(axis: string[], np: (number | null)[], eps: (number | null)[], eq: (number | null)[], res: (number | null)[]): (number | null)[] {
  let level: number | null = null;
  for (let i = axis.length - 1; i >= 0 && level === null; i--) {
    const n = np[i], e = eps[i];
    if (fin(n) && fin(e) && e !== 0 && n / e > 0) level = n / e;
  }
  const idx: (number | null)[] = axis.map(() => null);
  let last = -1;
  for (let i = axis.length - 1; i >= 0; i--) if (fin(eq[i]) && (eq[i] as number) > 0) { last = i; break; }
  if (level === null || last < 0) return idx;
  let factor = 1; // equity-capital units → share units for year i, built from the latest year back
  idx[last] = level;
  let next = last;
  for (let i = last - 1; i >= 0; i--) {
    const e0 = eq[i], e1 = eq[next];
    if (!fin(e0) || e0 <= 0 || !fin(e1)) continue;
    const dEq = e1 - e0, r0 = res[i], r1 = res[next];
    // the year's profit lands in reserves too, so a bonus shows as reserves growing LESS than profit by about the equity rise
    const pr = fin(np[next]) ? (np[next] as number) : 0;
    const bonus = dEq > 0 && fin(r0) && fin(r1) && r1 - r0 - Math.max(0, pr) <= -0.8 * dEq;
    factor *= bonus ? 1 : e0 / e1;
    idx[i] = level * factor;
    next = i;
  }
  return idx;
}

/** The screener.in Data Sheet, as an array of rows, from a stored page. Null when the page has no yearly sales. */
export function dataSheetFromRaw(raw: any, name: string): { aoa: any[][]; notes: string[] } | null {
  const T = raw?.T || {};
  const axis = yearAxis(T);
  if (axis.length < 3) return null;
  const notes: string[] = [];
  const sales = onAxis(T.a, axis, 'Sales', 'Revenue');
  if (!sales.some(fin)) return null;
  const pbt = onAxis(T.a, axis, 'Profit before tax');
  const taxPct = onAxis(T.a, axis, 'Tax %');
  const np = onAxis(T.a, axis, 'Net Profit');
  const eps = onAxis(T.a, axis, 'EPS in Rs');
  const tax = axis.map((_, i) => (fin(pbt[i]) && fin(taxPct[i]) ? Math.round((pbt[i] as number) * (taxPct[i] as number)) / 100 : null));
  const shares = shareSeries(axis, np, eps, onAxis(T.bs, axis, 'Equity Capital'), onAxis(T.bs, axis, 'Reserves'));
  if (shares.some(fin)) notes.push('share count follows equity capital (bonus issues taken out)');
  const debtorDays = onAxis(T.r, axis, 'Debtor Days');
  const invDays = onAxis(T.r, axis, 'Inventory Days');
  // cost of goods %, and cash, are kept per period header ('Mar 2026' → value) on the stored page
  const byPeriod = (rec: any): Map<string, number> => { const m = new Map<string, number>(); for (const [h, v] of Object.entries(rec || {})) { const d = periodDate(h); if (d && fin(v)) m.set(d, v); } return m; };
  const cogsBy = byPeriod(raw?.cogsA), cashBy = byPeriod(raw?.cash);
  const cogsAt = (i: number) => { const c = cogsBy.get(axis[i]); return fin(c) && c > 0 && c < 100 ? c / 100 : null; };
  const cogsShare = [...cogsBy.values()].some((c) => c > 0 && c < 100) ? 1 : null;
  const recv = axis.map((_, i) => (fin(debtorDays[i]) && fin(sales[i]) ? Math.round(((debtorDays[i] as number) * (sales[i] as number)) / 365) : null));
  const inv = axis.map((_, i) => (fin(invDays[i]) && fin(sales[i]) ? Math.round(((invDays[i] as number) * (sales[i] as number) * (cogsAt(i) ?? 1)) / 365) : null));
  if (recv.some(fin)) notes.push('receivables worked out from debtor days');
  if (inv.some(fin)) notes.push(`inventory worked out from inventory days${cogsShare ? '' : ' (on sales — cost of goods not known, so a little high)'}`);
  // net block: "Net Block" on older pages; newer pages print "Fixed Assets" (net of depreciation, CWIP shown apart)
  const nb = onAxis(T.bs, axis, 'Net Block', 'Fixed Assets');
  const cwip = onAxis(T.bs, axis, 'CWIP', 'Capital Work in Progress');
  const cash = axis.map((d) => (cashBy.has(d) ? cashBy.get(d)! : null));
  const dateRow = axis.map((d) => d);
  const L = (label: string, vals: (number | string | null)[]) => [label, ...vals];
  const aoa: any[][] = [
    ['COMPANY NAME', name],
    ['PROFIT & LOSS'],
    L('Report Date', dateRow),
    L('Sales', sales),
    L('Other Income', onAxis(T.a, axis, 'Other Income')),
    L('Depreciation', onAxis(T.a, axis, 'Depreciation')),
    L('Interest', onAxis(T.a, axis, 'Interest')),
    L('Profit before tax', pbt),
    L('Tax', tax),
    L('Net profit', np),
    ['Quarters'],
    ['BALANCE SHEET'],
    L('Report Date', dateRow),
    L('Equity Share Capital', onAxis(T.bs, axis, 'Equity Capital')),
    L('Reserves', onAxis(T.bs, axis, 'Reserves')),
    L('Borrowings', onAxis(T.bs, axis, 'Borrowings', 'Borrowing')),
    L('Other Liabilities', onAxis(T.bs, axis, 'Other Liabilities')),
    L('Net Block', nb),
    L('Capital Work in Progress', cwip),
    L('Investments', onAxis(T.bs, axis, 'Investments')),
    L('Other Assets', onAxis(T.bs, axis, 'Other Assets')),
    L('Receivables', recv),
    L('Inventory', inv),
    L('Cash & Bank', cash),
    ['CASH FLOW:'],
    L('Report Date', dateRow),
    L('Cash from Operating Activity', onAxis(T.cf, axis, 'Cash from Operating Activity')),
    L('Cash from Investing Activity', onAxis(T.cf, axis, 'Cash from Investing Activity')),
    ['PRICE:'],
    ['DERIVED:'],
    L('Adjusted Equity Shares in Cr', shares),
    ['MARKET CAPITALIZATION', fin(raw?.mcapCr) ? raw.mcapCr : null],
  ];
  return { aoa, notes };
}

/** A capex-engine row for one company from its stored page, or null. */
export function autoRowFromRaw(raw: any, ticker: string): Row | null {
  const name = String(raw?.name || ticker).trim();
  const sheet = dataSheetFromRaw(raw, name);
  if (!sheet) return null;
  const fakeXLSX = { utils: { sheet_to_json: () => sheet.aoa } };
  const fakeWb = { SheetNames: ['Data Sheet'], Sheets: { 'Data Sheet': {} } };
  const row = parseScreenerWorkbook(fakeXLSX, fakeWb, name);
  if (!row) return null;
  row['Ticker'] = ticker;
  if (raw?.sector) row['Sector'] = String(raw.sector);
  if (raw?.industry) row['Industry'] = String(raw.industry);
  if (fin(raw?.mcapCr)) row['Market Cap Cr'] = String(Math.round(raw.mcapCr));
  if (fin(raw?.shp?.prom)) row['Promoter Holding %'] = String(raw.shp.prom);
  row['Source'] = 'auto';
  row['Auto Notes'] = ['from our stored screener.in page — no upload needed', ...sheet.notes, 'yearly prices, dividends and cash from financing are not on the stored page'].join(' · ');
  return row;
}

/** Which companies are worth a capex row: a project on the capex news list, or the company's own figures show a build
 *  (work in progress ≥ 15% of plant, plant up 30%+ in a year, or capex speeding up 1.6×). Small / mid only (≤ ₹30,000 Cr). */
export function capexWorthy(row: Row, onNews: boolean): boolean {
  const mc = Number(row['Market Cap Cr']);
  if (Number.isFinite(mc) && mc > 30_000) return false;
  // zzz1316 — lenders, AMCs, brokers, insurers and holding companies do not build plants (ABSLAMC had topped the Scoreboard)
  if (/\b(bank|banks|banking|nbfc|non[- ]banking|financ\w*|lending|microfinance|insurance|asset management|broking|stock ?broker|capital markets?|holding compan\w*|investment compan\w*)\b/i.test(`${row['Industry'] || ''} ${row['Sector'] || ''}`)) return false;
  if (onNews) return true;
  const cwip = Number(row['CWIP/NetBlock %']), nbG = Number(row['NB Growth %']), acc = Number(row['Capex Accel x']), cs = Number(row['Capex/Sales %']);
  const building = (Number.isFinite(cwip) && cwip >= 15) || (Number.isFinite(nbG) && nbG >= 30) || (Number.isFinite(acc) && acc >= 1.6);
  return building && Number.isFinite(cs) && cs >= 4;
}
