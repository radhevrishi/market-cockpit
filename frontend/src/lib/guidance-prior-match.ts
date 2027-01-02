// zzz881 — is a figure from an EARLIER company document really the same guidance as the new one?
// Rishi saw India "raises" that were not raises: industry demand vs company guide (ACC, Rallis), a segment vs the whole company
// (EFC D&B segment, Viviana EPC, CMS services, Rupa e-commerce, Chola LAP), deposits vs advances (Punjab & Sind), maintenance
// capex read as free cash flow (Siyaram), a reported quarter read as guidance (Ujjivan, Chola), a misprint correction (Filatex),
// and figures whose sentence names no measure at all (TARIL "20%, 21%", Banswara "10.5% - 11%").
// An earlier-document figure is used as the "old guidance" only when none of these apply AND the new range sits fully above it.
// Pure: no fetch.

const INDUSTRY = /\b(industry|sector|cement demand|demand is expected|market (?:is|may|will|should)|consensus|the economy|gdp|agrochemicals are expected)\b/i;
const OWN_VS_INDUSTRY = /\b(surpass|outpace|outperform|beat|ahead of|faster than)\b[^.]{0,30}\b(industry|sector|market)\b/i;
const FIRST_PERSON = /\b(we|our|us)\b/i;
const CORRECTION = /\b(misprint|typo|never (?:given|said|guided)|wrongly (?:stated|printed)|clarif(?:y|ication))\b/i;
const QUARTER_ACTUAL = /\b(Q[1-4]|first quarter|second quarter|third quarter|fourth quarter|H1|first half)\b/i;
const ACTUAL_VERB = /\b(year[- ]on[- ]year|y-o-y|yoy|up \d|reported|reporting|delivered|achieved|clocked|recorded|testament|grew)\b/i;
const FUTURE = /\b(expect|target|guid|aim|will|project|estimat|outlook|plan|envisag|confident of|on track)\w*/i;
const COMPANY_LEVEL = /\b(total|consolidated|overall|company[- ]level|including)\b/i;
const SEGMENT = /\b(segment|division|vertical|subsidiar(?:y|ies)|business unit|plant|facility|domestic|exports?|e-?commerce|LAP|EPC|services revenue|retail project|maintenance|channel|D&B|standalone|geograph\w*)\b/i;
// zzz926: a region named as the subject of the figure ("India would be around ₹3,800 crores", "Saudi will be ₹1,200 crores", "our
// international business") is one part of the company (MAN Industries: the India part read as the company's FY27 revenue).
export const GEO_PART = /\b(?:india|indian operations|saudi(?: arabia)?|ksa|uae|gcc|middle east|usa|uk|europe|africa|latam|china|international|overseas)\s+(?:would|will|should|could|is expected to|is likely to)\s+(?:be|do|contribute|grow)\b|\b(?:international|overseas|export)\s+(?:business|operations|revenue|sales)\b/i;
const SUBJECTS: Array<[string, RegExp]> = [
  ['deposit', /\bdeposits?\b/i], ['advances', /\b(advances|loan book|loans?|credit growth)\b/i], ['aum', /\b(aum|assets under management)\b/i],
  ['disbursement', /\bdisburse\w*/i], ['capex', /\b(capex|capital expenditure)\b/i], ['revenue', /\b(revenue|sales|top ?line|turnover|income from operations)\b/i],
  ['ebitda', /\bebitda\b(?!\s*margin)/i], ['margin', /\bmargins?\b/i], ['pat', /\b(pat|net profit|profit after tax|bottom ?line|earnings)\b/i],
  ['volume', /\bvolumes?\b/i], ['fcf', /\bfree cash\b/i],
];
const GENERIC = /\b(grow|growth)\b/i;

function subjects(raw: string): Set<string> { const s = new Set<string>(); for (const [k, re] of SUBJECTS) if (re.test(raw)) s.add(k); return s; }
function stripMarker(raw: string): string { return raw.replace(/\(earlier guidance:[^)]*\)/i, '').trim(); }

export function isEarlierDocPoint(p: { raw?: string | null } | null | undefined): boolean { return String(p?.raw || '').includes('(earlier guidance:'); }

