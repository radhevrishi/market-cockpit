// zzz1310b — "NEXT PGEL" SCORE (owner, 30 Nov 2026). An ADDITIONAL read on Transformational Gainers: does this company look like
// PG Electroplast did before it became a 100-bagger? The owner's framework (PGEL journey + the candidate study):
//   ten tests — existing foundation, structural tailwind, value-chain upgrade, entry barrier, customer validation, backward
//   integration, capacity expansion, revenue transformation, financial transformation, management + valuation (with market-cap
//   runway) — plus filters: per-share economics, survivability, good vs bad negative free cash flow, the five milestones
//   (capability → customer validation → capacity → financial inflection → cash conversion) and warning signs (receivables faster
//   than sales, asset turnover falling, promoter selling, new shares, debt piling up …).
// Rules only, no AI. A test with no data is NOT KNOWN — it never passes or fails silently; unknowns pull the score toward the
// middle (50), and the score says how many tests were known. A story with no proven milestone cannot reach 60. Large companies
// (India ≥ ₹30,000 Cr, USA ≥ $10B) are capped at 45: a 100x needs a small starting value.
// Pure: no side effects, shared by the board route and the tests. Nothing else on the board changes.
import { OTHER_THEME, STRUCTURAL_THEMES, type TgItem, type TgMarket } from './core';

export type PgelState = 'PASS' | 'PARTIAL' | 'FAIL' | 'UNKNOWN' | 'NA';
export type PgelTestId = 'foundation' | 'tailwind' | 'valueChain' | 'barrier' | 'customer' | 'backward' | 'capacity' | 'revenueMix' | 'financial' | 'mgmtValuation';
export interface PgelTest { id: PgelTestId; n: number; name: string; want: string; state: PgelState; why: string }
export type MilestoneState = 'reached' | 'not yet' | 'not known';
export interface PgelMilestone { n: number; name: string; state: MilestoneState; why: string }
export interface PgelFilter { name: string; state: 'GOOD' | 'MIXED' | 'WEAK' | 'UNKNOWN'; lines: string[] }
export type NegFcf = 'POSITIVE' | 'GOOD_NEGATIVE' | 'BAD_NEGATIVE' | 'MIXED_NEGATIVE' | 'UNKNOWN';
export interface PgelColumns { transformation: number | null; moat: number | null; customerProof: number | null; financialQuality: number | null; runway: number | null }
export interface NextPgel {
  v: number;
  /** zzz1341 — the latest reported quarter the read is based on (re-read after each result) */
  q?: string | null;
  /** zzz1311 — business type the tests were read for; `na` = the framework does not apply (lenders), score not used */
  biz?: PgelBiz; na?: string | null;
  score: number;                  // 0–100
  verdict: string;                // plain words for the score band
  known: number;                  // tests with data (of `of`)
  /** zzz1311 — tests that apply to this kind of business (10 for a maker) */
  of?: number;
  tests: PgelTest[];
  milestones: PgelMilestone[];
  stage: number;                  // milestones reached (0–5)
  stageLabel: string;
  columns: PgelColumns;           // 0–10 each, null = not known
  perShare: PgelFilter;
  survival: PgelFilter;
  negFcf: { state: NegFcf; why: string };
  warnings: string[];
  reasons: string[];              // the short "why" list
  caps: string[];                 // what held the score down
  large: boolean;
}
export const PGEL_VERSION = 5;   // zzz1341 — unknown tests earn a quarter mark; loss-makers capped at 50
// (was 4)   // zzz1312 — shrinking business and thin data hold the score down   // zzz1311 — tests adapted to the type of business (maker / service / asset-heavy), lenders not scored
export const PGEL_MIN_FILTER = 60;
export type PgelBiz = 'MAKER' | 'SERVICE' | 'ASSET' | 'LENDER';
const LENDER_IND_RE = /\b(bank|banks|nbfc|non[- ]banking|finance|financial services|lending|microfinance|housing finance|insurance|asset management|broking|stock ?broker|capital markets?|depositor|exchange and data|investment company|holding company)\b/i;
const SERVICE_IND_RE = /\b(software|it services|it enabled|consult\w*|internet|e-?commerce|e-?retail|e-?learning|education|bpo|digital|saas|platform|staffing|diagnostic|hospital|healthcare service)\b/i;
const ASSET_THEMES = new Set(['Real estate', 'Media / entertainment', 'Hotels / travel / leisure', 'Logistics / shipping', 'Power utilities & distribution', 'Power Generation']);
/** zzz1311 — the tests read for a service business in place of the factory-only ones */
const RECUR_RE = /\b(?:recurring|subscription|annuity|ARR\b|SaaS|platform|own (?:IP|products?|platform)|proprietary|licen[cs]e (?:revenue|income)|products? business|repeat clients?|multi-year contracts?)\b/i;
const SCALE_RE = /\b(?:new (?:delivery|development|service|experience) cent(?:er|re)s?|headcount|hiring|added \d+ (?:clients?|customers?|stores?|outlets?|centres?|centers?|branches?|hospitals?|beds?)|new (?:stores?|outlets?|centres?|centers?|hospitals?|clinics?|labs?|geograph\w+|markets?|offices?)|stores? (?:added|opened)|distribution (?:expansion|reach)|beds? (?:added|capacity)|new campus|expand(?:ing|ed)? (?:into|to) (?:new )?(?:cities|states|countries|markets))\b/i;
const SERVICE_VC_RE = /\b(?:higher[- ]value|value[- ]added services|platform|own IP|products? business|consulting[- ]led|end[- ]to[- ]end|AI (?:services|platform|solutions)|outcome[- ]based|premiumi[sz]\w+|specialt(?:y|ies) (?:care|services))\b/i;

