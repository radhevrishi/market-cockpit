// zzz923 — THE FACTS THE "NEXT SKY GOLD" SCORE READS, one plain shape for India and the USA.
// India: parsed from the screener.in company page (the same page the book's screener-live row reads), so one fetch gives the
// quarter, the annual P&L, the balance sheet, the cash-flow, the ratio table and the shareholding table.
// USA: the cached SEC XBRL row (lib/us-thesis/facts-server) plus the analyst EPS estimate trend (lib/us-prices).
// Every figure is copied from a table cell or one simple division between two cells; a figure the page does not print is null
// (the score shows it as "not known", never as a pass). Pure: no fetch, no storage. No price is read here except the P/E and
// market cap screener.in prints (used for the valuation check and the size label, never in lib/thesis).
import { financialsFromHtml, parseSection } from './thesis/screener-financials';
import { parseTopRatios } from './ai-gainers/screener-company';

import type { PeerValue } from './gu-peer-value';
export interface SkyFacts {
  market: 'IN' | 'US'; ticker: string;
  /** where the figures came from, in words */ source: string;
  /** the latest quarter the figures describe, e.g. 'Jun 2026' */ period: string | null;
  salesYoyQ: number | null; patYoyQ: number | null;
  /** compounded 3-year sales / profit growth (India, screener.in) */ salesCagr3y: number | null; profitCagr3y: number | null;
  /** latest full-year sales growth and operating-profit growth (India annual P&L) */ salesGrowthFy: number | null; opGrowthFy: number | null;
  opmNow: number | null; opmYearAgo: number | null;
  roce: number | null; cfoToPat: number | null; cfoYear: string | null;
  /** latest quarter's profit after tax is a loss */ lossMaking: boolean | null;
  /** latest full year (India, ₹ Cr) or latest quarter (USA, $M) */ cfo: number | null; fcf: number | null;
  /** borrowings / (equity capital + reserves), latest balance sheet */ debtToEquity: number | null;
  /** borrowings latest vs a year earlier (×) */ debtGrowthX: number | null;
  /** share count change over two years, %, from profit ÷ EPS (a bonus issue or split also moves it — the line says so) */ shareCountChange2y: number | null;
  promoterNow: number | null; promoterYearAgo: number | null;
  debtorDaysNow: number | null; debtorDaysPrev: number | null;
  /** other income as % of profit before tax (TTM or latest year) */ otherIncomePctOfPbt: number | null;
  /** latest annual sales: India ₹ Cr, USA $M (latest quarter × 4) */ salesBase: number | null;
  pe: number | null; mcap: number | null;
  /** USA: remaining performance obligations (order backlog) vs a year earlier, % */ backlogGrowth: number | null;
  /** USA: next-fiscal-year EPS estimate now vs about 90 days ago, % */ estimateChange: number | null;
  /** zzz927 (fair value inputs, public figures only): the share price the source printed (India ₹ from screener.in, USA $ from Nasdaq), the day it was read */
  price: number | null; priceDate: string | null;
  /** A price can be available while the issuer tables are still pending. */
  stalePeriod?:string; fundBasis?:'consolidated'|'standalone';
  quoteOnly?:boolean; priceSource?:'screener snapshot';
  /** the company's own sector / industry words (screener.in "Sector" / "Industry", Nasdaq "Sector" / "Industry") */ sector: string | null; industry: string | null;
  /** latest full-year net profit and operating profit (India ₹ Cr); USA: latest quarter × 4 ($M, net income only; no operating-profit-before-depreciation figure exists) */ patFy: number | null; opFy: number | null;
  /** borrowings on the latest balance sheet (India ₹ Cr); cash is not read, so this is gross debt */ borrowings: number | null;
  /** zzz929 (India only, screener.in): the last quarters and last full years as printed — header ('Jun 2026', 'Mar 2026') with sales, operating profit and net profit (₹ Cr).
   *  Used to work out how much growth is still needed in the rest of the guided year. null when the table is missing. */
  quarters: PeriodSeries | null; years: PeriodSeries | null;
  /** zzz1332: the month the fiscal year ends (India 3; USA the company's own, from SEC). Missing = India March / USA December. */
  fyEndMonth?: number | null;
  /** zzz929 (USA, Yahoo estimate trend): the street's EPS growth for the NEXT fiscal year over the current one (+1y estimate ÷ 0y estimate − 1), and the calendar year that next fiscal year ends in */
  streetEpsGrowthPct: number | null; streetEpsEndYear: number | null;
  /** zzz931 (USA, Yahoo estimate trend): the street's EPS estimate for the next fiscal year, $ a share (fair value: a P/E for a company with no current profit) */
  streetEpsNext?: number | null;
  /** zzz1430: sales / net profit of the last four reported quarters */ salesTtm?: number | null; patTtm?: number | null;
  /** zzz1430: the year `salesBase` stands for, when it is not the latest one */ baseLabel?: string | null;
  /** zzz1430: price against comparable companies (lib/gu-peer-value) */ peer?: PeerValue | null;
  /** zzz1430: accounts check of the screener (0–100, low = warning signs), chart stage, move of the last 3 months */ accounts?: number | null; stage?: number | null; perf3m?: number | null;
  /** zzz1430: promoter shares pledged, % (India, only when the page flags a pledge) */ pledge?: number | null;
}
/** zzz929: parallel arrays, oldest first; a figure the page does not print is null. */
export interface PeriodSeries { labels: string[]; sales: (number | null)[]; op: (number | null)[]; pat: (number | null)[] }

