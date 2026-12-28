// ═══════════════════════════════════════════════════════════════════════════
// FORENSIC SCORE FOR EVERY COMPANY (zzz1419). 0–100, 100 = no warning sign. Pure; India and USA.
//
// Question it answers: "does this company look like the ones that went bankrupt, one year before they did?"
// It is NOT the Company Lab forensic score (lib/company-lab/forensic.ts), which reads one company in depth for signs of
// flattered profit. The study behind this file found that accrual and receivable checks hardly warn of a US bankruptcy;
// debt, thin interest cover, weak cash and shrinking equity do.
//
// EVIDENCE (Dec 2026; docs/forensic-score-study.md):
//   • USA, run again 28 Dec 2026 (zzz1481): 39,301 company-years from SEC filings (revenue ≥ $10M, assets ≥ $20M). Weights chosen on filings to 2017, tested on
//     2018–2024: DANGER held 78% of the companies that went bankrupt within 12 months and 14% of the rest. Bankrupt within two
//     years: 10.4% of DANGER, 2.3% of WEAK, 0.9% of OK, 0.3% of STRONG. Better than Altman Z'' on the same companies.
//   • India: companies that went into insolvency or collapsed, last accounts before the event, against today's listed companies.
//     The shared weights came from the USA; the receivable and "borrowing to cover a cash hole" checks were added on 2010–2018
//     and tested on 2019–2024. First defaults with a sourced date, 2011–2024: of 57 companies DANGER held 22 (39%), 60 or less
//     held 38 (67%); of the others 9% and 21%. One in three scored above 60 beforehand. Details: docs/forensic-score-study.md.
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
  /** no debt line and no interest bill were found, so debt was taken as 0 without proof (USA, SEC frames only) */ debtAssumed?: true;
}
export type FrId = 'liab' | 'cover' | 'cash' | 'hole' | 'repay' | 'debt' | 'equity' | 'liabUp' | 'loss' | 'short' | 'recv' | 'borrow' | 'mcap';
/** a warning: check, points taken off, the figure behind it */
export type FrWarning = [id: FrId, points: number, figure: number];
export type FrBand = 'STRONG' | 'OK' | 'WEAK' | 'DANGER';
export interface FrResult { score: number; warnings: FrWarning[]; known: number; total: number; /** checks that could not be read */ unread: FrId[] }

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
  const warnings: FrWarning[] = [], unread: FrId[] = [];
  let known = 0, total = 0;
  /** `figure` null = the check could not be read: it neither passes nor fails */
  const check = (id: FrId, figure: number | null, points: (v: number) => number) => {
    total++;
    if (figure == null) { unread.push(id); return; }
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
  return { score: Math.max(0, 100 - warnings.reduce((s, w) => s + w[1], 0)), warnings, known, total, unread };
}

// ── zzz1426: cash notes ──────────────────────────────────────────────────────
// Facts a buyer wants next to the score. They take NO points off: they were not part of the back-test (docs/forensic-score-study.md),
// so nothing shows that they warn of a bankruptcy, but a high score must not hide them.
export type FrNoteId = 'conv' | 'fcf3' | 'issue';
export type FrNote = [id: FrNoteId, figure: number];
export function forensicCashNotes(years: ReadonlyArray<FrYear | null>): FrNote[] {
  const y = [years[0], years[1], years[2]], out: FrNote[] = [];
  const sum = (k: 'profit' | 'cfo' | 'fcf', n = 3) => (y.slice(0, n).every((v) => v && fin(v[k])) ? y.slice(0, n).reduce((s, v) => s + (v![k] as number), 0) : null);
  const np = sum('profit'), cfo = sum('cfo'), fcf = sum('fcf');
  if (np != null && np > 0 && cfo != null && cfo < 0.5 * np) out.push(['conv', r2(cfo / np)]);
  if (fcf != null && fcf < 0) out.push(['fcf3', r2(fcf)]);
  // equity that did not come from profit in the last two years, against the equity it started with (a bonus issue or split changes nothing here)
  const e0 = y[0]?.equity, e2 = y[2]?.equity, p2 = sum('profit', 2);
  if (fin(e0) && fin(e2) && e2 > 0 && p2 != null && (e0 - e2 - p2) / e2 > 0.25) out.push(['issue', r2((e0 - e2 - p2) / e2)]);
  return out;
}