/** One fiscal year of the company's own figures (India: screener.in page our stock-screener build keeps). ₹ crore. */
export interface PgelYear {
  label: string; sales: number | null; op: number | null; dep: number | null; np: number | null; eps: number | null; interest: number | null;
  borrowings: number | null; equityCap: number | null; reserves: number | null; netBlock: number | null; cwip: number | null;
  cfo: number | null; cfi: number | null; debtorDays: number | null; wcDays: number | null; roce: number | null;
}
/** The stock-screener snapshot figures the score uses (both markets; money: ₹ crore / $ million). */
export interface PgelSnap {
  ps?: number | null; pe?: number | null; de?: number | null; revAYoY?: number | null; revTTMYoY?: number | null; revQYoY?: number | null;
  epsTTMYoY?: number | null; epsQYoY?: number | null; opmTTM?: number | null; opmFY?: number | null; roceFY?: number | null; roceP?: number | null; nmTTM?: number | null; q?: string | null;
  fcfmTTM?: number | null; fcfPsG?: number | null; debtEbitdaA?: number | null; netDebt?: number | null; cash?: number | null;
  bb?: number | null; prom?: number | null; perf3M?: number | null; perf1Y?: number | null; ebitdaTTMYoY?: number | null;
}
export interface PgelInput {
  market: TgMarket; ticker: string; company: string;
  marketCap: number | null;      // ₹ Cr / $ M
  theme: string | null; industry: string | null;
  texts: string[];               // headlines, what changed, quotes and signals of every event on the board for the company
  kinds: string[];               // event kinds (TgKind)
  official: boolean;             // at least one event from the company's own filing
  durationYears: boolean;        // a multi-year runway was stated
  orderToRevenuePct: number | null;
  orderEvents: number;           // how many order events the company has on the board
  dilution: boolean;             // an event flagged new shares
  facts: { revenueYoY: number | null; patYoY: number | null; marginNow: number | null; marginPrior: number | null; cfoToPat: number | null };
  snap: PgelSnap | null;
  years: PgelYear[];             // oldest first; [] when not known
  promHistory: number[];         // promoter holding by quarter, oldest first; [] when not known
  guidance: { raised: string | null; cut: string | null };
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r0 = (v: number) => Math.round(v);
const r1 = (v: number) => Math.round(v * 10) / 10;
const pctS = (v: number) => `${v >= 0 ? '+' : ''}${r0(v)}%`;
const money = (m: TgMarket, v: number) => (m === 'IN' ? `₹${r0(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${r0(v)}M`);

// ── reading the screener.in page into years (pure; the shape is lib/screener/in-assemble InRaw) ────────────────────────────
type Tbl = { headers: string[]; rows: Record<string, (number | null)[]> } | null | undefined;
const norm = (s: string) => s.replace(/\+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
function rowOf(t: Tbl, ...labels: string[]): (number | null)[] | null {
  if (!t || !t.rows) return null;
  for (const l of labels) { const k = Object.keys(t.rows).find((x) => norm(x) === l.toLowerCase()); if (k) return t.rows[k]; }
  return null;
}
const isYearHeader = (h: string) => /^[A-Z][a-z]{2} \d{4}$/.test(String(h || '').trim());
/** The company's yearly figures from the stored screener.in page (oldest first). Pure; [] when the page is missing. */
export function yearsFromInRaw(raw: any): PgelYear[] {
  const T = raw?.T; const A: Tbl = T?.a;
  if (!A || !Array.isArray(A.headers)) return [];
  const BS: Tbl = T?.bs, CF: Tbl = T?.cf, R: Tbl = T?.r;
  const at = (t: Tbl, labels: string[], h: string): number | null => {
    if (!t || !Array.isArray(t.headers)) return null;
    const i = t.headers.indexOf(h); if (i < 0) return null;
    const row = rowOf(t, ...labels); const v = row?.[i];
    return fin(v) ? v : null;
  };
  const out: PgelYear[] = [];
  for (const h of A.headers) {
    if (!isYearHeader(h)) continue;
    out.push({
      label: h,
      sales: at(A, ['sales', 'revenue'], h), op: at(A, ['operating profit', 'financing profit'], h), dep: at(A, ['depreciation'], h),
      np: at(A, ['net profit'], h), eps: at(A, ['eps in rs'], h), interest: at(A, ['interest'], h),
      borrowings: at(BS, ['borrowings', 'borrowing'], h), equityCap: at(BS, ['equity capital'], h), reserves: at(BS, ['reserves'], h),
      netBlock: at(BS, ['net block', 'fixed assets'], h), cwip: at(BS, ['cwip', 'capital work in progress'], h),
      cfo: at(CF, ['cash from operating activity'], h), cfi: at(CF, ['cash from investing activity'], h),
      debtorDays: at(R, ['debtor days'], h), wcDays: at(R, ['working capital days'], h), roce: at(R, ['roce %'], h),
    });
  }
  return out;
}
/** Promoter holding by quarter, oldest first (stored screener.in shareholding table). */
export function promHistoryFromInRaw(raw: any): number[] {
  const p = raw?.shpQ?.prom;
  return Array.isArray(p) ? p.filter(fin) : [];
}

// ── the words the framework searches for ─────────────────────────────────────────────────────────────────────────────────
const MFG_RE = /manufactur|engineering|machinery|equipment|component|auto|forg|casting|electronic|electrical|semiconductor|chemical|pharma|drug|plastic|polymer|moulding|molding|metal|steel|defen[cs]e|aerospace|industrial|capital goods|pump|valve|compressor|cable|wire|transformer|switchgear|batter|solar|textile|packag|paper|glass|ceramic|tyre|tire|rubber|medical device|instrument|precision|appliance|durable|fabricat|foundry|gear|bearing|motor|EMS\b|CDMO|API\b|specialty|speciality|fertili[sz]|agrochem|paint|pipes?\b|tools?\b/i;
const MFG_TEXT_RE = /\b(?:manufactur\w*|plant|factory|production|facility|moulding|forging|machining|assembly line)\b/i;
const NON_MFG_THEMES = new Set(['Financials / lending', 'Real estate', 'Media / entertainment', 'Hotels / travel / leisure', 'Logistics / shipping', 'Power utilities & distribution']);
const SERVICE_THEMES = new Set(['Software / IT services / SaaS', 'Consumer / retail / brands']);
const CYCLICAL_THEMES = new Set(['Metals & mining', 'Sugar / agri / food processing', 'Paper & packaging', 'Cement & building materials', 'Textiles']);
const TAILWIND_RE = /\b(?:china ?\+ ?1|import substitut\w*|locali[sz]\w*|indigeni[sz]\w*|make in india|PLI|production[- ]linked|data ?cent(?:er|re)s?|AI\b|artificial intelligence|electrifi\w*|energy transition|power grid|defen[cs]e|aerospace|GLP-?1|semiconductors?|reshor\w*|nearshor\w*|onshor\w*|nuclear|electric vehicles?|EVs?\b|renewable|solar|railways?|metro|water treatment|drug delivery|injectables?)\b/i;
const VC_RE = /\b(?:ODM|OEM-?to-?ODM|design(?:ed|s)? and (?:develop\w*|manufactur\w*)|in-?house design|complete (?:products?|units?|systems?|appliances?)|finished (?:products?|goods)|sub-?assembl\w*|assembl(?:y|ies) (?:of|for)|box[- ]build|integrated (?:manufactur\w*|solutions?|systems?)|higher[- ]value|value[- ]added|value chain|forward integrat\w*|new (?:product )?platforms?|new product (?:lines?|categor\w*|range)|precision(?:-engineered)? (?:components?|parts?|machin\w*)|complex (?:assembl\w*|components?|parts?|products?)|engineered (?:products?|components?)|first commercial|commercial (?:production|supplies|launch)|new (?:segment|vertical|categor\w*|business line)|enter(?:s|ed|ing)? (?:into )?(?:the |a )?(?:new )?(?:market|segment|business|field) of|diversif\w+ into|move(?:s|d)? up the value chain)\b/gi;
const BARRIER_RE = /\b(?:qualif\w+|approved (?:vendor|supplier|source)|vendor (?:approval|registration)|USFDA|US FDA|FDA approval|EIR|AS ?9100|NADCAP|IATF|ISO 13485|accredit\w+|first article|FAI\b|PPAP|regulatory approval|patent\w*|proprietary|tooling|tight tolerances?|validat\w+|DMF|CEP\b|EU ?GMP|WHO ?GMP|certif(?:ied|ication) (?:by|from|for) )/gi;
const CUST_RE = /\b(?:repeat (?:orders?|business)|follow[- ]on orders?|tier[- ]?1|OEMs?\b|(?:new|marquee|global|large|reputed) customers?|customer (?:qualification|approval|programme|program|nomination|base)|production nomination|nominat\w+ (?:for|as)|long[- ]term (?:agreement|contract|supply)|LTA\b|multi[- ]year (?:contract|order|agreement|supply)|framework agreement|supply agreement|purchase orders?|letter of (?:award|acceptance)|LoA\b|awarded|bagged|won\b|wins\b|order (?:worth|of|from|for)|orders (?:worth|of|from)|contract (?:worth|of|from|for))/gi;
const REPEAT_RE = /\b(?:repeat|follow[- ]on|second order|additional orders?|renew\w*|extension|long[- ]term|multi[- ]year|LTA\b|again)\b/i;
const MOU_RE = /\b(?:MoU|memorandum of understanding|non-binding|to explore|letter of intent|LoI)\b/i;
const FIRM_RE = /\b(?:awarded|bagged|won|purchase orders?|letter of (?:award|acceptance)|LoA\b|order (?:worth|of|from)|contract (?:worth|of|from)|supply agreement)\b/i;
const BACK_RE = /\b(?:backward[- ]integrat\w*|in-?house (?:manufactur\w*|production|tool ?room|tooling|moulds?|molds?|components?|coils?|heat[- ]exchangers?|motors?|castings?|forgings?|electronics|PCBs?)|captive (?:production|manufactur\w*|consumption of)|vertical(?:ly)? integrat\w*|own (?:tool ?room|foundry|forge|forging shop)|insourc\w+)\b/i;
const CAPTIVE_POWER_RE = /\bcaptive (?:solar|power|wind)\b/i;
const CAP_DONE_RE = /\b(?:(?<!to be |will be |be )commissioned|commenced (?:commercial )?(?:production|operations|supplies)|began (?:commercial )?(?:production|operations)|started (?:commercial )?production|now operational|inaugurated|commercial (?:operations?|production|supplies) (?:began|started|commenced|has commenced|have commenced))\b/i;
const CAP_PLAN_RE = /\b(?:capex|capital expenditure|capacity expansion|expand(?:s|ed|ing)? (?:its |the )?capacity|new (?:plant|facility|line|unit)|greenfield|brownfield|add(?:s|ed|ing)? capacity|capacity addition|set(?:ting)? up (?:a |its )?(?:new )?(?:plant|facility|unit))\b/i;
const UTIL_HIGH_RE = /\b(?:utili[sz]ation (?:of |at |reached |is )?(?:[89]\d|100)\s?%|fully utili[sz]ed|running at full capacity|capacity constrain\w*)\b/i;
const SHARE_RE = /\b(?:contribut\w+|account(?:s|ed)? for|share (?:of|rose to|increased to)|now|rose to|increased to|reached|forms?|formed|is)\s+(?:about |around |approximately |nearly |over |~)?(\d{1,2}(?:\.\d+)?)\s?%\s+(?:of\s+)?(?:the\s+)?(?:total\s+|consolidated\s+|overall\s+|company'?s?\s+)?(?:revenues?|sales|turnover|topline)\b/i;
const CONC_RE = /\btop (?:two|2|three|3|five|5|one|single) customers?\b[^.]{0,60}?(\d{2}(?:\.\d+)?)\s?%/i;

const distinct = (re: RegExp, text: string): string[] => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  return [...new Set([...text.matchAll(g)].map((m) => m[0].toLowerCase().replace(/\s+/g, ' ')))];
};
const short = (s: string, n = 140) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** The first text line holding a match (shown as the evidence). */
const lineWith = (texts: string[], re: RegExp): string | null => {
  const r = new RegExp(re.source, re.flags.replace('g', ''));
  for (const t of texts) if (t && r.test(t)) return short(t);
  return null;
};

// ── figures from the years ──────────────────────────────────────────────────────────────────────────────────────────────
interface YearsRead {
  n: number; last: PgelYear | null; prev: PgelYear | null; back3: PgelYear | null;
  salesCagr3: number | null; salesLastYoY: number | null; opmLast: number | null; opmBefore: number | null;
  cashConv3: number | null; fcfLast: number | null; cfoLast: number | null; npLast: number | null;
  incRoce: number | null; interestCover: number | null; roceLast: number | null; roceBefore: number | null;
  debtorDaysUp: number | null; wcDaysUp: number | null; assetTurnLast: number | null; assetTurnPrev: number | null;
  netBlockGrowth: number | null; cwipShare: number | null; borrowGrowth: number | null; sharesGrowth3: number | null;
  epsCagr3: number | null; npCagr3: number | null; opGrowth: number | null;
}
const cagr = (a: number | null | undefined, b: number | null | undefined, yrs: number): number | null => (fin(a) && fin(b) && a > 0 && b > 0 && yrs > 0 ? (Math.pow(a / b, 1 / yrs) - 1) * 100 : null);
const growth = (a: number | null | undefined, b: number | null | undefined): number | null => (fin(a) && fin(b) && b > 0 ? ((a - b) / b) * 100 : null);
export function readYears(ys0: PgelYear[]): YearsRead {
  const ys = ys0.filter((y) => fin(y.sales) && (y.sales as number) > 0);
  const n = ys.length;
  const last = n ? ys[n - 1] : null, prev = n > 1 ? ys[n - 2] : null, back3 = n > 3 ? ys[n - 4] : n > 2 ? ys[0] : null;
  const span = back3 ? n - 1 - ys.indexOf(back3) : 0;
  const opm = (y: PgelYear | null) => (y && fin(y.op) && fin(y.sales) && y.sales > 0 ? (y.op / y.sales) * 100 : null);
  const before = ys.slice(Math.max(0, n - 3), n - 1).map(opm).filter(fin);
  const last3 = ys.slice(-3);
  const cfoSum = last3.every((y) => fin(y.cfo)) ? last3.reduce((s, y) => s + (y.cfo as number), 0) : null;
  const npSum = last3.every((y) => fin(y.np)) ? last3.reduce((s, y) => s + (y.np as number), 0) : null;
  const ebit = (y: PgelYear | null) => (y && fin(y.op) ? y.op - (fin(y.dep) ? y.dep : 0) : null);
  const ce = (y: PgelYear | null) => (y && fin(y.equityCap) ? y.equityCap + (fin(y.reserves) ? y.reserves : 0) + (fin(y.borrowings) ? y.borrowings : 0) : null);
  const dE = fin(ebit(last)) && fin(ebit(back3)) ? (ebit(last) as number) - (ebit(back3) as number) : null;
  const dC = fin(ce(last)) && fin(ce(back3)) ? (ce(last) as number) - (ce(back3) as number) : null;
  const shares = (y: PgelYear | null) => (y && fin(y.np) && fin(y.eps) && y.eps > 0 && y.np > 0 ? y.np / y.eps : null);
  const roces = ys.map((y) => y.roce).filter(fin);
  return {
    n, last, prev, back3,
    salesCagr3: back3 && span > 0 ? cagr(last?.sales, back3.sales, span) : null,
    salesLastYoY: growth(last?.sales, prev?.sales),
    opmLast: opm(last), opmBefore: before.length ? before.reduce((a, b) => a + b, 0) / before.length : null,
    cashConv3: fin(cfoSum) && fin(npSum) && npSum > 0 ? cfoSum / npSum : null,
    fcfLast: last && fin(last.cfo) && fin(last.cfi) ? last.cfo + last.cfi : null,
    cfoLast: last && fin(last.cfo) ? last.cfo : null, npLast: last && fin(last.np) ? last.np : null,
    incRoce: fin(dE) && fin(dC) && dC > 0 && (dC / Math.max(1, ce(back3) || 1)) >= 0.1 ? Math.max(-100, Math.min(100, (dE / dC) * 100)) : null,
    interestCover: last && fin(ebit(last)) && fin(last.interest) && last.interest > 0 ? (ebit(last) as number) / last.interest : null,
    roceLast: roces.length ? roces[roces.length - 1] : null, roceBefore: roces.length > 1 ? roces[roces.length - 2] : null,
    debtorDaysUp: last && prev && fin(last.debtorDays) && fin(prev.debtorDays) ? last.debtorDays - prev.debtorDays : null,
    wcDaysUp: last && prev && fin(last.wcDays) && fin(prev.wcDays) ? last.wcDays - prev.wcDays : null,
    assetTurnLast: last && fin(last.netBlock) && last.netBlock > 0 && fin(last.sales) ? last.sales / last.netBlock : null,
    assetTurnPrev: prev && fin(prev.netBlock) && prev.netBlock > 0 && fin(prev.sales) ? prev.sales / prev.netBlock : null,
    netBlockGrowth: growth(last?.netBlock, prev?.netBlock),
    cwipShare: last && fin(last.cwip) && fin(last.netBlock) && last.netBlock > 0 ? (last.cwip / last.netBlock) * 100 : null,
    borrowGrowth: last && prev && fin(last.borrowings) && fin(prev.borrowings) && prev.borrowings > 5 ? growth(last.borrowings, prev.borrowings) : null,
    sharesGrowth3: growth(shares(last), shares(back3)),
    epsCagr3: back3 && span > 0 ? cagr(last?.eps, back3.eps, span) : null,
    npCagr3: back3 && span > 0 ? cagr(last?.np, back3.np, span) : null,
    opGrowth: growth(last?.op, prev?.op),
  };
}

// ── market-cap runway (the "100x starting runway" column, 0–10) ────────────────────────────────────────────────────────
/** 0–10: room for a 100x from today's market value. Calibrated on the owner's study (₹1,348 Cr → 7, ₹6,700 Cr → 4, ₹15,500 Cr → 3). */
export function runwayScore(market: TgMarket, cap: number | null, pe: number | null | undefined): number | null {
  if (!fin(cap) || cap <= 0) return null;
  const steps: Array<[number, number]> = market === 'IN'
    ? [[250, 10], [500, 9], [1000, 8], [2000, 7], [4000, 5], [10_000, 4], [20_000, 3], [30_000, 2]]
    : [[100, 10], [250, 9], [500, 8], [1000, 7], [2000, 5], [4000, 4], [7000, 3], [10_000, 2]];
  let s = 1;
  for (const [lim, v] of steps) if (cap < lim) { s = v; break; }
  if (fin(pe) && pe > 100) s -= 1;
  return Math.max(0, s);
}
export const isLargeCap = (market: TgMarket, cap: number | null) => fin(cap) && cap >= (market === 'IN' ? 30_000 : 10_000);

// ── the score ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const WEIGHT: Record<PgelTestId, number> = { foundation: 8, tailwind: 10, valueChain: 14, barrier: 10, customer: 12, backward: 6, capacity: 8, revenueMix: 10, financial: 12, mgmtValuation: 10 };
const VAL: Record<PgelState, number | null> = { PASS: 1, PARTIAL: 0.5, FAIL: 0, UNKNOWN: null, NA: null };
export const PGEL_TEST_NAMES: Array<[PgelTestId, string, string]> = [
  ['foundation', 'Existing foundation', 'Manufacturing expertise, engineering team or an established product base'],
  ['tailwind', 'Structural tailwind', '10–20 years of growing demand'],
  ['valueChain', 'Value-chain upgrade', 'Moving into more complex, higher-value products'],
  ['barrier', 'Entry barrier', 'Qualification, precision, own processes, tooling or regulatory approval'],
  ['customer', 'Customer validation', 'Known customers, firm orders and repeat business'],
  ['backward', 'Backward integration', 'Key parts or processes brought in-house'],
  ['capacity', 'Capacity expansion', 'New capacity backed by customer demand'],
  ['revenueMix', 'Revenue transformation', 'New products becoming a big share of sales'],
  ['financial', 'Financial transformation', 'Better returns on new capital, margins, EPS and cash'],
  ['mgmtValuation', 'Management and valuation', 'Delivery, clean governance, little dilution, room for the value to grow'],
];
const MILESTONE_NAMES = ['Capability', 'Customer validation', 'Capacity', 'Financial inflection', 'Cash conversion'] as const;

export function verdictOf(score: number, large: boolean): string {
  if (large) return 'Large company — little room for a 100x';
  return score >= 75 ? 'Strong PGEL pattern' : score >= PGEL_MIN_FILTER ? 'Possible next PGEL' : score >= 45 ? 'Early or unproven' : 'Not a PGEL pattern';
}

export function nextPgelOf(x: PgelInput): NextPgel {
  const texts = x.texts.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.replace(/\s+/g, ' ').trim());
  const all = texts.join(' \n ');
  const snap = x.snap || {};
  const Y = readYears(x.years || []);
  const mkt = x.market;
  const theme = x.theme && x.theme !== OTHER_THEME ? x.theme : null;
  const ind = String(x.industry || '').trim();
  const kinds = new Set(x.kinds);
  const onlyFlowKinds = x.kinds.length > 0 && x.kinds.every((k) => k === 'ORDERS' || k === 'RESULTS' || k === 'GUIDANCE' || k === 'TURNAROUND');
  const salesYear = fin(snap.ps) && snap.ps > 0 && fin(x.marketCap) ? x.marketCap / snap.ps : (Y.last?.sales ?? null);
  // zzz1311 — which kind of business: the factory tests (backward integration, plant capacity) only fit makers
  const mfgText0 = MFG_TEXT_RE.test(all), mfgInd0 = MFG_RE.test(ind) || MFG_RE.test(theme || '');
  const biz: PgelBiz = theme === 'Financials / lending' || (LENDER_IND_RE.test(ind) && !mfgInd0) ? 'LENDER'
    : (theme && SERVICE_THEMES.has(theme)) || (SERVICE_IND_RE.test(ind) && !mfgInd0) ? (mfgText0 && theme === 'Consumer / retail / brands' ? 'MAKER' : 'SERVICE')
    : theme && ASSET_THEMES.has(theme) && !mfgText0 ? 'ASSET' : 'MAKER';
  const tests: PgelTest[] = [];
  const add = (id: PgelTestId, state: PgelState, why: string) => {
    const meta = PGEL_TEST_NAMES.find((t) => t[0] === id)!;
    tests.push({ id, n: PGEL_TEST_NAMES.indexOf(meta) + 1, name: meta[1], want: meta[2], state, why });
  };

  // 1. existing foundation
  {
    const mfgInd = MFG_RE.test(ind) || MFG_RE.test(theme || '');
    const mfgText = MFG_TEXT_RE.test(all);
    const big = fin(salesYear) && salesYear >= (mkt === 'IN' ? 50 : 20);
    if (biz === 'LENDER') add('foundation', 'NA', `${theme || ind} — a lender; its growth comes from the loan book, not from a product or plant`);
    else if (biz === 'SERVICE' || biz === 'ASSET') add('foundation', big ? 'PASS' : fin(salesYear) ? 'PARTIAL' : 'UNKNOWN', big ? `an established ${biz === 'SERVICE' ? 'service' : 'asset-based'} business (${ind || theme}) with about ${money(mkt, salesYear as number)} of yearly sales` : fin(salesYear) ? `${ind || theme} — sales only about ${money(mkt, salesYear as number)} a year` : 'size of the existing business not known');
    else if (theme && NON_MFG_THEMES.has(theme) && !mfgText) add('foundation', 'FAIL', `${theme} — not a manufacturing or engineering business; the PGEL pattern is about making things`);
    else if (mfgInd && big) add('foundation', 'PASS', `an established maker (${ind || theme}) with about ${money(mkt, salesYear as number)} of yearly sales${Y.n >= 3 ? ` and ${Y.n} years of history` : ''}`);
    else if (mfgInd || mfgText) add('foundation', 'PARTIAL', `${ind || theme || 'a manufacturing business'}${fin(salesYear) ? ` — sales only about ${money(mkt, salesYear)} a year` : ' — size of the existing business not known'}`);
    else if (theme && SERVICE_THEMES.has(theme)) add('foundation', 'PARTIAL', `${theme} — an established business, but not manufacturing`);
    else add('foundation', 'UNKNOWN', 'industry not known and no manufacturing words in the filings');
  }
  // 2. structural tailwind
  {
    const tw = distinct(new RegExp(TAILWIND_RE.source, 'gi'), all);
    if (theme && STRUCTURAL_THEMES.has(theme)) add('tailwind', 'PASS', `structural theme: ${theme}${tw.length ? ` (filings mention ${tw.slice(0, 2).join(', ')})` : ''}`);
    else if (tw.length) add('tailwind', 'PASS', `the filings name a long-term driver: ${tw.slice(0, 3).join(', ')}`);
    else if (theme && CYCLICAL_THEMES.has(theme)) add('tailwind', 'FAIL', `${theme} — demand comes and goes with the cycle, not a 10–20 year runway`);
    else if (theme) add('tailwind', 'PARTIAL', `${theme} — growing, but a 10–20 year demand runway is not clear`);
    else add('tailwind', 'UNKNOWN', 'theme not known');
  }
  // 3. value-chain upgrade
  const vc = biz === 'SERVICE' ? [...distinct(VC_RE, all), ...distinct(SERVICE_VC_RE, all)] : distinct(VC_RE, all);
  {
    const ev = lineWith(texts, VC_RE);
    if (vc.length >= 2 || (kinds.has('NEW_BUSINESS') && vc.length >= 1)) add('valueChain', 'PASS', `moving up: ${vc.slice(0, 3).join(', ')}${ev ? ` — “${ev}”` : ''}`);
    else if (vc.length === 1 || kinds.has('NEW_BUSINESS')) add('valueChain', 'PARTIAL', vc.length ? `one sign: ${vc[0]}${ev ? ` — “${ev}”` : ''}` : 'a new business or segment, but what is higher-value about it is not stated');
    else if (onlyFlowKinds) add('valueChain', 'FAIL', 'the events are orders or results for the existing business — no new, harder product shown (more of the same is growth, not transformation)');
    else add('valueChain', 'UNKNOWN', 'no sign of new, more complex products in the filings on the board');
  }
  // 4. entry barrier
  const bar = distinct(BARRIER_RE, all);
  {
    const ev = lineWith(texts, BARRIER_RE);
    if (bar.length >= 2 || (kinds.has('APPROVAL') && bar.length >= 1)) add('barrier', 'PASS', `barriers named: ${bar.slice(0, 3).join(', ')}${ev ? ` — “${ev}”` : ''}`);
    else if (bar.length === 1) add('barrier', 'PARTIAL', `one barrier named: ${bar[0]}${ev ? ` — “${ev}”` : ''}`);
    else if (theme && CYCLICAL_THEMES.has(theme)) add('barrier', 'FAIL', 'a commodity-type product — few barriers to new competitors');
    else add('barrier', 'UNKNOWN', 'no qualification, approval, precision or own-process words in the filings on the board');
  }
  // 5. customer validation
  const cust = distinct(CUST_RE, all);
  {
    const repeat = REPEAT_RE.test(all) || x.orderEvents >= 2 || x.durationYears;
    const bigOrder = fin(x.orderToRevenuePct) && x.orderToRevenuePct >= 10;
    const ev = lineWith(texts, CUST_RE);
    if (MOU_RE.test(all) && !FIRM_RE.test(all) && !cust.some((c) => !/^(?:letter of|loa)/.test(c))) add('customer', 'FAIL', 'only an MoU / letter of intent — no firm order yet');
    else if (cust.length && x.official && (repeat || bigOrder)) add('customer', 'PASS', `${repeat ? (x.orderEvents >= 2 ? `${x.orderEvents} orders on the board` : 'repeat / long-term business') : `order ≈ ${r0(x.orderToRevenuePct as number)}% of a year's sales`}${ev ? ` — “${ev}”` : ''}`);
    else if (cust.length) add('customer', 'PARTIAL', `a customer order or approval, not yet repeat business${x.official ? '' : ' (press only)'}${ev ? ` — “${ev}”` : ''}`);
    else add('customer', 'UNKNOWN', 'no named customer, firm order or repeat business in the filings on the board');
  }
  // 6. backward integration
  {
    const t = all.replace(new RegExp(CAPTIVE_POWER_RE.source, 'gi'), '');
    const ev = lineWith(texts.map((s) => s.replace(new RegExp(CAPTIVE_POWER_RE.source, 'gi'), '')), BACK_RE);
    if (biz === 'LENDER' || biz === 'ASSET') add('backward', 'NA', `not a test for ${biz === 'LENDER' ? 'a lender' : (theme || 'this kind of business').toLowerCase()} — left out of the score`);
    else if (biz === 'SERVICE') {
      // for a service company the matching step is owning the product / platform and recurring revenue
      const ev2 = lineWith(texts, RECUR_RE);
      if (RECUR_RE.test(all)) add('backward', x.official ? 'PASS' : 'PARTIAL', `own product / recurring revenue${ev2 ? ` — “${ev2}”` : ''}${x.official ? '' : ' (press only)'}`);
      else add('backward', 'UNKNOWN', 'no own product, platform or recurring revenue in the filings on the board (service test in place of backward integration)');
    }
    else if (BACK_RE.test(t)) add('backward', x.official ? 'PASS' : 'PARTIAL', `key parts made in-house${ev ? ` — “${ev}”` : ''}${x.official ? '' : ' (press only)'}`);
    else add('backward', 'UNKNOWN', 'no in-house / backward-integration step in the filings on the board');
  }
  // 7. capacity expansion
  const capDone = CAP_DONE_RE.test(all) && !CAPTIVE_POWER_RE.test(lineWith(texts, CAP_DONE_RE) || '');
  {
    const plan = CAP_PLAN_RE.test(all) || kinds.has('CAPACITY');
    const demand = tests.find((t) => t.id === 'customer')!.state === 'PASS' || tests.find((t) => t.id === 'customer')!.state === 'PARTIAL' || UTIL_HIGH_RE.test(all) || /\border ?book\b/i.test(all);
    const building = (fin(Y.netBlockGrowth) && Y.netBlockGrowth >= 20) || (fin(Y.cwipShare) && Y.cwipShare >= 20);
    const figs = [fin(Y.netBlockGrowth) ? `plant & equipment ${pctS(Y.netBlockGrowth)} last year` : null, fin(Y.cwipShare) && Y.cwipShare >= 5 ? `work in progress ${r0(Y.cwipShare)}% of plant` : null].filter(Boolean).join(', ');
    const ev = lineWith(texts, capDone ? CAP_DONE_RE : CAP_PLAN_RE);
    if (biz === 'LENDER') add('capacity', 'NA', 'not a test for a lender — left out of the score');
    else if (biz === 'SERVICE' && !capDone && !plan) {
      const ev3 = lineWith(texts, SCALE_RE);
      if (SCALE_RE.test(all)) add('capacity', demand ? 'PASS' : 'PARTIAL', `scaling the business${demand ? ' with clients behind it' : ''}${ev3 ? ` — “${ev3}”` : ''}`);
      else add('capacity', 'UNKNOWN', 'no new centres, stores, hiring or new markets in the filings on the board (service test in place of plant capacity)');
    }
    else if (capDone && demand) add('capacity', 'PASS', `capacity commissioned, with customer demand behind it${ev ? ` — “${ev}”` : ''}`);
    else if (capDone) add('capacity', 'PARTIAL', `capacity commissioned, but the orders to fill it are not shown${ev ? ` — “${ev}”` : ''}`);
    else if (plan && demand) add('capacity', 'PARTIAL', `capacity planned (not yet commissioned) with demand shown${ev ? ` — “${ev}”` : ''}`);
    else if (plan || building) add('capacity', 'PARTIAL', `${plan ? 'capacity announced, not yet commissioned and not tied to orders' : 'investment in plant visible in the figures'}${figs ? ` (${figs})` : ''}`);
    else add('capacity', 'UNKNOWN', figs ? `no capacity step in the filings (${figs})` : 'no capacity step in the filings or figures');
  }
  // 8. revenue transformation
  {
    const m = SHARE_RE.exec(all);
    const share = m ? Number(m[1]) : null;
    const accel = fin(Y.salesLastYoY) && fin(Y.salesCagr3) ? Y.salesLastYoY - Y.salesCagr3 : null;
    const revG = fin(snap.revTTMYoY) ? snap.revTTMYoY : fin(Y.salesLastYoY) ? Y.salesLastYoY : x.facts.revenueYoY;
    if (fin(share) && share >= 25) add('revenueMix', 'PASS', `the new business is about ${share}% of sales — “${short(m![0], 90)}”`);
    else if (fin(share) && share >= 10) add('revenueMix', 'PARTIAL', `the new business is about ${share}% of sales — becoming material`);
    else if (fin(share)) add('revenueMix', 'FAIL', `the new business is still small: about ${share}% of sales`);
    else if (fin(x.orderToRevenuePct) && x.orderToRevenuePct >= 50 && x.durationYears) add('revenueMix', 'PARTIAL', `one programme ≈ ${r0(x.orderToRevenuePct)}% of a year's sales over several years — the split by product is not in our data`);
    else if (fin(revG) && revG < 0) add('revenueMix', 'FAIL', `sales falling (${pctS(revG)}) — no new business visible in the figures`);
    else if (fin(accel) && accel >= 10 && fin(Y.salesLastYoY) && Y.salesLastYoY >= 20) add('revenueMix', 'PARTIAL', `sales speeding up (${pctS(Y.salesLastYoY)} last year vs ${pctS(Y.salesCagr3 as number)} a year before that) — the split by product is not in our data`);
    else add('revenueMix', 'UNKNOWN', 'the share of sales from new products is not in our data');
  }
  // 9. financial transformation
  const fin9: { pos: string[]; neg: string[] } = { pos: [], neg: [] };
  {
    let dm: number | null = null;
    if (fin(Y.opmLast) && fin(Y.opmBefore)) dm = Y.opmLast - Y.opmBefore;
    else if (fin(x.facts.marginNow) && fin(x.facts.marginPrior) && Math.abs(x.facts.marginNow) <= 60 && Math.abs(x.facts.marginPrior) <= 60) dm = x.facts.marginNow - x.facts.marginPrior;
    else if (fin(snap.opmTTM) && fin(snap.opmFY)) dm = snap.opmTTM - snap.opmFY;
    if (fin(dm)) { if (dm >= 1.5) fin9.pos.push(`margin up ${r1(dm)} points`); else if (dm <= -1.5) fin9.neg.push(`margin down ${r1(Math.abs(dm))} points`); }
    const rl = fin(Y.roceLast) ? Y.roceLast : snap.roceFY, rb = fin(Y.roceBefore) ? Y.roceBefore : snap.roceP;
    if (fin(rl) && fin(rb)) { if (rl - rb >= 2) fin9.pos.push(`ROCE up ${r0(rb)}% → ${r0(rl)}%`); else if (rl - rb <= -2) fin9.neg.push(`ROCE down ${r0(rb)}% → ${r0(rl)}%`); }
    if (fin(Y.incRoce)) { if (Y.incRoce >= 20) fin9.pos.push(`return on new capital ≈ ${r0(Y.incRoce)}%`); else if (Y.incRoce < 8) fin9.neg.push(`return on new capital only ≈ ${r0(Y.incRoce)}%`); }
    const eg = fin(snap.epsTTMYoY) && Math.abs(snap.epsTTMYoY) <= 300 ? snap.epsTTMYoY : Y.epsCagr3;
    if (fin(eg)) { if (eg >= 20) fin9.pos.push(`EPS ${pctS(eg)}${fin(snap.epsTTMYoY) ? ' (last 12 months)' : ' a year (3 years)'}`); else if (eg <= -10) fin9.neg.push(`EPS ${pctS(eg)}`); }
    const cc = fin(Y.cashConv3) ? Y.cashConv3 : x.facts.cfoToPat;
    if (fin(cc)) { if (cc >= 0.7) fin9.pos.push(`cash backs profit (${cc.toFixed(2)})`); else if (cc < 0.4) fin9.neg.push(`profit not turning into cash (${cc.toFixed(2)})`); }
    const p = fin9.pos.length, n = fin9.neg.length;
    const why = [...fin9.pos, ...fin9.neg].join('; ');
    if (!p && !n) add('financial', 'UNKNOWN', 'margins, returns, EPS and cash figures not known');
    else if (p >= 2 && n === 0) add('financial', 'PASS', why);
    else if (n >= 2 && n > p) add('financial', 'FAIL', why);
    else add('financial', 'PARTIAL', why);
  }
  // 10. management and valuation (with runway)
  const runway = runwayScore(mkt, x.marketCap, snap.pe);
  const large = isLargeCap(mkt, x.marketCap);
  const promDrop = x.promHistory.length >= 2 ? x.promHistory[Math.max(0, x.promHistory.length - 5)] - x.promHistory[x.promHistory.length - 1] : null;
  const capUp = growth(Y.last?.equityCap, Y.back3?.equityCap);
  // shares from profit ÷ EPS are noisy (rounded EPS); dilution needs the equity capital to have grown as well
  const dilution = x.dilution || (fin(Y.sharesGrowth3) && Y.sharesGrowth3 >= 15 && fin(capUp) && capUp >= 10) || (fin(snap.bb) && snap.bb <= -5);
  {
    const pos: string[] = [], neg: string[] = [];
    if (fin(runway)) { if (runway >= 7) pos.push(`small starting value (${money(mkt, x.marketCap as number)}) — room for a 100x`); else if (runway <= 3) neg.push(`already ${money(mkt, x.marketCap as number)} — a 100x is mathematically hard`); }
    const pe = snap.pe;
    if (fin(pe) && pe > 0) { if (pe <= 40) pos.push(`P/E ${r0(pe)}`); else if (pe > 80) neg.push(`P/E ${r0(pe)} — much growth already priced in`); }
    if (fin(snap.perf3M) && snap.perf3M > 80) neg.push(`up ${r0(snap.perf3M)}% in 3 months`);
    if (dilution) neg.push(x.dilution ? 'new shares issued (dilution)' : fin(snap.bb) && snap.bb <= -5 ? `share count up ${r0(-snap.bb)}% in a year` : `share count up about ${r0(Y.sharesGrowth3 as number)}% in 3 years (dilution or a bonus issue — check)`);
    if (fin(promDrop) && promDrop >= 3) neg.push(`promoter holding down ${r1(promDrop)} points in a year`);
    else if (fin(snap.prom) && snap.prom >= 50) pos.push(`promoter holds ${r0(snap.prom)}%`);
    if (x.guidance.raised && !(x.guidance.cut && x.guidance.cut > x.guidance.raised)) pos.push(`guidance raised (${x.guidance.raised})`);
    if (x.guidance.cut && !(x.guidance.raised && x.guidance.raised > x.guidance.cut)) neg.push(`guidance cut (${x.guidance.cut})`);
    const why = [...pos, ...neg].join('; ');
    if (!pos.length && !neg.length) add('mgmtValuation', 'UNKNOWN', 'size, valuation, dilution and promoter figures not known');
    else if (pos.length >= 2 && !neg.length) add('mgmtValuation', 'PASS', why);
    else if (neg.length >= 2 && neg.length > pos.length) add('mgmtValuation', 'FAIL', why);
    else add('mgmtValuation', 'PARTIAL', why);
  }
  tests.sort((a, b) => a.n - b.n);
  if (biz === 'SERVICE') for (const t of tests) {
    if (t.id === 'backward') { t.name = 'Own product / recurring revenue'; t.want = 'Platform, own IP or recurring contracts (the service form of backward integration)'; }
    if (t.id === 'capacity') { t.name = 'Scaling capacity'; t.want = 'New centres, stores, people or markets backed by demand'; }
    if (t.id === 'foundation') t.want = 'An established business with real sales';
  }
  const st = (id: PgelTestId) => tests.find((t) => t.id === id)!.state;

  // ── filters ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const perShare: PgelFilter = (() => {
    const lines: string[] = []; let good = 0, bad = 0;
    if (fin(Y.epsCagr3) && fin(Y.npCagr3)) { lines.push(`EPS ${pctS(Y.epsCagr3)} a year vs profit ${pctS(Y.npCagr3)} a year (3 years)`); if (Y.npCagr3 - Y.epsCagr3 > 5 && dilution) bad++; else if (Y.epsCagr3 >= 15) good++; }
    else if (fin(snap.epsTTMYoY) && Math.abs(snap.epsTTMYoY) <= 300) { lines.push(`EPS ${pctS(snap.epsTTMYoY)} (last 12 months)`); if (snap.epsTTMYoY >= 15) good++; else if (snap.epsTTMYoY < 0) bad++; }
    if (fin(snap.fcfPsG) && Math.abs(snap.fcfPsG) <= 500) { lines.push(`free cash flow per share ${pctS(snap.fcfPsG)}`); if (snap.fcfPsG > 0) good++; else bad++; }
    if (dilution) { lines.push(x.dilution ? 'new shares issued' : 'share count rising'); bad++; }
    else if (fin(Y.sharesGrowth3) || fin(snap.bb) || fin(capUp)) { lines.push('no meaningful dilution'); good++; }
    return { name: 'Per-share economics', state: !lines.length ? 'UNKNOWN' : bad && !good ? 'WEAK' : bad ? 'MIXED' : 'GOOD', lines };
  })();
  const survival: PgelFilter = (() => {
    const lines: string[] = []; let good = 0, bad = 0;
    const de = fin(snap.de) ? snap.de : null;
    if (fin(de)) { lines.push(`debt ÷ equity ${de.toFixed(2)}`); if (de <= 0.5) good++; else if (de > 1.5) bad++; }
    if (fin(snap.debtEbitdaA)) { lines.push(`debt ÷ EBITDA ${snap.debtEbitdaA.toFixed(1)}`); if (snap.debtEbitdaA <= 2) good++; else if (snap.debtEbitdaA > 4) bad++; }
    if (fin(Y.interestCover)) { lines.push(`interest covered ${Y.interestCover.toFixed(1)}×`); if (Y.interestCover >= 4) good++; else if (Y.interestCover < 2) bad++; }
    if (fin(snap.netDebt) && snap.netDebt < 0) { lines.push('more cash than debt'); good++; }
    return { name: 'Survivability', state: !lines.length ? 'UNKNOWN' : bad >= 2 || (bad && !good) ? 'WEAK' : bad ? 'MIXED' : 'GOOD', lines };
  })();
  const negFcf = ((): { state: NegFcf; why: string } => {
    const fcf = fin(Y.fcfLast) ? Y.fcfLast : null;
    const fcfm = fcf == null && fin(snap.fcfmTTM) ? snap.fcfmTTM : null;
    if (fcf == null && fcfm == null) return { state: 'UNKNOWN', why: 'free cash flow not known' };
    const negative = fcf != null ? fcf < 0 : (fcfm as number) < 0;
    const label = fcf != null ? `free cash flow ${money(mkt, fcf)} (${Y.last?.label})` : `free-cash-flow margin ${r0(fcfm as number)}%`;
    if (!negative) return { state: 'POSITIVE', why: label };
    const salesG = fin(Y.salesLastYoY) ? Y.salesLastYoY : fin(snap.revTTMYoY) ? snap.revTTMYoY : x.facts.revenueYoY;
    const cfoBad = fin(Y.cfoLast) ? Y.cfoLast < 0 : fin(x.facts.cfoToPat) ? x.facts.cfoToPat < 0.3 : null;
    const loss = fin(Y.npLast) ? Y.npLast < 0 : null;
    const demand = st('customer') === 'PASS' || st('capacity') === 'PASS' || st('customer') === 'PARTIAL';
    const marginUp = fin9.pos.some((p) => /^margin up|^ROCE up/.test(p));
    const recvBad = fin(Y.debtorDaysUp) && Y.debtorDaysUp >= 15;
    if (cfoBad || loss || (fin(salesG) && salesG < 5) || (recvBad && !marginUp)) return { state: 'BAD_NEGATIVE', why: `${label} — ${cfoBad ? 'cash from operations itself is negative (working capital or losses)' : loss ? 'the business makes a loss' : fin(salesG) && salesG < 5 ? 'sales are not growing' : 'receivables are piling up'}` };
    if (fin(salesG) && salesG >= 15 && demand && (fin(Y.cfoLast) ? Y.cfoLast > 0 : true)) return { state: 'GOOD_NEGATIVE', why: `${label} — spending on capacity while sales grow ${pctS(salesG)} with orders behind it` };
    return { state: 'MIXED_NEGATIVE', why: `${label} — not clear whether it is growth capex or cash being eaten` };
  })();

