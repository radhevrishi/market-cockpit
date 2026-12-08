// zzz1335 — gathers the Command Center results table inputs (lib/command-center/results-table, pure).
//   India: the stored screener.in page (screener_store 'fund': quarterly + yearly profit & loss, yearly balance sheet).
//          EBITDA = screener.in's "Operating Profit" (before other income, interest, depreciation, tax).
//   USA:   SEC company facts (10-Q / 10-K). EBITDA = operating income + depreciation & amortisation where filed.
// Prices for the valuations: daily closes (India adjusted for unadjusted demergers). Memo 30 min per company.
import { buildResults, shortLabel, type BalanceIn, type PeriodIn, type ResultRow } from './results-table';
import { quartersFromFacts, type SecFact } from '../screener/fcf-ttm';

export interface ResultsPayload {
  ok: boolean; market: 'IN' | 'US'; ticker: string; error?: string;
  name: string | null; sector: string | null; industry: string | null;
  unit: string;                                // '₹ Cr' / '$ M'
  head: { mcap: number | null; freeFloat: number | null; roe: number | null; de: number | null; pe: number | null; ps: number | null; pb: number | null; evEbitda: number | null; price: number | null };
  quarters: ResultRow[]; years: ResultRow[];
  notes: string[]; source: string; builtAt: string;
}

const MEMO = new Map<string, { at: number; v: ResultsPayload }>();
const TTL = 30 * 60_000;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const MON: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const endOf = (h: string): string | null => {
  const m = /^([A-Z][a-z]{2}) (\d{4})(?:\s*\(S\))?$/.exec(String(h).trim());   // zzz1339: '(S)' = screener.in's standalone year
  if (!m || !MON[m[1]]) return null;
  return new Date(Date.UTC(Number(m[2]), Number(MON[m[1]]), 0)).toISOString().slice(0, 10);   // last day of that month
};
type Table = { headers: string[]; rows: Record<string, (number | null)[]> };
const rowOf = (t: Table | null | undefined, ...labels: string[]): (number | null)[] | null => {
  if (!t?.rows) return null;
  for (const l of labels) { const k = Object.keys(t.rows).find((x) => x.replace(/\s+/g, ' ').trim().toLowerCase() === l.toLowerCase()); if (k) return t.rows[k]; }
  return null;
};
const at = (r: (number | null)[] | null, i: number) => (r && fin(r[i]) ? (r[i] as number) : null);

function inPeriods(t: Table | null, kind: 'Q' | 'Y'): PeriodIn[] {
  if (!t?.headers?.length) return [];
  const s = rowOf(t, 'Sales', 'Revenue'), op = rowOf(t, 'Operating Profit', 'Financing Profit'), np = rowOf(t, 'Net Profit', 'Profit after tax'), eps = rowOf(t, 'EPS in Rs', 'EPS');
  const out: PeriodIn[] = [];
  t.headers.forEach((h, i) => {
    const e = endOf(h); if (!e) return;
    out.push({ end: e, label: shortLabel(e, kind, 3) + (/\(S\)/.test(h) ? ' S' : ''), sales: at(s, i), ebitda: at(op, i), pat: at(np, i), eps: at(eps, i) });
  });
  return out;
}

async function snapRow(m: 'IN' | 'US', t: string): Promise<any | null> {
  try {
    const { getSnapshot } = await import('../screener/snapshot-cache');
    const s = await getSnapshot(m);
    return (s?.rows || []).find((r: any) => String(r?.t).toUpperCase() === t) ?? null;
  } catch { return null; }
}

