// ═══════════════════════════════════════════════════════════════════════════
// zzz1331 — WARRANT REGISTER. Pure (no fetch, no window).
//
// Why: the warrant feed classified on the filing SUBJECT only, so every "Outcome of Board Meeting" and every ESOP
// "Allotment of Securities" became a "warrant" (959 rows, 956 of them noise, 7 Dec 2026). NSE's one-line `detail`
// text names the real ones ("…issue of Securities by way of Preferential issue to convertible warrants").
//
// What a preferential warrant is (SEBI ICDR 2018, Chapter V):
//   • at least 25% of the price is paid when the warrants are allotted; the other 75% when they are converted
//     into shares, within 18 months of allotment (Reg 162). Not converted in time → the 25% is forfeited.
//   • the price cannot be below the formula floor (volume-weighted average of the last 90 / 10 trading days, Reg 164).
//   • promoter allottees are locked in for 18 months (Reg 167).
// So a warrant holder converts only if the share trades above the issue price — "in the money".
//
// Life of one issue:   PROPOSED (board) → APPROVED (EGM / postal ballot) → IN_PRINCIPLE (exchange) →
//                      ALLOTTED (25% paid) → CONVERTED (75% paid, possibly in tranches) | LAPSED
// ═══════════════════════════════════════════════════════════════════════════

export type WarrantStage = 'PROPOSED' | 'APPROVED' | 'IN_PRINCIPLE' | 'ALLOTTED' | 'CONVERTED' | 'LAPSED';
export const STAGE_ORDER: WarrantStage[] = ['PROPOSED', 'APPROVED', 'IN_PRINCIPLE', 'ALLOTTED', 'CONVERTED', 'LAPSED'];
export const STAGE_LABEL: Record<WarrantStage, string> = {
  PROPOSED: 'Board proposed', APPROVED: 'Shareholders approved', IN_PRINCIPLE: 'Exchange approval', ALLOTTED: 'Allotted (25% paid)', CONVERTED: 'Converting (75% paid)', LAPSED: 'Lapsed / forfeited',
};

/** Months a warrant may stay unconverted after allotment (SEBI ICDR Reg 162). */
export const CONVERSION_MONTHS = 18;

const WARRANT = /\bwarrants?\b/i;
const PREF = /\bpreferential\b/i;
// Not equity warrants: debt, employee schemes, bonus / rights / split. A preferential issue of NCDs is debt.
const NOT_EQUITY = /\b(?:non[-\s]?convertible|ncds?|debentures?|commercial\s+paper|bonds?)\b/i;
const EMPLOYEE = /\b(?:esops?|esos|esps|employee(?:s)?\s+stock|stock\s+options?|sweat\s+equity|employee\s+benefit|rsus?)\b/i;
const OTHER_ACTION = /\b(?:bonus\s+(?:issue|shares)|rights\s+issue|stock\s+split|sub[-\s]?division)\b/i;

export interface WarrantSignal {
  stage: WarrantStage;
  /** CONFIRMED = the words warrant / preferential are in the subject or detail; PDF = only the attachment says so */
  evidence: 'SUBJECT' | 'DETAIL' | 'PDF';
  /** true when the filing is a preferential issue of plain shares (no warrants) — kept, but marked */
  sharesOnly: boolean;
}

/** zzz1439: filings that only REPORT on an issue (monitoring agency, use of proceeds, trading approval). They are not a new
 *  proposal: read as one, each quarter's report restarted a finished issue. */
const REPORT_ONLY = /\bmonitoring\s+agency\b|\butili[sz]ation\s+of\s+(?:the\s+)?(?:\S+\s+){0,3}proceeds\b|\bregulation\s+32\b|\b(?:trading|listing)\s+(?:and\s+trading\s+)?approval\b|\bstatement\s+of\s+deviation\b/i;
/** A results filing whose PDF mentions warrants: usually a note about an older issue, sometimes a new one. */
const RESULTS_NOTE = /\bfinancial\s+results?\b/i;
export function filingRole(subject: string, detail = ''): 'EVENT' | 'REPORT' | 'RESULTS' {
  const t = `${subject || ''}. ${detail || ''}`;
  if (REPORT_ONLY.test(t)) return 'REPORT';
  return RESULTS_NOTE.test(t) && !WARRANT.test(t) && !PREF.test(t) ? 'RESULTS' : 'EVENT';
}

