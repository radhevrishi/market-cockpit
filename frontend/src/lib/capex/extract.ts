// zzz1310c — CAPEX NEWS: read the capex facts out of one piece of text (an exchange filing's subject + detail line, a news
// headline + summary, a concall sentence, a PDF excerpt). Pure, no network. Rules only — no AI.
//
// What it reads (each one null / empty when the text does not say it — never guessed):
//   amount        ₹ crore (India) or $ million (USA), only from a sentence that is about the capex itself
//   capacity      from → to (or "adding X"), with its unit; "doubling" = 2×
//   product       what the plant will make ("for manufacturing of washing machines")
//   kind          NEW_PRODUCT (new product / segment / integration step) · EXPANSION (more of the same) · MAINTENANCE
//                 (replacement, modernisation, captive solar) · UNKNOWN
//   stage         ANNOUNCED · BOARD_APPROVED · LAND · UNDER_CONSTRUCTION · COMMISSIONED · RAMPING
//   funding       INTERNAL (internal accruals) · DEBT · EQUITY (QIP / preferential / rights / warrants / IPO money)
//   commissioning the target date or period when stated ("by Q2 FY28")
//   delay         the text says the project slipped
//   demand        words that show demand (orders, customers, high utilisation)

export type CapexStage = 'ANNOUNCED' | 'BOARD_APPROVED' | 'LAND' | 'UNDER_CONSTRUCTION' | 'COMMISSIONED' | 'RAMPING';
export type CapexKind = 'NEW_PRODUCT' | 'EXPANSION' | 'MAINTENANCE' | 'UNKNOWN';
export type CapexFunding = 'INTERNAL' | 'DEBT' | 'EQUITY';
export type CapexMarket = 'IN' | 'US';

export const STAGE_ORDER: CapexStage[] = ['ANNOUNCED', 'BOARD_APPROVED', 'LAND', 'UNDER_CONSTRUCTION', 'COMMISSIONED', 'RAMPING'];
export const STAGE_WORD: Record<CapexStage, string> = {
  ANNOUNCED: 'Announced', BOARD_APPROVED: 'Board approved', LAND: 'Land bought / allotted',
  UNDER_CONSTRUCTION: 'Under construction', COMMISSIONED: 'Commissioned', RAMPING: 'Ramping up',
};
export const stageRank = (s: CapexStage) => STAGE_ORDER.indexOf(s);

export interface CapexFacts {
  amount: number | null;            // ₹ crore (IN) or $ million (US)
  amountUnit: 'INR_CR' | 'USD_M' | null;
  capFrom: number | null; capTo: number | null; capAdd: number | null; capUnit: string | null;
  /** capacity after ÷ before (2 = doubling), when the text gives it */
  capRatio: number | null;
  product: string | null;
  location: string | null;
  kind: CapexKind;
  kindWhy: string | null;
  stage: CapexStage;
  /** the stage words are about the future ("expected to commence") — the stage is a plan, not done */
  planned: boolean;
  funding: CapexFunding[];
  commissioning: string | null;
  delay: boolean;
  demand: string[];
  utilisation: number | null;
}

