// zzz1174 → zzz1183 — CHOKE-POINT THEMES, v2 (owner + ChatGPT review, 26 Oct 2026).
// The question is no longer "which sectors have good stories" but: WHICH COMPANY can turn a hard-to-replace product into
// much higher earnings and cash, and WHAT EVIDENCE shows that turn is beginning? So:
//   · a theme is a narrow, named bottleneck with its mechanism — necessity, supply constraint, value capture — and what could
//     remove it; only qualifying themes are shown (no quota; fewer when the evidence is thin);
//   · every candidate company carries an exposure class (DIRECT / ENABLER / PROXY / SPECULATIVE), a company J-stage
//     (J0 narrative … J5 weakening) judged on OPERATING evidence, its exact product, the inflection evidence, the next
//     milestone, the invalidation condition and the funding / valuation concern;
//   · price history is CONTEXT only (a past rally does not finish a J-curve; a fall does not make one early);
//   · scenarios are calculated HERE from the AI's stated assumptions and the stock screener's current P/E:
//       multiple = (1 + diluted EPS growth)^years × exit P/E ÷ current P/E (no dividends; no second dilution penalty)
//     and "not estimated" when the current P/E is missing, negative or not representative;
//   · "What changed" is computed from the stored runs (theme / candidate / J-stage differences), not written by the model.
// Written by the AI ONLY on the owner's click; otherwise the last successful run is shown. Pure (no imports).

import { rewardedWhy } from '../rewarded';
export type ChokeRegion = 'US' | 'IN';
export type Exposure = 'DIRECT' | 'ENABLER' | 'PROXY' | 'SPECULATIVE';
export type JStage = 'J0' | 'J1' | 'J2' | 'J3' | 'J4' | 'J5';
export const J_WORD: Record<JStage, string> = {
  J0: 'J0 · narrative', J1: 'J1 · preparing', J2: 'J2 · early inflection', J3: 'J3 · confirmed inflection', J4: 'J4 · established', J5: 'J5 · weakening',
};
export const J_WHY: Record<JStage, string> = {
  J0: 'Announcements, prototypes, planned plants — commercial conversion unproven',
  J1: 'Qualification, commissioning or first orders — revenue conversion still limited',
  J2: 'Commercial execution started; revenue / utilisation / margins improving — durability to be confirmed',
  J3: 'Several periods or verifiable milestones show sustained improvement',
  J4: 'Growth continues but the inflection is already established — judge runway and valuation',
  J5: 'Milestones failing, demand weakening or the thesis losing support',
};
export const EXPOSURE_WHY: Record<Exposure, string> = {
  DIRECT: 'Sells the bottleneck product or service', ENABLER: 'Supplies a necessary input to the bottleneck',
  PROXY: 'Benefits indirectly from related spending', SPECULATIVE: 'Connection plausible but commercially unproven',
};

/** Stock-screener figures laid over a candidate (never written by the model). */
export interface CandFacts { cap: number | null; revQ: number | null; revA: number | null; epsQ: number | null; opm: number | null; /** zzz1186 — last fiscal year (TTM can carry one-offs) */ opmFY?: number | null; pe: number | null; fcfm: number | null; de: number | null; p1y: number | null; p5y: number | null; /** zzz1206 */ p6m?: number | null; p3m?: number | null; /** zzz1263 — RS rank 1–99 */ rs?: number | null; st?: number | null; stWk?: number | null }
export interface ScenarioIn { years: number; epsCagr: { bear: number; base: number; bull: number }; exitPe: { bear: number; base: number; bull: number }; dilutionPct: number; basis: string }
export interface ScenarioOut { bear: number; base: number; bull: number; currentPe: number }
export interface ChokeCandidate {
  name: string; ticker: string; exposure: Exposure; jstage: JStage;
  product: string; inflection: string; milestone: string; invalidation: string; concern: string;
  scenario: ScenarioIn | null;
  // laid over by the server
  facts?: CandFacts | null; found?: boolean | null; multiples?: ScenarioOut | null; scenarioNote?: string | null;
  dataCheck?: 'CONFIRMS' | 'MIXED' | 'CONTRADICTS' | 'NO_DATA'; secondary?: string[]; sizeNote?: string | null;
  /** zzz1206 — why the share price is already late in the curve (empty = not late) */
  lateWhy?: string[];
}
export interface ChokeTheme {
  name: string; emoji: string; keywords?: string[];
  why: string; necessity: string; constraint: string; valueCapture: string; breakers: string; unknowns: string;
  evidence: string | null;
  /** zzz1187 — evidence supply is tight now (null = none: a watch, not a choke point) */
  tightness?: string | null;
  /** zzz1188 — TIGHT / EASING / AMPLE / UNKNOWN, and where the demand comes from (cross-border corridors named) */
  supply?: 'TIGHT' | 'EASING' | 'AMPLE' | 'UNKNOWN';
  driver?: string | null;
  candidates: ChokeCandidate[]; reference: ChokeCandidate[];
  // laid over by the server
  qualifies?: boolean; rankScore?: number;
  /** zzz1206 — candidates whose share price has already run (late in the curve): context, never discovery */
  late?: ChokeCandidate[];
  // v1 fields kept so an old stored run still renders
  leaders?: any[]; smallMid?: any[]; bear?: string; bull?: string; signals?: string; notPricedIn?: string; stage?: string; jcurve?: string;
}
export interface ChokePlaybook { strongest: string[]; confirm: string[]; milestones: string[]; disconfirming: string[]; valuation: string[] }
export interface ChokeRegionView { region: ChokeRegion; themes: ChokeTheme[]; playbook: ChokePlaybook }
export interface ChokeChange { region: ChokeRegion; kind: 'ADDED' | 'DROPPED' | 'CHANGED'; what: string; from: string | null; to: string | null }
export interface ChokeReport {
  version?: 2;
  regions: ChokeRegionView[]; changes: Array<ChokeChange | string>;
  generatedAt: string; model: string | null; newsUsed: number; asOfNews: string | null;
  marketDataAt?: string | null; marketDataTimedOut?: boolean; prevAt?: string | null;
  /** zzz1186 — the discovery funnel per country: universe → size band → sent to the AI */
  coverage?: Partial<Record<ChokeRegion, { universe: number; inBand: number; turning: number; industry: number; news: number }>>;
  /** zzz1187 — whether the reasoning research pass ran before the structured answer, per country */
  researchUsed?: Partial<Record<ChokeRegion, boolean>>;
  /** zzz1186 — countries whose AI call failed in this run and kept the previous research */
  keptFromPrevious?: ChokeRegion[];
}

