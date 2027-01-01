// ═══════════════════════════════════════════════════════════════════════════
// zzz916 — how a company states MULTI-YEAR growth, read correctly. Pure, no I/O.
//
// The owner compared the guidance page with InvestorStack's Q1 FY27 concall list (Aug 2026 calls) and ~20 India small / mid
// companies were missing. Their guidance is real and company-wide, but phrased in ways the extractor or the universe dropped:
//
//   "30-35% CAGR in revenue between FY25 and FY29"        → 30–35% a year, FY25–FY29            (years named: was kept)
//   "blended revenue growth of 30-35% over the next 2 years" → horizon "Next 2 years"            (no year named: was dropped)
//   "40% CAGR over 3 years"                                 → 40% a year, "Next 3 years"          (was dropped)
//   "30%+ revenue growth annually in the long term"         → 30%+ a year, long term, no fixed year (was dropped as an aspiration)
//   "minimum 35%", "at least 30%", "30%+"                   → low bound only (open-ended)          (was shown as exactly 35%)
//   "doubling revenue to Rs.2,000 crores by FY29"           → ₹2,000 Cr FY29; ~26% a year worked out from company numbers
//   "revenue to ₹220 Cr from ₹106 Cr"                       → ₹220 Cr FY27 vs ₹106 Cr FY26 (the document's own base)
//
// and the opposite must stay out of "company revenue growth": a segment / subsidiary / brand line ("US CrudeChem revenue to $100M"),
// volumes, AUM, store counts, bookings / pre-sales, bank advances, quarter-on-quarter growth.
//
// Also here: the intimation-letter test (the TS twin of isIntimationText in .github/scripts/guidance-docs-lib.mjs).
// ═══════════════════════════════════════════════════════════════════════════

import { compactFiscalYears, indianGuidanceYear } from './guidance-fiscal';

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (s: string): number | null => { const n = /^\d+$/.test(s) ? Number(s) : WORD_NUM[s.toLowerCase()]; return Number.isFinite(n) && n! > 0 && n! <= 15 ? n! : null; };
const NUMW = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';

const SPOKEN: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/**
 * zzz920: numbers a transcript SPELLS OUT ("seventy percent", "thirty five to forty percent", "twenty-five"): 10-19, and the tens 20-90 with an optional
 * ones word. A quote that spells its figure out still contains it, so the number checks must see it (UTL Solar / GK Energy style spoken guidance).
 */
export function spokenNumbersIn(text: string): number[] {
  const w = String(text || '').toLowerCase().replace(/-/g, ' ');
  const re = /\b(?:(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:\s+(one|two|three|four|five|six|seven|eight|nine))?|(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen))\b/g;
  const out: number[] = [];
  for (let m = re.exec(w); m; m = re.exec(w)) out.push(m[3] ? SPOKEN[m[3]] : SPOKEN[m[1]] + (m[2] ? SPOKEN[m[2]] : 0));
  return out;
}

/** Period labels the universe understands for a horizon with no fiscal year named. `endOfPeriodLabel` places "Next N years". */
export const LONG_TERM_LABEL = 'Long term (no fixed year)';
export const MEDIUM_TERM_LABEL = 'Medium term (no fixed year)';
export const isOpenHorizonLabel = (p: string | null | undefined): boolean => /^(long|medium) term \(no fixed year\)$/i.test(String(p || '').trim());
export const nextYearsOf = (p: string | null | undefined): number | null => { const m = /^next (\d{1,2}) years?$/i.exec(String(p || '').trim()); return m ? Number(m[1]) : null; };

export interface Horizon { label: string; years: number | null; kind: 'NEXT_N_YEARS' | 'LONG_TERM' | 'MEDIUM_TERM'; /** zzz931: the lower bound of a stated span ('four to five years' → 4); = years when one figure */ yearsMin?: number | null }
/**
 * A growth horizon stated WITHOUT fiscal years: "over the next 2 years", "next three to four years" (the upper bound), "40% CAGR over 3
 * years", "a 3-year CAGR", "in the long term", "over the medium term". Null when the text names none.
 */