// ── is this text about the company's own capex? ────────────────────────────────────────────────────────────────────────
const CAPEX_RE = /\bcapex\b|capital\s+expenditure|\bnew\s+(?:manufacturing\s+|production\s+)?(?:plant|facility|factory|unit|line|production\s+line|campus|fab)\b|greenfield|brownfield|capacity\s+(?:expansion|addition|enhancement|augmentation|increase)|(?:expand|expands|expanded|expanding|enhance|enhances|enhanced|enhancing|increase|increases|increased|double|doubles|doubled|doubling|triple|tripled|add|adds|added|adding)\s+(?:its\s+|the\s+|our\s+)?(?:manufacturing\s+|production\s+|installed\s+)?capacity|commercial\s+production|commission(?:ed|ing)\b|trial\s+(?:production|run)s?|set(?:ting)?\s+up\s+(?:of\s+)?(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:manufacturing\s+|production\s+)?(?:plant|facility|unit|factory)|bhoomi\s+pujan|ground[- ]?breaking|foundation\s+stone|breaks?\s+ground|broke\s+ground|land\s+(?:acquisition|allotment|allotted|purchase|parcel)|acquired?\s+(?:a\s+)?land|debottleneck\w*|(?:invest|investing|invests|investment\s+of)\b[^.]{0,60}\b(?:plant|facility|factory|capacity|expansion|manufacturing)/i;
// the company is the CONTRACTOR (an order to build someone else's plant) — that is an order, not its capex
const ORDER_RE = /\b(?:order|orders|contract|letter\s+of\s+(?:award|intent|acceptance)|\bLoA\b|\bLoI\b|work\s+order|purchase\s+order|L1\s+bidder|EPC\s+contract|bagging|bagged)\b/i;
const OWN_CAPEX_RE = /\bcapex\b|capital\s+expenditure|board\s+(?:of\s+directors\s+)?(?:has\s+)?approv|its\s+(?:new|own)\s+(?:plant|facility|unit)|our\s+(?:new\s+)?(?:plant|facility)|(?:own|captive)\s+capacity|(?:expand|enhance|increase)\w*\s+(?:its|our)\s+capacity/i;
// not capex news at all
const NOISE_RE = /\b(?:trading\s+window|postal\s+ballot|record\s+date|book\s+closure|loss\s+of\s+share\s+certificate|newspaper\s+(?:advertisement|publication)|ESOP|employee\s+stock|scrutini[sz]er|voting\s+results|annual\s+general\s+meeting|AGM\b|credit\s+rating|financial\s+results\s+for\s+the\s+(?:quarter|year)|outcome\s+of\s+board\s+meeting\s+held\s+.{0,40}(?:results|dividend)$)/i;

/** Is the text about the company putting money into plant / capacity (its own)? */
export function isCapexText(text: string): boolean {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (t.length < 12 || !CAPEX_RE.test(t)) return false;
  if (NOISE_RE.test(t) && !/\bcapex\b|capital\s+expenditure|commercial\s+production|capacity\s+(?:expansion|addition)/i.test(t)) return false;
  if (ORDER_RE.test(t) && !OWN_CAPEX_RE.test(t)) return false;
  return true;
}

// ── money ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const NUM = String.raw`(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const INR_RE = new RegExp(String.raw`(?:₹|\bRs\.?|\bINR|\bRupees)\s*` + NUM + String.raw`\s*(crores?|cr\b|lakhs?|lacs?|billion|bn\b|million|mn\b)?`, 'gi');
const INR_AFTER_RE = new RegExp(NUM + String.raw`\s*(crores?|cr\b)`, 'gi');
const USD_RE = new RegExp(String.raw`(?:US\s?\$|\$|\bUSD\s?)\s*` + NUM + String.raw`\s*(billion|bn\b|million|mn\b|m\b|b\b)?`, 'gi');
const num = (s: string) => Number(String(s).replace(/,/g, ''));

/** ₹ crore of one money phrase (India). */
function inrToCr(v: number, unit: string | undefined): number | null {
  const u = (unit || '').toLowerCase();
  if (/^cr/.test(u)) return v;
  if (/^la/.test(u)) return v / 100;
  if (/^b/.test(u)) return v * 100;
  if (/^m/.test(u)) return v / 10;
  return null;   // a bare "Rs 500" is not a capex amount
}
function usdToM(v: number, unit: string | undefined): number | null {
  const u = (unit || '').toLowerCase();
  if (/^b/.test(u)) return v * 1000;
  if (/^m/.test(u)) return v;
  return v >= 1_000_000 ? v / 1_000_000 : null;
}


