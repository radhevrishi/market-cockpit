// zzz1365 — Home "Top catalysts": a mix of real catalyst types, not only results.
// zzz1367 — made decision-grade: each catalyst is SIZED (order ÷ annual sales, amount ÷ market value, size of a guidance
// raise, growth of a result), AGED (days since the event), typed correctly (an order stated as a share of sales is an order
// win, a lender has no plants), cleaned (no "(multibagger chance …)" filler, no word cut in half), and given a one-line
// "why it matters". Ranking = the name's overall score × catalyst size × freshness, so a +3% guidance nudge no longer
// sits next to an order worth a quarter of a year's sales. Pure — the card in _home/MorningBrief.tsx renders it.

import { cleanFilingLine } from './filing-text';

export type CatType = 'RESULTS' | 'GUIDANCE' | 'ORDER' | 'CAPACITY' | 'APPROVAL' | 'DEAL' | 'INSIDER' | 'WARRANT' | 'HIRE' | 'RATING' | 'TRANSFORM' | 'EVENT';

export const CAT_LABEL: Record<CatType, string> = {
  RESULTS: 'Results', GUIDANCE: 'Guidance raise', ORDER: 'Order win', CAPACITY: 'Capacity / capex', APPROVAL: 'Approval',
  DEAL: 'M&A / demerger', INSIDER: 'Insider / promoter buy', WARRANT: 'Warrants', HIRE: 'Strategic hire', RATING: 'Rating upgrade',
  TRANSFORM: 'Business change', EVENT: 'Event',
};

const CAT_FAMILIES = new Set(['EARNINGS', 'GUIDANCE', 'EVENT', 'RADAR', 'FLOW']);

export interface CatEvidence { family: string; tool?: string; line?: string; points?: number; date?: string }
export interface CatCtx { industry?: string | null; company?: string | null; market?: string; mc?: number | null }

const LENDER_RE = /\bbank|banks\b|financ|nbfc|lend|credit|microfinance|housing finance|insurance|asset management|broking|capital markets/i;
export const isLender = (c?: CatCtx) => LENDER_RE.test(`${c?.industry || ''} ${c?.company || ''}`);

const ORDER_RE = /\b(secured|bagged|received|won|bags|wins|secures|receives)\b[^.]{0,40}\b(orders?|contracts?)\b|\border(s)? (received|win|won|inflow)|\bletter of (award|intent)|\bcontract (win|award)|\bone order\b|\border worth|\border(s)? (of|valued)/;

export function catTypeOf(e: CatEvidence, ctx?: CatCtx): CatType | null {
  if (!CAT_FAMILIES.has(e.family)) return null;
  const t = String(e.tool || '');
  if (t === 'Next PGEL') return null;   // zzz1408: our own score is not a catalyst
  const l = String(e.line || '').toLowerCase();
  if (e.family === 'EARNINGS') return 'RESULTS';
  if (e.family === 'GUIDANCE') return /\b(cut|lowered|reduced)\b/.test(l) ? null : 'GUIDANCE';
  if (e.family === 'FLOW') return 'INSIDER';
  if (t === 'Order book' || ORDER_RE.test(l)) return 'ORDER';
  if (e.family === 'RADAR') return 'TRANSFORM';
  if (t === 'Rating action' || /rating (upgrade|upgraded)|raised the outlook/.test(l)) return 'RATING';
  if (/warrant|preferential/.test(l)) return 'WARRANT';
  if (/board (?:has |of directors )?(?:\w+ )?approved|approved (?:the )?(?:un)?audited|financial results/.test(l) && !/usfda|\beir\b/.test(l)) { if (/financial results|audited/.test(l)) return null; }
  else if (/usfda|\bfda\b|\beir\b|\banda\b|approval|approved/.test(l)) return 'APPROVAL';
  if (/acqui|merger|amalgamation|demerger|spin-?off|joint venture|\bjv\b|open offer|takeover|stake/.test(l)) return 'DEAL';
  if (/promoter|insider|buyback|bought/.test(l)) return 'INSIDER';
  if (/appoint|\bceo\b|\bcfo\b|\bcoo\b|managing director/.test(l)) return 'HIRE';
  if (/capacity|capex|commission|new plant|expansion|greenfield|brownfield|commercial operations|production started/.test(l)) {
    return isLender(ctx) ? null : 'CAPACITY';   // a bank's branches / loan book are not plants (ESAF "capacity commissioned")
  }
  return 'EVENT';
}

/** The evidence line without the ranking's filler, HTML entities decoded, never cut mid-word. */
export function cleanCatLine(line?: string): string {
  let s = cleanFilingLine(line)   // zzz1386: "X has informed the Exchange …", "Dear Sir/Madam, Pursuant to Regulation 30 …" off
    .replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"')
    .replace(/\s*\((?:multibagger chance|chance)[^)]*\)/gi, '')
    .replace(/^possible business change\s*[—-]\s*/i, '')
    .replace(/\s+/g, ' ').trim();
  // A source line cut at a fixed length ends inside a word ("for manufactur"): back off to the last whole word.
  if (s.length >= 100 && !/[.!?)%”"]$/.test(s) && /[a-z]$/i.test(s)) {
    const cut = s.lastIndexOf(' ');
    if (cut > 60) s = s.slice(0, cut).replace(/[,;:—-]+$/, '') + '…';
  }
  return s;
}