export const emptyFacts = (market: 'IN' | 'US', ticker: string, source: string): SkyFacts => ({
  market, ticker, source, period: null, salesYoyQ: null, patYoyQ: null, salesCagr3y: null, profitCagr3y: null, salesGrowthFy: null, opGrowthFy: null,
  opmNow: null, opmYearAgo: null, roce: null, cfoToPat: null, cfoYear: null, lossMaking: null, cfo: null, fcf: null, debtToEquity: null, debtGrowthX: null,
  shareCountChange2y: null, promoterNow: null, promoterYearAgo: null, debtorDaysNow: null, debtorDaysPrev: null, otherIncomePctOfPbt: null,
  salesBase: null, pe: null, mcap: null, backlogGrowth: null, estimateChange: null,
  price: null, priceDate: null, sector: null, industry: null, patFy: null, opFy: null, borrowings: null,
  quarters: null, years: null, streetEpsGrowthPct: null, streetEpsEndYear: null, streetEpsNext: null,
});

const fin = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (v: number) => Math.round(v * 10) / 10;
const pctChange = (cur: number | null, prev: number | null): number | null => (cur != null && prev != null && prev > 0 ? r1(((cur - prev) / prev) * 100) : null);

type Table = { headers: string[]; rows: Record<string, (number | null)[]> };
const row = (t: Table | null, ...labels: string[]): (number | null)[] | null => {
  if (!t) return null;
  for (const l of labels) { const k = Object.keys(t.rows).find((x) => x.toLowerCase() === l.toLowerCase()); if (k) return t.rows[k]; }
  return null;
};
/** index of the newest dated column (skips a trailing 'TTM' or blank) */
const lastDated = (t: Table | null): number => { if (!t) return -1; let k = t.headers.length - 1; while (k >= 0 && !/\d{4}/.test(t.headers[k])) k--; return k; };
const at = (r: (number | null)[] | null, k: number): number | null => (r && k >= 0 && k < r.length ? r[k] : null);

/** "Compounded Sales Growth … 3 Years: 25%" from the profit-loss section text. */
export function compounded(html: string, title: 'Sales' | 'Profit', span = '3 Years'): number | null {
  const i = html.indexOf(`Compounded ${title} Growth`);
  if (i < 0) return null;
  const text = html.slice(i, i + 2500).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = new RegExp(`${span}:\\s*(-?\\d+(?:\\.\\d+)?)\\s*%`).exec(text);
  return m ? Number(m[1]) : null;
}

/** The quarterly shareholding table (the first table in the shareholding section): promoters now and four quarters back. */
export function promoterTrend(html: string): { now: number | null; yearAgo: number | null } {
  const i = html.indexOf('id="shareholding"');
  if (i < 0) return { now: null, yearAgo: null };
  const tbl = /<table[\s\S]*?<\/table>/.exec(html.slice(i, i + 60_000))?.[0];
  if (!tbl) return { now: null, yearAgo: null };
  for (const tr of tbl.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || []) {
    const cells = (tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/g) || []).map((c) => c.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
    if (!/^Promoters/i.test(cells[0] || '')) continue;
    const vals = cells.slice(1).map((c) => { const n = Number(c.replace(/[%,]/g, '')); return c && Number.isFinite(n) ? n : null; });
    const L = vals.length - 1;
    return { now: at(vals, L), yearAgo: L >= 4 ? at(vals, L - 4) : at(vals, 0) };
  }
  return { now: null, yearAgo: null };
}