function sentences(t: string): string[] {
  return t.split(/(?<=[.;!?])\s+(?=[A-Z(₹$])|\n+/).map((s) => s.trim()).filter(Boolean);
}

/** The capex amount: the largest money figure in a sentence that is about the capex (never an order / revenue figure). */
export function capexAmount(text: string, market: CapexMarket, usdInrCrPerM = 9.6): { amount: number | null; unit: 'INR_CR' | 'USD_M' | null } {
  let best: number | null = null;
  const CAPEX_WORD = /\bcapex\b|capital\s+expenditure|invest\w*|outlay|plant|facility|factory|capacity|expansion|greenfield|brownfield|project\s+cost|cost\s+of\s+(?:the\s+)?project|\bline\b|\bunit\b|campus/gi;
  const OTHER_MONEY = /\b(?:order|orders|contract|revenue|revenues|turnover|sales|profit|PAT|EBITDA|loss|market\s+cap\w*|valuation|dividend|buy-?back|order\s+book)\b[^.;]{0,25}$/i;
  for (const s of sentences(String(text || ''))) {
    const capexAt: number[] = [];
    for (const m of s.matchAll(CAPEX_WORD)) capexAt.push(m.index ?? 0);
    if (!capexAt.length) continue;
    const take = (idx: number, v: number | null) => {
      if (v == null || !(v > 0) || v >= 5_000_000) return;
      if (!capexAt.some((c) => Math.abs(c - idx) <= 70)) return;       // the figure must sit next to a capex word
      if (OTHER_MONEY.test(s.slice(Math.max(0, idx - 40), idx))) return;  // "revenue of Rs 900 crore" is not capex
      if (best == null || v > best) best = v;
    };
    if (market === 'IN') {
      for (const m of s.matchAll(INR_RE)) take(m.index ?? 0, inrToCr(num(m[1]), m[2]));
      for (const m of s.matchAll(INR_AFTER_RE)) take(m.index ?? 0, inrToCr(num(m[1]), m[2]));
      for (const m of s.matchAll(USD_RE)) { const v = usdToM(num(m[1]), m[2]); take(m.index ?? 0, v != null ? v * usdInrCrPerM : null); }
    } else {
      for (const m of s.matchAll(USD_RE)) take(m.index ?? 0, usdToM(num(m[1]), m[2]));
    }
  }
  if (best == null) return { amount: null, unit: null };
  return { amount: Math.round((best as number) * 10) / 10, unit: market === 'IN' ? 'INR_CR' : 'USD_M' };
}

// ── capacity ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const UNIT = String.raw`(MTPA|TPA|TPD|TPM|KTPA|tonnes?|tons?|MT\b|MW[hp]?|GW[h]?|KLPD|KL\b|litres?|liters?|lakh\s+units|million\s+units|units|pieces|pcs|sets|sq\.?\s?ft|square\s+feet|beds|rooms|MLD|MMSCMD|bpd|vehicles|cars|wafers|modules|cells|spindles|looms|kg)`;
const CAP_FROM_TO = new RegExp(String.raw`(?:capacity|production)[^.]{0,80}?from\s+` + NUM + String.raw`\s*(?:lakh\s+|million\s+)?` + UNIT + String.raw`?\s*(?:per\s+\w+\s+|\/\w+\s+|p\.?a\.?\s+)?to\s+` + NUM + String.raw`\s*(?:lakh\s+|million\s+)?` + UNIT, 'i');
const CAP_FROM_TO_LOOSE = new RegExp(String.raw`from\s+` + NUM + String.raw`\s*` + UNIT + String.raw`\s*(?:per\s+\w+\s+)?to\s+` + NUM + String.raw`\s*` + UNIT, 'i');
const CAP_ADD = new RegExp(String.raw`(?:add(?:ing|s|ed|ition\s+of)?|addition(?:al)?|new|incremental|enhance\w*\s+by|increase\w*\s+by|expand\w*\s+by)\s+(?:a\s+|an\s+)?(?:capacity\s+of\s+)?` + NUM + String.raw`\s*(?:lakh\s+|million\s+)?` + UNIT, 'i');
const CAP_OF = new RegExp(String.raw`(?:capacity\s+of|with\s+(?:a\s+)?capacity\s+of)\s+` + NUM + String.raw`\s*(?:lakh\s+|million\s+)?` + UNIT, 'i');

export function capacityOf(text: string): { from: number | null; to: number | null; add: number | null; unit: string | null; ratio: number | null } {
  const t = String(text || '');
  let m = CAP_FROM_TO.exec(t) || CAP_FROM_TO_LOOSE.exec(t);
  if (m) {
    const from = num(m[1]), to = num(m[3]);
    const unit = (m[4] || m[2] || '').trim() || null;
    if (from > 0 && to > from) return { from, to, add: to - from, unit, ratio: Math.round((to / from) * 100) / 100 };
  }
  if (/\b(?:doubl\w+)\b[^.]{0,40}\bcapacity|\bcapacity\b[^.]{0,40}\bdoubl/i.test(t)) return { from: null, to: null, add: null, unit: null, ratio: 2 };
  if (/\b(?:tripl\w+)\b[^.]{0,40}\bcapacity|\bcapacity\b[^.]{0,40}\btripl/i.test(t)) return { from: null, to: null, add: null, unit: null, ratio: 3 };
  const pct = /capacity[^.]{0,50}?(?:by|of)\s+(\d{1,3}(?:\.\d+)?)\s*%/i.exec(t) || /(\d{1,3}(?:\.\d+)?)\s*%\s+(?:increase|rise|expansion|addition)\s+in\s+(?:its\s+|the\s+)?capacity/i.exec(t);
  const add = CAP_ADD.exec(t) || CAP_OF.exec(t);
  if (pct && !/utili[sz]ation/i.test(pct[0])) {
    const p = Number(pct[1]);
    if (p > 0 && p <= 500) return { from: null, to: null, add: add ? num(add[1]) : null, unit: add ? add[2] : null, ratio: Math.round((1 + p / 100) * 100) / 100 };
  }
  if (add) return { from: null, to: null, add: num(add[1]), unit: add[2], ratio: null };
  return { from: null, to: null, add: null, unit: null, ratio: null };
}

// ── kind ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const MAINT_RE = /\bmaintenance\s+capex|\breplacement\b|\bmodernis|\bmoderniz|\brenovat|\brefurbish|\bupgradation\b|\broutine\b|\bsustaining\s+capex|\bcaptive\s+(?:solar|power)|\brooftop\s+solar|\bsolar\s+(?:power\s+)?plant\s+for\s+(?:its\s+)?own|\b\d+(?:\.\d+)?\s?MW[pP]?\s+(?:captive|rooftop)\b|\bwarehouse\b|\bcorporate\s+office|\bR&D\s+centre\b(?!.*manufactur)/i;
const NEW_RE = /\bnew\s+(?:product|products|segment|business|vertical|category|categories|technology|line\s+of\s+business)|\bforay\w*|\bentr(?:y|ies|ering)\s+into|\bdiversif\w+|\bfirst[- ]of[- ]its[- ]kind|\bfor\s+the\s+first\s+time|\bbackward\s+integrat\w+|\bforward\s+integrat\w+|\bvalue[- ]added\b|\bimport\s+substitut\w+|\bPLI\b|\bnew\s+(?:age|generation)\b|\bin[- ]house\s+manufactur\w+|\bindigeni[sz]\w+/i;
const EXPANSION_RE = /\bbrownfield|\bexpan(?:d|sion)|\bdebottleneck|\badditional\s+capacity|\bcapacity\s+(?:addition|enhancement|augmentation)|\bincrease\w*\s+(?:its\s+)?capacity|\bgreenfield|\bnew\s+(?:plant|facility|factory|unit|line)/i;

export function kindOf(text: string): { kind: CapexKind; why: string | null } {
  const t = String(text || '');
  const n = NEW_RE.exec(t);
  if (n) return { kind: 'NEW_PRODUCT', why: `new product or value-chain step ("${n[0].trim()}")` };
  const m = MAINT_RE.exec(t);
  if (m) return { kind: 'MAINTENANCE', why: `upkeep, not growth ("${m[0].trim()}")` };
  const e = EXPANSION_RE.exec(t);
  if (e) return { kind: 'EXPANSION', why: `more capacity for the same business ("${e[0].trim()}")` };
  return { kind: 'UNKNOWN', why: null };
}

// ── stage ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const FUTURE_RE = /\b(?:expected|likely|proposed|plans?\s+to|planned|will|shall|to\s+be|targets?|targeted|scheduled|anticipated|is\s+set\s+to|aims?\s+to|by\s+(?:Q[1-4]|FY|H[12]|end\s+of|the\s+end|march|june|september|december|\d{4}))\b/i;
const STAGE_RE: Array<{ stage: CapexStage; re: RegExp }> = [
  { stage: 'RAMPING', re: /\bramp(?:ing|ed)?[- ]up\b|\butili[sz]ation\s+(?:of|at|reached|improved\s+to)\s+\d{1,3}\s*%|\bstabili[sz](?:ed|ation)\s+of\s+(?:the\s+)?(?:new\s+)?(?:plant|line|capacity)/i },
  { stage: 'COMMISSIONED', re: /\bcommissioned\b|\bcompleted\s+(?:the\s+)?commissioning|\bcommissioning\s+of\s+[^.;]{0,60}?\b(?:completed|done|has\s+been\s+(?:completed|done))|\bcommenc(?:ed|ement\s+of)\s+(?:the\s+)?(?:commercial\s+)?(?:production|operations)|\bcommercial\s+(?:production|operations?)\s+(?:has\s+|have\s+)?(?:commenced|started|begun)|\bstarted\s+(?:commercial\s+)?production|\bproduction\s+(?:has\s+)?(?:commenced|started)|\boperationali[sz]ed\b|\binaugurat(?:ed|ion\s+of)\b|\bwent\s+live\b|\bis\s+now\s+operational\b|\bbegan\s+(?:commercial\s+)?(?:production|operations)/i },
  { stage: 'UNDER_CONSTRUCTION', re: /\bconstruction\s+(?:has\s+)?(?:started|commenced|begun|is\s+in\s+progress|underway|work)|\bcivil\s+work|\bbhoomi\s+pujan|\bground[- ]?breaking|\bfoundation\s+stone|\bbreaks?\s+ground|\bbroke\s+ground|\btrial\s+(?:production|runs?)\b|\binstallation\s+of\s+(?:the\s+)?(?:machinery|equipment)|\bmachinery\s+(?:ordered|installed|installation)/i },
  { stage: 'LAND', re: /\bland\s+(?:acquisition|allotment|allotted|purchase|parcel|lease)|\bacquired?\s+(?:a\s+)?(?:parcel\s+of\s+)?land|\ballot(?:ted|ment)\s+of\s+(?:industrial\s+)?(?:land|plot)|\b(?:MIDC|GIDC|SIPCOT|KIADB|RIICO|HSIIDC|UPSIDA|TSIIC|APIIC)\b/i },
  { stage: 'BOARD_APPROVED', re: /\bboard\s+(?:of\s+directors\s+)?(?:has\s+|have\s+)?(?:approved|approves|accorded|considered\s+and\s+approved)|\bapproved\s+(?:a\s+|the\s+)?(?:capex|capital\s+expenditure|investment|expansion|setting\s+up|proposal)|\bsanction(?:ed)?\s+(?:a\s+|the\s+)?(?:capex|project|expansion)/i },
];

export function stageOf(text: string): { stage: CapexStage; planned: boolean } {
  const t = String(text || '');
  for (const { stage, re } of STAGE_RE) {
    const m = re.exec(t);
    if (!m) continue;
    // "commercial production is expected to commence by Q2" is a plan, not a commissioning
    const around = t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40);
    if ((stage === 'COMMISSIONED' || stage === 'RAMPING') && DELAY_RE.test(around)) continue;
    if ((stage === 'COMMISSIONED' || stage === 'RAMPING' || stage === 'UNDER_CONSTRUCTION') && FUTURE_RE.test(around) && !/\bhas\s+been\b|\bhave\s+been\b|\bsuccessfully\b|\bcommenced\b|\bstarted\b/i.test(around)) {
      continue;
    }
    return { stage, planned: false };
  }
  return { stage: 'ANNOUNCED', planned: /\b(?:proposed|plans?\s+to|planned|will|to\s+set\s+up|intends?\s+to)\b/i.test(t) };
}

