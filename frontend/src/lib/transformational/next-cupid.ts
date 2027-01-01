// zzz1341 — "NEXT CUPID" SCORE (owner, 8 Dec 2026). Does this company look like Cupid Ltd did before its ~36x in 20 months
// (₹12.5 in Mar 2025 → ₹446 in Dec 2026; market value ≈ ₹1,700 Cr at the start)?
//
// What Cupid showed BEFORE the run (all public by Feb–Aug 2025), the owner's study + our own check of the filings:
//   • guidance far above the past: domestic B2C ₹60 → ₹125 Cr (+108%), then company FY26 ₹335 Cr revenue / ₹100 Cr profit
//     (+83% / +144% on FY25) — later raised again and again (FY27 ₹600 → 660 → 725 → 800 → 880 Cr)
//   • export / institutional demand: ₹42 Cr Tanzania government order (≈ 23% of a year's sales), ₹71 Cr of international orders,
//     South Africa / Brazil tenders, UNFPA / WHO prequalification
//   • capacity multiplying: Palava plant, male condoms 480 → 1,250 million (+160%), female 52 → 127 million (+144%)
//   • new growth engines: own B2C brand (100,000+ outlets), diagnostics (CE marking), lubricants, FMCG categories
//   • operating leverage: profit growing far faster than sales (9M FY25 profit +82%; Q1 FY26 sales +54%, profit +88%;
//     EBITDA margin 23% → 39%)
//   • clean books: no debt, cash-rich; promoter buying more shares in the market
//   • small and not yet rewarded: ≈ ₹1,700 Cr, the stock 55% below its 2024 high in a one-year base; trailing P/E looked high
//     (≈ 75) but price ÷ GUIDED profit growth was well under 1
// The lesson (owner): not one signal, but demand creation + capacity creation + earnings acceleration converging.
//
// Twelve traits, the owner's weights (sum 100). Unlike the PGEL read, a trait with no evidence scores ZERO — a Cupid is found by
// evidence piling up, not by unknowns averaged to the middle. Then: a convergence bonus (demand AND supply engines together),
// a proof gate (no results acceleration yet → at most 65) and caps (large company, losses, shrinking sales, guidance cut).
// Rules only, no AI, no price input except size / valuation / "already rewarded". Pure: shared by the board, the batch scan
// and the tests.
import { OTHER_THEME, STRUCTURAL_THEMES, type TgMarket } from './core';
import { readYears, type PgelInput } from './next-pgel';