async function priceFn(m: 'IN' | 'US', t: string): Promise<{ at: (end: string) => number | null; now: number | null }> {
  const { getDailySeries } = await import('../chart-data');
  let s = await getDailySeries(m, t, '10y').catch(() => null);
  if (m === 'IN' && (!s || s.bars.length < 250)) { const b = await getDailySeries(m, t, '10y', 'BSE').catch(() => null); if (b && b.bars.length > (s?.bars.length ?? 0)) s = b; }
  if (!s?.bars?.length) return { at: () => null, now: null };
  let bars = s.bars;
  if (m === 'IN') {
    const { fillIndiaFromBhav } = await import('../india-bhav-fill');
    const { adjustIndiaGaps } = await import('../exit-rule');
    bars = adjustIndiaGaps((await fillIndiaFromBhav(bars, t)).bars).bars;
  }
  const days = bars.map((b) => new Date(b.t).toISOString().slice(0, 10));
  return {
    now: bars[bars.length - 1].c,
    at: (end: string) => {
      let lo = 0, hi = days.length - 1, ans = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid] <= end) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
      if (ans < 0) return null;
      return Date.parse(end) - Date.parse(days[ans]) > 12 * 86_400_000 ? null : bars[ans].c;   // no price near that date
    },
  };
}

async function buildIn(t: string): Promise<ResultsPayload> {
  const { dbQuery } = await import('../db');
  const r = await dbQuery<{ payload: any }>(`SELECT payload FROM screener_store WHERE market = 'IN' AND ticker = $1 AND kind = 'fund'`, [t]).catch(() => []);
  let raw = r[0]?.payload?.raw ?? null;
  const basis: string = r[0]?.payload?.basis ?? 'consolidated';
  const notes: string[] = [];
  if (!raw) {
    const { readCompany } = await import('../screener/in-build');
    const got: any = await Promise.race([readCompany(t), new Promise((res) => setTimeout(() => res(null), 25_000))]);
    raw = got?.raw ?? null;
  }
  const row = await snapRow('IN', t);
  const empty: ResultsPayload = { ok: false, market: 'IN', ticker: t, error: 'No results stored for this company yet', name: row?.n ?? null, sector: row?.sec ?? null, industry: row?.ind ?? null, unit: '₹ Cr',
    head: { mcap: row?.mc ?? null, freeFloat: null, roe: null, de: null, pe: null, ps: null, pb: null, evEbitda: null, price: row?.px ?? null }, quarters: [], years: [], notes, source: '', builtAt: new Date().toISOString() };
  if (!raw) return empty;
  const Q: Table | null = raw?.T?.q ?? null, A: Table | null = raw?.T?.a ?? null, BS: Table | null = raw?.T?.bs ?? null;
  const qs = inPeriods(Q, 'Q'), ys = inPeriods(A, 'Y');
  // zzz1338b — screener.in's consolidated tables can skip years (CUPID: no consolidated Mar 2022 – Sep 2023, so the quarters jumped
  // from Dec-21 to Dec-23 and every year-ago growth was blank). Fill the missing periods from the company's standalone page,
  // marked "S" as screener.in marks them.
  const gappy = (ps: PeriodIn[], days: number) => ps.some((p, i) => i > 0 && Date.parse(p.end) - Date.parse(ps[i - 1].end) > days * 86_400_000);
  if (basis !== 'standalone' && (gappy(qs, 100) || gappy(ys, 380))) {
    try {
      const { fetchScreenerHtml } = await import('../earnings/screener-fetch');
      const { rawFromHtml } = await import('../screener/in-assemble');
      const { screenerSymbol } = await import('../earnings/screener-documents');
      const got = await fetchScreenerHtml(`https://www.screener.in/company/${encodeURIComponent(screenerSymbol(t))}/`, 15_000);
      const sraw: any = got.html ? rawFromHtml(got.html, {}) : null;
      const fill = (have: PeriodIn[], extra: PeriodIn[]) => {
        const ends = new Set(have.map((p) => p.end));
        const lastEnd = have[have.length - 1]?.end ?? '0000';
        let added = 0;
        for (const p of extra) if (!ends.has(p.end) && p.end < lastEnd) { have.push({ ...p, label: `${p.label} S` }); added++; }
        have.sort((a, b) => a.end.localeCompare(b.end));
        return added;
      };
      if (sraw) {
        const nq = fill(qs, inPeriods(sraw?.T?.q ?? null, 'Q')), ny = fill(ys, inPeriods(sraw?.T?.a ?? null, 'Y'));
        if (nq + ny) notes.push(`${nq + ny} period${nq + ny === 1 ? '' : 's'} marked "S" come from the standalone figures: screener.in has no consolidated figures for them.`);
      }
    } catch { /* consolidated only */ }
    // say where screener.in has no figures at all (neither consolidated nor standalone)
    for (const [ps, days, kind] of [[qs, 100, 'quarters'], [ys, 380, 'years']] as const) {
      const holes: string[] = [];
      ps.forEach((p, i) => { if (i > 0 && Date.parse(p.end) - Date.parse(ps[i - 1].end) > days * 86_400_000) holes.push(`${ps[i - 1].label.replace(/ S$/, '')} → ${p.label.replace(/ S$/, '')}`); });
      if (holes.length) notes.push(`No figures on screener.in between ${holes.join(', ')} (${kind}); growth next to a gap is left blank.`);
    }
  }
  const bal: BalanceIn[] = [];
  if (BS?.headers?.length) {
    const eq = rowOf(BS, 'Equity Capital'), rs = rowOf(BS, 'Reserves'), bor = rowOf(BS, 'Borrowings', 'Borrowing');
    BS.headers.forEach((h, i) => {
      const e = endOf(h); if (!e) return;
      const a = at(eq, i), b = at(rs, i);
      bal.push({ end: e, equity: fin(a) && fin(b) ? a + b : null, debt: at(bor, i), cash: fin(raw?.cash?.[h]) ? raw.cash[h] : null });
    });
  }
  const px = await priceFn('IN', t);
  const mcapNow = fin(row?.mc) ? row.mc : fin(raw?.mcapCr) ? raw.mcapCr : null;
  const priceNow = fin(row?.px) ? row.px : px.now;
  // the snapshot's market value goes with ITS price; scale the price series to it
  const scale = fin(px.now) && fin(priceNow) && px.now > 0 ? priceNow / px.now : 1;
  const priceAt = (e: string) => { const v = px.at(e); return fin(v) ? v * scale : null; };
  const quarters = buildResults(qs, 'Q', bal, priceAt, priceNow, mcapNow);
  const years = buildResults(ys, 'Y', bal, priceAt, priceNow, mcapNow);
  notes.push('EBITDA = operating profit (before other income, interest, depreciation and tax), as screener.in shows it.');
  if (bal.length) notes.push('Balance sheet is yearly: P/B and EV/EBITDA for a quarter use the last year-end balance sheet.');
  return { ...empty, ok: true, error: undefined, name: row?.n ?? raw?.name ?? null, sector: row?.sec ?? raw?.sector ?? null, industry: row?.ind ?? raw?.industry ?? null,
    head: head(row, quarters, bal, mcapNow, priceNow), quarters, years, notes, source: 'screener.in company page (stored)' };
}