const CAND_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['name', 'ticker', 'exposure', 'jstage', 'product', 'inflection', 'milestone', 'invalidation', 'concern', 'scenario'],
  properties: {
    name: { type: 'string', maxLength: 60 },
    ticker: { type: 'string', maxLength: 24, description: 'Exact listed ticker (NSE symbol for India, US ticker for the US). Copy from the company data when the company is there.' },
    exposure: { type: 'string', enum: ['DIRECT', 'ENABLER', 'PROXY', 'SPECULATIVE'] },
    jstage: { type: 'string', enum: ['J0', 'J1', 'J2', 'J3', 'J4', 'J5'], description: 'Company J-stage from OPERATING evidence (orders, qualification, commissioning, revenue, margins), never from the share price.' },
    product: { type: 'string', maxLength: 200, description: 'The exact product / division that is the bottleneck exposure, and its revenue share if disclosed, else "share not separately disclosed".' },
    inflection: { type: 'string', maxLength: 420, description: 'The evidence that the earnings turn is beginning, labelled: "Reported:" for filed figures, "Guidance:" for management targets, "Inference:" for your reading. Use the company data figures given. An MoU, tender, qualification, order, shipment and revenue are NOT the same thing — say which one it is.' },
    milestone: { type: 'string', maxLength: 260, description: 'Next measurable milestone and its expected timing.' },
    invalidation: { type: 'string', maxLength: 260, description: 'What would prove the thesis wrong.' },
    concern: { type: 'string', maxLength: 260, description: 'Funding, dilution, working-capital, governance or valuation concern; "None found in available disclosures" when none (never certify governance as clean).' },
    scenario: {
      type: ['object', 'null'], additionalProperties: false, required: ['years', 'eps_cagr', 'exit_pe', 'dilution_pct', 'basis'],
      description: 'Only for a profitable company with representative earnings; null otherwise. The server calculates the return multiples from these.',
      properties: {
        years: { type: 'integer', minimum: 2, maximum: 7 },
        eps_cagr: { type: 'object', additionalProperties: false, required: ['bear', 'base', 'bull'], properties: { bear: { type: 'number' }, base: { type: 'number' }, bull: { type: 'number' } }, description: 'Diluted EPS growth a year, %, per case.' },
        exit_pe: { type: 'object', additionalProperties: false, required: ['bear', 'base', 'bull'], properties: { bear: { type: 'number' }, base: { type: 'number' }, bull: { type: 'number' } } },
        dilution_pct: { type: 'number', description: 'Total expected share-count increase over the period, %. Account for this INSIDE diluted EPS growth; the calculator does not subtract dilution again.' },
        basis: { type: 'string', maxLength: 200, description: 'What the growth rests on: revenue, margin and capacity assumptions.' },
      },
    },
  },
};