export function horizonOf(text: string): Horizon | null {
  const t = String(text || '').replace(/\s+/g, ' ');
  let m = new RegExp(`\\b(?:over|in|during|across|within|for)?\\s*(?:the\\s+)?(?:next|coming|following)\\s+${NUMW}(?:\\s*(?:to|-|–|or)\\s*${NUMW})?\\s+(?:financial\\s+|fiscal\\s+)?years?\\b`, 'i').exec(t);
  if (m) { const n = num(m[2] || m[1]); if (n) return { label: `Next ${n} years`, years: n, kind: 'NEXT_N_YEARS', ...(m[2] && num(m[1]) ? { yearsMin: Math.min(n, num(m[1])!) } : {}) }; }
  m = new RegExp(`\\b(?:over|in|across|within)\\s+(?:a\\s+(?:period\\s+of\\s+)?)?${NUMW}(?:\\s*(?:to|-|–|or)\\s*${NUMW})?\\s+years?\\b`, 'i').exec(t);
  if (m) { const n = num(m[2] || m[1]); if (n) return { label: `Next ${n} years`, years: n, kind: 'NEXT_N_YEARS', ...(m[2] && num(m[1]) ? { yearsMin: Math.min(n, num(m[1])!) } : {}) }; }
  m = new RegExp(`\\b${NUMW}[- ]years?\\s+(?:revenue\\s+|sales\\s+|profit\\s+|pat\\s+)?cagr\\b`, 'i').exec(t);
  if (m) { const n = num(m[1]); if (n) return { label: `Next ${n} years`, years: n, kind: 'NEXT_N_YEARS' }; }
  if (/\blong[- ]term\b|\blong[- ]run\b|\bover the long haul\b|\bsustainabl[ey]\b[^.]{0,40}\bannual(?:ly)?\b/i.test(t)) return { label: LONG_TERM_LABEL, years: null, kind: 'LONG_TERM' };
  if (/\bmedium[- ]term\b|\bmid[- ]term\b/i.test(t)) return { label: MEDIUM_TERM_LABEL, years: null, kind: 'MEDIUM_TERM' };
  return null;
}

/** The text says the rate is PER YEAR (a CAGR / annual rate), not the total over the span. */
export function perYearStated(text: string): boolean {
  return /\bcagr\b|\bcompound(?:ed)? annual\b|\bannual(?:ly|ised|ized)?\b|\bper annum\b|\bp\.?\s?a\.?(?=[\s,.;)]|$)|\ba year\b|\bper year\b|\bevery year\b|\beach year\b|\byear[- ]on[- ]year\b|\by-?o-?y\b|\byoy\b|\bper cent a year\b/i.test(String(text || ''));
}

/** "30%+", "at least 30%", "minimum 35%", "upwards of 40%", "more than 30%", "30% or more": the figure is a FLOOR. */
export function isLowBoundOnly(text: string, low: number | null | undefined): boolean {
  if (low == null || !Number.isFinite(low)) return false;
  const n = String(low).replace('.', '\\.');
  const t = String(text || '').replace(/,/g, '');
  return new RegExp(`(?:at least|at a minimum|minimum(?: of)?|min\\.?|upwards? of|more than|over|above|in excess of|north of|not less than|no less than)\\s+(?:a\\s+)?(?:about\\s+|around\\s+|~\\s*)?${n}(?:\\.0+)?\\s*%`, 'i').test(t)
    || new RegExp(`(?:^|[^\\d.])${n}(?:\\.0+)?\\s*%\\s*(?:\\+(?!\\s*\\d)|plus(?! or minus)\\b|or (?:more|higher|above)|and above|and more)`, 'i').test(t)
    || new RegExp(`(?:^|[^\\d.])${n}(?:\\.0+)?\\s*%[^.]{0,40}\\b(?:at the minimum|at a minimum|minimum)\\b`, 'i').test(t);
}

/** "doubling" → 2, "tripling" / "3x" → 3. Null when the text states no multiple. */
export function multipleOf(text: string): number | null {
  const t = String(text || '');
  if (/\bdoubl(?:e|es|ed|ing)\b|\b2x\b|\btwo[- ]fold\b|\btwice\b/i.test(t)) return 2;
  if (/\btripl(?:e|es|ed|ing)\b|\b3x\b|\bthree[- ]fold\b/i.test(t)) return 3;
  const m = /\b([2-5](?:\.\d)?)\s?x\b/i.exec(t); if (m) return Number(m[1]);
  return null;
}

/**
 * zzz931 — a TOTAL change over several years, turned into the yearly rate. Novartis India "doubling over the next four to five years",
 * Diffusion "double in next 3 years", Transpek "double our size … in next 5 years" were shown as "+100% a year" (the extractor files a
 * multiple as +100%). A multiple ("double", "2x", "triple", "5x") or a plain "grow X% over N years" is the whole change over the span:
 * yearly rate = multiple^(1/N) − 1 (a range when the span is a range: four to five years → 2^(1/5) … 2^(1/4)). Only a rate the text
 * says is yearly ("CAGR", "a year", "every year", "year-on-year", "per annum", "doubling every year") stays as stated. Pure.
 *   `low` / `high` are the stored growth figures (%), `period` the stored period ('Next 3 years', 'FY26-29').
 */