const num = (s: string) => Number(s.replace(/,/g, ''));

export interface CatSize { text: string; factor: number }

/** How big the catalyst is, in words, and a factor for the ranking (1 = unknown / ordinary). */
export function catSize(type: CatType, e: CatEvidence, ctx?: CatCtx): CatSize | null {
  const l = String(e.line || '');
  if (type === 'GUIDANCE') {
    // zzz1408 — "25% → 30% (+5.0 pts)" is a raise of 5 POINTS; the old rate was read as "raise of +25%"
    const pts = l.match(/\+\s*(\d+(?:\.\d+)?)\s*(?:pts?|percentage points|pp)\b/i), ab = l.match(/(\d+(?:\.\d+)?)\s*%?\s*(?:→|->)\s*(\d+(?:\.\d+)?)\s*%/) || l.match(/\bfrom (\d+(?:\.\d+)?)\s*%?\s*to\s*(\d+(?:\.\d+)?)\s*%/i);   // "margin 18% to 20%" is a range
    const up = pts ? Number(pts[1]) : ab && Number(ab[2]) > Number(ab[1]) && !/\(\s*\+\s*\d+(?:\.\d+)?\s*%\s*\)/.test(l) ? Number(ab[2]) - Number(ab[1]) : null;
    if (up != null) return { text: `raise of +${Math.round(up * 10) / 10} pts`, factor: up < 1 ? 0.45 : up < 3 ? 0.75 : up < 8 ? 1 : 1.25 };
    const m = l.match(/\(\s*\+\s*(\d+(?:\.\d+)?)\s*%\s*\)/) || l.match(/raised? by (?:about |around )?\+?(\d+(?:\.\d+)?)\s*%/i);
    if (!m) return null;
    const p = Number(m[1]);
    return { text: `raise of +${p}%`, factor: p < 5 ? 0.45 : p < 10 ? 0.75 : p < 20 ? 1 : 1.25 };
  }
  if (type === 'RESULTS') {
    const s = l.match(/sales\s*([+-]\d+)%/i), p = l.match(/profit\s*([+-]\d+)%/i);
    const sv = s ? Number(s[1]) : null, pv = p ? Number(p[1]) : null;
    if (sv == null && pv == null) return null;
    const best = Math.max(sv ?? -99, Math.min(pv ?? -99, 200) / 2);
    return { text: [sv != null ? `sales ${sv > 0 ? '+' : ''}${sv}%` : '', pv != null ? `profit ${pv > 0 ? '+' : ''}${pv}%` : ''].filter(Boolean).join(', '),
      factor: best >= 40 ? 1.15 : best >= 20 ? 1 : 0.8 };
  }
  // an order / event stated as a share of a year's sales
  const ps = l.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(?:its\s+)?(?:annual|a year'?s|yearly|last year'?s|ttm)?\s*(?:sales|revenue)/i);
  if (ps) {
    const p = Number(ps[1]);
    return { text: `≈ ${Math.round(p)}% of a year's sales`, factor: p >= 25 ? 1.35 : p >= 10 ? 1.1 : p >= 5 ? 0.9 : 0.6 };
  }
  // a money amount against market value
  const mc = ctx?.mc ?? null;
  const inr = l.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)\s*(crore|cr\b|lakh)/i);
  const usd = l.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(billion|bn|million|mn|m\b|b\b)/i);
  let amt: number | null = null; let unit = '';
  if (inr && ctx?.market !== 'US') { amt = num(inr[1]) * (/lakh/i.test(inr[2]) ? 0.01 : 1); unit = '₹ Cr'; }
  else if (usd && ctx?.market === 'US') { amt = num(usd[1]) * (/^b/i.test(usd[2]) ? 1000 : 1); unit = '$M'; }
  if (amt != null && amt > 0 && mc && mc > 0) {
    const p = (amt / mc) * 100;
    const shown = unit === '₹ Cr' ? `₹${Math.round(amt).toLocaleString('en-IN')} Cr` : amt >= 1000 ? `$${(amt / 1000).toFixed(1)}B` : `$${Math.round(amt)}M`;
    return { text: `${shown} ≈ ${p >= 1 ? Math.round(p) : p.toFixed(1)}% of market value`, factor: p >= 20 ? 1.35 : p >= 8 ? 1.15 : p >= 3 ? 1 : 0.65 };
  }
  return null;
}

export function catAgeDays(date?: string, now = Date.now()): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  return Math.max(0, Math.floor((now - Date.parse(date.slice(0, 10) + 'T00:00:00Z')) / 86_400_000));
}
const ageFactor = (d: number | null) => (d == null ? 0.85 : d <= 7 ? 1.1 : d <= 21 ? 1 : d <= 45 ? 0.8 : 0.6);