/** The stage a filing's text describes, or null when it is not about equity warrants / a preferential issue. */
export function warrantStage(text: string): WarrantStage | null {
  const t = (text || '').replace(/\s+/g, ' ');
  if (!WARRANT.test(t) && !PREF.test(t)) return null;
  const tL = t.replace(/\b(?:shall|will|would|may|liable\s+to|in\s+case|if)\b[^.]{0,90}\b(?:forfeit\w*|lapse\w*)/gi, ' ');
  if (WARRANT.test(t) && /\b(?:have|has|had|stand|stood)\s+(?:been\s+)?(?:lapsed|forfeited)|\bwarrants?\s+(?:\S+\s+){0,3}lapsed\b|\blapse\s+(?:and\s+forfeiture\s+)?of\s+(?:[\d,]+\s+)?(?:\S+\s+){0,2}warrants?|\bforfeiture\s+of\b[^.]{0,80}\b(?:on|due\s+to|upon)\s+(?:the\s+)?(?:lapse|non[-\s]?exercise|non[-\s]?conversion)/i.test(tL)) return 'LAPSED';
  if (/(?:conversion|exercise|convert(?:ed|ing)?)\s+(?:of\s+)?(?:\S+\s+){0,6}warrants?|warrants?\s+(?:\S+\s+){0,4}(?:converted|into\s+equity)|pursuant\s+to\s+(?:the\s+)?(?:conversion|exercise)/i.test(t)
    && /\ballot/i.test(t)) return 'CONVERTED';
  if (/\bin[-\s]?principle\b/i.test(t)) return 'IN_PRINCIPLE';
  const tP = t.replace(/\b(?:approv\w*|consider\w*|propos\w*|recommend\w*|seek\w*|subject\s+to|for|to)\s+(?:the\s+)?(?:\S+\s+){0,3}(?:issue\s+and\s+)?allotment\b/gi, ' ')
    .replace(/\bnotice\s+(?:of|convening)\b[^.]*\./gi, ' ');
  if (/\ballot(?:ment|ted)\b[^.]{0,80}\bwarrants?\b|\bwarrants?\b[^.]{0,40}\ballot(?:ment|ted)\b/i.test(tP)) return 'ALLOTTED';
  // preferential SHARES: "allotment of 3328686 securities pursuant to Preferential Issue" — paid in full at allotment
  if (/\ballot(?:ment|ted)\b[^.]{0,80}\b(?:securities|equity\s+shares|shares)\b[^.]{0,80}\bpreferential\b/i.test(tP)) return 'ALLOTTED';
  // "subject to shareholders' approval" / "seek approval of members" is a proposal, not an approval
  const tA = t.replace(/\b(?:subject\s+to|seek(?:ing)?|to\s+seek|for)\s+(?:the\s+)?(?:approval|consent)\s+(?:of\s+)?(?:the\s+)?(?:shareholders?|members)['’]?|subject\s+to\s+(?:the\s+)?(?:shareholders?|members)['’]?\s*(?:approval|consent)/gi, ' ');
  if (/\bnotice\s+(?:of|convening)\s+(?:the\s+)?(?:postal\s+ballot|e?gm|extra[-\s]?ordinary\s+general\s+meeting)/i.test(t) && !/\b(?:results?|scrutini[sz]er|passed)\b/i.test(t)) return 'PROPOSED';
  if (/\b(?:postal\s+ballot|e-?voting|scrutini[sz]er|voting\s+results?)\b|\b(?:e?gm|extra[-\s]?ordinary\s+general\s+meeting|shareholders?)\b[^.]{0,60}\b(?:approv|passed|result|proceedings)/i.test(tA)) return 'APPROVED';
  return 'PROPOSED';
}

/**
 * Is this filing about warrants / a preferential issue? Uses subject + NSE/BSE detail first; the PDF text only when
 * given. Employee-scheme, debt, bonus / rights filings are rejected unless the text names warrants explicitly.
 */