export type CupidState = 'PASS' | 'PARTIAL' | 'NONE' | 'FAIL';
export type CupidTraitId = 'guidance' | 'exports' | 'capacity' | 'orders' | 'transformation' | 'leverage' | 'tailwind' | 'approvals' | 'distribution' | 'credibility' | 'balance' | 'valuation';
export interface CupidTrait { id: CupidTraitId; name: string; weight: number; state: CupidState; points: number; why: string }
export interface CupidQuarter { label: string; sales: number | null; op: number | null; np: number | null }
/** A guidance point (growth-guidance ledger). low / high = growth %; abs = an amount target. */
export interface CupidGuide { date: string; metric: string; period: string; low: number | null; high: number | null; absLow?: number | null; revision?: string | null; outcome?: string | null; withdrawn?: boolean; statement?: string }
export interface CupidCapex { url?:string; date: string; headline: string; text: string; capRatio: number | null; stage: string | null }
export interface CupidInput {
  base: PgelInput;                 // the same company facts the Next PGEL read uses (texts, kinds, snapshot, years, promoter …)
  quarters: CupidQuarter[];        // oldest first (India: screener.in quarterly table); [] when not known
  guides: CupidGuide[];            // last ~18 months
  capex: CupidCapex[];             // capex-news sightings, last 18 months
  extraTexts: string[];            // other official headlines (guidance cards, filings)
  /** zzz1342 — the board's own one-line event labels ("New product launch") — classifier output, never filing evidence */
  labels?: string[];
  rewarded?: { rewarded: boolean; why: string } | null;
}
export interface NextCupid {
  v: number;
  score: number;
  verdict: string;
  traits: CupidTrait[];
  engines: number;                 // traits with real evidence (PASS / PARTIAL)
  demand: string[]; supply: string[];
  converging: boolean;
  proof: { state: 'PROVEN' | 'EARLY' | 'NONE' | 'NOT_KNOWN'; why: string };
  caps: string[];
  reasons: string[];
  quarter: string | null;          // the latest reported quarter the read is based on (re-read after each result)
  na?: string | null;
}
export const CUPID_VERSION = 2;   // zzz1342 — evidence read sentence by sentence; board labels are not evidence; home market is not export
export const CUPID_MIN_FILTER = 65;

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r0 = (v: number) => Math.round(v);
const pctS = (v: number) => `${v >= 0 ? '+' : ''}${r0(v)}%`;
const money = (m: TgMarket, v: number) => (m === 'IN' ? `₹${r0(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${r0(v)}M`);
const short = (s: string, n = 150) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const lineWith = (texts: string[], re: RegExp): string | null => { const r = new RegExp(re.source, re.flags.replace('g', '')); for (const t of texts) if (t && r.test(t)) return short(t); return null; };
const countDistinct = (texts: string[], re: RegExp): number => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  const s = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(g)) s.add(m[0].toLowerCase().replace(/\s+/g, ' '));
  return s.size;
};

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// zzz1342 — exports are markets OUTSIDE the home country: for a US company "USA" / "United States" is home, not export
const EXPORT_TERMS = String.raw`exports?|export (?:orders?|markets?|revenue|business)|international (?:orders?|business|markets?|tenders?|customers?|revenue)|overseas (?:orders?|customers?|markets?)|global (?:tenders?|procurement)|government of (?!india)[A-Z][a-z]+|ministry of health of|UNFPA|UNICEF|Global Fund|WHO[- ]?(?:prequalif\w*|PQ|GMP)|prequalif\w+|Africa|African|Latin America|Brazil|Middle East|GCC|Gulf|Japan|ASEAN|new (?:countries|geographies)`;
const EXPORT_RE = new RegExp(String.raw`\b(?:${EXPORT_TERMS}|Europe(?:an)?|USA|United States)\b`, 'gi');
const EXPORT_RE_US = new RegExp(String.raw`\b(?:${EXPORT_TERMS}|Europe(?:an)?|India|China)\b`, 'gi');
/** strong export evidence beyond a place name: a won export / institutional order, a prequalification, exports growing */
const EXPORT_STRONG_RE = /\b(?:export (?:orders?|revenue|business|sales)|international (?:orders?|tenders?|customers?)|overseas (?:orders?|customers?)|government of (?!india)[A-Z][a-z]+|ministry of health of|UNFPA|UNICEF|Global Fund|prequalif\w+|exports? (?:grew|rose|increased|up|doubled)|(?:grew|rose|increased) (?:its |our )?exports?)\b/i;
const LEAD_ORDER_RE = /\b(?:orders?|contracts?|tenders?|letters? of (?:award|intent)|purchase orders?|supply agreements?)\b/i;
// zzz1342 — a real new engine (brand, B2C, category, segment, business), never routine launches, "platform", "value-added" …
const TRANSFORM_RE = /\b(?:B2C|D2C|direct[- ]to[- ]consumer|own (?:consumer )?brands?|consumer brands?|FMCG|new (?:product )?categor(?:y|ies)|new segments?|new verticals?|new business (?:lines?|segments?|verticals?|units?)|diversif\w+ into|enter(?:s|ed|ing)? (?:into )?(?:a |the )?new (?:market|segment|business|category)|forward integrat\w*|first commercial (?:supplies|production|orders?|sales)|launch(?:ed|es)? (?:its |our )?own brand)\b/gi;
const APPROVAL_RE = /\b(?:USFDA|US FDA|FDA (?:approval|clearance|nod)|EIR\b|EU[- ]?GMP|WHO[- ]?(?:GMP|PQ|prequalif\w*)|prequalif\w+|CE (?:mark\w*|certif\w*)|ANVISA|MHRA|TGA\b|PMDA|CDSCO|BIS (?:licen[cs]e|certif\w*)|approved (?:vendor|supplier)|vendor (?:approval|registration)|qualif\w+ (?:as|by|with|for)|accredit\w+|certif(?:ied|ication) (?:by|from|for)|DMF|CEP\b|AS ?9100|NADCAP|IATF|ISO 13485|RDSO|empanel\w+|licen[cs]e (?:granted|received))\b/gi;
const DIST_RE = /\b(?:\d[\d,]*\+? (?:retail )?(?:outlets?|touch ?points?|stores?|distributors?|dealers?|pin ?codes?|towns|cities)|distribution (?:network|reach|expansion)|retail (?:reach|presence|expansion)|new (?:distributors?|dealers?|customers?|clients?|markets?|countries|geographies)|added \d+ (?:customers?|clients?|distributors?|countries)|quick[- ]commerce|modern trade|e-?commerce (?:channels?|platforms?)|marketplaces?)\b/gi;
const TAILWIND_RE = /\b(?:china ?\+ ?1|import substitut\w*|locali[sz]\w*|indigeni[sz]\w*|make in india|PLI|production[- ]linked|data ?cent(?:er|re)s?|artificial intelligence|electrifi\w*|energy transition|power grid|transmission|defen[cs]e|aerospace|GLP-?1|semiconductors?|reshor\w*|nuclear|electric vehicles?|renewable|solar|railways?|metro|water|healthcare access|family planning|public health|government procurement|wellness|premiumi[sz]\w+)\b/i;
const CAP_PLAN_RE = /\b(?:capex|capital expenditure|capacity expansion|expan(?:d|ds|ded|ding|sion) (?:of )?(?:its |the |our )?(?:manufacturing |production |installed )?capacity|new (?:plant|facility|manufacturing (?:unit|facility)|line|unit)|greenfield|brownfield|capacity addition|add(?:s|ed|ing)? capacity|doubl\w+ (?:its |the )?capacity|tripl\w+ (?:its |the )?capacity)\b/i;
// zzz1342 — a capacity sentence: the plant kind, not "revenue-generating capacity" / "capacity to …" (ability)
const CAP_WORD_RE = /\b(?:capacity|capacities|plant|facility|facilities|production lines?|manufacturing (?:units?|lines?))\b/i;
const CAP_NOT_RE = /\b(?:revenue[- ]generating|borrowing|financial|funding|management|execution|debt[- ]servicing|organi[sz]ational|absorptive)\s+capacit|\bcapacity to\b|\bin (?:the |my |his |her |their )?capacity as\b/i;
const DONE_RE = /\b(?:(?<!to be |will be |be )commissioned|commenced (?:commercial )?(?:production|operations)|started (?:commercial )?production|now operational|inaugurated)\b/i;
const LENDER_RE = /\b(?:bank|banks|nbfc|non[- ]banking|financial services|lending|microfinance|housing finance|insurance|asset management|broking|capital markets?)\b/i;