/** Days since a year-end written "Mar 2026" or "2025-12-31"; null when unreadable. */
export function accountsAgeDays(at: string | null | undefined, now = Date.now()): number | null {
  const s = String(at || ''), m = /^([A-Z][a-z]{2}) (\d{4})/.exec(s);
  const t = m ? Date.parse(`1 ${m[1]} ${m[2]} UTC`) + 30 * 86_400_000 : Date.parse(s);
  return Number.isFinite(t) ? Math.floor((now - t) / 86_400_000) : null;
}
/** a newer yearly report is overdue by then (India files within 6 months of the next year-end, US filers within 4) */
export const FR_MAX_AGE_DAYS = 610;

/** Companies whose debt IS the business: the checks do not fit them. */
const LENDER = /\bbank|nbfc|\blend|insur|\bfinance\b|financial (?:institution|service|product)|micro ?fin|savings inst|investment (?:compan|manag|bank)|holding compan|asset manag|brok|capital market|\breits?\b|real estate investment trust|blank check|trusts except/i;
export const forensicLender = (sector: string | null | undefined, industry: string | null | undefined): boolean => {
  const i = String(industry || '').trim();
  if (!i) return /^(finance|financials?|financial services)$/i.test(String(sector || '').trim());
  return LENDER.test(i) && !/software/i.test(i);
};

// ── the snapshot row ─────────────────────────────────────────────────────────
/** fields on ScreenRow: fsc score · fscAt year-end · fscW warnings · fscK "known/total" · fscM checks not read · fscQ cash notes
 *  (no points) · fscN why there is no score */
export interface FrRowFields { fsc?: number; /** zzz1449: score with a newer half-year balance sheet */ fscH?: FrLater; fscAt?: string; fscW?: FrWarning[]; fscK?: string; fscM?: FrId[]; fscQ?: FrNote[]; fscN?: 'lender' | 'thin' | 'old' }
/** [date, score with that balance sheet, liabilities ÷ assets, debt ÷ assets] */
export type FrLater = [at: string, score: number, liab: number, debt: number | null];
/** The balance sheet of a later half-year (India files one for September); profit and cash figures stay those of the last full year. */
export interface FrSheet { at: string; assets: number; liab: number; equity: number | null; debt: number | null }
/** zzz1449 — the same checks with the newer balance sheet put in. Shown next to the score, never instead of it: the back-test used
 *  year-end accounts only. null = no later sheet, or it moves the score by less than 10 points. */
export function forensicLater(market: FrMarket, years: ReadonlyArray<FrYear | null>, later: FrSheet | null | undefined, marketCap: number | null, score: number): FrLater | null {
  if (!later || !years[0] || !(later.assets > 0) || !(later.liab > 0)) return null;
  const r = forensicRisk(market, [{ ...years[0], assets: later.assets, liab: later.liab, equity: later.equity, debt: later.debt }, years[1] ?? null, years[2] ?? null], marketCap);
  return r && Math.abs(r.score - score) >= 10 ? [later.at, r.score, r2(later.liab / later.assets), fin(later.debt) ? r2(later.debt / later.assets) : null] : null;
}
export function forensicRowFields(market: FrMarket, d: { at: string | null; years: ReadonlyArray<FrYear | null>; later?: FrSheet | null } | null | undefined, o: { marketCap: number | null; lender: boolean; now?: number }): FrRowFields {
  if (o.lender) return { fscN: 'lender' };
  const r = d ? forensicRisk(market, d.years, o.marketCap) : null;
  if (!r) return { fscN: 'thin' };
  if ((accountsAgeDays(d!.at, o.now) ?? 0) > FR_MAX_AGE_DAYS) return { fscN: 'old', fscAt: d!.at! };   // zzz1426: a 2018 balance sheet says nothing about today
  const notes = forensicCashNotes(d!.years), later = forensicLater(market, d!.years, d!.later, o.marketCap, r.score);
  return { fsc: r.score, ...(later ? { fscH: later } : {}), ...(d!.at ? { fscAt: d!.at } : {}), ...(r.warnings.length ? { fscW: r.warnings } : {}), fscK: `${r.known}/${r.total}`, ...(r.unread.length ? { fscM: r.unread } : {}), ...(notes.length ? { fscQ: notes } : {}) };
}