export function warrantSignal(subject: string, detail = '', pdfText = ''): WarrantSignal | null {
  const head = `${subject || ''}. ${detail || ''}`;
  const judge = (txt: string, evidence: WarrantSignal['evidence']): WarrantSignal | null => {
    const hasWarrant = WARRANT.test(txt);
    if (!hasWarrant && !PREF.test(txt)) return null;
    if (!hasWarrant && (NOT_EQUITY.test(txt) || EMPLOYEE.test(txt) || OTHER_ACTION.test(txt))) return null;
    // "share warrants" in debt documents are rare; a filing that is about debentures AND warrants is still a warrant filing
    const stage = warrantStage(txt);
    if (!stage) return null;
    return { stage, evidence, sharesOnly: !hasWarrant };
  };
  const s = judge(head, WARRANT.test(subject || '') || PREF.test(subject || '') ? 'SUBJECT' : 'DETAIL');
  if (s) return s;
  if (pdfText) {
    // the PDF of a board outcome covers many items: look only near the warrant / preferential words
    const win: string[] = [];
    const re = /\b(?:warrants?|preferential)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(pdfText)) && win.length < 6) win.push(pdfText.slice(Math.max(0, m.index - 220), m.index + 220));
    if (win.length) return judge(win.join(' … '), 'PDF');
  }
  return null;
}

/** "allotment of 660000 equity shares pursuant to conversion of … warrants" → 660000. Indian digit grouping handled. */
export function parseConvertedShares(text: string): number | null {
  const m = /allot(?:ment|ted)\s+(?:of\s+)?([\d,]{3,})\s+(?:\([^)]*\)\s*)?(?:fully\s+paid[-\s]up\s+)?equity\s+shares?[\s\S]{0,160}?(?:conversion|exercise)/i.exec(text || '');
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ─── The register: one row per company issue ───────────────────────────
export interface RegisterFiling {
  symbol: string;
  company_name: string;
  subject: string;
  detail?: string;
  filing_datetime: string;
  source_url?: string;
  attachment_urls?: string[];
  stage?: WarrantStage | null;
  /** from the feed: true when the filing is a preferential issue of plain shares */
  shares_only?: boolean;
  details?: {
    issue_price?: number | null; warrant_count?: number | null; conversion_period_months?: number | null;
    promoter_participation_pct?: number | null; total_size_cr?: number | null; is_promoter_subscribed?: boolean;
    capital_use?: string; promoter_intent?: string; has_external_investor?: boolean;
  };
  price?: { cmp?: number | null; perf_90d_pct?: number | null; perf_52w_high_pct?: number | null; at_filing?: number | null };
  conviction?: { conviction?: number; premium_pct?: number | null; red_flags?: string[]; signals?: string[] };
  business_momentum_score?: number | null;
  related?: Array<{ subject: string; detail?: string; filing_datetime: string; source_url?: string; stage?: WarrantStage | null }>;
}

export type IssueVerdict = 'STRONG' | 'GOOD' | 'WATCH' | 'WEAK' | 'RISK';
export const VERDICT_LABEL: Record<IssueVerdict, string> = { STRONG: '★ Strong', GOOD: 'Good', WATCH: 'Watch', WEAK: 'Weak', RISK: 'Red flag' };

export interface WarrantIssue {
  symbol: string;
  company: string;
  stage: WarrantStage;
  sharesOnly: boolean;
  firstSeen: string;
  lastSeen: string;
  timeline: Array<{ date: string; stage: WarrantStage | null; subject: string; detail?: string; url?: string }>;
  issuePrice: number | null;
  cmp: number | null;
  /** (CMP ÷ issue price − 1), % — above 0 the holders gain by converting */
  inTheMoneyPct: number | null;
  warrants: number | null;
  sizeCr: number | null;
  /** the filing's own total and warrants × price differ by more than 10% (both in ₹ Cr) */
  sizeConflict?: { stated: number; worked: number } | null;
  /** the only trace is a results filing whose PDF mentions warrants */
  resultsOnly?: boolean;
  /** 25% received at allotment / 75% still to come on conversion — ₹ Cr, only once allotted */
  upfrontCr: number | null;
  balanceCr: number | null;
  allottedOn: string | null;
  deadline: string | null;
  daysLeft: number | null;
  sharesConverted: number | null;
  promoter: boolean;
  promoterPct: number | null;
  externalInvestor: boolean;
  capitalUse: string;
  premiumAtIssuePct: number | null;
  perf90dPct: number | null;
  offHighPct: number | null;
  momentum: number | null;
  redFlags: string[];
  /** the filing terms (price, who subscribes) were not read yet — the score is then not a judgement */
  incomplete: boolean;
  score: number;
  verdict: IssueVerdict;
  reasons: string[];
}