  // ── warning signs ────────────────────────────────────────────────────────────────────────────────────────────────────
  const warnings: string[] = [];
  if (fin(Y.debtorDaysUp) && Y.debtorDaysUp >= 15) warnings.push(`receivables growing faster than sales: debtor days ${r0(Y.prev?.debtorDays as number)} → ${r0(Y.last?.debtorDays as number)}`);
  if (fin(Y.wcDaysUp) && Y.wcDaysUp >= 30) warnings.push(`working capital days up ${r0(Y.wcDaysUp)} in a year`);
  if (fin(Y.assetTurnLast) && fin(Y.assetTurnPrev) && Y.assetTurnPrev > 0 && Y.assetTurnLast / Y.assetTurnPrev <= 0.85) warnings.push(`asset turnover falling: sales ÷ plant ${Y.assetTurnPrev.toFixed(1)}× → ${Y.assetTurnLast.toFixed(1)}×`);
  if (fin(promDrop) && promDrop >= 2) warnings.push(`promoter selling: holding down ${r1(promDrop)} points over the last quarters`);
  if (dilution) warnings.push('new shares issued — check the price, use of the money and the per-share effect');
  if (fin(Y.borrowGrowth) && Y.borrowGrowth >= 50 && fin(snap.de) && snap.de > 0.5) warnings.push(`debt up ${r0(Y.borrowGrowth)}% in a year`);
  if (fin9.neg.some((n) => /^margin down/.test(n)) && ((fin(Y.salesLastYoY) && Y.salesLastYoY > 10) || (x.facts.revenueYoY ?? 0) > 10)) warnings.push('margins falling while sales rise');
  if ((CAP_PLAN_RE.test(all) || kinds.has('CAPACITY')) && !['PASS', 'PARTIAL'].includes(st('customer')) && !UTIL_HIGH_RE.test(all)) warnings.push('new capacity without orders shown to fill it');
  if (st('customer') === 'FAIL') warnings.push('the customer link is only an MoU / letter of intent');
  const conc = CONC_RE.exec(all);
  if (conc && Number(conc[1]) >= 50) warnings.push(`customer concentration: top customers ≈ ${conc[1]}% of sales`);
  if (fin(Y.cashConv3) && Y.cashConv3 < 0.4) warnings.push(`profit not backed by cash (3-year cash ÷ profit ${Y.cashConv3.toFixed(2)})`);