export interface ForensicRead {
  score: number | null; band: FrBand | null; at: string | null; checked: string | null;
  /** biggest first, plain words */ warnings: Array<{ id: FrId; points: number; text: string }>;
  /** facts to look at, no points off */ notes: string[];
  /** checks that could not be read, plain words; empty when all were */ unread: string[];
  /** zzz1449: the same checks with a newer half-year balance sheet, when that moves the score by 10 points or more */ later?: { at: string; score: number; band: FrBand; text: string };
  /** 3 or more checks could not be read: said on the chip */ partial?: true;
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
  debt: (v, m) => `Debt${m === 'IN' ? ' (rent contracts included)' : ''} is ${pc(v)} of assets`,
  equity: (v) => (v <= 0 ? "Shareholders' equity is wiped out" : `Shareholders' equity fell ${pc(1 - v)} in a year`),
  liabUp: (v) => `Liabilities rose ${Math.round(v * 100)} points of assets in a year`,
  loss: (v) => (v >= 3 ? 'Losses three years in a row' : v === 2 ? 'Losses two years in a row' : 'Loss last year'),
  short: (v) => `Short-term assets cover only ${pc(v)} of the bills due within a year`,
  recv: (v) => `Customers take ${Math.round(v)} days to pay${v > 150 ? '' : ', over 40 days longer than two years ago'}`,
  borrow: (v) => (v >= 5 ? 'Spends more cash than it makes, and debt has multiplied' : `Spends more cash than it makes, and debt is up ${pc(v)}`),
  mcap: (v) => `The market values it at only ${x1(v)} times what it owes`,
};
const NOTE: Record<FrNoteId, (v: number, m: FrMarket) => string> = {
  conv: (v) => (v < 0 ? 'Three years of profit, but operations burned cash over the same time' : `Only ${pc(v)} of three years of profit arrived as cash`),
  fcf3: () => 'Spent more cash than it made over three years, investments included',
  issue: (v) => `Equity grew ${pc(v)} beyond its profits in two years, usually from issuing new shares`,
};
const UNREAD: Record<FrId, string> = { liab: 'liabilities', cover: 'interest cover', cash: 'operating cash', hole: 'cash hole', repay: 'years to repay debt', debt: 'debt', equity: 'change in equity', liabUp: 'rise in liabilities', loss: 'losses', short: 'short-term bills', recv: 'days to collect', borrow: 'borrowing to cover a cash hole', mcap: 'market value' };
export const FR_COLOR: Record<FrBand, string> = { STRONG: '#15803d', OK: '#4d7c0f', WEAK: '#b45309', DANGER: '#dc2626' };
/** zzz1426: 'Low risk', not 'Strong': the score says how little a company looks like one that goes bankrupt, not how good it is */
export const FR_WORD: Record<FrBand, string> = { STRONG: 'Low risk', OK: 'OK', WEAK: 'Weak', DANGER: 'Danger' };

