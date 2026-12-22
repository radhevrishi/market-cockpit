// ═══════════════════════════════════════════════════════════════════════════
// FORENSIC SCORE FOR EVERY COMPANY (zzz1419). 0–100, 100 = no warning sign. Pure; India and USA.
//
// Question it answers: "does this company look like the ones that went bankrupt, one year before they did?"
// It is NOT the Company Lab forensic score (lib/company-lab/forensic.ts), which reads one company in depth for signs of
// flattered profit. The study behind this file found that accrual and receivable checks hardly warn of a US bankruptcy;
// debt, thin interest cover, weak cash and shrinking equity do.
//
// EVIDENCE (Dec 2026; docs/forensic-score-study.md):
//   • USA: 26,087 company-years from SEC filings (revenue ≥ $10M, assets ≥ $20M). Weights chosen on filings to 2017, tested on
//     2018–2024: DANGER held 71% of the companies that went bankrupt within 12 months and 12% of the rest. Bankrupt within two
//     years: 9.5% of DANGER, 2.6% of WEAK, 1.0% of OK, 0.3% of STRONG. Better than Altman Z'' on the same companies.
//   • India: companies that went into insolvency or collapsed, last accounts before the event, against today's listed companies.
//     The shared weights came from the USA; the receivable and "borrowing to cover a cash hole" checks were added on 2010–2018
//     and tested on 2019–2024: of 17 companies failing for the first time (dates checked against
//     sources) DANGER held 7 (41%), 60 or less held 15 (88%); of the others 9% and 20%. Details: docs/forensic-score-study.md.
//   • The market-value check was tested on a second, public US data set (it is the best single check there).
// LIMITS: fraud with clean-looking accounts gets through (Manpasand, Geodesic, Core Education all scored as fine). Most
// companies in DANGER do not go bankrupt. Banks, NBFCs, insurers and REITs are not scored.
// ═══════════════════════════════════════════════════════════════════════════

export type FrMarket = 'IN' | 'US';
/** One fiscal year in any one money unit. null = not known. */
export interface FrYear {
  assets: number | null; liab: number | null; equity: number | null; debt: number | null;
  /** operating profit after depreciation, without other income */ ebit: number | null;
  /** operating profit before depreciation */ ebitda: number | null;
  interest: number | null; profit: number | null; cfo: number | null;
  /** free cash flow: operating cash − capex (USA), operating + investing cash (India) */ fcf: number | null;
  cash?: number | null; curAssets?: number | null; curLiab?: number | null; recvDays?: number | null;
}
export type FrId = 'liab' | 'cover' | 'cash' | 'hole' | 'repay' | 'debt' | 'equity' | 'liabUp' | 'loss' | 'short' | 'recv' | 'borrow' | 'mcap';
/** a warning: check, points taken off, the figure behind it */
export type FrWarning = [id: FrId, points: number, figure: number];
export type FrBand = 'STRONG' | 'OK' | 'WEAK' | 'DANGER';
export interface FrResult { score: number; warnings: FrWarning[]; known: number; total: number }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const div = (a: number | null | undefined, b: number | null | undefined): number | null => (fin(a) && fin(b) && b !== 0 ? a / b : null);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** ≤ 40 DANGER · 41–60 WEAK · 61–79 OK · 80+ STRONG */
export const FR_DANGER = 40, FR_WEAK = 60;
export const forensicBand = (score: number): FrBand => (score <= FR_DANGER ? 'DANGER' : score <= FR_WEAK ? 'WEAK' : score < 80 ? 'OK' : 'STRONG');