  // ── the five milestones ──────────────────────────────────────────────────────────────────────────────────────────────
  const ms: PgelMilestone[] = [];
  const mAdd = (i: number, state: MilestoneState, why: string) => ms.push({ n: i + 1, name: MILESTONE_NAMES[i], state, why });
  {
    const capable = st('valueChain') === 'PASS' || st('barrier') === 'PASS' || st('backward') === 'PASS';
    const someCap = ['valueChain', 'barrier', 'backward'].some((id) => st(id as PgelTestId) !== 'UNKNOWN');
    mAdd(0, capable ? 'reached' : someCap ? 'not yet' : 'not known', capable ? 'a specialised product, process or approval is shown' : someCap ? 'signs only — no specialised product or approval proven' : 'nothing on capability in the filings on the board');
    const c = st('customer');
    mAdd(1, c === 'PASS' ? 'reached' : c === 'UNKNOWN' ? 'not known' : 'not yet', c === 'PASS' ? 'firm, repeat or large orders from customers' : c === 'UNKNOWN' ? 'no customer evidence on the board' : 'a first order or an MoU — not yet repeat business');
    const cp = st('capacity');
    mAdd(2, capDone ? 'reached' : cp === 'UNKNOWN' ? 'not known' : 'not yet', capDone ? 'machinery commissioned (not just announced)' : cp === 'UNKNOWN' ? 'no capacity step known' : 'capacity announced or being built — not yet commissioned');
    const rg = fin(Y.salesLastYoY) ? Y.salesLastYoY : fin(snap.revTTMYoY) ? snap.revTTMYoY : x.facts.revenueYoY;
    const opUp = fin(Y.opGrowth) ? Y.opGrowth : fin(snap.ebitdaTTMYoY) ? snap.ebitdaTTMYoY : x.facts.patYoY;
    const roceDown = fin9.neg.some((n) => /^ROCE down|^return on new capital/.test(n));
    // zzz1312 — the latest quarter counts too: MMFL (sales +43%, profit +133% in the quarter) read "0 of 5" from last year's figures
    const qr = x.facts.revenueYoY, qp = x.facts.patYoY;
    const qOk = fin(qr) && fin(qp) && qr >= 15 && qp >= qr * 0.9;
    if (fin(rg) && fin(opUp)) {
      const ok = (rg >= 15 && opUp >= rg * 0.9 && !roceDown) || qOk;
      mAdd(3, ok ? 'reached' : 'not yet', `sales ${pctS(rg)}, operating profit ${pctS(opUp)}${roceDown ? ', returns falling' : ''}${qOk && !(rg >= 15 && opUp >= rg * 0.9) ? ` · latest quarter: sales ${pctS(qr as number)}, profit ${pctS(qp as number)}` : ''}${ok ? '' : ' — not yet an inflection'}`);
    } else if (qOk) mAdd(3, 'reached', `latest quarter: sales ${pctS(qr as number)}, profit ${pctS(qp as number)}`);
    else mAdd(3, 'not known', 'sales and operating-profit growth not both known');
    const cc = fin(Y.cashConv3) ? Y.cashConv3 : x.facts.cfoToPat;
    if (fin(cc)) {
      const ok = cc >= 0.7 && survival.state !== 'WEAK';
      mAdd(4, ok ? 'reached' : 'not yet', `cash ÷ profit ${cc.toFixed(2)}${survival.state === 'WEAK' ? ', debt heavy' : ''}${ok ? ' — profit turning into cash' : ''}`);
    } else mAdd(4, 'not known', 'cash from operations vs profit not known');
  }
  const stage = ms.filter((m) => m.state === 'reached').length;
  const highest = [...ms].reverse().find((m) => m.state === 'reached');
  const stageLabel = stage === 0 ? 'Story stage — no milestone proven yet' : `${stage} of 5 milestones · latest: ${highest!.name}`;