/** Why the earlier-document figure must NOT be used as the old guidance (null = it may be used). */
export function earlierPriorMismatch(prior: { raw?: string | null; high?: number | null; low?: number | null }, after: { raw?: string | null; low?: number | null; high?: number | null }, metric: string): string | null {
  const b = stripMarker(String(prior.raw || '')), a = String(after.raw || '');
  if (!b || !a) return 'one of the two sentences is missing';
  for (const [side, t] of [['old', b], ['new', a]] as const) {
    if (INDUSTRY.test(t) && !(FIRST_PERSON.test(t) && OWN_VS_INDUSTRY.test(t))) return `the ${side} figure is about the industry, not the company`;
    if (CORRECTION.test(t)) return `the ${side} sentence corrects a misprint; it is not a new guide`;
  }
  if (QUARTER_ACTUAL.test(a) && ACTUAL_VERB.test(a) && !FUTURE.test(a)) return 'the new figure is a reported quarter, not guidance';
  const segB = SEGMENT.test(b) || GEO_PART.test(b), segA = SEGMENT.test(a) || GEO_PART.test(a);
  if (segB !== segA) return `a ${segB ? 'segment (old)' : 'segment (new)'} figure is compared with a company figure`;
  if (segB && segA && (COMPANY_LEVEL.test(a) !== COMPANY_LEVEL.test(b))) return 'a segment figure is compared with a company total';
  const sb = subjects(b), sa = subjects(a);
  if (!sb.size && !GENERIC.test(b)) return 'the old sentence does not say which measure it is';
  if (!sa.size && !GENERIC.test(a)) return 'the new sentence does not say which measure it is';
  if (sb.size && sa.size && ![...sb].some((x) => sa.has(x))) return `different measures (${[...sb].join('/')} vs ${[...sa].join('/')})`;
  if (metric === 'FCF' && (sb.has('capex') || sa.has('capex')) && !(sb.has('fcf') && sa.has('fcf'))) return 'capital spending is not free cash flow';
  // A RAISE against an earlier document must move the WHOLE range up: both ends higher (20–25% → 25–30%, ₹1,500 → ₹1,600 Cr) or the new
  // floor above the old ceiling. zzz926: before, only "floor above the old ceiling" counted, so the usual India raise (20–25% → 25–30%)
  // was thrown away while any lower figure still counted as a cut — India showed 13 cuts, 51 reiterations and 0 raises in 120 days.
  // A narrowed range (low end up, top end the same or lower: 20–24% → 22–24%) is still not a raise. Equal / lower figures are kept.
  const midB = prior.low != null && prior.high != null ? (prior.low + prior.high) / 2 : null, midA = after.low != null && after.high != null ? (after.low + after.high) / 2 : null;
  if (midB != null && midA != null && midA > midB && prior.high != null && prior.low != null && after.low != null && after.high != null
    && !(after.low > prior.high) && !(after.low > prior.low && after.high > prior.high)) return 'the new range overlaps the old one (narrowed, not raised)';
  return null;
}

// ── zzz881: the same scope check for the 30%+ growth ranking (Rishi: EFC's "+50%" is the D&B segment, Epigral's "~70%" is a
// segment's share of revenue, Kisssht's "+61%" is last year's reported AUM). Such a point stays in the universe browser but is
// never ranked as company growth.
const COMPANY_WIDE = /\b(consolidated|consol|overall|total (?:revenue|income|turnover|business)|company[- ]level|top ?line|the company)\b/i;
const PART_SCOPE = new RegExp([
  String.raw`\b(?:the|our|this|its|their)\s+(?!overall|total|entire|whole|core|own|existing|current|underlying)[A-Za-z&/-]+(?:\s+[A-Za-z&/-]+)?\s+(?:business|segment|division|vertical|portfolio)\b`,
  String.raw`\b[A-Za-z&/-]+\s+segment\b`, String.raw`\bsegments?\b`, String.raw`\bdivision\b`, String.raw`\bvertical\b`, String.raw`\bsubsidiar(?:y|ies)\b`,
  String.raw`\bexports?\b`, String.raw`\bdomestic (?:business|growth|revenue|sales|market)\b`, String.raw`\be-?commerce\b`, String.raw`\bchannel partners?\b`,
  String.raw`\bwholesale\b`, String.raw`\bplants?\b`, String.raw`\bfacilit(?:y|ies)\b`, String.raw`\bincremental\b`, String.raw`\bas far as [\w\s]{1,30} (?:is|are) concerned\b`,
  String.raw`\bwill get executed\b`,
].join('|'), 'i');
const SHARE_OF = /\d+(?:\.\d+)?\s*%\s+(?:of\s+(?:our\s+|the\s+)?(?:total\s+)?(?:revenue|sales|turnover)|visibility)\b/i;
const COMPANY_GROWTH = /\b(revenue|sales|top ?line|turnover)\s+(?:growth|guidance|outlook|guide|target|of\s+(?:about\s+|around\s+|approximately\s+|~\s*)?[₹$\d])/i;
const PAST_ACTUAL = /\b(expanded|rose|rises|grew|reported|reports|delivered|clocked|recorded|was up|were up)\b/i;
const YOY = /\b(yoy|y-o-y|year[- ]on[- ]year|year over year|year-over-year)\b/i;
const NOT_REVENUE = /\b(volumes?|average value|realis|realiz|average selling price|asp)\b/i;
const REVENUE_WORD = /\b(revenue|sales|top ?line|turnover|income)\b/i;