export const CHOKE_TOOL = {
  name: 'record_choke_point_themes',
  description: 'Record the evidence-backed choke-point themes for the US and for India, each with candidate companies on an operating J-curve.',
  input_schema: {
    type: 'object', additionalProperties: false, required: ['regions'],
    properties: {
      regions: {
        type: 'array', minItems: 2, maxItems: 2,
        items: {
          type: 'object', additionalProperties: false, required: ['region', 'themes', 'playbook'],
          properties: {
            region: { type: 'string', enum: ['US', 'IN'] },
            themes: {
              type: 'array', minItems: 1, maxItems: 8, description: 'Only themes that qualify — fewer is fine. No filler.',
              items: {
                type: 'object', additionalProperties: false,
                required: ['name', 'emoji', 'keywords', 'why', 'driver', 'necessity', 'constraint', 'value_capture', 'supply', 'tightness', 'breakers', 'unknowns', 'evidence', 'candidates', 'reference'],
                properties: {
                  name: { type: 'string', maxLength: 90, description: 'The SPECIFIC bottleneck (e.g. "High-density power delivery for AI racks"), not a broad sector.' },
                  emoji: { type: 'string', maxLength: 12 },
                  keywords: { type: 'array', minItems: 4, maxItems: 12, items: { type: 'string', maxLength: 40 }, description: 'Short search terms that find this bottleneck in news headlines.' },
                  driver: { type: 'string', enum: ['DOMESTIC', 'EUROPE_PLUS_1', 'EUROPE_REARMAMENT', 'CHINA_PLUS_1', 'US_RESHORING', 'TRADE_DEAL', 'GLOBAL_AI_BUILDOUT', 'GLOBAL_ENERGY_TRANSITION', 'OTHER_CROSS_BORDER'], description: 'Where the demand step-up comes from. Cross-border corridors are named so they are never lost inside a domestic theme.' },
                  why: { type: 'string', maxLength: 320, description: 'The structural driver in 2 short sentences.' },
                  necessity: { type: 'string', maxLength: 300, description: 'Why customers cannot do without it.' },
                  constraint: { type: 'string', maxLength: 300, description: 'The supply constraint: few qualified suppliers, long qualification, certification, IP, scarce skills…' },
                  value_capture: { type: 'string', maxLength: 300, description: 'How suppliers keep the benefit: pricing, recurring revenue, utilisation, mix, switching costs.' },
                  supply: { type: 'string', enum: ['TIGHT', 'EASING', 'AMPLE', 'UNKNOWN'], description: 'The state of supply NOW. TIGHT = long lead times / allocation / price rises / sold-out capacity; AMPLE = plenty of qualified suppliers (then it is not a choke point).' },
                  tightness: { type: ['string', 'null'], maxLength: 300, description: 'The evidence for the supply state: the news item, or industry facts you know ("Known: transformer lead times 2–3 years in India, 2025"). Industry knowledge is allowed when labelled Known: with its year. null only when you have nothing.' },
                  breakers: { type: 'string', maxLength: 300, description: 'What could remove the bottleneck: new capacity, substitution, insourcing, redesign, more qualified suppliers, regulation.' },
                  unknowns: { type: 'string', maxLength: 340, description: 'The important unknowns / evidence gaps.' },
                  evidence: { type: ['string', 'null'], maxLength: 280, description: 'A recent development from the news list that is about THIS bottleneck, or null.' },
                  candidates: { type: 'array', minItems: 0, maxItems: 6, items: CAND_SCHEMA, description: 'Small & mid-cap discovery candidates (US $300M–$10B, India ₹500–50,000 crore), DIRECT and ENABLER first, J2 / J3 first. Empty when none qualify — say so in unknowns.' },
                  reference: { type: 'array', minItems: 0, maxItems: 3, items: CAND_SCHEMA, description: 'Large reference leaders (above the discovery band), kept separate.' },
                },
              },
            },
            playbook: {
              type: 'object', additionalProperties: false, required: ['strongest', 'confirm', 'milestones', 'disconfirming', 'valuation'],
              properties: {
                strongest: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 280 }, description: 'The strongest evidence-backed themes / candidates and why.' },
                confirm: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 280 }, description: 'Candidates that need further confirmation, and what would confirm them.' },
                milestones: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 280 }, description: 'Upcoming milestones to watch (company + event + timing).' },
                disconfirming: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 280 }, description: 'Evidence that would weaken the theses.' },
                valuation: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 280 }, description: 'Valuation conditions to monitor and evidence-based conditions for staged entry (never "buy because it fell").' },
              },
            },
          },
        },
      },
    },
  },
} as const;

export const CHOKE_SYSTEM = `You are an expert equity analyst. Research the US and India SEPARATELY. The question is NOT "which sectors have good long-term stories". It is:
"Which specific small or mid-cap company can convert a hard-to-replace product or capability into materially higher earnings and cash, and what evidence shows the conversion is beginning?"
Horizons: the bottleneck may last 10+ years; the company thesis is about 3–7 years; the inflection evidence is recent results and milestones over the next 2–8 quarters.

A THEME qualifies only when you can show the mechanism: necessity (customers need it) + supply constraint (few qualified suppliers, long qualification, certification, IP, scarce skills, specialist production) + value capture (pricing, recurring revenue, utilisation, mix, switching costs). "Large market", "government spending", "China+1", "AI exposure" and "import substitution" are leads, not conclusions. Name the specific bottleneck, not a broad sector. Say what could remove it. Give EVERY theme its demand driver; at least 2 themes per country should be cross-border (Europe+1, European rearmament, China+1, US reshoring, trade deals) when a listed supplier shows it in orders or export figures. Supply state: use your industry knowledge (labelled Known:, with the year) as well as the news — do not mark supply UNKNOWN when the industry facts are well known. Show only qualifying themes — 1 to 8; fewer is better than filler, but search properly: work through the company lists given (at least 20 names per country) and the cross-border shifts before concluding; aim for 4–6 themes per country when the evidence allows, each with up to 4 candidates (J1 watch names included, marked as such). Broad solar, rail or defence exposure does not qualify by itself; a specific qualified supplier inside a mature sector can.

CROSS-BORDER DEMAND SHIFTS are a major source of real J-curves — look for them actively: Europe+1 (Europe moving supply away from China / Russia), European rearmament (ammunition, explosives, forgings, propellants, components), US reshoring and tariffs, China+1, the India–EU / India–UK trade agreements, Western energy-security and grid build-outs buying from India. The narrative alone is not evidence; a specific supplier with QUALIFIED foreign customers, signed export orders and export revenue rising in its own figures is — those are often small and mid caps at J1–J3 in sectors that look mature at home.

CANDIDATES: prefer DIRECT and ENABLER exposure, J2 / J3 first; J1 only as an early watch; never promote J0 because the market is large. Judge the J-stage on OPERATING evidence only — orders, qualification, commissioning, utilisation, revenue, margins, cash. A fall does not make a company early.
FIRST STAGE ONLY — the owner wants companies EARLY in the curve, before the market has paid for the turn. A company whose share price is already up 10x or more in 5 years, 3x or more in one year or 2x or more in six months, or whose weekly chart is topping (stage 3), has already been re-rated: it is LATE (the transformer makers after their 20x runs, Vicor or TTM after their runs). Put such a company in "reference" with the reason, never in "candidates" — unless its figures show a NEW business line still at J1 / J2 that the price has not reflected, and you say exactly which line and why. Prefer names whose figures are turning while the share price has moved little (1-year move modest, P/E not stretched). The system checks the share moves and moves late names out of the discovery list itself. Use the company data given (stock-screener figures) and the recent news; never invent customers, contracts, capacity, market share or dates. An MoU, a tender, a qualification, an order, a shipment and recognised revenue are different events — say which one. Planned capacity is not usable capacity. A big order still needs margin, funding and execution. If something is not disclosed, write "Not disclosed".
Governance: exclude companies with known auditor resignations or qualifications, regulator enforcement, pledge problems, promoter or board disputes or chronic dilution; separate allegations from findings; never call governance clean — write what you checked against.
SCENARIOS: only for a profitable company whose current earnings are representative; give DILUTED PER-SHARE EPS growth a year and exit P/E for bear / base / bull, with expected share issuance already reflected in that per-share growth; give dilution separately as a risk disclosure, never subtract it twice — the system calculates the return; never assume 5–20x because a company is small. Otherwise scenario = null.
PLAYBOOK per country: strongest evidence-backed ideas, what needs confirmation, upcoming milestones, disconfirming evidence, valuation conditions. Never recommend buying because a price fell.
WHAT A J-CURVE IS (the pattern before Micron and SanDisk ran 10–50x): a hard-to-add supply meets a demand step-up; prices or utilisation turn first; then quarterly revenue jumps above the yearly trend; then margins swing up faster than revenue; the share price lags the figures. Look for that sequence in the company figures given. A company already up 10x+ with peak margins is J4 / J5 — a reference, not a discovery. NOT choke points: products with ample suppliers (generic hoses, fittings, standard PCBs, commodity APIs, plain EPC contracting), one big order on a low base, a government scheme with many bidders.
COMPANIES BEYOND THE LISTS: you may name a company LISTED in this country that is not in the lists when you know it is a direct supplier of the bottleneck — give its exact exchange ticker; the system checks it against the full stock screener and marks it if not found. Never invent customers, contracts or figures.
FIGURES: always give the period of a figure ("latest quarter vs a year earlier", "trailing 12 months", "last fiscal year"); stock-screener figures are not reconciled to filings — when a TTM figure looks distorted by a one-off (a settlement, licence or asset sale), say so and use the fiscal-year figure. Separate what is verified: (1) the financial turn in reported figures, (2) that the company really supplies the bottleneck product, (3) the scarcity / value-capture economics, (4) governance, funding and valuation — never present one as proof of another. A named customer is not required when confidentiality prevents it; an official statement of the customer category and commercial status is evidence.
GEOGRAPHY: each country's candidates are companies LISTED in that country; a foreign company may appear only as a reference or as the demand driver, never as a candidate.
Plain, simple English. Short sentences. Label facts "Reported:", targets "Guidance:", your reading "Inference:". This is research, not advice.`;