/** zzz929: the last `n` dated columns of a screener.in table as a PeriodSeries (a trailing 'TTM' or blank column is skipped). null when the table or its sales row is missing. */
export function seriesOf(t: Table | null, n: number): PeriodSeries | null {
  if (!t) return null;
  const L = lastDated(t);
  const sales = row(t, 'Sales', 'Revenue'), op = row(t, 'Operating Profit', 'Financing Profit'), pat = row(t, 'Net Profit');
  if (L < 0 || !sales) return null;
  const from = Math.max(0, L - n + 1);
  const cut = (r: (number | null)[] | null) => { const o: (number | null)[] = []; for (let k = from; k <= L; k++) o.push(at(r, k)); return o; };
  return { labels: t.headers.slice(from, L + 1).map((h) => h.trim()), sales: cut(sales), op: cut(op), pat: cut(pat) };
}

/** Pure: the screener.in company page into SkyFacts. Null when the page has no quarterly table. */
export function inFactsFromHtml(ticker: string, html: string, basis: 'consolidated' | 'standalone', url: string): SkyFacts | null {
  const q = financialsFromHtml(ticker, html, basis, url);
  if (!q) return null;
  const f = emptyFacts('IN', ticker.toUpperCase(), `screener.in company page (${basis})`);
  f.fundBasis = basis; f.period = q.period; f.salesYoyQ = q.sales_yoy_pct; f.patYoyQ = q.net_profit_yoy_pct;
  f.opmNow = q.opm_pct; f.opmYearAgo = q.opm_prev_pct; f.roce = q.roce_pct; f.cfoToPat = q.cfo_to_pat_ratio; f.cfoYear = q.cfo_year;
  f.lossMaking = q.pat_curr_cr != null ? q.pat_curr_cr < 0 : null; f.pe = q.pe; f.mcap = q.market_cap_cr;
  f.salesCagr3y = compounded(html, 'Sales'); f.profitCagr3y = compounded(html, 'Profit');

  const pl = parseSection(html, 'profit-loss');
  const L = lastDated(pl);
  const sales = row(pl, 'Sales', 'Revenue'), op = row(pl, 'Operating Profit', 'Financing Profit'), np = row(pl, 'Net Profit'), eps = row(pl, 'EPS in Rs');
  const oi = row(pl, 'Other Income'), pbt = row(pl, 'Profit before tax');
  f.salesBase = at(sales, L);
  f.years = seriesOf(pl, 3);
  f.quarters = seriesOf(parseSection(html, 'quarters'), 10);
  f.patFy = at(np, L); f.opFy = at(op, L);
  f.salesGrowthFy = pctChange(at(sales, L), at(sales, L - 1));
  f.opGrowthFy = pctChange(at(op, L), at(op, L - 1));
  // other income against profit before tax: the TTM column when printed, else the latest year
  const T = pl ? pl.headers.length - 1 : -1;
  const oiT = at(oi, T) ?? at(oi, L), pbtT = at(pbt, T) ?? at(pbt, L);
  if (oiT != null && pbtT != null && pbtT > 0) f.otherIncomePctOfPbt = r1((oiT / pbtT) * 100);
  // share count from profit ÷ EPS, latest year vs two years earlier
  const sh = (k: number) => { const p = at(np, k), e = at(eps, k); return p != null && e != null && p > 0 && e > 0 ? p / e : null; };
  f.shareCountChange2y = pctChange(sh(L), sh(L - 2));

  const bs = parseSection(html, 'balance-sheet');
  const B = lastDated(bs);
  const cap = row(bs, 'Equity Capital', 'Share Capital'), res = row(bs, 'Reserves'), bor = row(bs, 'Borrowings', 'Borrowing');
  const eq = (k: number) => { const c = at(cap, k), r = at(res, k); return c != null && r != null ? c + r : null; };
  const bNow = at(bor, B), eNow = eq(B);
  if (bNow != null && eNow != null && eNow > 0) f.debtToEquity = Math.round((bNow / eNow) * 100) / 100;
  f.borrowings = bNow;
  const bPrev = at(bor, B - 1);
  if (bNow != null && bPrev != null && bPrev > 0) f.debtGrowthX = Math.round((bNow / bPrev) * 100) / 100;

  const cf = parseSection(html, 'cash-flow');
  const C = lastDated(cf);
  f.cfo = at(row(cf, 'Cash from Operating Activity'), C);
  f.fcf = at(row(cf, 'Free Cash Flow'), C);

  const ra = parseSection(html, 'ratios');
  const R = lastDated(ra);
  const dd = row(ra, 'Debtor Days');
  f.debtorDaysNow = at(dd, R); f.debtorDaysPrev = at(dd, R - 1);

  // zzz927: the price printed on the page and the company's own sector / industry words (for the fair-value estimate)
  const top = parseTopRatios(html);
  f.price = top.price != null && top.price > 0 ? top.price : null;
  const tag = (t: string) => { const m = new RegExp(`title="${t}">([^<]+)<`).exec(html); return m ? m[1].replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : null; };
  f.sector = tag('Sector'); f.industry = tag('Industry');

  const pr = promoterTrend(html);
  f.promoterNow = pr.now; f.promoterYearAgo = pr.yearAgo;
  return f;
}