function head(row: any, quarters: ResultRow[], bal: BalanceIn[], mcapNow: number | null, priceNow: number | null): ResultsPayload['head'] {
  const last4 = quarters.slice(0, 4);
  const ttmEbitda = last4.length === 4 && last4.every((q) => fin(q.ebitda)) ? last4.reduce((a, q) => a + (q.ebitda as number), 0) : null;
  const b = bal[bal.length - 1];
  const pb = fin(mcapNow) && b && fin(b.equity) && b.equity > 0 ? Math.round((mcapNow / b.equity) * 10) / 10 : null;
  const ev = fin(mcapNow) && b && fin(b.debt) ? mcapNow + b.debt - (fin(b.cash) ? b.cash : 0) : null;
  const evE = fin(ev) && fin(ttmEbitda) && ttmEbitda > 0 ? Math.round((ev / ttmEbitda) * 10) / 10 : null;
  const flt = fin(row?.flt) ? row.flt : fin(row?.prom) ? Math.round((100 - row.prom) * 10) / 10 : null;
  return { mcap: mcapNow, freeFloat: flt, roe: fin(row?.roeTTM) ? row.roeTTM : fin(row?.roeFY) ? row.roeFY : null, de: fin(row?.de) ? row.de : null,
    pe: fin(row?.pe) ? row.pe : quarters[0]?.pe ?? null, ps: fin(row?.ps) ? row.ps : quarters[0]?.ps ?? null, pb, evEbitda: evE, price: priceNow };
}