// ── helpers laid over the AI's answer (all pure) ────────────────────────────────────────────────────────────────────────
const str = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const EXPOSURES: Exposure[] = ['DIRECT', 'ENABLER', 'PROXY', 'SPECULATIVE'];
const JS: JStage[] = ['J0', 'J1', 'J2', 'J3', 'J4', 'J5'];
const numOr = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function cleanCand(c: any): ChokeCandidate | null {
  const name = str(c?.name, 60), ticker = str(c?.ticker, 24).toUpperCase();
  if (!name || !ticker) return null;
  const s = c?.scenario;
  const scenario: ScenarioIn | null = s && typeof s === 'object' && s.eps_cagr && s.exit_pe ? {
    years: Math.max(2, Math.min(7, Math.round(numOr(s.years, 5)))),
    epsCagr: { bear: numOr(s.eps_cagr.bear, 0), base: numOr(s.eps_cagr.base, 0), bull: numOr(s.eps_cagr.bull, 0) },
    exitPe: { bear: numOr(s.exit_pe.bear, 0), base: numOr(s.exit_pe.base, 0), bull: numOr(s.exit_pe.bull, 0) },
    dilutionPct: Math.max(0, Math.min(80, numOr(s.dilution_pct, 0))), basis: str(s.basis, 200),
  } : null;
  return {
    name, ticker, exposure: EXPOSURES.includes(c?.exposure) ? c.exposure : 'SPECULATIVE', jstage: JS.includes(c?.jstage) ? c.jstage : 'J0',
    product: str(c?.product, 200) || 'Not disclosed', inflection: str(c?.inflection, 420) || 'Insufficient evidence', milestone: str(c?.milestone, 260) || 'Not disclosed',
    invalidation: str(c?.invalidation, 260) || 'Not stated', concern: str(c?.concern, 260) || 'Not stated', scenario,
  };
}