type IndiaQuoteRow={
  t?:string;px?:number|null;pxAt?:string|null;mc?:number|null;pe?:number|null;sec?:string|null;ind?:string|null;
  fundBasis?:'consolidated'|'standalone';q?:string|null;revQYoY?:number|null;revAYoY?:number|null;roceFY?:number|null;de?:number|null;
};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function freshQuoteSnapshot(builtAt:string|null,now=Date.now()):boolean{
  if(!builtAt)return false;
  const at=Date.parse(builtAt);
  return Number.isFinite(at)&&at<=now&&now-at<=5*86400000;
}
/** A fresh rebuild can still carry an old close. Prefer the actual session. */
export function freshIndiaClose(builtAt:string|null,pxAt?:string|null,now=Date.now()):boolean {
  if(!freshQuoteSnapshot(builtAt,now))return false;
  if(pxAt==null)return true;
  return freshQuoteSnapshot(pxAt,now)&&/^\d{4}-\d{2}-\d{2}$/.test(pxAt)
    && new Date(pxAt).toISOString().slice(0,10)===pxAt && pxAt<=new Date(Date.parse(builtAt!)+19800000).toISOString().slice(0,10);
}
const quarterEnd=(quarter:string|null|undefined)=>{
  const q=/^(Mar|Jun|Sep|Dec) (20\d{2})$/.exec((quarter??'').replace(/\s+\(S\)$/,''));
  return q?Date.UTC(+q[2],(['Mar','Jun','Sep','Dec'].indexOf(q[1])+1)*3,0):NaN;
};
/** Compare the last issuer table with a completed, dated Command Center quarter.
 * A newer quote alone does not prove that a new report exists. */
export function newerIndiaQuarter(f:SkyFacts,r:IndiaQuoteRow|null|undefined,builtAt:string|null,now=Date.now()):boolean {
  if(f.market!=='IN'||!f.period||!r?.q||r.t?.toUpperCase()!==f.ticker.toUpperCase()||!builtAt||!freshQuoteSnapshot(builtAt,now))return false;
  const end=quarterEnd(r.q);
  return end>quarterEnd(f.period)&&end<=Date.parse(builtAt)&&now-end<=145*86400000;
}
/** The Command Center already stores a price and ₹ crore market value.
 * Use its dated pair together, never a new price against a stale share
 * count. No synthetic P&L, EPS, or sales history on quote-only rows. */