// zzz1423 — an empty score always says why, in a word on the chip and in a sentence on hover / in the panel.
const EMPTY: Record<'lender' | 'thin' | 'old' | 'pending' | 'absent', [string, string]> = {
  lender: ['bank / lender', 'Not scored: a bank, lender, insurer or property trust lives on debt, so these checks do not fit.'],
  thin: ['too few figures', 'Not scored: too few figures in the yearly accounts we hold.'],
  old: ['accounts too old', 'Not scored: the newest yearly accounts we can read are more than 20 months old.'],
  pending: ['next data update', 'Not scored yet: the score is filled in when our stock data is next rebuilt.'],
  absent: ['not in our list', 'Not scored: this company is not in our stock screener data, so we hold no accounts for it.'],
};
/** Reads the fields back. Without a score, `why` + `note` say the reason: a lender, too few figures, a snapshot built before the score
 *  existed (row without the fields), or a company the snapshot does not hold (no row). */
export function readForensic(row: unknown, market: FrMarket): ForensicRead {
  const r = row as FrRowFields | null | undefined;
  if (!r || !fin(r.fsc)) {
    const [why, note] = EMPTY[!r ? 'absent' : r.fscN ?? 'pending'];
    return { score: null, band: null, at: r?.fscAt ?? null, checked: null, warnings: [], notes: [], unread: [], note: r?.fscN === 'old' && r.fscAt ? `${note.slice(0, -1)} (${r.fscAt}).` : note, why };
  }
  const band = forensicBand(r.fsc), h = r.fscH;
  return {
    ...(h ? { later: { at: h[0], score: h[1], band: forensicBand(h[1]), text: `With the ${h[0]} balance sheet the same checks give ${h[1]} (${FR_WORD[forensicBand(h[1])]}): liabilities ${pc(h[2])} of assets${h[3] == null ? '' : `, debt ${pc(h[3])}`}.` } } : {}),
    ...((r.fscM?.length ?? 0) >= 3 ? { partial: true as const } : {}),
    score: r.fsc, band, at: r.fscAt ?? null, checked: r.fscK ?? null,
    warnings: (r.fscW || []).map(([id, points, v]) => ({ id, points, text: TEXT[id] ? TEXT[id](v, market) : id })),
    notes: (r.fscQ || []).flatMap(([id, v]) => (NOTE[id] && !(id === 'fcf3' && (r.fscW || []).some((w) => w[0] === 'borrow')) ? [NOTE[id](v, market)] : [])),
    unread: (r.fscM || []).map((id) => UNREAD[id] ?? id),
    note: band === 'DANGER' ? (market === 'US' ? 'Looks like companies that later went bankrupt. About 1 in 10 US companies this low did within two years, against 1 in 300 of the strong ones.' : 'Looks like Indian companies in or near default: 4 in 10 first-time failures scored this low beforehand, against 1 in 10 of the others.') : band === 'WEAK' ? (market === 'US' ? 'Several warning signs. Check debt and cash before buying.' : 'Several warning signs. Check debt and cash before buying: 2 in 3 Indian first-time failures scored 60 or less beforehand, against 2 in 10 of the others.') : band === 'OK' ? 'Some warning signs, nothing alarming.' : 'Few or no warning signs of bankruptcy. It does not say the business is good.',
  };
}
export const unreadLine = (f: ForensicRead): string => (f.unread.length ? ` Not readable: ${f.unread.join(', ')}; with them the score could be lower.` : '');
export function forensicTip(f: ForensicRead): string {
  if (f.score == null) return f.note;
  return [`Forensic score ${f.score}/100: ${FR_WORD[f.band!]} (bankruptcy check)`, f.note, ...(f.later ? [f.later.text] : []), ...f.warnings.map((w) => `− ${w.points}  ${w.text}`), ...f.notes.map((n) => `•  ${n} (no points off)`), `Yearly accounts${f.at ? ` to ${f.at}` : ''}, ${f.checked?.replace('/', ' of ')} checks known.${unreadLine(f)} It cannot see fraud hidden in clean accounts.`].join('\n');
}