const WHY: Record<CatType, string> = {
  RESULTS: 'Earnings already moved — the test is whether next quarter repeats it.',
  GUIDANCE: 'Management put its own number on next year — the market tends to re-price over weeks, not a day.',
  ORDER: 'Booked revenue: future quarters are partly locked in before they are reported.',
  CAPACITY: 'New capacity running — sales can step up as it fills, usually over 2–4 quarters.',
  APPROVAL: 'Opens a product or market that was closed before — revenue starts after launch.',
  DEAL: 'Changes what the company owns — check the price paid and how it is funded.',
  INSIDER: 'People who know the business are putting their own money in.',
  WARRANT: 'Promoters / investors committed money at a set price — a floor of conviction, and future dilution.',
  HIRE: 'A senior hire from a stronger company often comes before a push into a new business.',
  RATING: 'Cheaper borrowing and a sign lenders see the business strengthening.',
  TRANSFORM: 'The business itself may be changing — the kind of move that re-rates a stock if it proves out.',
  EVENT: 'A company event worth reading in full.',
};

export function whyItMatters(type: CatType, size: CatSize | null): string {
  if (type === 'ORDER' && size) return `Booked revenue worth ${size.text.replace(/^≈\s*/, '≈ ')} — future quarters are partly locked in.`;
  if (type === 'GUIDANCE' && size && size.factor < 0.6) return 'A small raise — confirms the plan rather than changes it.';
  return WHY[type];
}

export interface CatRow { key?: string; score?: number; evidence?: CatEvidence[]; industry?: string | null; company?: string | null; market?: string; mc?: number | null; list?: string }

export interface LeadCatalyst { type: CatType; ev: CatEvidence; others: CatType[]; size: CatSize | null; ageDays: number | null; why: string; line: string; strength: number }

/** The row's lead catalyst: the strongest one after sizing and ageing. Results lead only when nothing else is at least half
 *  as strong (results are the common case; a real order / approval is the rarer, more useful news). */
export function leadCatalyst<R extends CatRow>(r: R, now = Date.now()): LeadCatalyst | null {
  const ctx: CatCtx = { industry: r.industry, company: r.company, market: r.market, mc: r.mc };
  const typed = (r.evidence || []).map((ev) => {
    const type = catTypeOf(ev, ctx);
    if (!type) return null;
    const size = catSize(type, ev, ctx);
    const ageDays = catAgeDays(ev.date, now);
    return { ev, type, size, ageDays, strength: (ev.points ?? 10) * (size?.factor ?? 1) * ageFactor(ageDays) };
  }).filter((x): x is NonNullable<typeof x> => x != null);
  if (!typed.length) return null;
  const results = typed.filter((x) => x.type === 'RESULTS').sort((a, b) => b.strength - a.strength)[0];
  const other = typed.filter((x) => x.type !== 'RESULTS').sort((a, b) => b.strength - a.strength)[0];
  const lead = other && (!results || other.strength >= results.strength * 0.5) ? other : (results || other);
  const others = [...new Set(typed.map((x) => x.type).filter((t) => t !== lead.type))];
  return { type: lead.type, ev: lead.ev, others, size: lead.size, ageDays: lead.ageDays, why: whyItMatters(lead.type, lead.size), line: cleanCatLine(lead.ev.line), strength: lead.strength };
}

/** Pick `n` rows, round-robin across catalyst types (best type first), results at most `maxResults`.
 *  Inside a type: overall score × catalyst size × freshness, with names already at an entry a little ahead. */
export function pickDiverseCatalysts<R extends CatRow>(rows: R[], n = 8, maxResults = 2, now = Date.now()): Array<R & { cat: LeadCatalyst; rank: number }> {
  const byType = new Map<CatType, Array<R & { cat: LeadCatalyst; rank: number }>>();
  const all: Array<R & { cat: LeadCatalyst; rank: number }> = [];
  for (const r of rows) {
    const cat = leadCatalyst(r, now);
    if (!cat) continue;
    const rank = (r.score ?? 0) * (cat.size?.factor ?? 1) * ageFactor(cat.ageDays) * (r.list === 'READY' ? 1.1 : 1);
    all.push({ ...r, cat, rank });
  }
  all.sort((a, b) => b.rank - a.rank);
  for (const x of all) { const l = byType.get(x.cat.type) || []; l.push(x); byType.set(x.cat.type, l); }
  const types = [...byType.keys()].sort((a, b) => byType.get(b)![0].rank - byType.get(a)![0].rank);
  const out: Array<R & { cat: LeadCatalyst; rank: number }> = [];
  const used = new Map<CatType, number>();
  let progress = true;
  while (out.length < n && progress) {
    progress = false;
    for (const t of types) {
      if (out.length >= n) break;
      const i = used.get(t) || 0;
      if (t === 'RESULTS' && i >= maxResults) continue;
      const next = byType.get(t)![i];
      if (!next) continue;
      out.push(next); used.set(t, i + 1); progress = true;
    }
  }
  return out;
}