  // ── score ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  let kw = 0, got = 0;
  for (const t of tests) { const v = VAL[t.state]; if (v == null) continue; kw += WEIGHT[t.id]; got += WEIGHT[t.id] * v; }
  const applicable = tests.filter((t) => t.state !== 'NA');
  const known = applicable.filter((t) => t.state !== 'UNKNOWN').length;
  const kwMax = applicable.reduce((a, t) => a + WEIGHT[t.id], 0) || 100;
  // zzz1341 — an unknown test earns a quarter mark (was: pulled to 50, which let a company with 5 of 10 tests known and a few
  // passes reach 70+). Evidence has to be shown to score; tests that do not apply are left out.
  let score = ((got + (kwMax - kw) * 0.25) / kwMax) * 100;
  const caps: string[] = [];
  score += stage * 3;   // proven milestones count beyond the tests
  if (negFcf.state === 'BAD_NEGATIVE') { score -= 8; caps.push('bad negative free cash flow −8'); }
  if (negFcf.state === 'GOOD_NEGATIVE') score += 2;
  const wPen = Math.min(12, warnings.length * 3);
  if (wPen) { score -= wPen; caps.push(`${warnings.length} warning sign${warnings.length === 1 ? '' : 's'} −${wPen}`); }
  if (perShare.state === 'WEAK') { score -= 5; caps.push('per-share economics weak −5'); }
  if (stage === 0 && score > 55) { score = 55; caps.push('no milestone proven — capped at 55'); }
  if (survival.state === 'WEAK' && score > 55) { score = 55; caps.push('survivability weak — capped at 55'); }
  // zzz1312 — a PGEL is a business that is growing into its new capacity: falling sales with falling profit in the latest
  // quarter is the opposite, whatever the filings promise. And a score read from a handful of tests is a guess.
  const recentSales = fin(x.facts.revenueYoY) ? x.facts.revenueYoY : fin(snap.revQYoY) ? snap.revQYoY : snap.revTTMYoY;
  const recentProfit = fin(x.facts.patYoY) ? Math.max(-100, Math.min(300, x.facts.patYoY)) : fin(snap.epsQYoY) && Math.abs(snap.epsQYoY) <= 300 ? snap.epsQYoY : null;
  if (fin(recentSales) && recentSales < 0 && fin(recentProfit) && recentProfit <= -20) {
    if (score > 45) { score = 45; caps.push(`sales (${pctS(recentSales)}) and profit (${pctS(recentProfit)}) both falling in the latest quarter — capped at 45`); }
  } else if (fin(recentSales) && recentSales < 0) { score -= 6; caps.push(`sales falling in the latest quarter (${pctS(recentSales)}) −6`); }
  else if (fin(recentProfit) && recentProfit <= -50 && !(fin(recentSales) && recentSales >= 20)) { if (score > 50) { score = 50; caps.push(`profit ${pctS(recentProfit)} in the latest quarter — capped at 50`); } }
  else if (fin(recentProfit) && recentProfit <= -30 && !(fin(recentSales) && recentSales >= 20)) { score -= 8; caps.push(`profit ${pctS(recentProfit)} in the latest quarter −8`); }
  // a next PGEL is growing now: slow sales, or no results figures at all, cannot rank as a strong pattern
  if (fin(recentSales) && recentSales >= 0 && recentSales < 10 && score > 60) { score = 60; caps.push(`sales growing only ${pctS(recentSales)} — capped at 60`); }
  if (!fin(recentSales) && !fin(recentProfit) && !fin(Y.salesLastYoY) && score > 60) { score = 60; caps.push('no results figures yet — capped at 60'); }
  const thin = applicable.length >= 6 && known < Math.ceil(applicable.length / 2);
  if (thin && score > 55) { score = 55; caps.push(`only ${known} of ${applicable.length} tests known — capped at 55 until the filings are read`); }
  const lossMaking = (fin((snap as any).nmTTM) && (snap as any).nmTTM < 0) || (fin(Y.npLast) && Y.npLast < 0);
  if (lossMaking && score > 50) { score = 50; caps.push('loss-making — capped at 50 (PGEL was profitable before its run)'); }
  if (large && score > 45) { score = 45; caps.push('large company — capped at 45 (little room for a 100x)'); }
  score = Math.max(0, Math.min(100, Math.round(score)));