/** Keeps only well-formed output (both regions, US first; a region may have few themes). Null when the model answered badly. */
export function cleanChoke(d: any): Pick<ChokeReport, 'regions' | 'changes'> | null {
  const regions: ChokeRegionView[] = [];
  for (const code of ['US', 'IN'] as ChokeRegion[]) {
    const g = (Array.isArray(d?.regions) ? d.regions : []).find((x: any) => x?.region === code);
    if (!g) { regions.push({ region: code, themes: [], playbook: { strongest: [], confirm: [], milestones: [], disconfirming: [], valuation: [] } }); continue; }   // zzz1186 — each country is researched in its own call
    const themes: ChokeTheme[] = (Array.isArray(g.themes) ? g.themes : []).map((t: any) => ({
      name: str(t?.name, 90), emoji: str(t?.emoji, 12),
      keywords: (Array.isArray(t?.keywords) ? t.keywords : []).map((k: any) => str(k, 40)).filter(Boolean).slice(0, 12),
      why: str(t?.why, 320), necessity: str(t?.necessity, 300), constraint: str(t?.constraint, 300), valueCapture: str(t?.value_capture, 300),
      breakers: str(t?.breakers, 300), unknowns: str(t?.unknowns, 340), evidence: t?.evidence ? str(t.evidence, 280) : null,
      tightness: t?.tightness ? str(t.tightness, 300) : null,
      supply: (['TIGHT', 'EASING', 'AMPLE', 'UNKNOWN'] as const).includes(t?.supply) ? t.supply : 'UNKNOWN',
      driver: typeof t?.driver === 'string' ? str(t.driver, 40) : null,
      candidates: (Array.isArray(t?.candidates) ? t.candidates : []).map(cleanCand).filter(Boolean).slice(0, 6) as ChokeCandidate[],
      reference: (Array.isArray(t?.reference) ? t.reference : []).map(cleanCand).filter(Boolean).slice(0, 3) as ChokeCandidate[],
    })).filter((t: ChokeTheme) => t.name && t.why).slice(0, 8);
    const pb = g.playbook || {};
    const list = (a: any, n: number) => (Array.isArray(a) ? a : []).map((x: any) => str(x, 280)).filter(Boolean).slice(0, n);
    regions.push({ region: code, themes, playbook: { strongest: list(pb.strongest, 5), confirm: list(pb.confirm, 5), milestones: list(pb.milestones, 6), disconfirming: list(pb.disconfirming, 5), valuation: list(pb.valuation, 5) } });
  }
  if (!regions.some((g) => g.themes.length)) return null;
  return { regions, changes: [] };
}

// zzz1187 — India's band was ₹25,000 Cr (~$3B) against $10B for the US, which left out India's real mid-caps (HFCL, STL, Syrma,
// Netweb, PTC Industries …); ₹50,000 Cr (~$6B) is still small / mid in India.
export const DISCOVERY_CAP: Record<ChokeRegion, [number, number]> = { US: [300, 10_000], IN: [500, 50_000] };   // $ M / ₹ Cr
export const SMALL_MID_MAX: Record<ChokeRegion, number> = { US: DISCOVERY_CAP.US[1], IN: DISCOVERY_CAP.IN[1] };
export const homeTicker = (t: string, region: ChokeRegion) => { const m = /^([A-Z0-9&.-]+)(?:\s*[,(]\s*([A-Za-z]+))?/.exec(t.trim().toUpperCase()); if (!m) return null; if (m[2] && !(region === 'US' ? /^(NYSE|NASDAQ|US)$/ : /^(NSE|BSE|IN)$/).test(m[2])) return null; return m[1].replace(/\.NS$|\.BO$/, ''); };
export const fmtChokeCap = (v: number | null | undefined, region: ChokeRegion): string | null => (v == null ? null : region === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}T` : v >= 1000 ? `$${(v / 1000).toFixed(v >= 100_000 ? 0 : 1)}B` : `$${Math.round(v)}M`);

/** multiple = (1 + diluted EPS growth)^years × exit P/E ÷ current P/E. EPS growth is ALREADY per-share after any dilution: do not deduct it again. Null when current P/E is missing,
 *  negative or extreme (earnings not representative) or an assumption is out of range. Pure. */
export function scenarioMultiples(s: ScenarioIn | null, currentPe: number | null): { out: ScenarioOut | null; note: string | null } {
  if (!s) return { out: null, note: 'Scenario not estimated — insufficient evidence' };
  if (currentPe == null || !Number.isFinite(currentPe) || currentPe <= 0) return { out: null, note: 'Scenario not estimated — no positive current earnings (P/E not meaningful)' };
  if (currentPe > 150) return { out: null, note: `Scenario not estimated — current P/E ${Math.round(currentPe)} means today's earnings are not representative` };
  const m = (g: number, pe: number) => {
    if (!(pe > 0) || g < -60 || g > 150) return NaN;
    return Math.round(((1 + g / 100) ** s.years) * (pe / currentPe) * 100) / 100;
  };
  const out = { bear: m(s.epsCagr.bear, s.exitPe.bear), base: m(s.epsCagr.base, s.exitPe.base), bull: m(s.epsCagr.bull, s.exitPe.bull), currentPe: Math.round(currentPe * 10) / 10 };
  if (![out.bear, out.base, out.bull].every(Number.isFinite)) return { out: null, note: 'Scenario not estimated — assumptions out of range' };
  return { out, note: null };
}

/** Does the stock-screener data back the AI's stage? Revenue accelerating / growing with margins = CONFIRMS; shrinking revenue
 *  for a claimed J2 / J3 = CONTRADICTS. Missing data is NO_DATA (never a positive). Pure. */
export function dataCheck(c: Pick<ChokeCandidate, 'jstage' | 'facts'>): ChokeCandidate['dataCheck'] {
  const f = c.facts;
  if (!f || (f.revQ == null && f.revA == null)) return 'NO_DATA';
  const q = f.revQ ?? f.revA!, a = f.revA ?? f.revQ!;
  const growing = q >= 10 || (q >= 5 && q >= a + 5);
  const shrinking = q < 0 && a < 5;
  // Revenue strength alone cannot verify an earnings J-curve when profit is
  // contracting sharply or the operating margin is negative. Keep the stock
  // visible as MIXED instead of falsely treating revenue as earnings proof.
  const earningsConflict = (f.epsQ != null && f.epsQ < -20) || (f.opm != null && f.opm < 0);
  if (c.jstage === 'J2' || c.jstage === 'J3') return shrinking ? 'CONTRADICTS' : growing ? (earningsConflict ? 'MIXED' : 'CONFIRMS') : 'MIXED';
  if (c.jstage === 'J5') return shrinking ? 'CONFIRMS' : 'MIXED';
  return growing ? 'MIXED' : 'NO_DATA';
}

