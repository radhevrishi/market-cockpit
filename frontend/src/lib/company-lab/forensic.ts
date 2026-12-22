// ═══════════════════════════════════════════════════════════════════════════
// COMPANY LAB — FORENSIC SCORE (zzz1310a). Pure; India and USA alike.
//
// 0–100, 100 = clean. Each check is PASS / WARN / FAIL / NOT KNOWN with the figures behind it. A figure that is not in our
// data is NOT KNOWN — it never passes and never fails. Checks the source can never have (India: SBC, short-term debt
// split, one-off charges; USA: promoter holding) are marked "not in our data for this market" and left out of coverage.
//
// FAMILIES (a family is one kind of problem; correlated checks inside it are not counted as separate alarms):
//   cash     profit backed by cash (3 and 5 yrs), Sloan accruals, profit up while cash falls
//   wc       receivable days, inventory days, cash conversion cycle / working-capital days
//   manip    Beneish M-score (8 inputs, ≥ 6 known; missing ones set to 1 = neutral, and named), depreciation-rate cut
//   income   other income share of profit before tax, tax-rate swings / very low tax, recurring "one-off" charges,
//            cash that earns too little (a classic sign the cash may not be there)
//   capital  capex far above depreciation without sales following, capital stuck in construction (CWIP) / intangibles piling up
//   debt     debt growing faster than equity, interest cover, short-term debt share, large cash AND large debt together
//   owners   share count growth, share-based pay (USA), promoter selling (India)
//   distress Altman Z (Z'' for non-manufacturers / India — book values only; original Z for US manufacturers), Piotroski F
//
// SCORE: weighted average of the known checks (PASS 1, WARN 0.5, FAIL 0) × 100. Thin data is pulled toward 70 (neutral),
// never pushed down. A family is SEVERE when its key failure shows (cash: 2+ of its checks fail; wc: receivable days fail,
// or inventory + cycle both fail; manip: Beneish fails; owners: promoter fails; capital: capex AND construction fail).
// One severe family caps the forensic score at 55 (CONCERN); two or more at 35 (RED FLAG).
// GRADE: CLEAN ≥ 75 · WATCH 60–74 · CONCERN 40–59 · RED FLAG < 40 · NOT ENOUGH DATA when fewer than 4 checks are known.
//
// LENDERS (banks, NBFCs, insurers — India "Financing Profit" / deposits, or the industry name): cash flow includes loans
// given and taken, so cash conversion, accruals, Beneish, Altman, working capital and capex checks are NOT KNOWN for them.
//
// HOW IT MEETS THE OVERALL SCORE (score.ts): `scoreForOverall` = the forensic score WITHOUT the checks the safety pillar
// already holds (share count growth) is one more part of the safety pillar; CONCERN caps the overall at 65, RED FLAG at
// 55. Caps never add — the lowest cap that applies wins, so a company that also trips red flag R1 / R2 (cap 60) is
// capped once, not twice.
//
// THRESHOLDS — checked for Indian small caps (fast growth, working-capital heavy, 25% tax) and US companies (losses and
// tax credits common, convertible debt common):
//   CFO ÷ profit 3 yrs: PASS ≥ 0.8, WARN 0.5–0.8, FAIL < 0.5 · 5 yrs: PASS ≥ 0.8, WARN 0.6–0.8, FAIL < 0.6
//   Sloan accruals (profit − CFO) ÷ average assets, 3-yr average: PASS ≤ 0.05, WARN ≤ 0.10, FAIL > 0.10 (latest > 0.20 also FAIL)
//   Receivable days: FAIL up 30+ days AND 40%+ in 2 yrs; WARN up 15+ days AND 20%+, or above 180 days
//   Inventory days: FAIL up 40+ days AND 40%+; WARN up 20+ AND 25%+ · cycle / WC days: FAIL +45 days, WARN +25
//   Beneish (8-variable): PASS ≤ −2.22; WARN −2.22…−1.78, or above −1.78 driven by sales growth alone; FAIL above −1.78 with
//     2+ of the manipulation-specific indexes (receivables 1.465, gross margin 1.193, asset quality 1.254, accruals 0.031)
//     at the level of the companies Beneish caught — fast growers alone do not fail it
//   Altman Z'': safe > 2.6, grey 1.1–2.6, distress < 1.1 · original Z: > 2.99 / 1.81–2.99 / < 1.81
//   Other income ÷ PBT: WARN > 25%, FAIL > 50% (at most WARN when the company holds a large cash / investment pile)
//   Interest cover (EBIT ÷ interest): PASS ≥ 4, WARN 1.5–4, FAIL < 1.5
//   Cash AND debt each ≥ 15% of assets: WARN; India ≥ 25% each: FAIL (USA stays WARN — convertible notes)
//   Share count 3 yrs: WARN ≥ 8%, FAIL ≥ 20% · SBC ÷ revenue: WARN 5–15%, FAIL > 15%
//   Promoter (India): FAIL −5 pts in a year or −10 in 3 yrs; WARN −2 / −5
// ═══════════════════════════════════════════════════════════════════════════
import type { AnnualRow, ForensicYear } from './core';

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export type FState = 'pass' | 'warn' | 'fail' | 'unknown';
export type FFamily = 'cash' | 'wc' | 'manip' | 'income' | 'capital' | 'debt' | 'owners' | 'distress';
export const FAMILY_LABEL: Record<FFamily, string> = {
  cash: 'Profit vs cash', wc: 'Working capital', manip: 'Signs of earnings management', income: 'Quality of income',
  capital: 'Capital spending', debt: 'Debt', owners: 'Owners and dilution', distress: 'Financial strength',
};
export interface FCheck {
  id: string; family: FFamily; label: string; state: FState; value: string; why: string; weight: number;
  /** false = our data for this market never has the figure (left out of coverage) */
  avail: boolean;
  /** the overall score's safety pillar already holds this fact — left out of `scoreForOverall` */
  overlap?: boolean;
}
export type FGrade = 'CLEAN' | 'WATCH' | 'CONCERN' | 'RED FLAG' | 'NOT ENOUGH DATA';
export interface BeneishParts { m: number | null; known: number; missing: string[]; idx: Record<string, number | null>; years: string | null }
export interface ForensicReport {
  score: number | null; grade: FGrade; reasons: string[]; checks: FCheck[];
  known: number; total: number; coverage: number;
  severe: FFamily[]; scoreForOverall: number | null; thin: boolean; lender: boolean;
  beneish: BeneishParts | null; altman: { z: number | null; kind: "Z''" | 'Z'; zone: string | null; approx: boolean; parts: string } | null;
  piotroski: { f: number | null; known: number; from: 'company-lab' | 'screener' | null };
  byHand: Array<{ label: string; why: string }>;
  notes: string[];
}
export interface ForensicInput {
  market: 'IN' | 'US'; industry: string | null; rows: AnnualRow[]; cap: number | null;
  /** share count change over up to 3 years (quarterly.ts dilution), % */
  dilution?: number | null; dilutionText?: string | null;
  /** promoter % change over the last ~4 quarters, and the quarterly series (oldest first) when known */
  promChg?: number | null; promFrom?: string | null; promSeries?: { h: string[]; prom: (number | null)[] } | null;
  /** the stock screener's own Piotroski F-score, used when our yearly figures cannot give one */
  snapshotFs?: number | null;
}