const DAY = 86_400_000;
const addMonths = (iso: string, m: number) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString(); };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Close on the given day, or the last trading day before it (ts = Unix seconds). null when the series starts later. */
export function closeOnOrBefore(ts: number[] | undefined, cl: number[] | undefined, iso: string): number | null {
  if (!ts?.length || !cl?.length) return null;
  const end = new Date(iso);
  if (Number.isNaN(end.getTime())) return null;
  // the whole filing day counts (a filing at 18:00 IST is judged against that day's close)
  const limit = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate(), 23, 59, 59) / 1000;
  if (ts[0] > limit) return null;
  let lo = 0, hi = ts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ts[mid] <= limit) lo = mid; else hi = mid - 1; }
  const v = cl[lo];
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** SEBI's formula prices a warrant close to the market of the weeks before the relevant date, so against the close on the
 *  filing day a real issue sits within about −50% … +150% (the reference is the FIRST filing of the issue — the price is fixed
 *  at the proposal; an allotment months later can follow a big move). Outside that the number is a misread (face value, share count). */
export function plausibleAtFiling(price: number, atFiling: number | null | undefined): boolean | null {
  if (!fin(price) || price <= 0) return false;
  if (!fin(atFiling) || atFiling <= 0) return null;   // not known — the caller falls back to the check against today's price
  const r = price / atFiling;
  return r >= 0.5 && r <= 2.5;
}

/** A warrant price far from the share price is almost always a misread number. Face values (1/2/5/10) on a share
 *  above ₹100 and anything over 4× / under ⅛ of the current price are rejected; a real issue is priced near market. */
export function plausibleIssuePrice(price: number, cmp: number | null | undefined): boolean {
  if (!fin(price) || price <= 0) return false;
  if (!fin(cmp) || cmp <= 0) return true;
  if ([1, 2, 5, 10].includes(price) && cmp > 100) return false;
  return price / cmp <= 4 && cmp / price <= 8;
}