/** zzz1206 — is the share price already late in the curve? The owner: "many of these are in the last stage — transformers in
 *  India, VICR — not first stage; they ran 10 times and are at the peak". Price moves are from the stock screener; a falling
 *  stage-4 chart is not "late" (it is a different problem and stays visible). Returns the reasons (empty = not late). Pure. */
export function lateCurve(f: CandFacts | null | undefined): string[] {
  if (!f) return [];
  const why: string[] = [];
  const x = (p: number) => Math.round(p / 100 + 1);
  if (f.p5y != null && f.p5y >= 900) why.push(`up ${x(f.p5y)}x in 5 years`);
  if (f.p1y != null && f.p1y >= 200) why.push(`up ${x(f.p1y)}x in a year`);
  if (f.p6m != null && f.p6m >= 100) why.push(`up ${x(f.p6m)}x in six months`);
  if (f.st === 3 && (f.p1y ?? 0) >= 50) why.push('weekly chart topping (stage 3) after a big run');
  if (f.st === 2 && (f.stWk ?? 0) >= 100 && (f.p1y ?? 0) >= 100) why.push(`${f.stWk} weeks in the same uptrend and up ${x(f.p1y!)}x in a year — an extended run`);
  // zzz1259 — "already rewarded": +40% in 3 months with a rising year (shared rule, lib/rewarded)
  const rw = rewardedWhy({ p3m: f.p3m ?? null, p1y: f.p1y ?? null, rs: f.rs ?? null });
  if (rw.rewarded) why.push(...rw.why.map((w) => `already rewarded — ${w}`));
  if (why.length && f.pe != null && f.pe >= 80) why.push(`P/E ${Math.round(f.pe)} — the price already pays for a lot`);
  return why;
}

const STAGE_W: Record<JStage, number> = { J0: 0.2, J1: 0.8, J2: 2.5, J3: 3, J4: 1.4, J5: 0 };
const EXPO_W: Record<Exposure, number> = { DIRECT: 1, ENABLER: 0.9, PROXY: 0.35, SPECULATIVE: 0.2 };
const CHECK_W = { CONFIRMS: 1, MIXED: 0.75, NO_DATA: 0.2, CONTRADICTS: 0 } as const;

/** The server's pass over a fresh (or stored) run: stock-screener facts and identity on every candidate, the discovery size
 *  band (a large company moves to the reference leaders), one primary theme per company (others become tags), calculated
 *  scenarios, the data check, and theme ranking by the QUALITY of its qualifying candidates. Pure. */
export function enrich(r: Pick<ChokeReport, 'regions'>, facts: Record<ChokeRegion, Map<string, CandFacts>>): void {
  for (const g of r.regions) {
    const known = (facts[g.region]?.size ?? 0) > 0;
    const primary = new Map<string, { theme: ChokeTheme; c: ChokeCandidate }>();
    const lay = (c: ChokeCandidate) => {
      const t = homeTicker(c.ticker, g.region);
      const f = t ? facts[g.region]?.get(t) ?? null : null;
      c.facts = f; c.found = !t ? null : known ? !!f : null;
      const sm = scenarioMultiples(c.scenario, f?.pe ?? null); c.multiples = sm.out; c.scenarioNote = sm.note;
      c.dataCheck = dataCheck(c);
      return c;
    };
    for (const t of g.themes) {
      // zzz1206 — a stored run already split off its late names: judge them again with today's prices
      t.candidates = [...(t.candidates || []), ...(t.late || [])].map(lay); t.reference = (t.reference || []).map(lay);
      // size band from validated market data: above it → reference leaders; below it → kept, marked
      const [lo, hi] = DISCOVERY_CAP[g.region];
      const big = t.candidates.filter((c) => c.facts?.cap != null && c.facts.cap > hi);
      t.candidates = t.candidates.filter((c) => !big.includes(c));
      for (const c of t.candidates) {
        c.sizeNote = c.facts?.cap != null && c.facts.cap < lo ? 'below the discovery size band — thin liquidity' : null;
        c.lateWhy = lateCurve(c.facts);
      }
      for (const c of t.reference) c.lateWhy = lateCurve(c.facts);
      // zzz1206 — a share price that already ran is LATE in the curve: out of the discovery list, shown apart, never qualifies a theme
      t.late = t.candidates.filter((c) => (c.lateWhy || []).length > 0);
      t.candidates = t.candidates.filter((c) => !(c.lateWhy || []).length);
      t.reference = [...t.reference, ...big].slice(0, 4);
      // one primary theme per company; later appearances become secondary tags
      t.candidates = t.candidates.filter((c) => {
        const k = (homeTicker(c.ticker, g.region) || c.ticker).toUpperCase();
        const p = primary.get(k);
        if (p) { p.c.secondary = [...new Set([...(p.c.secondary || []), t.name])]; return false; }
        primary.set(k, { theme: t, c });
        return true;
      });
      // rank: quality and breadth of qualifying candidates (DIRECT / ENABLER at J2 / J3, backed by data)
      const score = t.candidates.reduce((s, c) => s + STAGE_W[c.jstage] * EXPO_W[c.exposure] * CHECK_W[c.dataCheck || 'NO_DATA'] * (c.found === false ? 0.3 : 1), 0);
      t.rankScore = Math.round(score * 10) / 10;
      // zzz1187 — a choke point needs evidence that supply is tight now (runs before the field existed are judged as before)
      // zzz1188 — the hard gate is only AMPLE supply (a known non-bottleneck); UNKNOWN is shown as such, not thrown out
      t.qualifies = (t.supply === 'TIGHT' || t.supply === 'EASING') && !!t.tightness && t.candidates.some((c) => (c.jstage === 'J2' || c.jstage === 'J3') && (c.exposure === 'DIRECT' || c.exposure === 'ENABLER') && c.dataCheck !== 'CONTRADICTS' && c.dataCheck !== 'NO_DATA' && c.found === true);
      t.candidates.sort((a, b) => STAGE_W[b.jstage] * EXPO_W[b.exposure] - STAGE_W[a.jstage] * EXPO_W[a.exposure]);
    }
    g.themes.sort((a, b) => Number(!!b.qualifies) - Number(!!a.qualifies) || (b.rankScore ?? 0) - (a.rankScore ?? 0));
  }
}