// ── the rest ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export function fundingOf(text: string): CapexFunding[] {
  const t = String(text || '');
  const out: CapexFunding[] = [];
  if (/internal\s+(?:accruals?|resources|cash|funds|generation)|own\s+funds|own\s+sources|free\s+cash\s+flow|cash\s+reserves|self[- ]funded|without\s+(?:any\s+)?(?:debt|borrowing)/i.test(t)) out.push('INTERNAL');
  if (/term\s+loans?|\bdebt\b(?!\s*[- ]free)|borrowings?|bank\s+(?:finance|funding|loan)|\bloans?\b|\bNCDs?\b|external\s+commercial\s+borrowing|\bECB\b/i.test(t) && !/without\s+(?:any\s+)?(?:debt|borrowing)|debt[- ]free/i.test(t)) out.push('DEBT');
  if (/\bQIP\b|qualified\s+institution|preferential\s+(?:issue|allotment)|rights\s+issue|\bwarrants?\b|\bIPO\b|issue\s+proceeds|fresh\s+issue|equity\s+(?:raise|issue|funding|infusion)|\bfund\s+rais\w+|share\s+offering|at[- ]the[- ]market\s+offering/i.test(t)) out.push('EQUITY');
  return out;
}

const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WHEN_RE = new RegExp(String.raw`(?:by|in|during|from|before|end\s+of|within)\s+((?:Q[1-4]\s*(?:of\s+)?FY\s?'?\d{2,4})|(?:H[12]\s*FY\s?'?\d{2,4})|(?:FY\s?'?\d{2,4})|(?:` + MONTHS + String.raw`\.?\s*,?\s*\d{4})|(?:(?:the\s+)?end\s+of\s+(?:FY\s?'?\d{2,4}|\d{4}))|(?:\d{1,2}\s*(?:-|to)?\s*\d{0,2}\s*months)|(?:20[2-4]\d))`, 'i');