const UFORMS = /^(10-Q|10-K|10-KT|10-QT)(\/A)?$/;
function facts(f: any, tag: string, unit = 'USD'): SecFact[] {
  const arr: any[] = f?.facts?.['us-gaap']?.[tag]?.units?.[unit] || [];
  return arr.filter((x) => fin(x?.val) && typeof x?.end === 'string' && (!x.form || UFORMS.test(x.form))).map((x) => ({ start: x.start, end: x.end, val: x.val, filed: x.filed, form: x.form, fy: x.fy, fp: x.fp }));
}
function quarterly(f: any, tags: string[], unit = 'USD'): Map<string, number> {
  // zzz1336 — combined quarter by quarter, the first tag in the list that has a quarter wins it
  const merged = new Map<string, number>();
  for (const t of tags) for (const x of quartersFromFacts(facts(f, t, unit))) if (!merged.has(x.e)) merged.set(x.e, x.v);
  return merged;
}
function yearly(f: any, tags: string[], unit = 'USD'): Map<string, number> {
  // zzz1336 — combine the tags year by year (NVDA moved from one revenue tag to another: reading only the first tag left
  // its recent years empty). The first tag in the list that has a year wins that year.
  const merged = new Map<string, number>();
  for (const t of tags) {
    const out = new Map<string, { v: number; filed: string }>();
    for (const x of facts(f, t, unit)) {
      if (!x.start) continue;
      const days = (Date.parse(x.end) - Date.parse(x.start)) / 86_400_000;
      if (days < 340 || days > 380) continue;
      const cur = out.get(x.end);
      if (!cur || String(x.filed || '') > cur.filed) out.set(x.end, { v: x.val, filed: String(x.filed || '') });
    }
    for (const [k, v] of out) if (!merged.has(k)) merged.set(k, v.v);
  }
  return merged;
}
function instants(f: any, tags: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tags) for (const x of facts(f, t)) if (!x.start && !out.has(x.end)) out.set(x.end, x.val);
  return out;
}
const TAG = {
  rev: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet'],
  op: ['OperatingIncomeLoss'],
  da: ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'Depreciation'],
  ni: ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
  eps: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'],
  eq: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
  debt: ['LongTermDebt', 'DebtLongtermAndShorttermCombinedAmount', 'LongTermDebtNoncurrent', 'ConvertibleNotesPayable'],
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash'],
};