export interface TotalToAnnual { low: number; high: number; years: number; yearsMin: number; kind: 'multiple' | 'percent'; factor: number; phrase: string }
const TOTAL_PCT = /\b(?:grow(?:s|ing|n)?|increas(?:e|es|ing)|rise|rising|expand(?:s|ing)?|scal(?:e|ing)|tak(?:e|ing))\s+(?:up\s+)?(?:(?:our|the|its)\s+)?(?:(?!at\b|by\b|around\b|about\b)[a-z]+\s+){0,2}(?:by\s+)?(?:about\s+|around\s+|roughly\s+|nearly\s+|close to\s+|~\s*)?\d+(?:\.\d+)?\s*(?:%|per ?cent)|\b(?:cumulative(?:ly)?|in total|in aggregate)\b/i;
export function totalToAnnual(quote: string | null | undefined, low: number | null | undefined, high: number | null | undefined, period: string | null | undefined): TotalToAnnual | null {
  const q = String(quote || '').replace(/\s+/g, ' ');
  if (!q.trim() || low == null || !Number.isFinite(low) || low <= 0) return null;
  const hi = high != null && Number.isFinite(high) && high >= low ? high : low;
  // the span: from the words ("next four to five years") or the stored period ("FY26-29" = 3 years of growth)
  const hz = horizonOf(q);
  let yMax: number | null = hz?.years ?? null, yMin: number | null = hz?.yearsMin ?? yMax;
  if (yMax == null) { const n = nextYearsOf(period); if (n) { yMax = n; yMin = n; } }
  if (yMax == null) { const m = /^(?:FY|CY)(\d{2})-(\d{2})$/i.exec(String(period || '').trim()); if (m) { const n = parseInt(m[2], 10) - parseInt(m[1], 10); if (n >= 1) { yMax = n; yMin = n; } } }
  if (yMax == null || yMax < 2 || yMax > 15) return null;
  const ymin = Math.max(1, Math.min(yMax, yMin ?? yMax));
  const k = multipleOf(q);
  const rate = (f: number, n: number) => Math.round((Math.pow(f, 1 / n) - 1) * 1000) / 10;
  if (k != null && k > 1 && Math.abs(low - (k - 1) * 100) < 1e-6) {
    // "doubling every year", "2x year-on-year": the multiple IS the yearly rate
    const at = q.search(/\bdoubl|\btripl|\b\d(?:\.\d)?\s?x\b|\btwo[- ]fold|\bthree[- ]fold|\btwice\b/i);
    if (at >= 0 && perYearStated(q.slice(Math.max(0, at - 25), at + 60).replace(/\bannuali[sz]ed run[- ]rate\b/gi, ' '))) return null;
    const phrase = (/(?:doubl\w*|tripl\w*|\d(?:\.\d)?\s?x|two[- ]fold|three[- ]fold|twice)\b[^.;,]{0,70}/i.exec(q)?.[0] || `${k}x`).trim();
    return { low: rate(k, yMax), high: rate(k, ymin), years: yMax, yearsMin: ymin, kind: 'multiple', factor: k, phrase };
  }
  // zzz1440 — "grow 15% to 20% FOR the next 5 years" is the pace kept up in each of them (BLS was shown as +2.8–3.7% a year)
  if (/\d\s*(?:%|per ?cent)[^.;]{0,40}\bfor (?:the |at least the |each of the )?(?:next|coming|following)\b/i.test(q)) return null;
  if (perYearStated(q) || !TOTAL_PCT.test(q) || hz?.kind !== 'NEXT_N_YEARS') return null;   // a % total needs a span in words ("over the next 3 years")
  const phrase = (TOTAL_PCT.exec(q)?.[0] || `${low}%`).trim();
  return { low: rate(1 + low / 100, yMax), high: rate(1 + hi / 100, ymin), years: yMax, yearsMin: ymin, kind: 'percent', factor: 1 + low / 100, phrase };
}

/** Compound annual growth % from a base to a target over `years` (one decimal). Null when not computable. */
export function cagrPct(target: number, base: number, years: number): number | null {
  if (!(target > 0) || !(base > 0) || !(years >= 1) || years > 15) return null;
  return Math.round((Math.pow(target / base, 1 / years) - 1) * 1000) / 10;
}

/** The last completed Indian fiscal year (two digits) on a date: Aug 2026 → 26 (FY26 ended 31 Mar 2026). Null for a bad date. */
export function lastCompletedFy(dateIso: string | null | undefined): number | null {
  const d = new Date(String(dateIso || ''));
  if (!Number.isFinite(d.getTime())) return null;
  return (indianGuidanceYear(d)-1)%100;
}

// ── scope: is the figure the COMPANY's revenue / profit? ────────────────────