// zzz925 — three more ways a figure that is not company growth reached the 30%+ list (owner's page, 6 Oct):
//   • Gogo "+84%": "revenue … split ~84% service revenue and ~16% equipment revenue" — a MIX of revenue, not growth;
//   • Kodiak "+69–70.5%": "69.0 | % | 70.5 | %" — a table cell (a margin) with no growth word and no measure named;
//   • Modine "+60–80%": "Data Centers +60% to +80%" — one end market named in front of the figure, not the company.
const GROWTH_WORD = /\b(grow|grows|growing|growth|grew|increase[sd]?|increasing|rise|rising|up|higher|expand(?:s|ing)?|expansion|jump|surge|yoy|y-o-y|y\/y|year[- ]on[- ]year|year[- ]over[- ]year|cagr|double|doubling|triple|tripling|compared|versus|vs)\b|\+\s?\d/i;
const MIX_CUE = /\b(split|mix|share of|contribution|contribute[sd]?|comprise[sd]?)\b|\|/i;
const MARGIN_ONLY = /\bmargins?\b/i;
/** A capitalised name in front of the figure: "Data Centers +60% to +80%", "Commercial HVAC: 30%". */
const LEADING_NAME = /^\s*([A-Z][A-Za-z&/-]+(?:\s+[A-Z][A-Za-z&/-]+){0,3})\s*[:\-–—]?\s*(?:up\s+|~\s*|\+\s*)?\d/;
const NOT_A_PART = /^(?:(?:FY|CY|Q[1-4]|H[12])\S*|Fiscal|Full|Year|Annual|Total|Overall|Consolidated|Company|Group|Revenues?|Net|Sales|Turnover|Top|Guidance|Outlook|Expected|Expect|We|Our|The|For|In|Approximately|About|Around|Over|Growth|Organic|Reported|Adjusted|EBITDA|EPS|PAT|Profit|Income|Operating|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*$/i;

const PAST_YEARS = /\b(?:grew|grown|increased|expanded|multiplied|scaled)\b(?:[^.;]|\.\d){0,70}\b(?:over|in|during|across)\s+(?:the\s+)?(?:(?:last|past|previous)\s+)?(?:\d+|two|three|four|five|six|seven|ten)\s+years?\b/i;
const AHEAD = /\b(?:will|expect\w*|target\w*|guid\w*|aim\w*|plan\w*|next|coming|by (?:FY|20)|going forward|aspir\w*|should|continue|vision|to (?:grow|reach|double))\b/i;
const MARKET_GROWS = /\b(?:market|industry|sector)\b(?:\s+(?:itself|as a whole|size))?\s+(?:(?:is|are|will|would|should|can|has been|also|likely|expected|projected|estimated|poised|set|to|be|keep|continue\w*|roughly|currently|now|about|still)\s+)*(?:grow\w*|expand\w*)\b/i;
const OWN_GROWTH = /\b(?:we|our (?:company|revenue|sales|top ?line|growth|business)|the company|company'?s)\b[^.;]{0,80}\b(?:grow\w*|growth|increase|guid\w*|target\w*|double\w*|outperform\w*)\b/i;

/** Why a guidance point must not be ranked as company-wide growth (null = fine). `company` (optional): its own name is never "a part". */
/** zzz1223 — a guided figure that is not a target for the year (owner's focus list, 3 Nov): a capacity / "potential" figure
 *  (Solex "revenue potential of ₹4,500 Cr", Trualt "full utilisation would give ₹4,000 Cr"), a run-rate (Novartis "annualised run
 *  rate ~₹650 Cr"), a what-if ("assuming 1 GW fetches ₹2,000 Cr"), collections / pre-sales for revenue (Prestige "residential
 *  collection ₹21,000 Cr"), growth that includes a merger ("₹325 Cr by FY27 post merger"), or — for growth WE worked out — a sentence
 *  that names no year with a 150%+ result (Mahindra Lifespace "revenues 5,000–6,000 Cr and PAT ~1,500 Cr" read as FY27 = +403%). Shown, never ranked. Pure. */
export function growthStatementHold(statement: string | null | undefined, family: string, workedGrowthPct: number | null): string | null {
  const t = String(statement || '').replace(/\s+/g, ' ');
  if (!t) return null;
  if (/\b(?:revenue|turnover|sales|top ?line) potential\b|\bpotential (?:revenue|turnover|sales|top ?line)\b|\bfull(?: capacity)? utili[sz]ation\b|\bat full capacity\b|\bpeak (?:revenue|sales|turnover)\b|\bpotential (?:could|would) be\b|\bpotential revenue could\b/i.test(t))
    return 'a capacity / potential figure, not a target for the year';
  if (/\brun[- ]?rate\b|\bannuali[sz]ed\b|\bexit(?:ing)? (?:at|rate)\b/i.test(t)) return 'a run-rate, not a full-year target';
  if (/\bassum(?:e|ing)\b|\bif (?:we|the|all|it)\b|\bin (?:a|the) best case\b/i.test(t)) return 'a what-if figure, not a target';
  if (family === 'REVENUE' && /\b(?:collections?|pre-?sales|sales bookings|bookings|gross development value|\bGDV\b)\b/i.test(t) && !/\brevenue (?:from operations|recognition|of)\b/i.test(t))
    return 'collections / pre-sales, not revenue';
  if (/\bpost[- ](?:merger|acquisition|amalgamation)\b|\bincluding (?:the )?(?:acquisition|merger|acquired)\b|\bwith (?:the )?(?:acquisition|merger) of\b/i.test(t))
    return 'includes a merger / acquisition — not the same business growing';
  // zzz1439 — Salzer: "In EV space, through …, our associate company, we have sold …" was read as the whole company doubling
  if (/\b(?:our|an|the) associate compan(?:y|ies)\b/i.test(t) && !/\bconsolidated\b/i.test(t)) return 'about an associate company, not the company itself';
  if (family === 'REVENUE' && /\bpipeline\b/i.test(t) && !/\b(?:revenues?|turnover|sales|top ?line|income)\b/i.test(t)) return 'an order pipeline, not sales';
  // zzz1440 — KEI: "grow more than 20% in next 2 to 3 years" — a year or altogether? The words do not say; as a total it is 6–9% a year
  if (family === 'REVENUE' && workedGrowthPct != null && workedGrowthPct < 10 && /\bgrow\w*[^.;]{0,40}\d\s*(?:%|per ?cent)[^.;]{0,12}\b(?:in|over|within) (?:the )?next\b[^.;]{0,20}\byears\b/i.test(t)) return 'the words do not say whether this is a year or altogether';
  // zzz1445 — Power Mech: "Revenue grew ~3.2x over five years" (history shown as a plan); Bosch, Orient Cable: the growth of their market
  if (PAST_YEARS.test(t) && !AHEAD.test(t)) return 'growth of past years, not guidance';
  if (family === 'REVENUE' && MARKET_GROWS.test(t) && !OWN_GROWTH.test(t)) return 'growth of the market, not of the company';
  if (family === 'REVENUE' && /\bas (?:overall )?exports\b|\btotal export (?:sales|revenue)\b|\bexports? (?:will|to|should|would) (?:grow|increase)\b/i.test(t)) return 'exports only, not all sales';
  // a slide row ("Revenue from Operation ₹875 – 910 Cr") takes its year from the slide; only a very large worked-out jump needs the year in the sentence
  if (workedGrowthPct != null && workedGrowthPct >= 150 && !/\bFY ?'?\d{2}\b|\b(?:19|20)\d{2}\b|\b(?:this|next|current|coming|following) (?:financial )?year\b|\bper (?:year|annum)\b|\bannual\b|\byear\b|\bquarter\b|\bQ[1-4]\b|\b'\d{2}\b|\bH[12]\b/i.test(t))
    return 'the sentence names no year — the year was assumed, so the growth worked out from it is not used';
  return null;
}

/**
 * zzz1265 — the SOURCE LABEL of a figure says what it measures, and it can disagree with the family the row was filed under.
 * Live cases (11 Nov): Kontoor "Adjusted gross margin from continuing operations" filed as EBITDA growth +350–370% (basis
 * points read as percent — it ranked first); V2 Retail "Gross margin" filed as revenue +50%; Clean Science "HALS share of
 * company revenue"; Dhanuka "Dahej_site_revenue_guidance"; AAR "sales pro forma increase". A margin, a share, one site /
 * segment or a pro-forma figure is never ranked as company growth. Pure.
 */
export function growthLabelHold(label: string | null | undefined, family: string): string | null {
  const l = String(label || '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!l) return null;
  if (/\bmargins?\b/i.test(l) && !/\bgrowth\b/i.test(l)) return `the source figure is a margin (“${l.slice(0, 60)}”), not ${family === 'REVENUE' ? 'revenue' : 'profit'} growth`;
  if (/\bshare of\b|\bmix\b|\bcontribution\b/i.test(l)) return `the source figure is a share of the business (“${l.slice(0, 60)}”), not growth`;
  if (/\b(?:site|plant|segment|division|vertical|subsidiary)\b/i.test(l) && !/\b(?:company|consolidated|group|total|overall)\b/i.test(l)) return `one part of the company (“${l.slice(0, 60)}”), not the whole company`;
  if (/\bpro[ -]?forma\b/i.test(l)) return 'a pro-forma figure (includes a deal), not the same business growing';
  return null;
}

// Run this on the issuer's wording too. Saved extractors may already have
// sorted the endpoints, losing the fact that the source itself was ambiguous.
export function ambiguousGrowthWording(statement:string|null|undefined,family:string):string|null {
  const t=String(statement||'').replace(/\s+/g,' ').trim();
  if(!t)return null;
  if(/\b(?:our|the company['’]s) (?:long[- ]term )?(?:ambition|aspiration) is to (?:achieve|reach|grow|deliver|cross|become)\b/i.test(t)
    && !/\b(?:guid(?:e|ing|ance)|reaffirm|reiterate|reiterating)\b/i.test(t))
    return 'Management calls this an ambition. Check for a separate, dated forecast.';
  const ranges=/\b(?:between\s+)?(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent)?\s*(?:to|and|[-–—])\s*(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent\b)/gi;
  for(const match of t.matchAll(ranges)){
    const before=t.slice(0,match.index);
    if(+match[1]<=+match[2]||/\bfrom\s*$/i.test(before)||(/\band\b/i.test(match[0])&&!/^between\b/i.test(match[0])))continue;
    if(/^between\b/i.test(match[0])||/\b(?:range|growth|grow|guidance|target)(?:\s+(?:of|at|around|about|is|by|in|the|to)){0,4}\s*$/i.test(before))
      return 'The stated percentage range is in descending order. Confirm both endpoints with management.';
  }
  if(/\byou (?:are|were) (?:aspiring|targeting|expecting|guiding)\b[^.!?]{0,80}\d\s*(?:%|per ?cent)/i.test(t)
    && !/\b(?:we|our|yes|correct|confirmed)\b/i.test(t))
    return 'The excerpt addresses management in the second person. Confirm the target in its response.';
  if(family!=='REVENUE'&&family!=='REVENUE_GROWTH')return null;
  if(/\b(?:deliver|dispatch|sell|ship|produce)\s+(?:about\s+|around\s+)?[\d,]+(?:\s*(?:to|[-–])\s*[\d,]+)?\s+(?:machines|vehicles|units|tonnes|pieces)\b/i.test(t)
    &&!REVENUE_WORD.test(t))
    return 'The quantity relates to units. Check for revenue growth on the same basis.';
  if(/\b(?:grew|increased|rose|expanded)\s+(?:at|by)\s+(?:about\s+|around\s+)?\d+(?:\.\d+)?\s*(?:%|per ?cent)/i.test(t)
    && !FUTURE.test(t))
    return 'Reported growth is an outcome. Verify a separate forward target.';
  if(/\b(?:non[- ]?MF (?:business|revenue)|other business category|growth in (?:the )?HPC\b)/i.test(t)
    && !/\b(?:consolidated|company[- ]wide|total company|overall company)\s+(?:revenue|sales|growth)/i.test(t))
    return 'A business category has its own outlook. Verify consolidated sales growth.';
  if(/\b(?:just to clarify|to confirm my understanding|my question is)\b[^?.]{0,80}\b(?:guidance|target|guiding)\b/i.test(t))
    return 'A participant is checking the target. Verify the management response before using it.';

  if(/\b(?:this|the current|the coming) year to be (?:about |around )?\d+(?:\.\d+)?\s*(?:%|per ?cent) (?:higher|lower) than\b/i.test(t)
    && !/\b(?:revenues?|sales|turnover|top[- ]?line)\b/i.test(t))
    return 'This year-on-year claim does not identify company revenue as the measure.';
  if(/\b(?:division|segment|vertical)\b/i.test(t)&&/\b(?:aspiration|growth pattern|growth for (?:the )?current year)\b/i.test(t)
    && !/\b(?:consolidated|company[- ]wide|overall (?:revenue|sales)|group (?:revenue|sales))\b/i.test(t))
    return 'The growth outlook refers to a business division. Company-wide revenue growth is unconfirmed.';
  if(/\b(?:growth pattern|as of now|aspiration there|closer to a?)\b/i.test(t)&&/\d\s*(?:%|per ?cent)\s*(?:of )?growth\b/i.test(t)
    && !/\b(?:revenues?|sales|turnover|top[- ]?line|overall|company[- ]wide|consolidated)\b/i.test(t))
    return 'The excerpt does not identify a company-wide revenue target. Check the surrounding discussion.';
  return null;
}

export function growthScopeIssue(statement: string | null | undefined, family: string, company?: string | null): string | null {
  const t = String(statement || '');
  if (!t) return null;
  const issue=ambiguousGrowthWording(t,family);
  if(issue)return issue;
  if (!GROWTH_WORD.test(t) && (MIX_CUE.test(t) || (MARGIN_ONLY.test(t) && !REVENUE_WORD.test(t)))) return /\|/.test(t) && !/[a-z]{3,}/i.test(t.replace(/\|/g, ' ')) ? 'a table figure with no measure named, not growth' : 'a share / mix / margin figure, not growth';
  const lead = LEADING_NAME.exec(t);
  if (lead && !REVENUE_WORD.test(t) && !COMPANY_WIDE.test(t)) {
    const own = String(company || '').toLowerCase();
    const words = lead[1].split(/\s+/).filter((w) => !NOT_A_PART.test(w));
    if (words.length && !words.every((w) => own.includes(w.toLowerCase()))) return `one part of the company (${lead[1].trim()}), not the whole company`;
  }
  if (PAST_ACTUAL.test(t) && YOY.test(t) && !FUTURE.test(t)) return 'a reported result, not guidance';
  if (CORRECTION.test(t)) return 'a correction, not new guidance';
  if (INDUSTRY.test(t) && !FIRST_PERSON.test(t)) return 'about the industry, not the company';
  // a company-wide revenue statement said FIRST ("revenue growth of 87% … with the semiconductor segment at 300%") governs the sentence
  const cg = COMPANY_GROWTH.exec(t), ps = PART_SCOPE.exec(t);
  const companyFirst = !!cg && (!ps || cg.index < ps.index);
  if (SHARE_OF.test(t) && !cg) return 'a share of revenue or order visibility, not growth';
  if (ps && !COMPANY_WIDE.test(t) && !companyFirst) return 'one segment / plant / channel, not the whole company';
  if (GEO_PART.test(t) && !COMPANY_WIDE.test(t) && !companyFirst) return 'one region of the company, not the whole company';
  if (family === 'REVENUE' && NOT_REVENUE.test(t) && !REVENUE_WORD.test(t)) return 'volume or price, not revenue';
  return null;
}