/** `years`: newest first, one year apart (missing years = null). `marketCap` in the same unit as the figures. */
export function forensicRisk(market: FrMarket, years: ReadonlyArray<FrYear | null>, marketCap?: number | null): FrResult | null {
  const [a, b, c] = [years[0] ?? null, years[1] ?? null, years[2] ?? null];
  if (!a || !fin(a.assets) || a.assets <= 0 || !fin(a.liab) || a.liab <= 0) return null;
  const warnings: FrWarning[] = [];
  let known = 0, total = 0;
  /** `figure` null = the check could not be read: it neither passes nor fails */
  const check = (id: FrId, figure: number | null, points: (v: number) => number) => {
    total++;
    if (figure == null) return;
    known++;
    const p = points(figure);
    if (p > 0) warnings.push([id, p, r2(figure)]);
  };
  const lta = a.liab / a.assets, lta1 = b ? div(b.liab, b.assets) : null, dta = div(a.debt, a.assets);
  check('liab', lta, (v) => (v > 0.9 ? 22 : v > 0.7 ? 10 : 0));
  // no interest line but next to no debt = nothing to cover
  const cover = fin(a.interest) && a.interest > 0 ? div(a.ebit, a.interest) : dta != null && dta < 0.02 ? 99 : null;
  check('cover', cover, (v) => (v < 1.5 ? 18 : v < 2.5 ? 6 : 0));
  check('cash', div(a.cfo, a.liab), (v) => (v < 0.1 ? 10 : 0));
  // cash hole: USA = less than a year of cash at the present burn; India = three years of operating cash below the interest bill
  if (market === 'US') check('hole', fin(a.fcf) && fin(a.cash) ? (a.fcf < 0 ? a.cash / -a.fcf : 99) : null, (v) => (v < 1 ? 6 : 0));
  else {
    const y3 = [a, b, c].every((y) => y && fin(y.cfo) && fin(y.interest)) ? [a, b!, c!] : null;
    const int3 = y3 ? y3.reduce((s, y) => s + y.interest!, 0) : null;
    check('hole', y3 && int3 != null ? (int3 > 0 ? y3.reduce((s, y) => s + y.cfo!, 0) / int3 : 99) : null, (v) => (v < 1 ? 6 : 0));
  }
  const repay = dta == null ? null : dta <= 0.1 ? 0 : div(a.debt, a.ebitda);
  check('repay', repay, (v) => (v > 8 || v < 0 ? 8 : 0));
  check('debt', dta, (v) => (v > 0.4 ? 10 : 0));
  check('equity', fin(a.equity) ? (a.equity <= 0 ? 0 : b && fin(b.equity) && b.equity > 0 ? a.equity / b.equity : null) : null, (v) => (v < 0.75 ? 10 : 0));
  check('liabUp', lta1 == null ? null : lta - lta1, (v) => (v > 0.08 && lta > 0.5 ? 8 : 0));
  const pr = [a, b, c].map((y) => y?.profit);
  if (fin(pr[0])) {
    let run = 0; for (const p of pr) { if (fin(p) && p < 0) run++; else break; }
    check('loss', run, (v) => (v >= 3 ? 12 : v >= 1 ? 6 : 0));
  } else check('loss', null, () => 0);
  if (market === 'US') check('short', div(a.curAssets, a.curLiab), (v) => (v < 0.8 ? 10 : 0));
  else {
    const d = a.recvDays, d2 = c?.recvDays, up = fin(d) && fin(d2) ? d - d2 : null;
    check('recv', fin(d) ? d : null, (v) => (v > 150 || (up != null && up > 40) ? 12 : 0));
  }
  // borrowing to cover a cash hole: free cash flow negative, debt over 20% of assets and up more than 25%
  const span = market === 'US' ? [a] : [a, b, c], old = market === 'US' ? b : c;
  const fcf = span.every((y) => y && fin(y.fcf)) ? span.reduce((s, y) => s + y!.fcf!, 0) : null;
  const grew = old && fin(old.debt) && old.debt > 0 && fin(a.debt) ? a.debt / old.debt - 1 : dta === 0 ? 0 : null;
  check('borrow', fcf == null || grew == null || dta == null ? null : grew, (v) => (v > 0.25 && fcf! < 0 && dta! > 0.2 ? 8 : 0));
  if (marketCap !== undefined) check('mcap', fin(marketCap) && marketCap > 0 ? marketCap / a.liab : null, (v) => (v < 0.3 ? 12 : v < 0.6 ? 6 : 0));
  if (known < 7) return null;
  warnings.sort((x, y) => y[1] - x[1]);
  return { score: Math.max(0, 100 - warnings.reduce((s, w) => s + w[1], 0)), warnings, known, total };
}

/** Companies whose debt IS the business: the checks do not fit them. */
const LENDER = /\bbank|nbfc|\blend|insur|\bfinance\b|financial (?:institution|service|product)|micro ?fin|savings inst|investment (?:compan|manag|bank)|holding compan|asset manag|brok|capital market|\breits?\b|real estate investment trust|blank check|trusts except/i;
export const forensicLender = (sector: string | null | undefined, industry: string | null | undefined): boolean => {
  const i = String(industry || '').trim();
  if (!i) return /^(finance|financials?|financial services)$/i.test(String(sector || '').trim());
  return LENDER.test(i) && !/software/i.test(i);
};

// ── the snapshot row ─────────────────────────────────────────────────────────
/** fields on ScreenRow: fsc score · fscAt year-end · fscW warnings · fscK "known/total" · fscN why there is no score */
export interface FrRowFields { fsc?: number; fscAt?: string; fscW?: FrWarning[]; fscK?: string; fscN?: 'lender' | 'thin' }
export function forensicRowFields(market: FrMarket, d: { at: string | null; years: ReadonlyArray<FrYear | null> } | null | undefined, o: { marketCap: number | null; lender: boolean }): FrRowFields {
  if (o.lender) return { fscN: 'lender' };
  const r = d ? forensicRisk(market, d.years, o.marketCap) : null;
  if (!r) return { fscN: 'thin' };
  return { fsc: r.score, ...(d!.at ? { fscAt: d!.at } : {}), ...(r.warnings.length ? { fscW: r.warnings } : {}), fscK: `${r.known}/${r.total}` };
}