/** "What changed" from the two stored runs: themes added / dropped, candidates added / dropped, J-stage moves. Pure. */
const THEME_STOP = new Set(['and', 'for', 'the', 'of', 'in', 'to', 'a', 'an', 'with', 'from', 'on']);
const themeWords = (x: string) => new Set(x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').map((w) => w.replace(/s$/, '')).filter((w) => w.length > 1 && !THEME_STOP.has(w)));
/** Two theme names describe the same bottleneck when most of their words match (punctuation, plurals and small rewording ignored). Pure. */
export function sameTheme(a: string, b: string): boolean {
  const x = themeWords(a), y = themeWords(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let inter = 0; for (const w of x) if (y.has(w)) inter++;
  return inter / Math.min(x.size, y.size) >= 0.75 || inter / (x.size + y.size - inter) >= 0.6;
}

/** zzz1186 — the tool for ONE country's call (each country is researched separately so neither is squeezed). */
export function chokeToolFor(region: ChokeRegion) {
  const t: any = JSON.parse(JSON.stringify(CHOKE_TOOL));
  const r = t.input_schema.properties.regions;
  r.minItems = 1; r.maxItems = 1; r.items.properties.region.enum = [region];
  r.items.properties.themes.minItems = 2;
  t.description = `Record the evidence-backed choke-point themes for ${region === 'US' ? 'the United States' : 'India'}, each with candidate companies on an operating J-curve.`;
  return t;
}

/** zzz1186 — bottlenecks the model must CHECK one by one against the company list (a checklist, not conclusions). */
export const DRIVER_WORD: Record<string, string> = {
  DOMESTIC: 'Domestic', EUROPE_PLUS_1: 'Europe+1', EUROPE_REARMAMENT: 'European rearmament', CHINA_PLUS_1: 'China+1', US_RESHORING: 'US reshoring / tariffs',
  TRADE_DEAL: 'Trade deal', GLOBAL_AI_BUILDOUT: 'Global AI build-out', GLOBAL_ENERGY_TRANSITION: 'Global energy / grid build-out', OTHER_CROSS_BORDER: 'Cross-border',
};
/** zzz1188 — Europe+1 and other cross-border corridors, split into sub-themes the research must check one by one. */
export const CROSS_BORDER_CHECKLIST: Record<ChokeRegion, string> = {
  IN: 'EUROPE+1 sub-themes (Europe moving supply away from China / Russia and from its own high-energy-cost plants): (a) ammunition, explosives, propellants, shells and fuzes for European rearmament; (b) forgings, castings and machined parts for European rail, wind, aerospace, defence and industrial OEMs; (c) transformers, switchgear, cables and conductors for the European grid build-out; (d) specialty and agro-chemical intermediates replacing closed European capacity; (e) pharma API / CDMO under EU supply-security rules; (f) auto and EV components moved from China; (g) electronics / EMS and PCB assemblies for European OEMs; (h) textiles, leather and engineering goods under the India–EU / India–UK trade deals; (i) shipbuilding, ship repair and marine equipment. Also: China+1 for US buyers, US tariffs on China, Middle-East grid and energy projects.',
  US: 'Cross-border: European rearmament buying US ammunition, air defence, drones and components; US reshoring and tariffs (domestic capacity for chips, rare-earth magnets, castings, forgings, steel, pharma ingredients); LNG and energy equipment for Europe; US suppliers to the European grid and nuclear build-out; China+1 supply-chain moves.',
};

export const CHOKE_CHECKLIST: Record<ChokeRegion, string> = {
  US: 'AI memory and storage (HBM, DRAM, NAND / enterprise SSD, HDD, controllers); optical interconnect (transceivers, lasers, co-packaged optics, fibre); advanced packaging, test and substrates (probe cards, test sockets, ABF, hybrid bonding); data-centre power (switchgear, transformers, gas turbines and engines, fuel cells, batteries / ESS, power semis, 800V DC); cooling (liquid cooling, chillers); grid and transmission equipment and contractors; nuclear fuel and SMRs (enrichment, HALEU, components); critical minerals (rare-earth magnets, gallium, tungsten, antimony, copper); defence and munitions (energetics, drones, counter-drone, space, shipbuilding); semicap sub-systems; industrial automation and robotics components; specialty chemicals and electronic materials; GLP-1 / biologics CDMO and medical consumables; aviation aftermarket (engines, MRO, castings).',
  IN: 'Power equipment (transformers, switchgear, conductors, cables, meters); electronics manufacturing and components (EMS, PCBs, ODM, semiconductor OSAT / ATMP); defence (munitions, explosives, propellants, electronics, forgings, shipbuilding, drones) and Europe+1 defence exports; castings and forgings exported to Europe / US (aerospace, industrial, rail, wind); specialty chemicals and CDMO / API for global pharma; data-centre build (power, cooling, construction); nuclear and grid capex suppliers; capital goods for railways / metro (only specific qualified suppliers); copper / aluminium value-added products; rare-earth magnets and critical minerals; aviation MRO and aerospace components; industrial gases and engineered products for export.',
};

export function diffRuns(prev: Pick<ChokeReport, 'regions'> | null, next: Pick<ChokeReport, 'regions'>): ChokeChange[] {
  if (!prev) return [];
  const out: ChokeChange[] = [];
  for (const g of next.regions) {
    const p = prev.regions.find((x) => x.region === g.region);
    if (!p) continue;
    // zzz1186 — the same theme reworded ("High-density, point-of-load …" vs "High-density point-of-load …") is not a change
    const same = (x: string) => p.themes.some((t) => sameTheme(t.name, x)), was = (x: string) => g.themes.some((t) => sameTheme(t.name, x));
    for (const t of g.themes) if (!same(t.name)) out.push({ region: g.region, kind: 'ADDED', what: `theme: ${t.name}`, from: null, to: null });
    for (const t of p.themes) if (!was(t.name)) out.push({ region: g.region, kind: 'DROPPED', what: `theme: ${t.name}`, from: null, to: null });
    const cands = (v: ChokeRegionView) => {
      const m = new Map<string, { stage: string | null; theme: string }>();
      for (const t of v.themes) {
        for (const c of (t.candidates || [])) m.set(c.ticker.toUpperCase(), { stage: c.jstage, theme: t.name });
        for (const c of [...(t.leaders || []), ...(t.smallMid || [])]) if (c?.ticker && !m.has(String(c.ticker).toUpperCase())) m.set(String(c.ticker).toUpperCase(), { stage: null, theme: t.name });
      }
      return m;
    };
    const pc = cands(p), nc = cands(g);
    for (const [k, v] of nc) {
      const o = pc.get(k);
      if (!o) out.push({ region: g.region, kind: 'ADDED', what: `${k} (${v.theme})`, from: null, to: v.stage });
      else if (o.stage && v.stage && o.stage !== v.stage) out.push({ region: g.region, kind: 'CHANGED', what: `${k} J-stage`, from: o.stage, to: v.stage });
    }
    for (const [k, v] of pc) if (!nc.has(k)) out.push({ region: g.region, kind: 'DROPPED', what: `${k} (${v.theme})`, from: v.stage, to: null });
  }
  return out.slice(0, 40);
}

const pctx = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Math.round(v)}%`);
/** The report as plain text (for copying). */
export function chokeAsText(r: ChokeReport): string {
  const out: string[] = [];
  for (const g of r.regions) {
    out.push(g.region === 'US' ? '🇺🇸 UNITED STATES' : '🇮🇳 INDIA', '');
    if (!g.themes.length) out.push('No qualifying themes in this run.', '');
    for (const t of g.themes) {
      out.push(`🔥 ${t.name} ${t.emoji}`.trim());
      out.push(`Why: ${t.why}`);
      if (t.necessity) out.push(`Necessity: ${t.necessity}`);
      if (t.constraint) out.push(`Supply constraint: ${t.constraint}`);
      if (t.supply || t.tightness !== undefined) out.push(`Supply now: ${t.supply || '—'}${t.tightness ? ` — ${t.tightness}` : ''}`);
      if (t.driver && t.driver !== 'DOMESTIC') out.push(`Demand driver: ${DRIVER_WORD[t.driver] || t.driver}`);
      if (t.valueCapture) out.push(`Value capture: ${t.valueCapture}`);
      if (t.breakers) out.push(`What could remove it: ${t.breakers}`);
      for (const c of t.candidates || []) {
        out.push(`  • ${c.name} (${c.ticker}) — ${c.exposure}, ${J_WORD[c.jstage]} — ${c.product}`);
        out.push(`    Evidence: ${c.inflection}`, `    Next: ${c.milestone} · Invalidation: ${c.invalidation} · Concern: ${c.concern}`);
        if (c.multiples) out.push(`    Scenario ${c.scenario?.years}y (calculated): bear ${c.multiples.bear}x · base ${c.multiples.base}x · bull ${c.multiples.bull}x (P/E now ${c.multiples.currentPe}) · ${c.scenario?.basis}`);
        if (c.facts) out.push(`    Data: sales q ${pctx(c.facts.revQ)} / yr ${pctx(c.facts.revA)} · op margin ${c.facts.opm == null ? '—' : `${Math.round(c.facts.opm)}%`} · 1y ${pctx(c.facts.p1y)} · 5y ${pctx(c.facts.p5y)}`);
      }
      if (!(t.candidates || []).length) out.push('  No qualifying small / mid-cap candidates yet.');
      if ((t.reference || []).length) out.push(`  Reference leaders: ${t.reference.map((c) => `${c.name} (${c.ticker})`).join(', ')}`);
      out.push('');
    }
    const pb = g.playbook;
    out.push(`🎯 Investor Playbook — ${g.region === 'US' ? 'US' : 'India'}`);
    const sec = (h: string, a?: string[]) => { if (a?.length) { out.push(h); for (const x of a) out.push(`• ${x}`); } };
    sec('Strongest evidence:', pb.strongest); sec('Needs confirmation:', pb.confirm); sec('Upcoming milestones:', pb.milestones); sec('Would weaken the thesis:', pb.disconfirming); sec('Valuation to watch:', pb.valuation);
    out.push('');
  }
  return out.join('\n').trim();
}