  // ── the five columns of the candidate study (0–10) ─────────────────────────────────────────────────────────────────────
  const col = (ids: PgelTestId[], extra: Array<number | null> = []): number | null => {
    const v = [...ids.map((id) => VAL[st(id)]), ...extra].filter((n): n is number => n != null);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) : null;
  };
  const msV = (i: number) => (ms[i].state === 'reached' ? 1 : ms[i].state === 'not yet' ? 0.3 : null);
  const filtV = (f: PgelFilter) => (f.state === 'GOOD' ? 1 : f.state === 'MIXED' ? 0.5 : f.state === 'WEAK' ? 0 : null);
  const fcfV = negFcf.state === 'POSITIVE' || negFcf.state === 'GOOD_NEGATIVE' ? 1 : negFcf.state === 'MIXED_NEGATIVE' ? 0.5 : negFcf.state === 'BAD_NEGATIVE' ? 0 : null;
  const columns: PgelColumns = {
    transformation: col(['valueChain', 'revenueMix', 'backward', 'capacity'], [msV(0)]),
    moat: col(['barrier', 'foundation', 'backward']),
    customerProof: col(['customer'], [msV(1)]),
    financialQuality: col(['financial'], [filtV(survival), filtV(perShare), fcfV]),
    runway: runway,
  };

  // ── reasons (short) ───────────────────────────────────────────────────────────────────────────────────────────────────
  const reasons: string[] = [];
  for (const t of tests) if (t.state === 'PASS') reasons.push(`✓ ${t.name}: ${t.why.split(' — “')[0]}`);
  for (const t of tests) if (t.state === 'FAIL') reasons.push(`✗ ${t.name}: ${t.why.split(' — “')[0]}`);
  if (known < applicable.length) reasons.push(`${applicable.length - known} of ${applicable.length} tests not known from our data — read the filings for them`);
  if (applicable.length < 10) reasons.push(`${10 - applicable.length} test${10 - applicable.length === 1 ? '' : 's'} do not apply to this kind of business and are left out`);
  const na = biz === 'LENDER' ? 'A lender (bank / NBFC / insurer): the PGEL pattern — a maker moving up the value chain and building capacity — does not apply. Not scored.' : null;

  return {
    v: PGEL_VERSION, q: snap.q ?? null, biz, na, of: applicable.length, score, verdict: verdictOf(score, large), known, tests, milestones: ms, stage, stageLabel, columns,
    perShare, survival, negFcf, warnings, reasons: reasons.slice(0, 8), caps, large,
  };
}