export interface ForensicRead {
  score: number | null; band: FrBand | null; at: string | null; checked: string | null;
  /** biggest first, plain words */ warnings: Array<{ id: FrId; points: number; text: string }>;
  note: string;
  /** zzz1423 — only without a score: the reason in two or three words */ why?: string;
}
const pc = (v: number) => `${Math.round(v * 100)}%`;
const x1 = (v: number) => (Math.abs(v) >= 10 ? String(Math.round(v)) : v.toFixed(1));
const TEXT: Record<FrId, (v: number, m: FrMarket) => string> = {
  liab: (v) => (v > 1 ? `Owes more than it owns: liabilities are ${pc(v)} of assets` : `Liabilities are ${pc(v)} of assets`),
  cover: (v) => (v < 0 ? 'Operating loss, so nothing covers the interest' : `Operating profit covers interest only ${x1(v)} times`),
  cash: (v) => (v < 0 ? 'Operations burned cash last year' : `Operating cash is only ${pc(v)} of what it owes`),
  hole: (v, m) => (m === 'US' ? `Cash lasts about ${Math.max(1, Math.round(v * 12))} months at last year's burn` : 'Three years of operating cash did not cover the interest'),
  repay: (v) => (v < 0 ? 'Has debt but no operating profit to repay it' : `Debt is ${x1(v)} years of operating profit before depreciation`),
  debt: (v) => `Debt is ${pc(v)} of assets`,
  equity: (v) => (v <= 0 ? "Shareholders' equity is wiped out" : `Shareholders' equity fell ${pc(1 - v)} in a year`),
  liabUp: (v) => `Liabilities rose ${Math.round(v * 100)} points of assets in a year`,
  loss: (v) => (v >= 3 ? 'Losses three years in a row' : v === 2 ? 'Losses two years in a row' : 'Loss last year'),
  short: (v) => `Short-term assets cover only ${pc(v)} of the bills due within a year`,
  recv: (v) => `Customers take ${Math.round(v)} days to pay${v > 150 ? '' : ', over 40 days longer than two years ago'}`,
  borrow: (v) => (v >= 5 ? 'Spends more cash than it makes, and debt has multiplied' : `Spends more cash than it makes, and debt is up ${pc(v)}`),
  mcap: (v) => `The market values it at only ${x1(v)} times what it owes`,
};
export const FR_COLOR: Record<FrBand, string> = { STRONG: '#15803d', OK: '#4d7c0f', WEAK: '#b45309', DANGER: '#dc2626' };
export const FR_WORD: Record<FrBand, string> = { STRONG: 'Strong', OK: 'OK', WEAK: 'Weak', DANGER: 'Danger' };

// zzz1423 — an empty score always says why, in a word on the chip and in a sentence on hover / in the panel.
const EMPTY: Record<'lender' | 'thin' | 'pending' | 'absent', [string, string]> = {
  lender: ['bank / lender', 'Not scored: a bank, lender, insurer or property trust lives on debt, so these checks do not fit.'],
  thin: ['too few figures', 'Not scored: too few figures in the yearly accounts we hold.'],
  pending: ['next data update', 'Not scored yet: the score is filled in when our stock data is next rebuilt.'],
  absent: ['not in our list', 'Not scored: this company is not in our stock screener data, so we hold no accounts for it.'],
};
/** Reads the fields back. Without a score, `why` + `note` say the reason: a lender, too few figures, a snapshot built before the score
 *  existed (row without the fields), or a company the snapshot does not hold (no row). */
export function readForensic(row: unknown, market: FrMarket): ForensicRead {
  const r = row as FrRowFields | null | undefined;
  if (!r || !fin(r.fsc)) {
    const [why, note] = EMPTY[!r ? 'absent' : r.fscN ?? 'pending'];
    return { score: null, band: null, at: null, checked: null, warnings: [], note, why };
  }
  const band = forensicBand(r.fsc);
  return {
    score: r.fsc, band, at: r.fscAt ?? null, checked: r.fscK ?? null,
    warnings: (r.fscW || []).map(([id, points, v]) => ({ id, points, text: TEXT[id] ? TEXT[id](v, market) : id })),
    note: band === 'DANGER' ? (market === 'US' ? 'Looks like companies that later went bankrupt. About 1 in 10 US companies this low did within two years, against 1 in 300 of the strong ones.' : 'Looks like Indian companies in or near default: 4 in 10 first-time failures scored this low beforehand, against 1 in 10 of the others.') : band === 'WEAK' ? (market === 'US' ? 'Several warning signs. Check debt and cash before buying.' : 'Several warning signs. Check debt and cash before buying: 9 in 10 Indian first-time failures scored 60 or less beforehand, against 2 in 10 of the others.') : band === 'OK' ? 'Some warning signs, nothing alarming.' : 'Few or no warning signs of bankruptcy.',
  };
}
export function forensicTip(f: ForensicRead): string {
  if (f.score == null) return f.note;
  return [`Forensic score ${f.score}/100: ${FR_WORD[f.band!]}`, f.note, ...f.warnings.map((w) => `− ${w.points}  ${w.text}`), `Yearly accounts${f.at ? ` to ${f.at}` : ''}, ${f.checked?.replace('/', ' of ')} checks known. It cannot see fraud hidden in clean accounts.`].join('\n');
}