export function commissioningOf(text: string): string | null {
  const t = String(text || '');
  const near = /(?:commission\w*|operational|commercial\s+production|complet\w+|start\s+production|go\s+live|ready|production\s+(?:to\s+)?(?:start|begin|commence))/i;
  for (const s of sentences(t)) {
    if (!near.test(s)) continue;
    const m = WHEN_RE.exec(s);
    if (m) return m[1].replace(/\s+/g, ' ').trim();
  }
  return null;
}

const DELAY_RE = /\bdelay(?:ed|s)?\b|\bpostpon\w+|\bdeferr?ed\b|\bpushed\s+(?:back|out)|\brevised\s+(?:timeline|schedule|completion|commissioning)|\bslipp(?:ed|age)\b|\bbehind\s+schedule\b/i;
export const delayOf = (text: string) => DELAY_RE.test(String(text || ''));

export function demandOf(text: string): { demand: string[]; utilisation: number | null } {
  const t = String(text || '');
  const out: string[] = [];
  let utilisation: number | null = null;
  const u = /utili[sz]ation\s+(?:levels?\s+)?(?:of|at|is|was|above|over|nearly|close\s+to|around|reached)?\s*(?:about\s+|over\s+|above\s+|nearly\s+|~)?(\d{2,3})\s*%/i.exec(t) || /(\d{2,3})\s*%\s+(?:capacity\s+)?utili[sz]ation/i.exec(t);
  if (u) { const v = Number(u[1]); if (v > 0 && v <= 120) utilisation = v; }
  if (utilisation != null && utilisation >= 75) out.push(`current plants about ${utilisation}% used`);
  if (/running\s+at\s+(?:full|peak|optimum)\s+capacity|capacity\s+constrain\w*|sold\s+out|demand\s+(?:outstrips|exceeds|is\s+higher\s+than)\s+(?:supply|capacity)/i.test(t)) out.push('current capacity is full');
  if (/order\s+(?:book|backlog|pipeline)|orders?\s+(?:in\s+hand|worth|of\s+(?:₹|Rs|\$))|confirmed\s+orders|firm\s+orders|backed\s+by\s+orders|orders\s+from\s+(?:key\s+|existing\s+|large\s+)?(?:customers|clients|OEMs)/i.test(t)) out.push('orders in hand');
  if (/(?:long[- ]term|multi[- ]year)\s+(?:supply\s+)?(?:contract|agreement)|offtake\s+agreement|customer\s+commitment|anchor\s+customer|contracted\s+(?:volumes|capacity)|(?:demand|requirement)\s+from\s+(?:key\s+|existing\s+|our\s+)?customers/i.test(t)) out.push('customers committed');
  return { demand: out, utilisation };
}