const LENDER_RE = /\bbank|financ|nbfc|lend|insur|housing fin|micro ?fin|credit|asset manag|brok|capital market|reit\b|real estate investment trust|savings institution/i;
const MANUF_RE = /manufactur|machinery|semiconductor|auto parts|chemical|steel|metal|industrial|electrical|aerospace|electronic comp|paper|plastic|textile|packag|building products|equipment/i;

/** money in the card's unit: $ million (USA) or ₹ crore (India) */
export function fmtMoney(v: number | null | undefined, m: 'IN' | 'US'): string {
  if (!fin(v)) return 'not known';
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  if (m === 'IN') return `${s}₹${a >= 100 ? Math.round(a).toLocaleString('en-IN') : a.toFixed(a >= 10 ? 0 : 1)} Cr`;
  return a >= 1000 ? `${s}$${(a / 1000).toFixed(2)}B` : `${s}$${a.toFixed(a >= 100 ? 0 : 1)}M`;
}
const pct = (v: number | null | undefined, d = 0) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%` : 'not known');
const z = (o: ForensicYear | undefined, k: keyof ForensicYear): number | null => { const v = o?.[k]; return fin(v) ? v : null; };

/** Receivable / inventory / payable days of one year: India prints them; USA works them out from the balance sheet. */
function daysOf(r: AnnualRow, k: 'recv' | 'inv' | 'pay'): number | null {
  const f = r.fz;
  if (k === 'recv') { const d = z(f, 'recvDays'); if (d != null) return d; const rc = z(f, 'recv'); return rc != null && fin(r.revenue) && r.revenue > 0 ? r1((rc / r.revenue) * 365) : null; }
  const d = z(f, k === 'inv' ? 'invDays' : 'payDays'); if (d != null) return d;
  const bal = z(f, k === 'inv' ? 'inv' : 'payables'), gm = z(f, 'gm');
  const cogs = fin(r.revenue) && r.revenue > 0 ? (gm != null ? r.revenue * (1 - gm / 100) : null) : null;
  return bal != null && cogs != null && cogs > 0 ? r1((bal / cogs) * 365) : null;
}
function cycleOf(r: AnnualRow): { v: number | null; kind: string } {
  const c = z(r.fz, 'ccc'); if (c != null) return { v: c, kind: 'cash conversion cycle' };
  const d = daysOf(r, 'recv'), i = daysOf(r, 'inv'), p = daysOf(r, 'pay');
  if (d != null && i != null && p != null) return { v: r1(d + i - p), kind: 'cash conversion cycle' };
  const w = z(r.fz, 'wcDays'); if (w != null) return { v: w, kind: 'working-capital days' };
  return { v: null, kind: 'cash conversion cycle' };
}

/** Beneish M-score on the last two years (8 inputs; at least 6 known, missing ones set to 1 = neutral). */
export function beneish(rows: AnnualRow[]): BeneishParts | null {
  const ok = rows.filter((r) => fin(r.revenue) && r.revenue > 0);
  if (ok.length < 2) return null;
  const t = ok[ok.length - 1], p = ok[ok.length - 2];
  const ft = t.fz, fp = p.fz;
  const ratio = (a: number | null, b: number | null) => (a != null && b != null && b !== 0 ? a / b : null);
  const clampI = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Math.max(0.2, Math.min(5, v)));
  const dT = daysOf(t, 'recv'), dP = daysOf(p, 'recv');
  const DSRI = dT != null && dP != null && dP > 0 ? dT / dP : null;
  const gT = z(ft, 'gm'), gP = z(fp, 'gm');
  const GMI = gT != null && gP != null && gT > 0 && gP > 0 ? gP / gT : null;
  const taT = z(ft, 'totalAssets'), taP = z(fp, 'totalAssets');
  const soft = (f: ForensicYear | undefined, ta: number | null) => { const ca = z(f, 'curAssets'), pp = z(f, 'ppe'); return ca != null && pp != null && ta != null && ta > 0 ? 1 - (ca + pp) / ta : null; };
  const sT = soft(ft, taT), sP = soft(fp, taP);
  const AQI = sT != null && sP != null && sP > 0.01 ? sT / sP : null;
  const SGI = t.revenue! / p.revenue!;
  const depR = (f: ForensicYear | undefined) => { const d = z(f, 'dep'), pp = z(f, 'ppe'); return d != null && pp != null && d + pp > 0 ? d / (d + pp) : null; };
  const DEPI = ratio(depR(fp), depR(ft));
  const sgT = z(ft, 'sga'), sgP = z(fp, 'sga');
  const SGAI = sgT != null && sgP != null && sgP > 0 ? (sgT / t.revenue!) / (sgP / p.revenue!) : null;
  const lev = (r: AnnualRow, f: ForensicYear | undefined, ta: number | null) => {
    const cl = z(f, 'curLiab') ?? z(f, 'otherLiab'), d = fin(r.debt) ? r.debt : null;
    return cl != null && d != null && ta != null && ta > 0 ? (cl + d) / ta : null;
  };
  const LVGI = ratio(lev(t, ft, taT), lev(p, fp, taP));
  const TATA = fin(t.netIncome) && fin(t.cfo) && taT != null && taT > 0 ? (t.netIncome - t.cfo) / taT : null;
  const idx: Record<string, number | null> = { DSRI: clampI(DSRI), GMI: clampI(GMI), AQI: clampI(AQI), SGI: clampI(SGI), DEPI: clampI(DEPI), SGAI: clampI(SGAI), LVGI: clampI(LVGI), TATA: TATA == null ? null : Math.max(-1, Math.min(1, TATA)) };
  const missing = Object.entries(idx).filter(([, v]) => v == null).map(([k]) => k);
  const known = 8 - missing.length;
  const v = (k: string) => idx[k] ?? (k === 'TATA' ? 0 : 1);
  const m = known >= 6 ? r2(-4.84 + 0.92 * v('DSRI') + 0.528 * v('GMI') + 0.404 * v('AQI') + 0.892 * v('SGI') + 0.115 * v('DEPI') - 0.172 * v('SGAI') + 4.679 * v('TATA') - 0.327 * v('LVGI')) : null;
  for (const k of Object.keys(idx)) if (idx[k] != null) idx[k] = r2(idx[k]!);
  return { m, known, missing, idx, years: `${p.label} → ${t.label}` };
}

/** Altman Z: original (US manufacturers, market value of equity) or Z'' (everyone else; book values only). */
export function altman(r: AnnualRow, market: 'IN' | 'US', industry: string | null, cap: number | null): ForensicReport['altman'] {
  const f = r.fz, ta = z(f, 'totalAssets');
  if (ta == null || ta <= 0) return null;
  const approx = market === 'IN';
  const ca = z(f, 'curAssets') ?? (approx ? z(f, 'otherAssets') : null), cl = z(f, 'curLiab') ?? (approx ? z(f, 'otherLiab') : null);
  const re = z(f, 'retained'), ebit = z(f, 'ebit'), eq = fin(r.equity) ? r.equity : null;
  const tl = z(f, 'totalLiab') ?? (eq != null ? ta - eq : null);
  if (ca == null || cl == null || re == null || ebit == null || tl == null || tl <= 0) return { z: null, kind: "Z''", zone: null, approx, parts: 'needs current assets, current liabilities, retained earnings, operating profit and total liabilities' };
  const x1 = (ca - cl) / ta, x2 = re / ta, x3 = ebit / ta;
  if (market === 'US' && industry && MANUF_RE.test(industry) && fin(cap) && cap > 0 && fin(r.revenue)) {
    const zz = r2(1.2 * x1 + 1.4 * x2 + 3.3 * x3 + 0.6 * (cap / tl) + 1.0 * (r.revenue / ta));
    return { z: zz, kind: 'Z', approx: false, zone: zz > 2.99 ? 'safe' : zz >= 1.81 ? 'grey' : 'distress', parts: `working capital ${r2(x1)}, retained ${r2(x2)}, operating profit ${r2(x3)} of assets; market value ${r2(cap / tl)}× liabilities; sales ${r2(r.revenue / ta)}× assets (${r.label})` };
  }
  const eqv = eq ?? ta - tl;
  const zz = r2(6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * (eqv / tl));
  return { z: zz, kind: "Z''", approx, zone: zz > 2.6 ? 'safe' : zz >= 1.1 ? 'grey' : 'distress', parts: `working capital ${r2(x1)}, ${approx ? 'reserves' : 'retained earnings'} ${r2(x2)}, operating profit ${r2(x3)} of assets; equity ${r2(eqv / tl)}× liabilities (${r.label})${approx ? ' — India: current assets / liabilities ≈ screener.in "other assets / other liabilities", reserves include share premium' : ''}` };
}

/** Piotroski F-score (9 checks) on the last two years; needs 7+ known (scaled to 9 when one or two are missing). */
export function piotroski(rows: AnnualRow[]): { f: number | null; known: number } {
  const ok = rows.filter((r) => fin(r.netIncome) && fin(r.fz?.totalAssets));
  if (ok.length < 2) return { f: null, known: 0 };
  const t = ok[ok.length - 1], p = ok[ok.length - 2];
  const TA1 = t.fz!.totalAssets!, TA0 = p.fz!.totalAssets!;
  if (!(TA1 > 0 && TA0 > 0)) return { f: null, known: 0 };
  let pts = 0, known = 0;
  const chk = (ok2: boolean | null) => { if (ok2 == null) return; known++; if (ok2) pts++; };
  chk(t.netIncome! > 0);
  chk(fin(t.cfo) ? t.cfo > 0 : null);
  chk(t.netIncome! / TA1 > p.netIncome! / TA0);
  chk(fin(t.cfo) ? t.cfo > t.netIncome! : null);
  chk(fin(t.debt) && fin(p.debt) ? t.debt / TA1 <= p.debt / TA0 : null);
  const cr = (r: AnnualRow) => { const a = z(r.fz, 'curAssets') ?? z(r.fz, 'otherAssets'), l = z(r.fz, 'curLiab') ?? z(r.fz, 'otherLiab'); return a != null && l != null && l > 0 ? a / l : null; };
  const c1 = cr(t), c0 = cr(p); chk(c1 != null && c0 != null ? c1 > c0 : null);
  const s1 = t.shares ?? t.sharesEst, s0 = p.shares ?? p.sharesEst;
  chk(fin(s1) && fin(s0) && s0 > 0 ? s1 <= s0 * 1.02 : null);
  const g1 = z(t.fz, 'gm'), g0 = z(p.fz, 'gm'); chk(g1 != null && g0 != null ? g1 > g0 : null);
  chk(fin(t.revenue) && fin(p.revenue) ? t.revenue / TA1 > p.revenue / TA0 : null);
  return { f: known >= 7 ? (known === 9 ? pts : r1((pts * 9) / known)) : null, known };
}

const W: Record<string, number> = {
  cash3: 2, cash5: 2.5, sloan: 3, gap: 2, recv: 3, inv: 2, cycle: 1.5, beneish: 3, depi: 1,
  otherInc: 2, tax: 1, oneOff: 1, cashYield: 1.5, capex: 2, cwip: 2, intang: 1.5,
  debtGrowth: 2, cover: 2, shortDebt: 1, cashDebt: 2, dilution: 2, sbc: 1.5, promoter: 3, altman: 2, piotroski: 1.5,
};

export function forensicReport(x: ForensicInput): ForensicReport {
  const m = x.market, money = (v: number | null | undefined) => fmtMoney(v, m);
  const rows = x.rows.filter((r) => fin(r.revenue) || fin(r.netIncome));
  const lender = rows.some((r) => r.fz?.lender) || (!!x.industry && LENDER_RE.test(x.industry));
  const C: FCheck[] = [];
  const add = (id: string, family: FFamily, label: string, state: FState, value: string, why: string, o: { avail?: boolean; overlap?: boolean } = {}) =>
    C.push({ id, family, label, state, value, why, weight: W[id] ?? 1, avail: o.avail ?? true, ...(o.overlap ? { overlap: true } : {}) });
  const notLender = (id: string, family: FFamily, label: string) => add(id, family, label, 'unknown', 'not used for a lender', 'For banks, NBFCs and insurers, cash flow includes loans given and deposits taken, so this check does not apply.', { avail: false });
  const L = rows[rows.length - 1];

  // ── cash ────────────────────────────────────────────────────────────────
  const cashRatio = (n: number) => {
    const s = rows.filter((r) => fin(r.cfo) && fin(r.netIncome)).slice(-n);
    if (s.length < n) return { v: null as number | null, txt: `needs ${n} years of profit and operating cash`, s };
    const ni = s.reduce((a, r) => a + r.netIncome!, 0), cf = s.reduce((a, r) => a + r.cfo!, 0);
    if (ni <= 0) return { v: null, txt: `total profit over ${n} years is not positive — ratio not meaningful`, s };
    return { v: r2(cf / ni), txt: `operating cash ${money(cf)} vs profit ${money(ni)} over ${s[0].label} → ${s[s.length - 1].label}`, s };
  };
  if (lender) { notLender('cash3', 'cash', 'Profit backed by cash (3 years)'); notLender('cash5', 'cash', 'Profit backed by cash (5 years)'); notLender('sloan', 'cash', 'Accruals (Sloan ratio)'); notLender('gap', 'cash', 'Profit rising while cash falls'); }
  else {
    const c3 = cashRatio(3), c5 = cashRatio(5);
    add('cash3', 'cash', 'Profit backed by cash (3 years)', c3.v == null ? 'unknown' : c3.v >= 0.8 ? 'pass' : c3.v >= 0.5 ? 'warn' : 'fail', c3.v == null ? c3.txt : `${c3.v}× — ${c3.txt}`, 'Operating cash ÷ net profit, added up over 3 years. Under 0.5× means most of the profit never arrived as cash.');
    add('cash5', 'cash', 'Profit backed by cash (5 years)', c5.v == null ? 'unknown' : c5.v >= 0.8 ? 'pass' : c5.v >= 0.6 ? 'warn' : 'fail', c5.v == null ? c5.txt : `${c5.v}× — ${c5.txt}`, 'The same over 5 years — a longer window smooths one bad working-capital year. Under 0.6× over 5 years is a classic warning in Indian small caps.');
    // Sloan accruals
    const sl: Array<{ l: string; v: number }> = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], p = rows[i - 1], a = z(r.fz, 'totalAssets'), b = z(p.fz, 'totalAssets');
      if (fin(r.netIncome) && fin(r.cfo) && a != null && b != null && a + b > 0) sl.push({ l: r.label, v: (r.netIncome - r.cfo) / ((a + b) / 2) });
    }
    const s3 = sl.slice(-3);
    if (s3.length >= 2) {
      const avg = s3.reduce((a, x) => a + x.v, 0) / s3.length, last = s3[s3.length - 1].v;
      add('sloan', 'cash', 'Accruals (Sloan ratio)', avg > 0.1 || last > 0.2 ? 'fail' : avg > 0.05 ? 'warn' : 'pass', `${r2(avg)} average (${s3.map((x) => `${x.l} ${r2(x.v)}`).join(', ')})`, '(Net profit − operating cash) ÷ average total assets. Profit that sits in accruals, not cash. Above 0.10 = earnings of low quality (Sloan 1996).');
    } else add('sloan', 'cash', 'Accruals (Sloan ratio)', 'unknown', 'needs 3 years of total assets, profit and operating cash', '(Net profit − operating cash) ÷ average total assets.');
    // profit up while cash falls (3 years)
    const ok = rows.filter((r) => fin(r.netIncome) && fin(r.cfo));
    if (ok.length >= 4) {
      const a = ok[ok.length - 4], b = ok[ok.length - 1];
      const niUp = a.netIncome! > 0 && b.netIncome! >= a.netIncome! * 1.2;
      const cfDown = b.cfo! < a.cfo!;
      const niG = a.netIncome! > 0 ? (b.netIncome! / a.netIncome! - 1) * 100 : null, cfG = a.cfo! > 0 ? (b.cfo! / a.cfo! - 1) * 100 : null;
      const lag = niUp && niG != null && cfG != null && cfG < niG / 2;
      add('gap', 'cash', 'Profit rising while cash falls', niUp && cfDown ? 'fail' : lag ? 'warn' : 'pass', `profit ${money(a.netIncome)} → ${money(b.netIncome)}, operating cash ${money(a.cfo)} → ${money(b.cfo)} (${a.label} → ${b.label})`, 'Over three years, profit should pull operating cash up with it. Profit up 20%+ while cash falls is how paper earnings look.');
    } else add('gap', 'cash', 'Profit rising while cash falls', 'unknown', 'needs 4 years of profit and operating cash', 'Profit vs operating cash over three years.');
  }

  // ── working capital ──────────────────────────────────────────────────────
  const dayTrend = (k: 'recv' | 'inv') => {
    const s = rows.map((r) => ({ l: r.label, v: daysOf(r, k) })).filter((x) => x.v != null) as Array<{ l: string; v: number }>;
    if (s.length < 3) return null;
    const now = s[s.length - 1], before = s[s.length - 3];
    return { now, before, up: now.v - before.v, rel: before.v > 0 ? (now.v / before.v - 1) * 100 : null, series: s.slice(-5) };
  };
  if (lender) { notLender('recv', 'wc', 'Receivable days'); notLender('inv', 'wc', 'Inventory days'); notLender('cycle', 'wc', 'Cash conversion cycle'); }
  else {
    const rt = dayTrend('recv');
    if (rt) {
      const fail = rt.up >= 30 && ((rt.rel ?? 0) >= 40 || rt.now.v >= 150), warn = (rt.up >= 15 && (rt.rel ?? 0) >= 20) || rt.now.v > 180;
      const revG = (() => { const a = rows.find((r) => r.label === rt.before.l), b = rows.find((r) => r.label === rt.now.l); return a && b && fin(a.revenue) && fin(b.revenue) && a.revenue > 0 ? (b.revenue / a.revenue - 1) * 100 : null; })();
      add('recv', 'wc', 'Receivable days', fail ? 'fail' : warn ? 'warn' : 'pass', `${rt.series.map((x) => `${x.l} ${Math.round(x.v)}`).join(' → ')} days${revG != null ? ` · revenue ${pct(revG)} over the same 2 years` : ''}`, 'How many days of sales customers owe. Rising fast means sales booked but not collected — the most common way revenue is flattered.');
    } else add('recv', 'wc', 'Receivable days', 'unknown', m === 'IN' ? 'not on the kept screener.in page' : 'receivables not tagged', 'Days of sales owed by customers.');
    const it = dayTrend('inv');
    if (it) add('inv', 'wc', 'Inventory days', it.up >= 40 && (it.rel ?? 0) >= 40 ? 'fail' : it.up >= 20 && (it.rel ?? 0) >= 25 ? 'warn' : 'pass', `${it.series.map((x) => `${x.l} ${Math.round(x.v)}`).join(' → ')} days`, 'Stock piling up faster than it sells hides costs in the balance sheet and ties up cash.');
    else add('inv', 'wc', 'Inventory days', 'unknown', 'not known (or the company holds no stock)', 'Days of stock held.');
    const cyc = rows.map((r) => ({ l: r.label, ...cycleOf(r) })).filter((x) => x.v != null) as Array<{ l: string; v: number; kind: string }>;
    if (cyc.length >= 3) {
      const now = cyc[cyc.length - 1], before = cyc[cyc.length - 3], up = now.v - before.v;
      add('cycle', 'wc', now.kind === 'working-capital days' ? 'Working-capital days' : 'Cash conversion cycle', up >= 45 ? 'fail' : up >= 25 ? 'warn' : 'pass', `${before.l} ${Math.round(before.v)} → ${now.l} ${Math.round(now.v)} days (${up >= 0 ? '+' : ''}${Math.round(up)})`, 'Days between paying suppliers and collecting from customers. A jump of 45+ days in two years swallows cash.');
    } else add('cycle', 'wc', 'Cash conversion cycle', 'unknown', 'needs 3 years of receivable, inventory and payable days', 'Days between paying suppliers and collecting from customers.');
  }

  // ── signs of earnings management ─────────────────────────────────────────
  const bn = lender ? null : beneish(rows);
  if (lender) { notLender('beneish', 'manip', 'Beneish M-score'); notLender('depi', 'manip', 'Depreciation rate'); }
  else {
    if (bn && bn.m != null) {
      const i = bn.idx, hits = [(i.DSRI ?? 0) > 1.465 && 'receivables', (i.GMI ?? 0) > 1.193 && 'gross margin', (i.AQI ?? 0) > 1.254 && 'asset quality', (i.TATA ?? -1) > 0.031 && 'accruals'].filter(Boolean) as string[];
      const st: FState = bn.m <= -2.22 ? 'pass' : bn.m > -1.78 && hits.length >= 2 ? 'fail' : 'warn';
      add('beneish', 'manip', 'Beneish M-score', st, `${bn.m} (${bn.years}; ${bn.known} of 8 inputs${bn.missing.length ? `, ${bn.missing.join(', ')} not known — set to neutral` : ''})${hits.length ? ` · at manipulator levels: ${hits.join(', ')}` : ''}`,
        'A model built on companies caught manipulating earnings. Above −1.78 = looks like them. Fast sales growth alone can push it up, so it fails here only when two of receivables, gross margin, asset quality or accruals also look like the caught companies.');
    } else add('beneish', 'manip', 'Beneish M-score', 'unknown', bn ? `only ${bn.known} of 8 inputs known (${bn.missing.join(', ')} missing) — needs 6` : 'needs two years of figures', 'Earnings-manipulation model (8 inputs).');
    const dr = (r: AnnualRow) => { const d = z(r.fz, 'dep'), pp = z(r.fz, 'ppe'); return d != null && pp != null && d + pp > 0 ? d / (d + pp) : null; };
    const dd = rows.map((r) => ({ l: r.label, v: dr(r) })).filter((x) => x.v != null) as Array<{ l: string; v: number }>;
    if (dd.length >= 2) {
      const a = dd[dd.length - 2], b = dd[dd.length - 1], cut = a.v > 0 ? (1 - b.v / a.v) * 100 : 0;
      add('depi', 'manip', 'Depreciation rate', cut >= 25 ? 'warn' : 'pass', `${r1(a.v * 100)}% → ${r1(b.v * 100)}% of assets (${a.l} → ${b.l})`, 'Depreciation ÷ (depreciation + fixed assets). A sudden cut flatters profit by spreading costs over more years.');
    } else add('depi', 'manip', 'Depreciation rate', 'unknown', 'needs depreciation and fixed assets for 2 years', 'Depreciation ÷ (depreciation + fixed assets).');
  }

  // ── quality of income ────────────────────────────────────────────────────
  const cashPile = (r: AnnualRow | undefined) => { const ta = z(r?.fz, 'totalAssets'); const c = (z(r?.fz, 'cash') ?? 0) + (z(r?.fz, 'investments') ?? 0); return ta != null && ta > 0 ? c / ta : null; };
  {
    const s = rows.filter((r) => fin(r.fz?.otherIncome) && fin(r.fz?.pbt) && r.fz!.pbt! > 0).slice(-3);
    if (s.length) {
      const last = s[s.length - 1], sh = (last.fz!.otherIncome! / last.fz!.pbt!) * 100;
      const avg = s.reduce((a, r) => a + r.fz!.otherIncome! / r.fz!.pbt!, 0) / s.length * 100;
      const pile = cashPile(last), rich = pile != null && pile >= 0.3;
      let st: FState = sh > 50 ? 'fail' : sh > 25 || avg > 25 ? 'warn' : 'pass';
      if (st === 'fail' && rich) st = 'warn';
      add('otherInc', 'income', 'Other income share of profit', st, `${r1(sh)}% of profit before tax in ${last.label}${s.length > 1 ? ` (${r1(avg)}% over ${s.length} yrs)` : ''}${rich ? ' · a large cash / investment pile explains part of it' : ''}`, 'Profit from outside the business (interest, gains, one-offs). A big share means the core business earns less than the headline.');
    } else add('otherInc', 'income', 'Other income share of profit', 'unknown', 'other income or profit before tax not known (or a loss)', 'Other income ÷ profit before tax.');
    const tr = rows.map((r) => { const p = z(r.fz, 'pbt'); const tp = z(r.fz, 'taxPct'); const t = z(r.fz, 'tax'); return { l: r.label, v: tp != null ? tp : p != null && p > 0 && t != null ? (t / p) * 100 : null, pbt: p }; }).filter((x) => x.v != null && fin(x.pbt) && x.pbt! > 0) as Array<{ l: string; v: number }>;
    if (tr.length >= 3) {
      const last = tr[tr.length - 1], prior = tr.slice(-4, -1), avg = prior.reduce((a, x) => a + x.v, 0) / prior.length;
      const swing = Math.abs(last.v - avg), low = m === 'IN' ? last.v < 12 : false;
      add('tax', 'income', 'Tax rate', swing >= 12 || low ? 'warn' : 'pass', `${r1(last.v)}% in ${last.l} vs ${r1(avg)}% average before (${tr.slice(-4).map((x) => `${x.l} ${Math.round(x.v)}%`).join(', ')})`, m === 'IN' ? 'Indian companies pay about 25%. A rate far below, or a big swing, can mean one-off credits, a tax holiday ending, or profit that the tax office does not see.' : 'A big swing in the tax rate usually means one-off credits (loss carry-forwards, valuation allowance releases) lifting profit.');
    } else add('tax', 'income', 'Tax rate', 'unknown', 'needs 3 profitable years with tax', 'Effective tax rate and its swings.');
    if (m === 'US') {
      const s = rows.slice(-5).filter((r) => fin(r.revenue) && r.revenue > 0);
      const yrs = s.filter((r) => fin(r.fz?.oneOff) && r.fz!.oneOff! >= r.revenue! * 0.01);
      const big = s.filter((r) => fin(r.fz?.oneOff) && r.fz!.oneOff! >= r.revenue! * 0.02);
      if (s.some((r) => fin(r.fz?.oneOff))) add('oneOff', 'income', 'Recurring "one-off" charges', big.length >= 4 ? 'fail' : yrs.length >= 3 ? 'warn' : 'pass', `restructuring / impairment of 1%+ of sales in ${yrs.length} of the last ${s.length} years${yrs.length ? ` (${yrs.map((r) => r.label).join(', ')})` : ''}`, 'Charges called "one-off" that come back every year are a normal cost. Adjusted profit that leaves them out flatters the company.');
      else add('oneOff', 'income', 'Recurring "one-off" charges', 'unknown', 'no restructuring or impairment charges tagged', 'Restructuring and impairment charges, year by year.');
    } else add('oneOff', 'income', 'Recurring "one-off" charges', 'unknown', 'not in our India data (screener.in folds exceptional items into other income)', 'Exceptional items, year by year.', { avail: false });
    // cash that earns too little
    const cy = L ? (() => {
      const c = (z(L.fz, 'cash') ?? 0) + (z(L.fz, 'investments') ?? 0), ta = z(L.fz, 'totalAssets');
      const inc = m === 'IN' ? z(L.fz, 'otherIncome') : z(L.fz, 'intIncome');
      if (!(c > 0) || ta == null || inc == null) return null;
      return { c, share: c / ta, y: (inc / c) * 100 };
    })() : null;
    if (lender) notLender('cashYield', 'income', 'Cash earning a normal return');
    else if (cy && cy.share >= 0.15 && cy.c >= (m === 'IN' ? 10 : 20)) add('cashYield', 'income', 'Cash earning a normal return', cy.y < (m === 'IN' ? 2 : 1) ? 'warn' : 'pass', `${m === 'IN' ? 'other' : 'interest'} income ${r1(cy.y)}% of cash and investments ${money(cy.c)} (${r1(cy.share * 100)}% of assets, ${L.label})`, m === 'IN' ? 'A large cash pile should earn at least deposit rates (6–7%). Cash that earns almost nothing may be pledged, lent to related parties, or not there.' : 'A large cash pile that earns almost nothing may be restricted or held where it earns nothing.');
    else add('cashYield', 'income', 'Cash earning a normal return', cy ? 'pass' : 'unknown', cy ? `cash and investments are only ${r1(cy.share * 100)}% of assets — not a large pile` : 'cash, investments or interest income not known', 'Income earned on the cash pile.');
  }

  // ── capital spending ─────────────────────────────────────────────────────
  if (lender) { notLender('capex', 'capital', 'Spending vs sales'); notLender('cwip', 'capital', 'Capital stuck in construction'); }
  else {
    // capex: USA tagged; India worked out as the change in fixed assets + construction + depreciation
    const cap = rows.map((r, i) => {
      if (m === 'US') return { l: r.label, cx: fin(r.capex) ? Math.abs(r.capex) : null, dep: z(r.fz, 'dep'), rev: r.revenue };
      const p = rows[i - 1]; if (!p) return { l: r.label, cx: null, dep: z(r.fz, 'dep'), rev: r.revenue };
      const nb = z(r.fz, 'ppe'), nb0 = z(p.fz, 'ppe'), cwR = z(r.fz, 'cwip'), cw0R = z(p.fz, 'cwip'), d = z(r.fz, 'dep');
      // zzz1314 — construction work known in one year only would fake a swing of its whole value: unknown then
      const cwOk = (cwR == null) === (cw0R == null), cw = cwR ?? 0, cw0 = cw0R ?? 0;
      return { l: r.label, cx: cwOk && nb != null && nb0 != null && d != null ? Math.max(0, nb - nb0 + cw - cw0 + d) : null, dep: d, rev: r.revenue };
    }).filter((x) => x.cx != null && x.dep != null && x.dep > 0) as Array<{ l: string; cx: number; dep: number; rev: number | null }>;
    const last3 = cap.slice(-3);
    if (last3.length === 3) {
      const heavy = last3.filter((x) => x.cx / x.dep >= 2.5).length;
      const first = rows.find((r) => r.label === cap[Math.max(0, cap.length - 4)].l), lastR = rows.find((r) => r.label === last3[2].l);
      // zzz1314 — the yearly rate over the years actually spanned (India drops the first year, so 4 years can span 2)
      const span = first && lastR ? rows.indexOf(lastR) - rows.indexOf(first) : 0;
      const revC = span >= 2 && first && lastR && fin(first.revenue) && fin(lastR.revenue) && first.revenue > 0 && lastR.revenue > 0 ? (Math.pow(lastR.revenue / first.revenue, 1 / span) - 1) * 100 : null;
      const st: FState = heavy === 3 && revC != null && revC < 3 ? 'fail' : heavy === 3 && revC != null && revC < 8 ? 'warn' : 'pass';
      add('capex', 'capital', 'Spending vs sales', st, `capex ${last3.map((x) => `${r1(x.cx / x.dep)}×`).join(', ')} depreciation (${last3[0].l} → ${last3[2].l}); revenue ${pct(revC, 1)} a year${m === 'IN' ? ' · capex worked out from the balance sheet' : ''}`, 'Spending 2.5×+ depreciation every year for three years with sales barely moving: either a long build-out or costs being parked on the balance sheet. Check what the money built.');
    } else add('capex', 'capital', 'Spending vs sales', 'unknown', 'needs 3 years of capex and depreciation', 'Capital spending vs depreciation and sales growth.');
    if (m === 'IN') {
      const s = rows.map((r) => { const cw = z(r.fz, 'cwip'), nb = z(r.fz, 'ppe'); return { l: r.label, v: cw != null && nb != null && cw + nb > 0 ? cw / (cw + nb) : null, rev: r.revenue }; }).filter((x) => x.v != null) as Array<{ l: string; v: number; rev: number | null }>;
      if (s.length >= 3) {
        const t3 = s.slice(-3), hi = t3.filter((x) => x.v >= 0.4).length;
        add('cwip', 'capital', 'Capital stuck in construction', hi === 3 && t3[2].v >= 0.5 ? 'fail' : hi >= 2 ? 'warn' : 'pass', `construction in progress ${t3.map((x) => `${x.l} ${Math.round(x.v * 100)}%`).join(', ')} of fixed assets`, 'Money spent on plants not yet finished earns nothing and is not depreciated. When it stays high for years, ask why the project is not complete.');
      } else add('cwip', 'capital', 'Capital stuck in construction', 'unknown', 'needs 3 years of fixed assets and construction in progress', 'Construction in progress ÷ fixed assets.');
      add('intang', 'capital', 'Intangibles piling up', 'unknown', 'not in our India data (screener.in includes intangibles in fixed assets)', 'Capitalised development cost and other intangibles vs sales.', { avail: false });
    } else {
      add('cwip', 'capital', 'Capital stuck in construction', 'unknown', 'construction in progress is rarely tagged by US companies', 'Construction in progress ÷ fixed assets.', { avail: false });
      const s = rows.filter((r) => fin(r.fz?.intang) && fin(r.revenue) && r.revenue! > 0);
      if (s.length >= 4) {
        const a = s[s.length - 4], b = s[s.length - 1], ig = a.fz!.intang! > 0 ? (b.fz!.intang! / a.fz!.intang! - 1) * 100 : null, rg = (b.revenue! / a.revenue! - 1) * 100;
        const share = z(b.fz, 'totalAssets') ? b.fz!.intang! / b.fz!.totalAssets! : null;
        const st: FState = ig != null && ig - rg > 50 && (share ?? 0) >= 0.1 ? (ig - rg > 150 && (share ?? 0) >= 0.2 ? 'fail' : 'warn') : 'pass';
        add('intang', 'capital', 'Intangibles piling up', st, `intangibles (excluding goodwill) ${pct(ig)} vs revenue ${pct(rg)} (${a.label} → ${b.label})${share != null ? `; ${r1(share * 100)}% of assets` : ''}`, 'Costs moved to the balance sheet as intangibles (capitalised software, development) lift today\'s profit. Growing far faster than sales is a warning.');
      } else add('intang', 'capital', 'Intangibles piling up', 'unknown', 'needs 4 years of intangibles', 'Intangibles vs sales.');
    }
  }

  // ── debt ─────────────────────────────────────────────────────────────────
  {
    const s = rows.filter((r) => fin(r.debt) && fin(r.equity));
    if (s.length >= 4 && !lender) {
      const a = s[s.length - 4], b = s[s.length - 1];
      const dg = a.debt! > 0 ? (b.debt! / a.debt! - 1) * 100 : b.debt! > 0 ? 999 : 0, eg = a.equity! > 0 ? (b.equity! / a.equity! - 1) * 100 : null;
      const de = b.equity! > 0 ? b.debt! / b.equity! : null;
      const tiny = fin(b.revenue) && b.debt! < b.revenue * 0.05;
      const st: FState = tiny ? 'pass' : de != null && de > 1 && dg >= 100 ? 'fail' : dg >= 50 && eg != null && dg - eg >= 30 && de != null && de >= 0.5 ? 'warn' : 'pass';
      add('debtGrowth', 'debt', 'Debt growing faster than equity', st, `debt ${money(a.debt)} → ${money(b.debt)}, equity ${money(a.equity)} → ${money(b.equity)} (${a.label} → ${b.label})${de != null ? `; now ${r2(de)}× equity` : ''}`, 'Growth paid for with borrowing rather than earnings. Debt doubling to more than equity is a warning.');
    } else if (lender) notLender('debtGrowth', 'debt', 'Debt growing faster than equity');
    else add('debtGrowth', 'debt', 'Debt growing faster than equity', 'unknown', 'needs 4 years of debt and equity', 'Debt growth vs equity growth.');
    const ic = L ? (() => { const i = z(L.fz, 'interest'), e = z(L.fz, 'ebit'); return { i, e }; })() : null;
    if (lender) notLender('cover', 'debt', 'Interest cover');
    else if (ic && ic.i != null && ic.e != null) {
      const v = ic.i <= 0.0001 || (fin(L.revenue) && ic.i < L.revenue * 0.002) ? null : ic.e / ic.i;
      add('cover', 'debt', 'Interest cover', v == null ? 'pass' : v >= 4 ? 'pass' : v >= 1.5 ? 'warn' : 'fail', v == null ? `interest cost is tiny (${money(ic.i)}, ${L.label})` : `${r1(v)}× — operating profit ${money(ic.e)} ÷ interest ${money(ic.i)} (${L.label})`, 'How many times operating profit covers the interest bill. Under 1.5× leaves little room for a bad year.');
    } else add('cover', 'debt', 'Interest cover', 'unknown', 'interest or operating profit not known', 'Operating profit ÷ interest.');
    if (m === 'US' && !lender) {
      const ds = z(L?.fz, 'debtShort'), ta = z(L?.fz, 'totalAssets');
      if (L && ds != null && fin(L.debt) && L.debt > 0) {
        const sh = ds / L.debt, big = ta != null && L.debt / ta >= 0.2;
        add('shortDebt', 'debt', 'Short-term debt share', sh >= 0.5 && big ? 'warn' : 'pass', `${r1(sh * 100)}% of debt due within a year (${money(ds)} of ${money(L.debt)}, ${L.label})`, 'Most of a large debt due within a year has to be refinanced soon — a risk when credit tightens.');
      } else add('shortDebt', 'debt', 'Short-term debt share', 'unknown', L && fin(L.debt) && L.debt <= 0 ? 'no debt' : 'current portion of debt not tagged', 'Debt due within a year ÷ total debt.');
    } else if (m === 'IN') add('shortDebt', 'debt', 'Short-term debt share', 'unknown', 'not in our India data (screener.in prints one borrowings line)', 'Debt due within a year ÷ total debt.', { avail: false });
    else notLender('shortDebt', 'debt', 'Short-term debt share');
    if (lender) notLender('cashDebt', 'debt', 'Large cash AND large debt');
    else {
      const ta = z(L?.fz, 'totalAssets'), c = z(L?.fz, 'cash'), d = L && fin(L.debt) ? L.debt : null;
      if (ta != null && ta > 0 && c != null && d != null) {
        const cs = c / ta, ds = d / ta;
        const st: FState = cs >= 0.25 && ds >= 0.25 && m === 'IN' ? 'fail' : cs >= 0.15 && ds >= 0.15 ? 'warn' : 'pass';
        add('cashDebt', 'debt', 'Large cash AND large debt', st, `cash ${money(c)} (${r1(cs * 100)}% of assets) and debt ${money(d)} (${r1(ds * 100)}%) at ${L!.label}`, m === 'IN' ? 'Why borrow at 9–12% while holding cash that earns 6%? Seen in several Indian frauds where the cash was not really there. There can be good reasons (cash held abroad, a loan for a project) — check them.' : 'Cash and debt both large. Often harmless in the USA (cheap convertible notes, cash held abroad), so this is a warning only.');
      } else add('cashDebt', 'debt', 'Large cash AND large debt', 'unknown', m === 'IN' ? 'cash balance not on the kept screener.in page' : 'cash or total assets not tagged', 'Cash and debt each as a share of assets.');
    }
  }

  // ── owners and dilution ──────────────────────────────────────────────────
  if (fin(x.dilution)) add('dilution', 'owners', 'Share count growth (3 years)', x.dilution >= 20 ? 'fail' : x.dilution >= 8 ? 'warn' : 'pass', x.dilutionText || pct(x.dilution, 1), 'New shares split the company among more owners. Growth paid for with new shares is worth less per share.', { overlap: true });
  else add('dilution', 'owners', 'Share count growth (3 years)', 'unknown', x.dilutionText || 'share counts not known', 'Change in the number of shares.', { overlap: true });
  if (m === 'US') {
    const r = [...rows].reverse().find((y) => fin(y.sbc) && fin(y.revenue) && y.revenue! > 0);
    if (r) {
      const sp = (r.sbc! / r.revenue!) * 100, fcfEx = fin(r.fcf) ? r.fcf - r.sbc! : null;
      const st: FState = sp > 15 ? 'fail' : sp >= 5 || (fcfEx != null && fcfEx < 0 && fin(r.fcf) && r.fcf > 0) ? 'warn' : 'pass';
      add('sbc', 'owners', 'Share-based pay', st, `${r1(sp)}% of revenue (${money(r.sbc)}, ${r.label})${fcfEx != null && fin(r.fcf) && r.fcf > 0 && fcfEx < 0 ? ' · free cash flow is negative once share pay is counted as a cost' : ''}`, 'Stock given to staff is a real cost that the cash-flow statement adds back. When free cash flow is positive only because of it, the cash is not really there for owners.');
    } else add('sbc', 'owners', 'Share-based pay', 'unknown', 'share-based pay not tagged', 'Share-based pay ÷ revenue.');
    add('promoter', 'owners', 'Promoter / insider selling', 'unknown', 'insider holdings are not in our US data', 'Founders and insiders selling.', { avail: false });
  } else {
    add('sbc', 'owners', 'Share-based pay', 'unknown', 'not reported on screener.in', 'ESOP cost ÷ revenue.', { avail: false });
    const ps = x.promSeries, vals = ps ? ps.prom.map((v, i) => ({ h: ps.h[i], v })).filter((p) => fin(p.v)) as Array<{ h: string; v: number }> : [];
    const ch3 = vals.length >= 13 ? r1(vals[vals.length - 1].v - vals[Math.max(0, vals.length - 13)].v) : null;
    const ch1 = fin(x.promChg) ? x.promChg : null;
    if (ch1 != null || ch3 != null) {
      const st: FState = (ch1 != null && ch1 <= -5) || (ch3 != null && ch3 <= -10) ? 'fail' : (ch1 != null && ch1 <= -2) || (ch3 != null && ch3 <= -5) ? 'warn' : 'pass';
      add('promoter', 'owners', 'Promoter selling', st, `${ch1 != null ? `${ch1 > 0 ? '+' : ''}${ch1} pts in a year${x.promFrom ? ` (${x.promFrom})` : ''}` : ''}${ch1 != null && ch3 != null ? '; ' : ''}${ch3 != null ? `${ch3 > 0 ? '+' : ''}${ch3} pts over ${vals.length >= 13 ? '3 years' : `${vals.length - 1} quarters`}` : ''}`, 'Owners who run the company know it best. Steady selling — especially while the story is told as strong — is a warning. (A fall can also be a fund raise that diluted everyone; check.)', { overlap: true });
    } else add('promoter', 'owners', 'Promoter selling', 'unknown', 'shareholding history not on the kept page', 'Change in promoter holding.');
  }

  // ── financial strength ───────────────────────────────────────────────────
  const az = lender || !L ? null : altman([...rows].reverse().find((r) => fin(r.fz?.totalAssets)) ?? L, m, x.industry, x.cap);
  if (lender) notLender('altman', 'distress', 'Altman Z');
  else if (az && az.z != null) add('altman', 'distress', `Altman ${az.kind}`, az.zone === 'safe' ? 'pass' : az.zone === 'grey' ? 'warn' : 'fail', `${az.z} — ${az.zone === 'safe' ? 'safe zone' : az.zone === 'grey' ? 'grey zone' : 'distress zone'}${az.approx ? ' (approximate)' : ''}`, `${az.kind === 'Z' ? 'The original Altman Z for manufacturers (uses market value).' : "Altman Z'' — the version for non-manufacturers and emerging markets, book values only."} Low = the balance sheet looks like companies that went bust within two years. ${az.parts}`);
  else add('altman', 'distress', "Altman Z''", 'unknown', az?.parts || 'needs total assets', 'Bankruptcy-risk model.');
  const pf = piotroski(rows);
  const fval = pf.f ?? (fin(x.snapshotFs) ? x.snapshotFs : null);
  const pfFrom: 'company-lab' | 'screener' | null = pf.f != null ? 'company-lab' : fval != null ? 'screener' : null;
  if (lender) notLender('piotroski', 'distress', 'Piotroski F-score');
  else add('piotroski', 'distress', 'Piotroski F-score', fval == null ? 'unknown' : fval >= 6 ? 'pass' : fval >= 4 ? 'warn' : 'fail', fval == null ? `only ${pf.known} of 9 checks known — needs 7` : `${fval} of 9${pfFrom === 'screener' ? ' (stock screener)' : pf.known < 9 ? ` (${pf.known} of 9 known, scaled)` : ''}`, 'Nine yes/no checks of profit, cash, leverage, liquidity, dilution, margin and asset turnover over the last year. 6+ = improving business, 3 or less = weakening.');

  // ── score ────────────────────────────────────────────────────────────────
  const avail = C.filter((c) => c.avail), knownC = avail.filter((c) => c.state !== 'unknown');
  const val: Record<FState, number> = { pass: 1, warn: 0.5, fail: 0, unknown: 0 };
  const raw = (list: FCheck[]) => { const k = list.filter((c) => c.state !== 'unknown'); const w = k.reduce((a, c) => a + c.weight, 0); return w ? (k.reduce((a, c) => a + val[c.state] * c.weight, 0) / w) * 100 : null; };
  const availW = avail.reduce((a, c) => a + c.weight, 0), knownW = knownC.reduce((a, c) => a + c.weight, 0);
  const k = availW ? Math.min(1, knownW / (0.6 * availW)) : 0;
  const shrink = (s: number | null) => (s == null ? null : 70 + (s - 70) * k);
  const fails = (id: string) => C.some((c) => c.id === id && c.state === 'fail');
  const severe: FFamily[] = [];
  if (C.filter((c) => c.family === 'cash' && c.state === 'fail').length >= 2) severe.push('cash');
  if (fails('recv') || (fails('inv') && fails('cycle'))) severe.push('wc');
  if (fails('beneish')) severe.push('manip');
  if (fails('promoter')) severe.push('owners');
  if (fails('capex') && fails('cwip')) severe.push('capital');
  const cap = (s: number | null) => (s == null ? null : severe.length >= 2 ? Math.min(s, 35) : severe.length === 1 ? Math.min(s, 55) : s);
  const thin = knownC.length < 4;
  const score = thin ? null : (() => { const v = cap(shrink(raw(C))); return v == null ? null : Math.round(v); })();
  const exO = C.filter((c) => !c.overlap);
  const sfo = thin ? null : (() => { const v = cap(shrink(raw(exO))); return v == null ? null : Math.round(v); })();
  const grade: FGrade = score == null ? 'NOT ENOUGH DATA' : score >= 75 ? 'CLEAN' : score >= 60 ? 'WATCH' : score >= 40 ? 'CONCERN' : 'RED FLAG';
  // reasons: fails first (heaviest first, severe families first), then warnings; clean companies get their strongest passes
  const rank = (c: FCheck) => (c.state === 'fail' ? 100 : c.state === 'warn' ? 50 : 0) + c.weight + (severe.includes(c.family) ? 20 : 0);
  const bad = C.filter((c) => c.state === 'fail' || c.state === 'warn').sort((a, b) => rank(b) - rank(a));
  const reasons = (bad.length ? bad : C.filter((c) => c.state === 'pass').sort((a, b) => b.weight - a.weight)).slice(0, 3).map((c) => `${c.state === 'fail' ? '✗' : c.state === 'warn' ? '⚠' : '✓'} ${c.label}: ${c.value}`);
  const notes: string[] = [];
  if (lender) notes.push('lender: cash-flow, working-capital, Beneish, Altman and capex checks do not apply to banks / NBFCs / insurers');
  if (m === 'IN') notes.push('India: screener.in does not split current assets and liabilities — "other assets / other liabilities" stand in where marked approximate');
  if (thin) notes.push(`only ${knownC.length} checks could be worked out — not enough for a forensic grade`);
  else if (k < 1) notes.push(`${knownC.length} of ${avail.length} checks known — the score is pulled toward neutral (70) for the gaps, never pushed down`);
  if (severe.length) notes.push(`serious in: ${severe.map((f) => FAMILY_LABEL[f].toLowerCase()).join(', ')} — score capped at ${severe.length >= 2 ? 35 : 55}`);
  const byHand = [
    { label: 'Related-party transactions', why: 'Sales to / purchases from / loans to group companies (annual report notes). Not in our data.' },
    { label: 'Contingent liabilities', why: 'Guarantees, tax disputes and claims not on the balance sheet. Compare with net worth. Not in our data.' },
    { label: 'Auditor', why: 'Auditor changes, resignations, qualified opinions, emphasis of matter, small audit firm for a large company. Not in our data.' },
    ...(m === 'IN' ? [{ label: 'Promoter pledge', why: 'Shares pledged by promoters (exchange shareholding filings). Not part of this check; Conviction Beats shows a pledge when screener.in flags one.' }] : [{ label: 'Insider selling', why: 'Form 4 sales by officers and directors. Not in our data here.' }]),
    { label: 'Management pay and loans', why: 'Pay out of line with profit; loans to directors or promoter entities.' },
    { label: 'Subsidiaries and structure', why: 'Many small or overseas subsidiaries, frequent reshuffles, standalone vs consolidated profit gaps.' },
    { label: 'Accounting policy changes', why: 'Revenue-recognition, depreciation-life or capitalisation changes in the notes.' },
  ];
  return {
    score, grade, reasons, checks: C, known: knownC.length, total: avail.length, coverage: avail.length ? r2(knownC.length / avail.length) : 0,
    severe, scoreForOverall: sfo, thin, lender, beneish: bn, altman: az, piotroski: { f: fval, known: pf.known, from: pfFrom }, byHand, notes,
  };
}