/** Measures that are not company revenue / profit (growth in them is never "revenue growth"). */
const NOT_COMPANY_MEASURE: Array<[string, RegExp]> = [
  ['bookings / pre-sales', /\b(pre-?sales|bookings?)\b/i],
  ['AUM', /\b(aum|assets under management|loan book|loan portfolio)\b/i],
  ['advances / deposits', /\b(advances|deposits?|disbursements?|credit growth|asset growth)\b/i],
  ['volume', /\b(volumes?|tonnage|tonnes?|tons|units sold|throughput|handling capacity|production)\b/i],
  ['store / outlet count', /\b(stores?|outlets?|branches|store count|preschools?|clinics|restaurants)\b/i],
  ['order inflow', /\b(order (?:book|inflows?|intake))\b/i],
  ['premium', /\b(first[- ]year premium|premiums?)\b/i],
];
const BOOK_SEGMENT = /^\s*(?:gold|retail|sme|msme|agri(?:culture)?|corporate|microfinance|housing|vehicle|wholesale)\b[^.]{0,30}\b(?:grow\w*|growth)\b|\b(wholesale|retail book|sme book|corporate book|gold loans?|msme book|retail (?:loans?|advances|portfolio)|loan growth)\b/i;
const COMPANY_MEASURE = /\b(revenues?|sales|top[\s-]?line|turnover|income from operations|total income|bottom[\s-]?line|net profit|profit after tax|pat|profitability|ebitda)\b/i;
/** A named part of the company before the measure: "US CrudeChem revenue", "export revenue", "Tech & Payments revenue", "product revenue". */
const PART_BEFORE_MEASURE = /\b((?:(?:US|USA|UK|EU|Europe(?:an)?|international|overseas|export|exports|domestic|subsidiary|segment|division|vertical|plant|product|services?|non-[a-z]+|[A-Z][a-z]+[A-Z][A-Za-z]+|[A-Z][A-Za-z]*\s*&\s*[A-Z][a-z]+)\s+){1,3})(?:business\s+)?(?:revenues?|sales|turnover)\b/;
/** Words that do not name a part of the company ("this business", "our business", "the core business"). */
const GENERIC_PART_WORDS = new Set(['the', 'our', 'this', 'that', 'its', 'their', 'a', 'an', 'of', 'overall', 'entire', 'whole', 'core', 'main', 'existing', 'current', 'total', 'business', 'company', 'year', 'next', 'coming', 'each', 'every', 'same', 'such', 'these', 'those', 'all', 'and', 'other', 'new', 'domestic', 'india', 'bottom', 'top', 'pat', 'profit']);
/** "growth of 25% in the MSME segment", "in the non-GPL portfolio": a part named after the measure. */
const PART_AFTER_MEASURE = /\d[\d,.]*\s?(?:%|per ?cent|cr\b|crores?)[^.;]{0,45}?\b(?:in|from|for|within|across|on)\s+((?:(?:the|our|its)\s+)?[A-Za-z][\w&-]*(?:\s+[A-Za-z][\w&-]*)?)\s+(segment|vertical|division|portfolio|category|product line|line|business unit|geography|channel)\b/i;
/** "grow aerospace revenue profitably 25% to 30%": a business named between the verb and the measure. */
const PART_VERB_MEASURE = /\b(?:grow|growing|growth in|increase|increasing|achieve|reach|deliver|double|doubling)\s+(?:our\s+|the\s+|its\s+)?([a-z][\w&-]{2,})\s+(?:revenues?|sales)\b/i;
/** "around 50 CR from CCTV", "₹40 Cr from the Sanand plant": an amount that comes FROM a named product / plant. */
const AMOUNT_FROM_PART = /\b\d[\d,.]*\s*(?:cr|crores?|lakhs?|million|mn|billion|bn)\b\s+from\s+(?:the\s+|our\s+|its\s+)?([A-Z][A-Za-z0-9&-]{1,24})\b/;
/** Capitalised words after "from" that are a period or a company-wide word, not a product / plant. */
const NOT_A_PART_NAME = /^(?:(?:FY|CY)\d*|Q[1-4]|H[12]|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*|Indian?|Operations?|Revenues?|Sales|Business|Consolidated|Standalone|Last|Previous|Current|Next|Total|Rs|INR|USD)\b/i;
const LABEL_QUALIFIER_OK = new Set(['peak', 'medium', 'long', 'term', 'medium-term', 'long-term', 'mid', 'mid-term', 'short-term', 'potential', 'eventual', 'run', 'rate', 'run-rate', 'full-year', 'capacity-derived', 'capacity', 'derived', 'vision', 'mission', 'aspiration', 'ambition', 'trajectory', 'milestone', 'ebitda', 'implied', 'consolidated', 'standalone', 'total', 'overall', 'company', 'group', 'net', 'gross', 'annual', 'yearly', 'full', 'year', 'fy', 'guidance', 'guided', 'target', 'targeted', 'projected', 'expected', 'management', 'forward', 'future', 'operating', 'operations', 'from', 'of', 'the', 'revised', 'new', 'raised', 'lowered', 'implied', 'stated', 'minimum', 'maximum', 'alternative', 'estimated', 'indicative', 'headline', 'standalone,', 'financial', 'fiscal', 'next', 'current', 'in', 'for', 'and', 'to', 'by', 'at', 'on', 'q1', 'q2', 'q3', 'q4', 'h1', 'h2', 'cagr', 'growth', 'ambition', 'goal', 'aspiration', 'plan', 'outlook', 'range', 'figure', 'number', 'reported', 'sales', 'income', 'revenues', 'revenue', 'turnover', 'top', 'line', 'topline', 'rate', 'yoy', 'year-on-year']);
/** The words before "revenue / sales / turnover" in the model's label that name a part ("CCTV", "Sanand facility", "incremental ... new 150 KLPD unit"); null when the label is company-wide or unlabelled. */
export function labelPartOf(label: string | null | undefined): string | null {
  const l = String(label || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!l) return null;
  const m = /\b(revenues?|sales|turnover|top[\s-]?line)\b/i.exec(l);
  if (!m) return null;
  if (/\bincremental\b/i.test(l) || /\b(?:new|upcoming)\s+[\w ]{0,20}\b(?:unit|plant|facility|line|capacity)\b/i.test(l)) return l.replace(/\b(revenues?|sales|turnover|target|guidance)\b/gi, '').replace(/\s+/g, ' ').trim() || 'a new unit';
  const before = l.slice(0, m.index).trim();
  if (!before) return null;
  const words = before.split(/\s+/).filter((w) => /[a-z]/i.test(w) && !/^fy\s?'?\d{2,4}$/i.test(w) && !/^\d[\d,.]*$/.test(w) && !LABEL_QUALIFIER_OK.has(w.toLowerCase().replace(/[^a-z-]/g, '')));
  return words.length ? words.join(' ') : null;
}
/** zzz931: "our ESAI business", "our IoT segment", "the healthcare business", "the annuity recurring business", "Our Park business" — a named
 *  part of the company; "our business", "the core business", "our overall business" are the whole company. */
const NAMED_BUSINESS = /\b(?:our|the|its|this)\s+((?:[A-Za-z][\w&'-]*\s+){0,2}[A-Za-z][\w&'-]*)\s+(business|segment|division|vertical)\b/gi;
/** "revenue from the derivatives and specialty segment", "sales from our export business" */
const REVENUE_FROM_PART = /\b(?:revenues?|sales|turnover)\s+from\s+(?:the\s+|our\s+|its\s+)?((?:[A-Za-z][\w&'-]*\s+){0,4}?)(segment|business|division|vertical|portfolio|category)\b/i;
/** "growth of 40%, 45% in our exports" — exports alone are one part */
const IN_EXPORTS = /\b(?:in|of|from)\s+(?:our\s+|the\s+|its\s+)?exports?\b(?!\s+and\s+domestic)/i;
const WHOLE_COMPANY_WORDS = new Set(['the', 'our', 'this', 'that', 'its', 'overall', 'entire', 'whole', 'core', 'main', 'existing', 'current', 'total', 'company', 'consolidated', 'standalone', 'combined', 'own', 'base', 'underlying', 'organic', 'domestic', 'india', 'indian', 'entire', 'group', 'broader', 'larger', 'global', 'business', 'new', 'company\'s', 'companys', 'and', 'of', 'amount', 'size', 'scale', 'visibility', 'outlook', 'pipeline', 'nature', 'way', 'rest', 'kind', 'type', 'same', 'level', 'quality', 'momentum', 'mix']);
const SUBJECT_STOP = new Set(['we', 'our', 'the', 'it', 'its', 'this', 'that', 'they', 'management', 'company', 'india', 'overall', 'growth', 'next', 'going', 'looking', 'so', 'yes', 'but', 'ok', 'okay', 'also', 'total', 'net', 'adjusted', 'reported', 'organic', 'full', 'consolidated', 'standalone', 'group', 'guidance', 'outlook', 'fy', 'cy', 'q1', 'q2', 'q3', 'q4', 'h1', 'h2', 'ebitda', 'pat', 'eps', 'margin', 'margins', 'profit', 'there', 'these', 'those', 'i', 'in', 'on', 'for', 'with', 'as', 'at', 'by', 'if', 'what', 'how', 'when', 'now', 'currently']);
const SUBJECT_PART = /^\s*((?:[A-Z][\w&'-]*)(?:\s+(?:and|&)\s+[A-Z][\w&'-]*|\s+[A-Z][\w&'-]*){0,4})\s+(?:will|would|should|is|are|shall|to|has|have|grew|grow|expected|continues?)\b/;
const ROW_PART = /^\s*((?:[A-Z][\w&/'-]*)(?:\s+[A-Z][\w&/'-]*){0,3})\s*[|:]?\s*\(?[+\-–]\s?\d/;
/** a sentence that names the company's own measure or the whole company: not about a part */
const MEASURE_OR_WHOLE = /\b(revenues?|sales|top[\s-]?line|turnover|income|ebitda|profit|pat|eps|margins?|guidance|consolidated|overall|total|company|group|we|our|us)\b/i;
export function namedPartOf(quote: string, company?: string | null): string | null {
  const q = String(quote || '');
  const own = String(company || '').toLowerCase().replace(/[^a-z0-9& ]+/g, ' ');
  const isPart = (phrase: string): boolean => {
    const words = phrase.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9&'-]/g, '')).filter((w) => w.length >= 2);
    const named = words.filter((w) => !WHOLE_COMPANY_WORDS.has(w) && !LABEL_QUALIFIER_OK.has(w) && !GENERIC_PART_WORDS.has(w));
    return named.length > 0 && !named.every((w) => own.includes(w));
  };
  const rf = REVENUE_FROM_PART.exec(q); if (rf && rf[1].trim() && isPart(rf[1])) return `${rf[1].trim()} ${rf[2].toLowerCase()}`;
  // a part that is only MENTIONED next to a company-wide figure is not the subject ("muted growth in the GPL business, we remain confident of
  // revenue growth of 10-12%"): the sentence must not also name the company's own revenue / sales (other than "<part> revenue")
  const companyWide = (cut: RegExp) => /\b(revenues?|sales|top[\s-]?line|turnover|consolidated|overall|company[- ]level)\b/i.test(q.replace(cut, ' '));
  for (const m of q.matchAll(NAMED_BUSINESS)) {
    if (!isPart(m[1])) continue;
    const esc = m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!companyWide(new RegExp(`${esc}(?:\\s+[A-Za-z-]+){0,3}`, 'gi'))) return `${m[1].trim()} ${m[2].toLowerCase()}`;
  }
  // zzz932: the sentence is ABOUT a named product line / table row and never says revenue, sales, growth guidance or the company
  // ("Creative and Steel Bottles will, of course, higher number digits, like about almost 40%", "Data Centers +60% to +80%")
  const sp = SUBJECT_PART.exec(q) || ROW_PART.exec(q);
  if (sp && !MEASURE_OR_WHOLE.test(q) && !sp[1].toLowerCase().split(/\s+/).some((w) => SUBJECT_STOP.has(w)) && isPart(sp[1])) return sp[1].trim();
  if (IN_EXPORTS.test(q) && !companyWide(/\bexports?\s+(?:revenues?|sales|turnover)\b/gi)) return 'exports';
  return null;
}
const QOQ = /\bquarter[- ]on[- ]quarter\b|\bq-?o-?q\b|\bsequential(?:ly)?\b|\bevery quarter\b|\bper quarter\b|\beach quarter\b/i;

/**
 * Why a growth / amount figure must NOT be presented as company revenue / profit growth (null = it may). Pure.
 * `currency` + `market`: an Indian company guiding revenue in US dollars is guiding a foreign subsidiary / segment, not itself.
 * `company`: words of the company's own name are never read as "a part of the company" (AvenuesAI revenue = the company).
 */
export function scopeIssueOf(quote: string | null | undefined, opts: { metric: string; market?: 'IN' | 'US'; currency?: string | null; metricLabel?: string | null; company?: string | null } = { metric: 'REVENUE' }): string | null {
  const q = String(quote || '').replace(/\s+/g, ' ');
  if (!q.trim()) return null;
  const label = String(opts.metricLabel || '');
  const hay = `${label} ${q}`;
  const profit = opts.metric === 'PAT' || opts.metric === 'EPS';
  if (QOQ.test(q)) return 'quarter-on-quarter growth, not a yearly figure';
  // zzz920: the model's own label for the figure ("FY29 loan book target (revenue-like?)", "AUM projection (proxy for revenue guidance)") is read
  // WITHOUT its bracketed hedge: a label that names another measure and only hedges towards revenue in brackets is not revenue.
  const labelCore = label.replace(/\([^)]*\)/g, ' ');
  if (labelCore.trim() && !COMPANY_MEASURE.test(labelCore.replace(/\bpre-?sales\b/gi, ' '))) {
    for (const [what, re] of NOT_COMPANY_MEASURE) if (re.test(labelCore)) return `${what}, not company ${profit ? 'profit' : 'revenue'}`;
  }
  // the company's own measure named ("pre-sales" is not "sales")
  const hasCompanyMeasure = COMPANY_MEASURE.test(hay.replace(/\bpre-?sales\b/gi, ' '));
  for (const [what, re] of NOT_COMPANY_MEASURE) {
    if (!re.test(hay)) continue;
    if (what === 'bookings / pre-sales' && !/\b(revenues?|top[\s-]?line|turnover)\b/i.test(hay)) return `${what}, not company revenue`;
    // "revenue growth … driven by volume growth" is still revenue: a measure is out only when it stands in for revenue / profit
    if (!hasCompanyMeasure) return `${what}, not company ${profit ? 'profit' : 'revenue'}`;
  }
  // zzz932: a book / segment of a lender (CSB Bank "wholesale will continue to grow … 35% to 40%") is not the company's revenue — read on the
  // sentence alone, because the model's label may say "revenue growth" for it
  if (!profit && BOOK_SEGMENT.test(q) && !COMPANY_MEASURE.test(q.replace(/\bpre-?sales\b/gi, ' '))) return 'a book / segment of the business, not company revenue';
  if (!profit) {
    const m = PART_BEFORE_MEASURE.exec(hay);
    if (m && !/\b(consolidated|overall|total|company[- ]level|blended|group)\b/i.test(hay)) {
      const part = m[1].trim();
      const own = String(opts.company || '').toLowerCase().replace(/[^a-z0-9& ]+/g, ' ');
      const words = part.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && w !== '&');
      if (!(own && words.length && words.every((w) => own.includes(w)))) return `one part of the company (${part} revenue), not the whole company`;
    }
  }
  // zzz920: a part named AFTER the measure ("growth of 25% in the MSME segment", "50 CR from CCTV") or in the model's label ("CCTV revenue",
  // "Sanand facility revenue target", "incremental revenue from new 150 KLPD unit") is one part of the company, not the whole
  if (!profit && !/\b(consolidated|overall|total|company[- ]level|blended|group|standalone)\b/i.test(hay)) {
    const own = String(opts.company || '').toLowerCase().replace(/[^a-z0-9& ]+/g, ' ');
    const ownWord = (w: string) => !!own && own.includes(w);
    const after = PART_AFTER_MEASURE.exec(q);
    if (after) {
      const words = after[1].toLowerCase().split(/\s+/).filter((w) => w.length >= 2 && !GENERIC_PART_WORDS.has(w));
      if (words.length && !words.every(ownWord)) return `one part of the company (${after[1].trim()} ${after[2].toLowerCase()}), not the whole company`;
    }
    const verbPart = PART_VERB_MEASURE.exec(q);
    if (verbPart) {
      const w = verbPart[1].toLowerCase();
      if (!GENERIC_PART_WORDS.has(w) && !LABEL_QUALIFIER_OK.has(w) && !ownWord(w)) return `one part of the company (${verbPart[1]} revenue), not the whole company`;
    }
    const fromPart = AMOUNT_FROM_PART.exec(q);
    if (fromPart && !NOT_A_PART_NAME.test(fromPart[1]) && !GENERIC_PART_WORDS.has(fromPart[1].toLowerCase()) && !ownWord(fromPart[1].toLowerCase())) return `one part of the company (${fromPart[1]}), not the whole company`;
    const lp = labelPartOf(label);
    if (lp && !lp.split(/\s+/).every((w) => ownWord(w.toLowerCase()))) return `one part of the company (${lp} revenue), not the whole company`;
    const np = namedPartOf(q, opts.company);   // zzz931
    if (np) return `one part of the company (${np}), not the whole company`;
  }
  if (opts.market === 'IN' && opts.currency && /^(USD|EUR|GBP|AED|SGD)$/i.test(opts.currency)) {
    return `a ${String(opts.currency).toUpperCase()} figure from an Indian company (a foreign subsidiary or segment), not the company's own ${profit ? 'profit' : 'revenue'}`;
  }
  return null;
}

/**
 * zzz920: the metric a quoted sentence is really about, when the extractor filed it as revenue. "we'll have to grow our PAT by 66% to reach EPS of 7"
 * filed as REVENUE_GROWTH is a PAT figure (Emerald Finance showed as "revenue +66%"). A sentence that names revenue / sales / turnover anywhere (or
 * the model's label does) stays revenue; one that names only profit / EBITDA / EPS moves there. Null = leave it.
 */
export function metricFromQuote(metric: string, quote: string | null | undefined, label?: string | null): 'PAT' | 'EBITDA' | 'EPS' | null {
  if (metric !== 'REVENUE' && metric !== 'REVENUE_GROWTH') return null;
  const t = `${String(label || '')} ${String(quote || '')}`.replace(/\bpre-?sales\b/gi, ' ');
  if (!t.trim()) return null;
  if (/\b(revenues?|sales|top[\s-]?line|turnover|income from operations|total income)\b/i.test(t)) return null;
  if (/\b(pat|profit after tax|net profit|net income|profits?|bottom[\s-]?line)\b/i.test(t)) return 'PAT';
  if (/\bebitda\b/i.test(t)) return 'EBITDA';
  if (/\b(eps|earnings per share)\b/i.test(t)) return 'EPS';
  return null;
}

/** zzz920: a "free cash flow" row whose sentence is about capex, repayment of debt, a working-capital release or an outflow is not free cash flow (25 India rows on the page). Null = fine. */
export function fcfIssueOf(quote: string | null | undefined, label?: string | null): string | null {
  const t = `${String(label || '')} ${String(quote || '')}`;
  if (!t.trim()) return null;
  if (/\bfree[- ]cash|\bfcf\b/i.test(t)) return null;
  // zzz1114 (guidance audit G03) — "double revenue, EBITDA and cash flows" names no free cash flow: a generic "cash flow(s)" or "cash
  // generation" is not filed as FCF unless the company says free cash flow
  if (/\bcash flows?\b|\bcash generation\b/i.test(t)) return 'the company says "cash flow", not free cash flow';
  return 'not free cash flow (the sentence is about capex, debt, working capital or another outflow)';
}

/**
 * zzz931: a blank-cheque company (SPAC) has no business of its own: the revenue it "projects" is the target company's, from the merger deck
 * (Hall Chadwick Acquisition Corp "~164% revenue CAGR 2027E–2029E"). Name: "… Acquisition Corp / Corporation / Company / Ltd / Inc",
 * "SPAC", "blank check"; or the sentence speaks of a business combination / the target. Null = not a SPAC. Pure.
 */
export function spacIssueOf(company: string | null | undefined, quote?: string | null): string | null {
  const n = String(company || '');
  if (/\bacquisition\s+(?:corp(?:oration)?|company|co\.?|ltd|limited|inc(?:orporated)?|holdings?)\b|\bspac\b|\bblank[- ]?che(?:ck|que)\b/i.test(n)) return 'a blank-cheque (SPAC) company — the figures describe the business it plans to merge with';
  if (/\b(?:business combination|de-?spac|blank[- ]?che(?:ck|que)|special purpose acquisition)\b/i.test(String(quote || ''))) return 'the figures belong to a planned business combination (SPAC merger), not to the company itself';
  return null;
}

// ── intimation letters ──────────────────────────────────────────────────────

const POINTS_ELSEWHERE = /\b(transcripts?|audio|recording|presentation|concall|con\.? call|conference call|earnings call)\b[^.]{0,160}?\b(available|uploaded|hosted|placed|posted|accessible|can be (?:accessed|viewed|found)|link)\b|\b(weblink|web link|following link|below link|link below|hyperlink|website of the company|company'?s website|our website)\b/i;
/** An exchange letter that only POINTS to the transcript / deck ("available on our website at …"): short and says the document is elsewhere. */
export function isIntimationLetter(text: string): boolean {
  const t = String(text || '');
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  if (letters > 4_500) return false;
  return POINTS_ELSEWHERE.test(t.replace(/\s+/g, ' '));
}

/**
 * zzz932: the ONE fiscal year a sentence is about, when it names one explicitly ("Increased FY27 revenue guidance to $141 million,
 * representing growth of 48% compared to FY26" → FY27; the year after "compared to / from / vs / over" is the base, not the subject).
 * Null when it names none, or several that cannot be told apart, or when the sentence reports a past result. Pure.
 */
export function fiscalYearNamedIn(quote: string | null | undefined): string | null {
  const q = compactFiscalYears(String(quote || ''));
  if (/\b(?:reported|delivered|achieved|came in|grew|was|were|posted|recorded)\b/i.test(q)) return null;
  const re = /\b(?:FY|fiscal(?:\s+year)?|F)\s?['’]?\s?((?:20)?\d{2})\b/gi;
  const found = new Set<string>();
  for (let m = re.exec(q); m; m = re.exec(q)) {
    const before = q.slice(Math.max(0, m.index - 24), m.index);
    if (/\b(?:compared\s+(?:to|with)|vs\.?|versus|from|over|than|relative\s+to|against|prior\s+to|versus\s+the)\s+(?:the\s+)?(?:prior\s+|previous\s+|last\s+)?(?:year'?s?\s+)?$/i.test(before)) continue;
    if (/^\s*[-–—/]\s*\d{2}/.test(q.slice(re.lastIndex))) return null;
    found.add(`FY${m[1].slice(-2)}`);
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * zzz1115 (guidance audit G02) — a high growth that is most likely ONE BUSINESS, not the company. Bikaji's call says "15% plus growth
 * overall this year" and, about its THF retail business, "business can grow at 50-60% year-on-year for next 3-4 years"; the second was
 * ranked and modelled as company growth. A growth point is held out of company rankings and company models when, in the same document,
 * the company also gives a company-wide figure ("overall / consolidated / company / total") for the same metric that is less than half of
 * it, and the higher figure's own sentence never says it is the company's (no "overall / consolidated / company / group / total / top
 * line"). Both statements stay visible. Null = no conflict. Pure.
 */
export interface ScopePoint { metricFamily?: string | null; statement?: string | null; low?: number | null; high?: number | null; sourceDate?: string | null; sourceName?: string | null; cohort?: string | null }
const COMPANY_WIDE = /\b(?:overall|consolidated|company[- ]wide|for the company|as a company|group|total (?:revenue|income|sales|business)|top[- ]?line|whole (?:company|business))\b/i;
export function scopeConflictOf(p: ScopePoint, siblings: readonly ScopePoint[]): string | null {
  const v = p.low ?? p.high;
  if (v == null || !Number.isFinite(v) || v <= 0 || COMPANY_WIDE.test(String(p.statement || ''))) return null;
  for (const q of siblings) {
    if (q === p || q.metricFamily !== p.metricFamily) continue;
    const sameDoc = (q.sourceDate && q.sourceDate === p.sourceDate) || (q.sourceName && q.sourceName === p.sourceName);
    if (!sameDoc || !COMPANY_WIDE.test(String(q.statement || ''))) continue;
    const qv = Math.max(q.low ?? -Infinity, q.high ?? -Infinity);
    if (Number.isFinite(qv) && qv > 0 && v >= 2 * qv) return `the same document gives ${qv}% for the company as a whole; ${v}% is most likely one business or segment, so it is not used as company growth`;
  }
  return null;
}