const PRODUCT_RE = /(?:for\s+(?:the\s+)?(?:manufactur\w+|production|making|assembly)\s+of|to\s+(?:manufacture|produce|make)|plant\s+for|facility\s+for|capacity\s+for|unit\s+for|line\s+for)\s+([A-Za-z][A-Za-z0-9&/,\- ]{2,70})/i;
export function productOf(text: string): string | null {
  const m = PRODUCT_RE.exec(String(text || ''));
  if (!m) return null;
  const p = m[1].replace(/^(?:manufactur\w+|production|making|assembly)\s+of\s+/i, '').split(/\s(?:at|in|with|by|from|which|that|and\s+(?:the|its)|for\s+an?|of\s+Rs|worth)\s|[.;]/i)[0].replace(/[,\s]+$/, '').trim();
  return cleanProduct(p);
}
/** zzz1311/1315 — a clause, not a product ("it double the capacity", "we will", "the same"); also applied to stored sightings. */
export function cleanProduct(p: string | null | undefined): string | null {
  const t = String(p || '').trim();
  if (/^(?:it|we|they|this|that|these|those|which|our|its|the company|company|same|is|are|was|were|will|has|have|be|being|to|double|increase|expand)\b/i.test(t) || /\b(?:double|doubl\w+|increase[sd]?|expand\w*)\s+(?:the\s+|our\s+|its\s+)?capacity\b/i.test(t)) return null;
  return t.length >= 3 ? t.slice(0, 60) : null;
}
const LOC_RE = /(?:plant|facility|factory|unit|campus|site|land)\b[^.;]{0,90}?\s(?:at|in|near)\s+([A-Z][a-zA-Z]+(?:[ ,]+[A-Z][a-zA-Z]+){0,2})/;
const LOC_BEFORE_RE = /\b([A-Z][a-z]{2,})\s+(?:plant|facility|factory|unit|campus)\b/;
const NOT_PLACE = /^(?:Pond|Sep|Oct|Nov|Dec|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Total|Phase|Line|The|This|Its|Our|India|Indian|New|Greenfield|Brownfield|Existing|Second|Third|First|Manufacturing|Production|Expansion|Board|Company|Commercial|Solar|Power|Pilot|Q[1-4]|FY\d*|January|February|March|April|May|June|July|August|September|October|November|December)$/;
// zzz1313 — words that end a captured place name ("Ambernath, Maharashtra One", "Hosur Limited")
const TRAIL_NOT_PLACE = /(?:[ ,]+(?:One|Two|Three|The|This|Its|Our|Limited|Ltd|Pvt|Private|Company|Unit|Plant|Phase|Facility|Board|Further|Also|Which|With|For|And|Is|Has|Will|Q[1-4]|FY\d*|In|At))+$/;
/** zzz1315 — a stored place name cleaned with today's rules (trailing words off, non-places dropped). */
export function cleanPlace(l: string | null | undefined): string | null {
  const t = String(l || '').replace(TRAIL_NOT_PLACE, '').replace(/,\s*$/, '').trim();
  return t && !NOT_PLACE.test(t.split(/[ ,]+/)[0]) ? t.slice(0, 40) : null;
}
export function locationOf(text: string): string | null {
  const t = String(text || '');
  const m = LOC_RE.exec(t);
  if (m) {
    const l = m[1].replace(TRAIL_NOT_PLACE, '').replace(/,\s*$/, '').trim();
    const first = l.split(/[ ,]+/)[0];
    if (!NOT_PLACE.test(first)) return l.slice(0, 40);
  }
  const b = LOC_BEFORE_RE.exec(t);
  return b && !NOT_PLACE.test(b[1]) ? b[1] : null;
}

/** Every fact the text states. */
export function extractCapex(text: string, market: CapexMarket, usdInrCrPerM = 9.6): CapexFacts {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const amt = capexAmount(t, market, usdInrCrPerM);
  const cap = capacityOf(t);
  const k = kindOf(t);
  const st = stageOf(t);
  const d = demandOf(t);
  return {
    amount: amt.amount, amountUnit: amt.unit,
    capFrom: cap.from, capTo: cap.to, capAdd: cap.add, capUnit: cap.unit, capRatio: cap.ratio,
    product: productOf(t), location: locationOf(t),
    kind: k.kind, kindWhy: k.why,
    stage: st.stage, planned: st.planned,
    funding: fundingOf(t), commissioning: commissioningOf(t), delay: delayOf(t),
    demand: d.demand, utilisation: d.utilisation,
  };
}