async function buildUs(t: string): Promise<ResultsPayload> {
  const row = await snapRow('US', t);
  const notes: string[] = [];
  const empty: ResultsPayload = { ok: false, market: 'US', ticker: t, error: 'No SEC figures for this company', name: row?.n ?? null, sector: row?.sec ?? null, industry: row?.ind ?? null, unit: '$ M',
    head: { mcap: row?.mc ?? null, freeFloat: row?.flt ?? null, roe: null, de: null, pe: null, ps: null, pb: null, evEbitda: null, price: row?.px ?? null }, quarters: [], years: [], notes, source: 'SEC company facts', builtAt: new Date().toISOString() };
  const { tickerToCik, companyFacts } = await import('../us-edgar');
  const cik = await tickerToCik(t);
  if (!cik) return empty;
  const f = await companyFacts(cik);
  if (!f?.facts?.['us-gaap']) { empty.error = 'This company does not file US-GAAP figures with the SEC (a foreign filer)'; return empty; }
  const M = 1e6;
  const mk = (rev: Map<string, number>, op: Map<string, number>, da: Map<string, number>, ni: Map<string, number>, eps: Map<string, number>, kind: 'Q' | 'Y', fyEnd: number): PeriodIn[] => {
    const ends = Array.from(new Set([...rev.keys(), ...ni.keys()])).sort();
    let ebitApprox = false;
    const out = ends.map((e) => {
      const o = op.get(e), d = da.get(e);
      const ebitda = fin(o) ? (fin(d) ? o + d : (ebitApprox = true, o)) : null;
      return { end: e, label: shortLabel(e, kind, fyEnd), sales: fin(rev.get(e)) ? rev.get(e)! / M : null, ebitda: fin(ebitda) ? ebitda / M : null, pat: fin(ni.get(e)) ? ni.get(e)! / M : null, eps: eps.get(e) ?? null };
    });
    if (ebitApprox) notes.push(`${kind === 'Q' ? 'Some quarters' : 'Some years'}: no depreciation filed for the period — EBITDA shown is operating income.`);
    return out;
  };
  const yRev = yearly(f, TAG.rev);
  const lastYearEnd = [...yRev.keys()].sort().pop();
  const fyEnd = lastYearEnd ? new Date(Date.parse(lastYearEnd) - 7 * 86_400_000).getUTCMonth() + 1 : 12;
  const qs = mk(quarterly(f, TAG.rev), quarterly(f, TAG.op), quarterly(f, TAG.da), quarterly(f, TAG.ni), quarterly(f, TAG.eps, 'USD/shares'), 'Q', fyEnd);
  const ys = mk(yRev, yearly(f, TAG.op), yearly(f, TAG.da), yearly(f, TAG.ni), yearly(f, TAG.eps, 'USD/shares'), 'Y', fyEnd);
  const eq = instants(f, TAG.eq), debt = instants(f, TAG.debt), cash = instants(f, TAG.cash);
  const bal: BalanceIn[] = Array.from(new Set([...eq.keys(), ...debt.keys(), ...cash.keys()])).sort()
    .map((e) => ({ end: e, equity: fin(eq.get(e)) ? eq.get(e)! / M : null, debt: fin(debt.get(e)) ? debt.get(e)! / M : null, cash: fin(cash.get(e)) ? cash.get(e)! / M : null }));
  const px = await priceFn('US', t);
  const mcapNow = fin(row?.mc) ? row.mc : null;
  const priceNow = fin(row?.px) ? row.px : px.now;
  const scale = fin(px.now) && fin(priceNow) && px.now > 0 ? priceNow / px.now : 1;
  const priceAt = (e: string) => { const v = px.at(e); return fin(v) ? v * scale : null; };
  const quarters = buildResults(qs, 'Q', bal, priceAt, priceNow, mcapNow);
  const years = buildResults(ys, 'Y', bal, priceAt, priceNow, mcapNow);
  if (!mcapNow) notes.push('No market value in our screener for this company — valuations left blank.');
  notes.push('Quarter 4 is the full year minus the first nine months (SEC files a 10-K, not a Q4 report).');
  return { ...empty, ok: quarters.length + years.length > 0, error: quarters.length + years.length ? undefined : empty.error, name: row?.n ?? f?.entityName ?? null,
    head: head(row, quarters, bal, mcapNow, priceNow), quarters, years, notes, source: 'SEC company facts (10-Q / 10-K)' };
}

export async function resultsTable(m: 'IN' | 'US', tickerIn: string): Promise<ResultsPayload> {
  const t = String(tickerIn || '').toUpperCase().replace(/\.(NS|BO)$/, '').trim();
  const key = `${m}:${t}`;
  const hit = MEMO.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = m === 'IN' ? await buildIn(t) : await buildUs(t);
  if (v.ok) { MEMO.set(key, { at: Date.now(), v }); if (MEMO.size > 300) MEMO.delete(MEMO.keys().next().value as string); }
  return v;
}