// ── the read ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const WEIGHTS: Record<CupidTraitId, number> = { guidance: 15, exports: 12, capacity: 10, orders: 10, transformation: 10, leverage: 10, tailwind: 8, approvals: 5, distribution: 5, credibility: 5, balance: 5, valuation: 5 };
const NAMES: Record<CupidTraitId, string> = {
  guidance: 'Management guidance far above the past', exports: 'Export / international / institutional demand', capacity: 'Capacity expansion (step-up)',
  orders: 'Large orders next to a year’s sales', transformation: 'New growth engine (brand, B2C, category, segment)', leverage: 'Operating leverage (profit faster than sales)',
  tailwind: 'Structural demand tailwind', approvals: 'Approvals / prequalification (entry barriers)', distribution: 'Distribution and new customers',
  credibility: 'Management credibility (delivers, raises, buys shares)', balance: 'Clean balance sheet', valuation: 'Small and not yet priced in',
};
const DEMAND: CupidTraitId[] = ['guidance', 'exports', 'orders', 'distribution'];
const SUPPLY: CupidTraitId[] = ['capacity', 'approvals', 'transformation'];
const VAL: Record<CupidState, number> = { PASS: 1, PARTIAL: 0.5, NONE: 0, FAIL: 0 };

/** Growth of the latest quarter vs the same quarter a year before, from a quarterly series (oldest first) — matched by date,
 *  not position (a series can have gaps). */
const MON: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const mIdx = (label: string): number | null => { const mm = /^([A-Z][a-z]{2}) (\d{4})/.exec(label || ''); return mm && mm[1] in MON ? Number(mm[2]) * 12 + MON[mm[1]] : null; };
function yearAgo(qs: CupidQuarter[], i: number): CupidQuarter | null {
  const t = mIdx(qs[i]?.label); if (t == null) return null;
  return qs.find((q) => mIdx(q.label) === t - 12) ?? null;
}
function yoyOf(qs: CupidQuarter[], key: 'sales' | 'np' | 'op'): number | null {
  const i = qs.length - 1; if (i < 0) return null;
  const a = qs[i]?.[key], b = yearAgo(qs, i)?.[key];
  return fin(a) && fin(b) && b > 0 ? ((a - b) / b) * 100 : null;
}
const marginOf = (q: CupidQuarter | undefined) => (q && fin(q.op) && fin(q.sales) && q.sales > 0 ? (q.op / q.sales) * 100 : null);