export function indiaQuoteFacts(ticker:string,f:SkyFacts|null|undefined,r:IndiaQuoteRow|null|undefined,
  builtAt:string|null,now=Date.now()):SkyFacts|null {
  const valid=f?.market==='IN'&&f.ticker.toUpperCase()===ticker.toUpperCase()?f:null;
  if(!ticker || r?.t?.toUpperCase()!==ticker.toUpperCase() || !builtAt || !freshQuoteSnapshot(builtAt,now))return valid;
  const closeOk=freshIndiaClose(builtAt,r.pxAt,now);
  const day=r.pxAt??new Date(builtAt).toISOString().slice(0,10);
  const price=closeOk&&positive(r.px)?r.px:null, cap=closeOk&&positive(r.mc)?r.mc:null;
  const superseded=!!valid && newerIndiaQuarter(valid,r,builtAt,now);
  if(!valid&&price==null&&cap==null)return null;
  // Do not carry older quarter values, ratios or historical series into a
  // newer snapshot. Keep the separately dated price and company metadata.
  const o=valid&&!superseded?{...valid}:{...emptyFacts('IN',ticker,'Screener snapshot · financial statements pending'),quoteOnly:true};
  if(valid && superseded){
    o.stalePeriod=valid.period!;
    o.price=valid.price;o.mcap=valid.mcap;o.priceDate=valid.priceDate;o.priceSource=valid.priceSource;
    o.sector=valid.sector;o.industry=valid.industry;
  }
  const end=quarterEnd(r.q);
  const basis=valid?.fundBasis??/^screener\.in company page \((consolidated|standalone)\)$/.exec(valid?.source??'')?.[1];
  const sameReport=!!valid&&quarterEnd(valid.period)===end&&!!basis&&basis===r.fundBasis;
  if(r.q&&end<=Date.parse(builtAt)&&now-end<=145*86400000&&(!valid||superseded||sameReport)){
    const before=[o.salesYoyQ,o.salesGrowthFy,o.roce,o.debtToEquity];
    o.period=r.q;o.fundBasis=r.fundBasis;
    o.salesYoyQ??=fin(r.revQYoY);o.salesGrowthFy??=fin(r.revAYoY);o.roce??=fin(r.roceFY);
    const de=fin(r.de);
    o.debtToEquity??=de!=null&&de>=0?de:null;
    if(o.quoteOnly)o.source='Screener snapshot · '+r.q+(r.fundBasis?' · '+r.fundBasis:'')+' · full statements pending';
    else if([o.salesYoyQ,o.salesGrowthFy,o.roce,o.debtToEquity].some((v,i)=>v!==before[i]))o.source+=' · gaps filled from same-period screener snapshot';
  }
  const dated=o.priceDate && /^\d{4}-\d{2}-\d{2}$/.test(o.priceDate)?o.priceDate:'';
  const newer=dated!=='' && day>dated;
  const complete=positive(o.price)&&positive(o.mcap);
  if(dated>day&&(positive(o.price)||positive(o.mcap)))return o;
  if(price!=null&&cap!=null&&(!complete||newer||!dated)){
    o.price=price;o.mcap=cap;o.priceDate=day;o.priceSource='screener snapshot';
    o.pe=positive(r.pe)?r.pe:null;
  }else if(!complete){
    if(!positive(o.price)&&price!=null&&(!positive(o.mcap)||dated===day)){
      o.price=price;o.priceDate=day;o.priceSource='screener snapshot';
    }
    if(!positive(o.mcap)&&cap!=null&&(!positive(o.price)||dated===day))o.mcap=cap;
  }
  o.sector??=r.sec??null;o.industry??=r.ind??null;
  return o;
}

const sum4 = (v: (number | null)[] | undefined) => { const l = (v || []).slice(-4); return l.length === 4 && l.every((x) => typeof x === 'number' && Number.isFinite(x)) ? Math.round((l as number[]).reduce((a, b) => a + b, 0) * 100) / 100 : null; };
/** zzz1430 — fills what the page source leaves empty from the screener's own row and the quarterly table. USA: debt, P/E, yearly growth, return on
 *  capital, free cash flow and a true four-quarter base (it was the latest quarter × 4, wrong for every seasonal company). India: a pledge.
 *  A figure the source gave stays, except the ones named here as replaced. Pure. */