/** Score 0–100 and a verdict for one issue. Exported for tests. */
export function scoreIssue(x: Omit<WarrantIssue, 'score' | 'verdict' | 'reasons' | 'incomplete'> & { incomplete?: boolean }): { score: number; verdict: IssueVerdict; reasons: string[] } {
  const reasons: string[] = [];
  let s = 0;
  // 1. Promoter money (30): the people who know the business most pay cash for more of it
  if (x.promoter) { s += 20; reasons.push('Promoter group subscribes'); if ((x.promoterPct ?? 0) >= 50) { s += 10; reasons.push(`${Math.round(x.promoterPct!)}% of the issue to promoters`); } }
  else if (x.externalInvestor) { s += 10; reasons.push('Outside investor subscribes'); }
  else reasons.push('No promoter named');
  // 2. In the money (25)
  const itm = x.inTheMoneyPct;
  if (itm == null) s += 8;
  else if (itm >= 30) { s += 25; reasons.push(`Price ${itm.toFixed(0)}% above the warrant price`); }
  else if (itm >= 10) { s += 20; reasons.push(`Price ${itm.toFixed(0)}% above the warrant price`); }
  else if (itm >= 0) { s += 12; reasons.push('Price just above the warrant price'); }
  else if (itm >= -15) { s += 5; reasons.push(`Price ${Math.abs(itm).toFixed(0)}% below the warrant price`); }
  else reasons.push(`Price ${Math.abs(itm).toFixed(0)}% below the warrant price — conversion unlikely today`);
  // 3. Priced at or above the market when issued (15)
  const pr = x.premiumAtIssuePct;
  if (pr == null) s += 7;
  else if (pr >= 0) { s += 15; reasons.push(`Issued ${pr.toFixed(0)}% above the market`); }
  else if (pr >= -10) s += 10;
  else { s += 3; reasons.push(`Issued at a ${Math.abs(pr).toFixed(0)}% discount`); }
  // 4. How far along (10): money actually paid beats a proposal
  s += ({ PROPOSED: 4, APPROVED: 5, IN_PRINCIPLE: 6, ALLOTTED: 8, CONVERTED: 10, LAPSED: 0 } as Record<WarrantStage, number>)[x.stage];
  // 5. Business momentum from the filing text (10)
  s += x.momentum == null ? 5 : Math.max(0, Math.min(10, x.momentum));
  // 6. Use of money (10)
  const use = (x.capitalUse || 'UNKNOWN').toUpperCase();
  s += ({ CAPEX: 10, ACQUISITION: 9, DEBT_REPAY: 6, GENERAL_CORPORATE: 5, WORKING_CAPITAL: 4, UNKNOWN: 5 } as Record<string, number>)[use] ?? 5;
  if (use === 'CAPEX' || use === 'ACQUISITION') reasons.push(use === 'CAPEX' ? 'Money for new capacity' : 'Money for an acquisition');
  if (use === 'WORKING_CAPITAL' || use === 'DEBT_REPAY') reasons.push(use === 'DEBT_REPAY' ? 'Money to repay debt' : 'Money for working capital');
  const score = Math.max(0, Math.min(100, Math.round(s)));
  // Hard red flags override the score
  const nearDeadline = x.daysLeft != null && x.daysLeft <= 120;
  if (x.stage === 'LAPSED') return { score, verdict: 'RISK', reasons: ['Warrants lapsed — holders walked away from the 25% paid', ...reasons] };
  if (x.stage === 'ALLOTTED' && itm != null && itm < 0 && nearDeadline) return { score, verdict: 'RISK', reasons: [x.daysLeft! < 0 ? 'Conversion deadline passed while below the warrant price — check for a lapse filing' : `Below the warrant price with ${x.daysLeft} days left — may lapse`, ...reasons] };
  if (x.redFlags.some((f) => /governance|pledge|default|sebi\s+order|forensic/i.test(f))) return { score, verdict: 'RISK', reasons: [...x.redFlags.slice(0, 2), ...reasons] };
  // unknown is not weak: with no price and no allottee read from the filing, keep it on watch and say why
  if (x.issuePrice == null && !x.promoter && !x.externalInvestor) return { score, verdict: 'WATCH', reasons: ['Terms not read from the filing yet (price, who subscribes) — open the filing', ...reasons.filter((r) => r !== 'No promoter named')] };
  if (x.resultsOnly) return { score, verdict: 'WATCH', reasons: ['Only mentioned inside a results filing — may be an older issue, open the filing', ...reasons] };
  const verdict: IssueVerdict = score >= 70 ? 'STRONG' : score >= 55 ? 'GOOD' : score >= 40 ? 'WATCH' : 'WEAK';
  return { score, verdict, reasons };
}

/**
 * Group filings into one issue per company: the latest stage wins, money numbers come from the newest filing that
 * states them, the conversion deadline is the first allotment + 18 months.
 */