export function nextCupidOf(x: CupidInput): NextCupid {
  const b = x.base, m = b.market, snap = b.snap || {};
  const labelSet = new Set(x.labels || []);
  const labels = [...labelSet];
  const texts = [...b.texts.filter((t) => !labelSet.has(t)), ...x.extraTexts, ...x.capex.flatMap((c) => [c.headline, c.text])].filter(Boolean);
  // sentences: a long filing summary or transcript line is judged sentence by sentence (a word in one sentence must not borrow another's)
  const sentences = texts.flatMap((t) => t.split(/(?<=[.!?])\s+(?=[A-Z“"(])/)).map((t) => t.trim()).filter((t) => t.length > 12);
  // zzz1341e — an MoU / tie-up / letter of intent or a line our own reader marked "not an order" is never demand evidence
  const NOT_ORDER_RE = /\b(?:MoU|memorandum of understanding|tie-?up|not an order|non-binding|letter of intent|LoI|to explore)\b/i;
  const demandTexts = texts.filter((t) => !NOT_ORDER_RE.test(t));
  const Y = readYears(b.years);
  const qs = x.quarters.filter((q) => fin(q.sales));
  const traits: CupidTrait[] = [];
  const add = (id: CupidTraitId, state: CupidState, why: string) => traits.push({ id, name: NAMES[id], weight: WEIGHTS[id], state, points: Math.round(WEIGHTS[id] * VAL[state] * 10) / 10, why });
  const ind = `${b.industry || ''} ${b.theme || ''}`;
  if (LENDER_RE.test(b.industry || '') || b.theme === 'Financials / lending') {
    return { v: CUPID_VERSION, score: 0, verdict: 'Not scored — a lender (the Cupid pattern is a maker / brand scaling up)', traits: [], engines: 0, demand: [], supply: [], converging: false,
      proof: { state: 'NOT_KNOWN', why: 'not scored' }, caps: [], reasons: [], quarter: (snap as any).q ?? null, na: 'lender' };
  }
  const salesYear = Y.last?.sales ?? null;

  // 1. guidance (the highest weight — Cupid's B2C +108%, company FY26 +83% revenue / +144% profit)
  {
    const now = x.guides.filter((g) => !g.withdrawn);
    const cut = now.some((g) => g.revision === 'LOWERED');
    const val = (g: CupidGuide) => (fin(g.low) && fin(g.high) ? (g.low + g.high) / 2 : fin(g.low) ? g.low : fin(g.high) ? g.high : null);
    const rev = now.filter((g) => /REVENUE/i.test(g.metric)).map(val).filter(fin);
    const pat = now.filter((g) => /PAT|EPS|EBITDA/i.test(g.metric)).map(val).filter(fin);
    const bestRev = rev.length ? Math.max(...rev) : null, bestPat = pat.length ? Math.max(...pat) : null;
    const raised = now.some((g) => g.revision === 'RAISED') || (b.guidance.raised && !(b.guidance.cut && b.guidance.cut > b.guidance.raised));
    const segLine = lineWith(sentences, /\b(?:guid\w+|target\w*|expect\w*|aim\w*|outlook)\b[^.]{0,80}\b(?:doubl\w+|\d{2,3}\s?%|₹\s?[\d,.]+\s?(?:Cr|crore))/i);
    const parts: string[] = [];
    if (fin(bestRev)) parts.push(`revenue guided ${pctS(bestRev)}`);
    if (fin(bestPat)) parts.push(`profit / EBITDA guided ${pctS(bestPat)}`);
    if (raised) parts.push('guidance raised');
    if (cut || (b.guidance.cut && !(b.guidance.raised && b.guidance.raised > b.guidance.cut))) add('guidance', 'FAIL', `guidance cut${parts.length ? ` (${parts.join('; ')})` : ''}`);
    else if ((fin(bestRev) && bestRev >= 30) || (fin(bestPat) && bestPat >= 40) || (raised && ((fin(bestRev) && bestRev >= 20) || (fin(bestPat) && bestPat >= 25)))) add('guidance', 'PASS', parts.join('; '));
    else if ((fin(bestRev) && bestRev >= 15) || (fin(bestPat) && bestPat >= 20) || raised) add('guidance', 'PARTIAL', parts.join('; ') || 'guidance raised');
    else if (segLine) add('guidance', 'PARTIAL', `a forward target in the filings: “${segLine}”`);
    else if (parts.length) add('guidance', 'NONE', `guidance only ${parts.join('; ')} — not far above the past`);
    else add('guidance', 'NONE', 'no growth guidance found');
  }
  // 2. exports / international / institutional demand (zzz1342: by sentence, home market excluded, size from the export line)
  {
    const XRE = m === 'US' ? EXPORT_RE_US : EXPORT_RE;
    const NOT_ORDER2 = /\b(?:MoU|memorandum of understanding|tie-?up|not an order|non-binding|letter of intent|LoI|to explore)\b/i;
    const xs = sentences.filter((t) => new RegExp(XRE.source, 'i').test(t) && !NOT_ORDER2.test(t));
    const orders = xs.filter((t) => LEAD_ORDER_RE.test(t) && /\b(?:receiv\w+|secur\w+|won|wins?|bag\w*|award\w*|bagging|order (?:worth|of|from|for)|contract (?:worth|of|from|for)|supply)\b/i.test(t));
    const strong = xs.filter((t) => EXPORT_STRONG_RE.test(t));
    let bigPct: number | null = null;
    if (m === 'IN' && fin(salesYear) && salesYear > 0) for (const t of orders) for (const mm of t.matchAll(/(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)\s?(crores?|cr\b|lakhs?|lacs?)/gi)) {
      let v = Number(mm[1].replace(/,/g, '')); if (!fin(v)) continue; if (/^la/i.test(mm[2])) v /= 100;
      const p0 = (v / salesYear) * 100; if (p0 <= 300 && (bigPct == null || p0 > bigPct)) bigPct = p0;
    }
    const uniq = (a: string[]) => [...new Set(a.map((t) => t.slice(0, 80)))];
    if ((fin(bigPct) && bigPct >= 10) || uniq(orders).length >= 2) add('exports', 'PASS', `${uniq(orders).length} export / international order line${uniq(orders).length === 1 ? '' : 's'}${fin(bigPct) ? ` (largest ≈ ${r0(bigPct)}% of a year's sales)` : ''}: “${short(orders[0], 110)}”`);
    else if (orders.length || strong.length) add('exports', 'PARTIAL', `“${short(orders[0] || strong[0], 120)}”`);
    else add('exports', 'NONE', xs.length ? `places named only, no export order or export growth: “${short(xs[0], 90)}”` : 'no export / international demand in the filings');
  }
  // 3. capacity step (zzz1342: a real capacity sentence with a measured step; the board's labels count as "some")
  {
    const ratios = x.capex.map((c) => c.capRatio).filter(fin);
    const best = ratios.length ? Math.max(...ratios) : null;
    const capS = sentences.filter((t) => CAP_WORD_RE.test(t) && !CAP_NOT_RE.test(t));
    let txtRatio: number | null = null, txtLine: string | null = null;
    const num = (v: string) => Number(v.replace(/,/g, ''));
    for (const t of capS) {
      let r: number | null = null;
      if (t.length > 450 || /\b(?:industry|country|nation(?:al|wide)?|sector|globally|world(?:wide)?|market size|projected|India['’]s|in India|in the country|domestic market|government|grid)\b/i.test(t)) continue;
      const U = String.raw`(million|mn|lakh|crore|billion|bn|tonnes?|MT|MTPA|TPA|KTPA|TPD|MTPD|tons?(?: per day)?|metric tons?(?: per day)?|units?|pieces?|pcs|MW|GW|GWh|MWh|KL|KLD|beds?|lines?|looms?|spindles?|sq\.? ?ft)`;
      const ft = new RegExp(String.raw`\bcapacit\w*[^.]{0,60}?\bfrom\s+([\d,]+(?:\.\d+)?)\s*${U}?[^.]{0,30}?\bto\s+([\d,]+(?:\.\d+)?)\s*${U}`, 'i').exec(t);
      if (ft) { const a = num(ft[1]), c = num(ft[3]); const sameUnit = !ft[2] || ft[2].toLowerCase().slice(0, 2) === ft[4].toLowerCase().slice(0, 2); if (a > 0 && c > a && sameUnit) r = c / a; }
      const mult = /\b(doubl(?:e|es|ed|ing)|tripl(?:e|es|ed|ing))\s+(?:its |our |the )?(?:installed |production |manufacturing |plant )?capacit|\bcapacit\w*[^.]{0,40}\b(?:(?:will|to|is set to|be) )?(doubl(?:ed|es|ing|e)|tripl(?:ed|es|ing|e))\b(?!\s+(?:wall|digit|shift|line|-))|\b(\d(?:\.\d)?)\s?(?:x|times)\s+(?:the |its |our )?(?:existing |current )?capacit/i.exec(t);
      if (r == null && mult) { const w = (mult[1] || mult[2] || '').toLowerCase(); r = w.startsWith('doubl') ? 2 : w.startsWith('tripl') ? 3 : mult[3] ? Number(mult[3]) : null; }
      const at = (ft && r != null && ft.index != null ? ft.index : mult?.index) ?? 0;
      if (r != null && r <= 20 && (txtRatio == null || r > txtRatio)) { txtRatio = r; txtLine = (at > 30 ? '…' : '') + t.slice(Math.max(0, at - 30)); }
    }
    const step = Math.max(fin(best) ? best : 0, fin(txtRatio) ? txtRatio : 0) || null;
    const plan = lineWith(capS, CAP_PLAN_RE);
    const done = lineWith(capS, DONE_RE);
    const label = labels.find((l) => /capacity commissioned|new facility|production started|plant/i.test(l));
    const figs = fin(Y.cwipShare) && Y.cwipShare >= 30 ? `work in progress ≈ ${r0(Y.cwipShare)}% of fixed assets` : fin(Y.netBlockGrowth) && Y.netBlockGrowth >= 40 ? `fixed assets up ${r0(Y.netBlockGrowth)}% in a year` : null;
    if (fin(step) && step >= 1.5) add('capacity', 'PASS', `capacity about ${step.toFixed(1)}× today${done ? ' — commissioning reported' : ''}${txtLine && step === txtRatio ? `: “${short(txtLine, 100)}”` : ''}`);
    else if ((fin(step) && step >= 1.15) || plan || done || figs || label) add('capacity', 'PARTIAL', [fin(step) && step >= 1.15 ? `capacity ${step.toFixed(2)}× today` : fin(step) ? `capacity only +${r0((step - 1) * 100)}%` : null, done ? `“${short(done, 100)}”` : plan ? `“${short(plan, 100)}”` : null, figs, !plan && !done && label ? `board event: ${label}` : null].filter(Boolean).join('; '));
    else add('capacity', 'NONE', fin(step) ? `capacity only +${r0((step - 1) * 100)}% — not a step-up` : 'no capacity expansion found');
  }
  // 4. orders next to a year's sales (zzz1341c: the value read from order filings when the board has none)
  {
    let otr = b.orderToRevenuePct;
    if (!fin(otr) && m === 'IN' && fin(salesYear) && salesYear > 0) {
      let best = 0;
      for (const t of demandTexts) {
        if (!/\b(?:orders?|contracts?|letters? of (?:award|intent)|LoA|work orders?|purchase orders?)\b/i.test(t) || /order ?book|outstanding|cumulative|total orders/i.test(t)) continue;
        for (const mm of t.matchAll(/(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)\s?(crores?|cr\b|lakhs?|lacs?)/gi)) {
          let v = Number(mm[1].replace(/,/g, '')); if (!fin(v)) continue;
          if (/^la/i.test(mm[2])) v /= 100;
          if (v > best) best = v;
        }
      }
      const p0 = best > 0 ? (best / salesYear) * 100 : null;
      if (fin(p0) && p0 <= 300) otr = Math.round(p0);
    }
    if (fin(otr) && otr >= 20) add('orders', 'PASS', `one order ≈ ${r0(otr)}% of a year's sales${b.orderEvents > 1 ? ` (${b.orderEvents} order events)` : ''}`);
    else if ((fin(otr) && otr >= 8) || b.orderEvents >= 2) add('orders', 'PARTIAL', fin(otr) ? `largest order ≈ ${r0(otr)}% of a year's sales${b.orderEvents > 1 ? `, ${b.orderEvents} order events` : ''}` : `${b.orderEvents} order events (sizes not known)`);
    else if (b.orderEvents === 1) add('orders', 'NONE', fin(otr) ? `one order ≈ ${r0(otr)}% of a year's sales — small` : 'one order, size not known');
    else add('orders', 'NONE', 'no orders on the board');
  }
  // 5. new growth engine (zzz1342: real brand / category / segment words; routine launches are not an engine)
  {
    const tx = sentences.filter((t) => new RegExp(TRANSFORM_RE.source, 'i').test(t));
    const n = countDistinct(tx, TRANSFORM_RE);
    const nb = b.kinds.includes('NEW_BUSINESS') && labels.some((l) => /new segment|market entry|new business|first commercial/i.test(l));
    const l = tx[0] ? short(tx[0], 130) : null;
    if ((nb && n >= 1) || n >= 2) add('transformation', 'PASS', `${nb ? 'new segment / business on the board; ' : ''}“${l}”`);
    else if (nb || n >= 1) add('transformation', 'PARTIAL', l ? `“${l}”` : 'new segment / market entry on the board (filing text not read)');
    else add('transformation', 'NONE', 'no new brand, category or segment found');
  }
  // 6. operating leverage (latest quarter, else last 12 months / year)
  let qSales: number | null = yoyOf(qs, 'sales'), qProfit: number | null = yoyOf(qs, 'np');
  if (!fin(qSales)) qSales = fin(b.facts.revenueYoY) ? b.facts.revenueYoY : fin(snap.revQYoY) ? snap.revQYoY : null;
  if (!fin(qProfit)) qProfit = fin(b.facts.patYoY) ? b.facts.patYoY : fin(snap.epsQYoY) ? snap.epsQYoY : null;
  if (fin(qProfit)) qProfit = Math.max(-100, Math.min(400, qProfit));
  const lastNp = qs[qs.length - 1]?.np;
  const profitWord = (v: number) => (fin(lastNp) && lastNp < 0 ? 'profit swung to a loss' : `profit ${pctS(v)}`);
  {
    const mNow = marginOf(qs[qs.length - 1]), mYa = qs.length ? marginOf(yearAgo(qs, qs.length - 1) ?? undefined) : null;
    const dm = fin(mNow) && fin(mYa) ? mNow - mYa : fin(b.facts.marginNow) && fin(b.facts.marginPrior) ? b.facts.marginNow - b.facts.marginPrior : fin(snap.opmTTM) && fin(snap.opmFY) ? snap.opmTTM - snap.opmFY : null;
    const lev = fin(qSales) && fin(qProfit) && qSales >= 15 && qProfit >= qSales * 1.3;
    const bits = [fin(qSales) ? `sales ${pctS(qSales)}` : null, fin(qProfit) ? profitWord(qProfit) : null, fin(dm) ? `margin ${dm >= 0 ? '+' : ''}${dm.toFixed(1)} pts` : null].filter(Boolean).join(', ');
    if (lev || (fin(dm) && dm >= 3 && fin(qSales) && qSales >= 15)) add('leverage', 'PASS', `latest quarter: ${bits}`);
    else if ((fin(qSales) && fin(qProfit) && qSales > 0 && qProfit > qSales) || (fin(dm) && dm >= 1.5)) add('leverage', 'PARTIAL', `latest quarter: ${bits}`);
    else if (fin(dm) && dm <= -3) add('leverage', 'FAIL', `margins shrinking — ${bits}`);
    else add('leverage', 'NONE', bits ? `no leverage yet — ${bits}` : 'latest quarter figures not known');
  }
  // 7. tailwind
  {
    const l = lineWith(sentences, TAILWIND_RE);
    if (STRUCTURAL_THEMES.has(b.theme || '') && (l || b.theme !== OTHER_THEME)) add('tailwind', 'PASS', `${b.theme}${l ? ` — “${short(l, 90)}”` : ''}`);
    else if (l || TAILWIND_RE.test(ind)) add('tailwind', 'PARTIAL', l ? `“${l}”` : `${b.industry || b.theme}`);
    else add('tailwind', 'NONE', 'no multi-year demand tailwind found');
  }
  // 8. approvals / prequalification
  {
    const n = countDistinct(sentences, APPROVAL_RE);
    const l = lineWith(sentences, APPROVAL_RE);
    if (b.kinds.includes('APPROVAL') || n >= 2) add('approvals', 'PASS', l ? `“${l}”` : 'approval event on the board');
    else if (n === 1) add('approvals', 'PARTIAL', `“${l}”`);
    else add('approvals', 'NONE', 'no approvals or prequalification found');
  }
  // 9. distribution / customers
  {
    const n = countDistinct(sentences, DIST_RE);
    const l = lineWith(sentences, DIST_RE);
    if (n >= 2) add('distribution', 'PASS', `“${l}”`);
    else if (n === 1) add('distribution', 'PARTIAL', `“${l}”`);
    else add('distribution', 'NONE', 'no distribution or new-customer growth found');
  }
  // 10. management credibility: delivered or raised guidance; promoter buying
  {
    const outcomes = x.guides.map((g) => g.outcome).filter(Boolean) as string[];
    const met = outcomes.filter((o) => o === 'EXCEEDED' || o === 'ACHIEVED').length, missed = outcomes.filter((o) => o === 'MISSED').length;
    const ph = b.promHistory;
    const promUp = ph.length >= 2 ? ph[ph.length - 1] - ph[Math.max(0, ph.length - 5)] : null;
    const raisedN = x.guides.filter((g) => g.revision === 'RAISED' || g.revision === 'EXCEEDED').length;
    const bits = [met ? `met / beat guidance ${met}×` : null, missed ? `missed guidance ${missed}×` : null, raisedN ? `raised ${raisedN}×` : null, fin(promUp) && Math.abs(promUp) >= 0.5 ? `promoter ${promUp > 0 ? 'up' : 'down'} ${Math.abs(promUp).toFixed(1)} pts in a year` : null, fin(snap.prom) ? `promoter ${r0(snap.prom)}%` : null].filter(Boolean).join('; ');
    if (missed > met || (fin(promUp) && promUp <= -3)) add('credibility', 'FAIL', bits);
    else if (met >= 1 || raisedN >= 2 || (fin(promUp) && promUp >= 0.5)) add('credibility', 'PASS', bits);
    else if (raisedN === 1 || (fin(snap.prom) && snap.prom >= 45)) add('credibility', 'PARTIAL', bits);
    else add('credibility', 'NONE', bits || 'no track record or promoter buying found');
  }
  // 11. balance sheet
  {
    const de = snap.de, cc = fin(Y.cashConv3) ? Y.cashConv3 : b.facts.cfoToPat;
    const netCash = fin(snap.netDebt) && snap.netDebt < 0;
    const dil = b.dilution || (fin(snap.bb) && snap.bb <= -5);
    const bits = [fin(de) ? `debt ÷ equity ${de.toFixed(2)}` : null, netCash ? 'net cash' : null, fin(cc) ? `cash ÷ profit ${cc.toFixed(2)}` : null, dil ? 'new shares issued' : null].filter(Boolean).join('; ');
    if (((fin(de) && de <= 0.3) || netCash) && !dil && !(fin(cc) && cc < 0.5)) add('balance', 'PASS', bits);
    else if (fin(de) && de <= 1 && !(fin(cc) && cc < 0.3)) add('balance', 'PARTIAL', bits);
    else if (fin(de) || fin(cc)) add('balance', 'FAIL', bits);
    else add('balance', 'NONE', 'debt and cash figures not known');
  }
  // 12. small and not yet priced in — price ÷ GUIDED profit growth (Cupid's trailing P/E ≈ 75 looked dear; ÷ +144% guided = 0.5)
  {
    const cap = b.marketCap, pe = snap.pe;
    const guidedP = x.guides.filter((g) => !g.withdrawn && /PAT|EPS/i.test(g.metric)).map((g) => (fin(g.low) && fin(g.high) ? (g.low + g.high) / 2 : g.low ?? g.high)).filter(fin);
    const growthFwd = guidedP.length ? Math.max(...guidedP) : fin(qProfit) && fin(qSales) && qSales >= 15 ? Math.min(qProfit, 150) : null;
    const peg = fin(pe) && pe > 0 && fin(growthFwd) && growthFwd > 0 ? pe / growthFwd : null;
    const smallIN = m === 'IN' ? 5_000 : 1_000, midIN = m === 'IN' ? 12_000 : 3_000;
    const rw = x.rewarded;
    const bits = [fin(cap) ? `${money(m, cap)}` : null, fin(pe) && pe > 0 ? `P/E ${r0(pe)}` : null, fin(peg) ? `P/E ÷ ${guidedP.length ? 'guided' : 'recent'} profit growth ${peg.toFixed(2)}` : null, rw?.rewarded ? `already rewarded: ${rw.why}` : null].filter(Boolean).join('; ');
    if (rw?.rewarded) add('valuation', 'FAIL', bits);
    else if (fin(cap) && cap <= smallIN && ((fin(peg) && peg <= 1) || (fin(pe) && pe > 0 && pe <= 30))) add('valuation', 'PASS', bits);
    else if (fin(cap) && cap <= midIN && ((fin(peg) && peg <= 1.5) || (fin(pe) && pe > 0 && pe <= 45) || !fin(pe))) add('valuation', 'PARTIAL', bits);
    else if (fin(cap)) add('valuation', 'NONE', bits);
    else add('valuation', 'NONE', 'market value not known');
  }

  // ── score ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  let score = traits.reduce((s, t) => s + t.points, 0);
  const st = (id: CupidTraitId) => traits.find((t) => t.id === id)!.state;
  const ev = (id: CupidTraitId) => st(id) === 'PASS' || st(id) === 'PARTIAL';
  const demand = DEMAND.filter(ev), supply = SUPPLY.filter(ev);
  const engines = traits.filter((t) => t.state === 'PASS' || t.state === 'PARTIAL').length;
  const demandPass = DEMAND.some((id) => st(id) === 'PASS'), supplyPass = SUPPLY.some((id) => st(id) === 'PASS');
  const converging = demandPass && supplyPass && demand.length + supply.length >= 3;
  const caps: string[] = [];
  if (converging) { const bonus = demand.length + supply.length >= 5 ? 10 : 6; score += bonus; caps.push(`+${bonus} demand and capacity converging (${[...demand, ...supply].length} engines) — the Cupid pattern`); }
  // proof: results accelerating
  let proof: NextCupid['proof'];
  const accel = fin(qSales) && qSales >= 25 && fin(qProfit) && qProfit >= qSales;
  if (accel) proof = { state: 'PROVEN', why: `latest quarter sales ${pctS(qSales as number)}, profit ${pctS(qProfit as number)} — the plan is showing in the results` };
  else if (fin(qSales) && qSales >= 15) proof = { state: 'EARLY', why: `latest quarter sales ${pctS(qSales)}${fin(qProfit) ? `, ${profitWord(qProfit)}` : ''} — growing, not yet the step-up` };
  else if (fin(qSales)) proof = { state: 'NONE', why: `latest quarter sales ${pctS(qSales)} — the results do not show the change yet` };
  else proof = { state: 'NOT_KNOWN', why: 'latest quarter figures not known' };
  if (proof.state === 'EARLY' && score > 72) { score = 72; caps.push('results growing but not yet accelerating — capped at 72'); }
  if ((proof.state === 'NONE' || proof.state === 'NOT_KNOWN') && score > 65) { score = 65; caps.push('no results acceleration yet — a story until a quarter shows it (capped at 65)'); }
  const lossNow = (fin(qProfit) && fin(qs[qs.length - 1]?.np) && (qs[qs.length - 1].np as number) < 0) || (fin((snap as any).nmTTM) && (snap as any).nmTTM < 0);
  if (lossNow && score > 50) { score = 50; caps.push('loss-making — capped at 50 (Cupid was already profitable)'); }
  if (fin(qSales) && qSales < 0 && score > 40) { score = 40; caps.push(`sales falling (${pctS(qSales)}) — capped at 40`); }
  if (st('guidance') === 'FAIL' && score > 45) { score = 45; caps.push('guidance cut — capped at 45'); }
  if (engines < 3 && score > 55) { score = 55; caps.push(`only ${engines} growth engine${engines === 1 ? '' : 's'} with evidence — capped at 55`); }
  const cap = b.marketCap;
  if (fin(cap) && cap >= (m === 'IN' ? 30_000 : 10_000) && score > 45) { score = 45; caps.push('large company — capped at 45 (Cupid started at ≈ ₹1,700 Cr)'); }
  else if (fin(cap) && cap >= (m === 'IN' ? 15_000 : 4_000) && score > 60) { score = 60; caps.push('already mid-sized — capped at 60'); }
  if (fin(salesYear) && salesYear < (m === 'IN' ? 25 : 10) && score > 60) { score = 60; caps.push('very small existing business — capped at 60'); }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const reasons = [
    ...traits.filter((t) => t.state === 'PASS').sort((a, b2) => b2.weight - a.weight).slice(0, 4).map((t) => `✓ ${t.name}: ${t.why}`),
    ...traits.filter((t) => t.state === 'FAIL').map((t) => `✗ ${t.name}: ${t.why}`),
  ];
  return { v: CUPID_VERSION, score, verdict: verdictOf(score, converging, proof.state), traits, engines, demand, supply, converging, proof, caps, reasons, quarter: (snap as any).q ?? (qs.length ? qs[qs.length - 1].label : null) };
}

export function verdictOf(s: number, converging: boolean, proof: NextCupid['proof']['state']): string {
  if (s >= 80) return 'Strong Cupid pattern — demand, capacity and results all moving together';
  if (s >= 65) return converging ? (proof === 'PROVEN' ? 'Cupid pattern forming — engines converging and results confirming' : 'Cupid pattern forming — engines converging, results still to confirm') : 'Several Cupid traits — watch for convergence';
  if (s >= 50) return 'Some Cupid traits — not converging yet';
  if (s >= 30) return 'Few Cupid traits';
  return 'No Cupid pattern';
}

/** India quarterly figures from the stored screener.in page (oldest first). */
export function quartersFromInRaw(raw: any): CupidQuarter[] {
  const Q = raw?.T?.q;
  if (!Q || !Array.isArray(Q.headers)) return [];
  const rows: Record<string, (number | null)[]> = Q.rows || {};
  const find = (...ls: string[]) => { for (const l of ls) { const k = Object.keys(rows).find((x) => x.replace(/\+$/, '').replace(/\s+/g, ' ').trim().toLowerCase() === l); if (k) return rows[k]; } return null; };
  const s = find('sales', 'revenue'), op = find('operating profit', 'financing profit'), np = find('net profit');
  const out: CupidQuarter[] = [];
  Q.headers.forEach((h: string, i: number) => {
    if (!/^[A-Z][a-z]{2} \d{4}/.test(String(h || '').trim())) return;
    const v = (r: (number | null)[] | null) => { const x = r?.[i]; return fin(x) ? x : null; };
    out.push({ label: String(h).trim(), sales: v(s), op: v(op), np: v(np) });
  });
  return out;
}