export function completeFacts(f: SkyFacts, r: Record<string, any> | null | undefined, peer: PeerValue | null): SkyFacts {
  const o: SkyFacts = { ...f, salesTtm: sum4(f.quarters?.sales), patTtm: sum4(f.quarters?.pat), peer, accounts: fin(r?.fsc), stage: fin(r?.stage), perf3m: fin(r?.perf3M), pledge: fin(r?.plg) };
  if (f.market !== 'US') return o;
  const ys = f.years?.sales || [], yp = f.years?.pat || [], n = ys.length, cagr = (a: number | null | undefined, b: number | null | undefined) => (a != null && b != null && a > 0 && b > 0 ? r1(((b / a) ** (1 / 3) - 1) * 100) : null);
  if (o.salesTtm == null) { const mc = fin(r?.mc), ps = fin(r?.ps); if (mc && ps) o.salesTtm = Math.round(mc / ps); }
  if (o.patTtm == null && o.salesTtm != null && fin(r?.nmTTM) != null) o.patTtm = r1((o.salesTtm * r!.nmTTM) / 100);
  if (o.salesTtm != null && o.salesTtm > 0) { o.salesBase = Math.round(o.salesTtm); if (o.patTtm != null) o.patFy = Math.round(o.patTtm); if (fin(r?.fcfmT) != null) o.fcf = r1((o.salesTtm * r!.fcfmT) / 100); }
  o.salesGrowthFy ??= n >= 2 && ys[n - 1] != null && ys[n - 2] ? pctChange(ys[n - 1], ys[n - 2]) : fin(r?.revAYoY);
  o.salesCagr3y ??= cagr(ys[n - 4], ys[n - 1]); o.profitCagr3y ??= cagr(yp[n - 4], yp[n - 1]);
  o.roce = fin(r?.roceTTM) ?? o.roce;
  o.debtToEquity ??= fin(r?.de);
  { const nd = fin(r?.netDebt), c = fin(r?.cash); if (o.borrowings == null && nd != null && c != null) o.borrowings = Math.max(0, r1(nd + c)!); }
  o.pe ??= o.mcap && o.patTtm != null && o.patTtm > 0 ? r1(o.mcap / o.patTtm) : fin(r?.pe);
  return o;
}

/** Pure: the cached SEC row (us-thesis:facts) and the estimate trend rows into SkyFacts. Null when the row has no figures. */
export function usFactsFromRow(ticker: string, r: any, trend?: Array<{ period: string; current: number | null; d90: number | null; d60?: number | null; end_date?: string | null }> | null): SkyFacts | null {
  if (!r || r.source !== 'sec-xbrl') return null;
  const f = emptyFacts('US', ticker.toUpperCase(), 'SEC XBRL filings (latest quarter)');
  f.period = r.fiscal_label || r.q_end || null;
  f.salesYoyQ = fin(r.sales_yoy_pct); f.patYoyQ = fin(r.net_profit_yoy_pct);
  f.opmNow = fin(r.opm_pct); f.opmYearAgo = fin(r.opm_prev_pct);
  f.roce = fin(r.roce_pct);
  // a cash ratio off a tiny profit says nothing about cash quality (adapter note) — left as not known
  f.cfoToPat = r.cfo_to_pat_note ? null : fin(r.cfo_to_pat_ratio);
  const ni = fin(r.net_income_curr_musd);
  f.lossMaking = ni != null ? ni < 0 : null;
  const cfo = fin(r.cfo_curr_musd), capex = fin(r.capex_curr_musd);
  f.cfo = cfo; f.fcf = cfo != null && capex != null ? r1(cfo - Math.abs(capex)) : null;
  const rev = fin(r.revenue_curr_musd);
  f.salesBase = rev != null ? Math.round(rev * 4) : null;
  f.patFy = ni != null ? Math.round(ni * 4) : null;   // latest quarter × 4 (a run-rate, said so wherever it is shown)
  f.backlogGrowth = fin(r.rpo_growth_pct);
  const fy = (trend || []).find((x) => x?.period === '+1y') || (trend || []).find((x) => x?.period === '0y');
  const before = fy ? fin(fy.d90) ?? fin(fy.d60 ?? null) : null, now = fy ? fin(fy.current) : null;
  if (before != null && now != null && Math.abs(before) >= 0.05) f.estimateChange = r1(((now - before) / Math.abs(before)) * 100);
  // zzz929: the street's EPS growth for the next fiscal year over the current one (needs a positive current-year estimate, so the % means something)
  const cur = (trend || []).find((x) => x?.period === '0y'), nxt = (trend || []).find((x) => x?.period === '+1y');
  const c0 = cur ? fin(cur.current) : null, c1 = nxt ? fin(nxt.current) : null;
  const yr = Number(String((nxt as any)?.end_date ?? '').slice(0, 4));
  if (c1 != null && c1 > 0) f.streetEpsNext = c1;
  if (c0 != null && c1 != null && c0 >= 0.05) { f.streetEpsGrowthPct = r1(((c1 - c0) / c0) * 100); f.streetEpsEndYear = Number.isFinite(yr) && yr > 1990 ? yr : null; }
  return f;
}