export function buildWarrantRegister(filings: RegisterFiling[], now = new Date()): WarrantIssue[] {
  const bySym = new Map<string, RegisterFiling[]>();
  for (const f of filings) {
    const key = (f.symbol || f.company_name || '').toUpperCase();
    if (!key) continue;
    if (!bySym.has(key)) bySym.set(key, []);
    bySym.get(key)!.push(f);
  }
  const out: WarrantIssue[] = [];
  for (const [sym, rows] of bySym) {
    // every filing (main + the ones merged into it upstream) on one time line
    const events = rows.flatMap((f) => [
      { date: f.filing_datetime, stage: f.stage ?? warrantSignal(f.subject, f.detail)?.stage ?? null, subject: f.subject, detail: f.detail, url: f.source_url || f.attachment_urls?.[0] },
      ...(f.related || []).map((r) => ({ date: r.filing_datetime, stage: r.stage ?? warrantSignal(r.subject, r.detail)?.stage ?? null, subject: r.subject, detail: r.detail, url: r.source_url })),
    ]);
    const seen = new Set<string>();
    const timeline = events
      .filter((e) => { const k = `${e.date}|${e.subject}|${(e.detail || '').slice(0, 60)}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!timeline.length) continue;
    // reports never carry a stage; a results filing only when the company has nothing clearer
    for (const e of timeline) if (filingRole(e.subject, e.detail) === 'REPORT') e.stage = null;
    if (!timeline.some((e) => e.stage)) continue;   // nothing happened to an issue in this window, it was only reported on
    const clear = timeline.some((e) => e.stage && filingRole(e.subject, e.detail) === 'EVENT');
    if (clear) for (const e of timeline) if (filingRole(e.subject, e.detail) === 'RESULTS') e.stage = null;
    const staged = timeline.filter((e) => e.stage);
    // furthest stage reached (a later "proposal" for a NEW issue after a conversion restarts the cycle)
    let stage: WarrantStage = 'PROPOSED';
    for (const e of staged) {
      const s = e.stage!;
      if (STAGE_ORDER.indexOf(s) >= STAGE_ORDER.indexOf(stage) || (stage === 'CONVERTED' || stage === 'LAPSED')) stage = s;
    }
    const newest = [...rows].sort((a, b) => b.filing_datetime.localeCompare(a.filing_datetime));
    const pick = <T,>(fn: (f: RegisterFiling) => T | null | undefined): T | null => { for (const f of newest) { const v = fn(f); if (v != null && (typeof v !== 'number' || Number.isFinite(v))) return v; } return null; };
    const cmp = pick((f) => (fin(f.price?.cmp) && f.price!.cmp! > 0 ? f.price!.cmp : null));
    // a PDF misread (face value ₹10, a share count, a year) must not become a "−98% under water" red flag
    // the current issue starts at the last proposal that follows a finished (converted / lapsed) issue
    let cycle = 0;
    timeline.forEach((e, i) => { if (e.stage === 'PROPOSED' && timeline.slice(0, i).some((p) => p.stage === 'CONVERTED' || p.stage === 'LAPSED')) cycle = i; });
    // the price was fixed when the issue was proposed: judge every filing's warrant price against the close on the first
    // filing of the current issue that has a price (falls back to the filing's own day)
    const cycleStart = timeline[cycle]?.date ?? '';
    const refPx = [...rows].filter((f) => f.filing_datetime >= cycleStart && fin(f.price?.at_filing) && f.price!.at_filing! > 0)
      .sort((a, b) => a.filing_datetime.localeCompare(b.filing_datetime))[0]?.price?.at_filing ?? null;
    // an issue first seen when it is converted or lapses was priced long before: that day's close says nothing about its price
    const oldIssue = (() => { const first = timeline.slice(cycle).find((e) => e.stage)?.stage; return first === 'CONVERTED' || first === 'LAPSED'; })();
    const okPrice = (f: RegisterFiling): number | null => {
      const p = f.details?.issue_price;
      if (!fin(p) || p <= 0) return null;
      if (oldIssue) { const c = f.price?.at_filing ?? f.price?.cmp ?? cmp; return plausibleIssuePrice(p, c) ? p : null; }
      const byFiling = plausibleAtFiling(p, refPx ?? f.price?.at_filing);
      if (byFiling === false) return null;
      if (byFiling === null && !plausibleIssuePrice(p, f.price?.cmp ?? cmp)) return null;
      return p;
    };
    // two filings of one old issue that name different prices: one is misread and we cannot tell which. A price more than 4× (or
    // under ⅛ of) today's share price usually means a split or bonus since: the two cannot be compared.
    const accepted = rows.map(okPrice).filter(fin);
    const disagree = oldIssue && accepted.length > 1 && Math.max(...accepted) / Math.min(...accepted) > 1.1;
    const picked = disagree ? null : pick(okPrice);
    const issuePrice = picked != null && plausibleIssuePrice(picked, cmp) ? picked : null;
    // premium / discount at issue = warrant price vs the close on that filing's day (never vs today's price)
    const premiumAtIssue = oldIssue ? null : pick((f) => { const p = okPrice(f); const a = refPx ?? f.price?.at_filing; return p != null && fin(a) && a > 0 ? (p / a - 1) * 100 : null; });
    const warrants = pick((f) => (fin(f.details?.warrant_count) && f.details!.warrant_count! > 0 ? f.details!.warrant_count : null));
    const sizeStated = pick((f) => (fin(f.details?.total_size_cr) && f.details!.total_size_cr! > 0 ? f.details!.total_size_cr : null));
    // zzz1439: the 25% / 75% split belongs to the warrants alone. When the filing's total and warrants × price disagree, one of
    // them covers something else (shares in the same issue, a misread count): show the total, never a balance made from it.
    const sizeWorked = issuePrice && warrants ? (issuePrice * warrants) / 1e7 : null;
    const sizeCr = sizeStated ?? sizeWorked;
    const sizeConflict = sizeStated != null && sizeWorked != null && Math.abs(sizeWorked / sizeStated - 1) > 0.1 ? { stated: sizeStated, worked: sizeWorked } : null;
    const allot = timeline.slice(cycle).find((e) => e.stage === 'ALLOTTED');
    const allottedOn = allot ? allot.date : null;
    const deadline = allottedOn ? addMonths(allottedOn, CONVERSION_MONTHS) : null;
    const daysLeft = deadline ? Math.ceil((new Date(deadline).getTime() - now.getTime()) / DAY) : null;
    const converted = timeline.filter((e) => e.stage === 'CONVERTED').map((e) => parseConvertedShares(`${e.subject}. ${e.detail || ''}`)).filter(fin);
    const sharesConverted = converted.length ? converted.reduce((a, b) => a + b, 0) : null;
    const paidStage = stage === 'ALLOTTED' || stage === 'CONVERTED';
    const sharesOnly = rows.every((f) => f.shares_only ?? !WARRANT.test(`${f.subject} ${f.detail || ''}`)) && !rows.some((f) => (f.details?.warrant_count ?? 0) > 0);
    // for plain preferential SHARES the whole amount is paid at once
    const upfrontCr = paidStage && sizeCr && !(sizeConflict && !sharesOnly) ? (sharesOnly ? sizeCr : sizeCr * 0.25) : null;
    let balanceCr = paidStage && sizeCr && !sharesOnly && !sizeConflict ? sizeCr * 0.75 : null;
    // converted, but not how many (or tranches from before our window): what is still to come cannot be known
    if (stage === 'CONVERTED' && (oldIssue || !sharesConverted || !issuePrice)) balanceCr = null;
    if (balanceCr != null && sharesConverted && issuePrice) balanceCr = Math.max(0, balanceCr - (sharesConverted * issuePrice * 0.75) / 1e7);
    const base = {
      symbol: sym,
      company: rows[0].company_name || sym,
      stage, sharesOnly,
      firstSeen: timeline[0].date,
      lastSeen: timeline[timeline.length - 1].date,
      timeline,
      issuePrice, cmp,
      inTheMoneyPct: issuePrice && cmp ? (cmp / issuePrice - 1) * 100 : null,
      warrants, sizeCr, sizeConflict: sharesOnly ? null : sizeConflict, resultsOnly: !clear, upfrontCr, balanceCr, allottedOn, deadline,
      daysLeft: paidStage && !sharesOnly ? daysLeft : null,
      sharesConverted,
      promoter: rows.some((f) => !!f.details?.is_promoter_subscribed),
      promoterPct: pick((f) => (fin(f.details?.promoter_participation_pct) ? f.details!.promoter_participation_pct : null)),
      externalInvestor: rows.some((f) => !!f.details?.has_external_investor),
      capitalUse: pick((f) => (f.details?.capital_use && f.details.capital_use !== 'UNKNOWN' ? f.details.capital_use : null)) || 'UNKNOWN',
      premiumAtIssuePct: premiumAtIssue,
      perf90dPct: pick((f) => (fin(f.price?.perf_90d_pct) ? f.price!.perf_90d_pct : null)),
      offHighPct: pick((f) => (fin(f.price?.perf_52w_high_pct) ? f.price!.perf_52w_high_pct : null)),
      momentum: pick((f) => (fin(f.business_momentum_score) ? f.business_momentum_score : null)),
      redFlags: Array.from(new Set(rows.flatMap((f) => f.conviction?.red_flags || []))).filter((r) => !/no promoter participation|weak narrative/i.test(r)),
    };
    out.push({ ...base, incomplete: base.issuePrice == null && !base.promoter && !base.externalInvestor, ...scoreIssue(base) });
  }
  const vOrder: Record<IssueVerdict, number> = { STRONG: 0, GOOD: 1, WATCH: 2, WEAK: 3, RISK: 4 };
  return out.sort((a, b) => vOrder[a.verdict] - vOrder[b.verdict] || b.score - a.score || b.lastSeen.localeCompare(a.lastSeen));
}