/** The input for one company from its board events (all of them, newest first) and the extra data. Pure. */
export function pgelInputFrom(items: TgItem[], extra: { snap?: PgelSnap | null; years?: PgelYear[]; promHistory?: number[]; guidance?: { raised: string | null; cut: string | null } }): PgelInput {
  const x = items[0];
  const otr = items.map((i) => i.orderToRevenuePct).filter(fin);
  return {
    market: x.market, ticker: x.ticker, company: x.company, marketCap: x.marketCap ?? null,
    theme: x.theme ?? null, industry: x.industry ?? null,
    texts: items.flatMap((i) => [i.headline, i.whatChanged, i.quote, ...(i.signals || [])]).filter((t): t is string => !!t),
    kinds: items.map((i) => i.kind), official: items.some((i) => i.evidence === 'official'), durationYears: items.some((i) => i.durationYears),
    orderToRevenuePct: otr.length ? Math.max(...otr) : null, orderEvents: items.filter((i) => i.kind === 'ORDERS').length,
    dilution: items.some((i) => i.dilution),
    facts: { revenueYoY: x.facts?.revenueYoY ?? null, patYoY: x.facts?.patYoY ?? null, marginNow: x.facts?.marginNow ?? null, marginPrior: x.facts?.marginPrior ?? null, cfoToPat: x.facts?.cfoToPat ?? null },
    snap: extra.snap ?? null, years: extra.years ?? [], promHistory: extra.promHistory ?? [], guidance: extra.guidance ?? { raised: null, cut: null },
  };
}

/** One read per company on the board: key `${market}:${ticker}`. Pure (the extra data is looked up by the caller's functions). */
export function pgelForBoard(items: TgItem[], lookup: (market: TgMarket, ticker: string) => Parameters<typeof pgelInputFrom>[1]): Record<string, NextPgel> {
  const by = new Map<string, TgItem[]>();
  for (const x of items) { const k = `${x.market}:${x.ticker}`; by.set(k, [...(by.get(k) || []), x]); }
  const out: Record<string, NextPgel> = {};
  for (const [k, arr] of by) {
    arr.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
    try { out[k] = nextPgelOf(pgelInputFrom(arr, lookup(arr[0].market, arr[0].ticker))); } catch { /* that company is shown without a read */ }
  }
  return out;
}
