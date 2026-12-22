// zzz1408 — PROOF READER for the 10-stage ladder and the 15 transformations (pure).
// Before: all evidence was joined into one string and any word anywhere counted. A live check of 23 companies (21 Dec 2026) found the
// stage wrong in 10 and about half of the text-based transformations false: "exports were impacted by slowdown" = Export inflection,
// "Securities and Exchange COMMISSION" = plant commissioned, "ACQUIRE, store and transmit data" = acquisition, "should be ramped up
// by March 2029" = done. Now every line is read clause by clause, and a clause only counts when it says the thing HAPPENED:
//   plan    — will / expect / intend / target / by FY29 … (a plan can only prove stages 1–2)
//   against — impacted by, slowdown, delayed, yet to, not … (never proves anything)
//   other   — the industry / country / a competitor is the subject (never proves the company's own step)

export interface Clause { t: string; plan: boolean; against: boolean; other: boolean }

const PLAN_RE = /\b(will|would|shall|should be|could|expect(?:s|ed|ing)?|intend(?:s|ed|ing)?|intention|plan(?:s|ned|ning)? (?:to|for|on)|aim(?:s|ing|ed)?|target(?:s|ed|ing)?|propos(?:e|es|ed|al)|efforts? to|ambition|aspir\w*|potential(?:ly)?|likely to|going to|looking (?:to|at)|explor(?:e|ing)|in the process of|on track|under (?:construction|implementation|development|discussion|evaluation)|upcoming|opportunit(?:y|ies)|poised|once (?:we|the|it)|to be \w+(?:ed|en|un)|to (?:add|begin|start|commence|commission|expand)|by (?:the )?(?:end|early|mid|late|next)|by (?:march|june|september|december|q[1-4]|fy ?\d{2,4}|h[12]|cy ?\d{2,4}|20[2-9]\d))\b/;
const DONE_RE = /\b(?:ha(?:s|ve) (?:been |now |already |also |successfully |recently |since )*(?:commenced|started|begun|commissioned|completed|doubled|expanded|added|secured|received|won|acquired|entered|launched|qualified|approved|grown|increased|improved|risen|reached|crossed|obtained|signed|gained|repaid|become|bagged|been awarded|inaugurated|delivered))\b/;
const AGAINST_RE = /\b(not|no longer|yet to|never|without|impacted by|affected by|slow ?down|slowed|declin\w*|decreas\w*|fell|lower(?:ed)? demand|delay\w*|postpon\w*|deferr?\w*|cancel\w*|terminat\w*|headwind\w*|weak(?:er|ness)?|loss of|lost|shut ?down|suspend\w*|forward[- ]looking)\b/;
const OTHER_RE = /\b(?:the |global |indian |domestic )?(?:industry|sector|market)(?:'s)?\b[^.]{0,40}\b(?:is|are|was|were|will|has|have|requir|need|growth|size|capacity)|\bindia(?:'s)? (?:is|has|will|needs|plans|installed)|\b(?:government|competitors?|china|the country|national)\b[^.]{0,40}\b(?:is|are|has|have|will|plans?|target|capacity)|\bdouble the capacity required\b/;

const PAST_RE = /\b(?:received|receipt of|secured|bagged|bags|won|wins|awarded|signed|commissioned|commenced|started|completed|acquired|launched|inaugurated|doubled|expanded|added|entered|obtained|approved|delivered|qualified)\b/;
/** Wording that looks negative but is not: "despite weak demand, …", "not only …", "without any debt", "debt declined". */
const calm = (s: string) => s.replace(/\b(?:despite|notwithstanding)\b[^,]{0,90},/g, ' ').replace(/\bnot only\b/g, ' ').replace(/\bwithout (?:any |taking )?(?:debt|dilution|borrowing)\b/g, ' ')
  .replace(/\b((?:net |gross )?(?:debt|borrowings|finance costs?|interest costs?|losses|receivable days|working capital))\b([^.,]{0,30}?)\b(?:declin\w*|decreas\w*|fell|lower\w*)/g, '$1$2 reduced');
/** Lines → lower-case clauses with their flags. A clause boundary keeps "have doubled our capacity or plan to" as done + plan. */
export function clausesOf(lines: readonly string[]): Clause[] {
  const out: Clause[] = [];
  for (const l of lines) {
    // slide text glues words: "₹50 croreto be commercialized in Q4FY27" is a plan (zzz1413)
    for (const sentence of calm(l.toLowerCase().replace(/\s+/g, ' ').replace(/([a-z\d])to be (?=\w+(?:ed|en)\b)/g, '$1 to be ')).split(/(?<=\w[\w%)][.!?;])\s+|\s[—–•|]\s|;/)) {
      const whole = OTHER_RE.test(sentence) && !/\b(we|our|the company|company's)\b/.test(sentence);
      for (const c of sentence.split(/,\s+(?=(?:which|while|whereas|but|and (?:we|it|the|will|is|are|plan|expect))\b)|\s+(?:but|while|whereas|although|however|or (?=(?:plan|will|expect|intend)))\s*|\s+and (?=(?:we |it |the company )?(?:will|plan|expect|intend|aim|is expected|are expected)\b)/)) {
        // "received an order worth ₹450 crore, | to be executed by March 2028": the order happened, the execution is the plan
        const cut = c.search(/,?\s*\b(?:which (?:will|is|are|shall)\b|to be \w+(?:ed|en|un)\b|(?:is |are |was )?expected to\b|scheduled (?:to|for)\b|over the next\b)/);
        const head = cut > 3 ? c.slice(0, cut) : c, tail = cut > 3 ? c.slice(cut) : '';
        for (const [part, isTail] of [[head, false], [tail, true]] as const) {
          const t = part.replace(/^[\s,]+/, '').trim(); if (t.length < 4) continue;
          // no finished verb before a plan ("commercial production | expected to start") → the whole thing is still a plan
          const plan = isTail || (tail && !isTail && !PAST_RE.test(t)) || (PLAN_RE.test(t) && !DONE_RE.test(t));
          out.push({ t, plan: !!plan, against: AGAINST_RE.test(t), other: whole });
        }
      }
    }
  }
  return out;
}
/** The first clause that proves `re` happened to this company (null = none). */
export const proved = (cs: readonly Clause[], re: RegExp): string | null => cs.find((c) => !c.plan && !c.against && !c.other && re.test(c.t))?.t ?? null;
/** Said or done (stages 1–2 only: an announced plan is what those stages mean). */
export const stated = (cs: readonly Clause[], re: RegExp): string | null => cs.find((c) => !c.against && !c.other && re.test(c.t))?.t ?? null;

/** regulator news that is not a pass */
export const NOT_APPROVAL_RE = /warning letter|form 483|\b483\b|pending|shareholders?|members|board (?:of directors )?approv|\b(?:bse|nse|stock exchange)\b|in-principle|listing|reappointment|re-appointment/;
export const DEAL_RE = /\b(acquired|acquires|acquisition of|acquisition (?:is |was |has been )?(?:completed|closed)|completed (?:the |its )?acquisition|(?:agreement|agreed) to acquire|to acquire (?:a |an |\d|100|majority|the (?:business|assets|entire|remaining)))/;
/** words around "acquire" that are not a deal */
export const NOT_DEAL_RE = /acquisition[- ](?:related|cost|integration cost)|(?:customer|client|user|land|data|talent|patient|loan) acquisition|acquire(?:s|d)? (?:data|customers?|clients?|users?|images?|signals?|knowledge|skills)|acquire, store/;

export const STAGE_RE: Record<number, RegExp> = {
  1: /\b(strategy|plans? to|targets?|guidance|guided|vision|roadmap)\b/,
  2: /\b(capex|capital expenditure|joint venture|\bjv\b|partnership|tie-up|collaboration)\b/,
  3: /\b(commissioned|commissioning (?:of|completed)|(?:plant|facility|line|unit) (?:is |are |now )?(?:ready|operational|commissioned)|new (?:plant|facility|line|unit)[^.]{0,40}(?:commissioned|operational|inaugurated|started|commenced|ready)|inaugurated|capacity (?:added|commissioned))\b/,
  4: /\b(qualified (?:by|for|as|with)|qualification (?:completed|received|from|achieved)|(?:usfda|us fda|mhra|ema|cdsco|dcgi)[^.]{0,50}\b(?:approv\w*|clearance|nod|zero observations|no observations|eir)|(?:approval|clearance|nod|eir|establishment inspection report|zero observations)[^.]{0,50}\b(?:usfda|us fda|mhra|ema|cdsco|dcgi)|certifi(?:ed|cation (?:from|received|for))|validated by|empanell?ed)|(?:received|obtained)[^.]{0,30}\b(?:customer|product|type|vendor|technical|marketing|oem|rdso|defen[cs]e|regulatory) (?:\w+ )?approval|(?:customer|product|type|vendor|marketing|oem|rdso) approval (?:received|granted|obtained)|(?:product|drug|customer)s? (?:has |have |been |was |were )*approved/,
  5: /\b(orders? (?:win|wins|won|worth|inflow|received|of (?:₹|rs|inr|\$|usd))|(?:won|wins?|secured|received|bagged|bags?|awarded)[^.]{0,30}\b(?:orders?|contracts?)|contracts? (?:win|won|worth|awarded|of (?:₹|rs|\$))|letter of award|\bloa\b|(?:signed|entered|executed|secured)[^.]{0,40}\b(?:supply|offtake) agreement|(?:supply|offtake) agreement (?:signed|with))\b/,
  6: /\b(first revenue|commercial production (?:from|at|since)|commercial production (?:of|for)[^.]{0,70}\b(?:started|began|begun|commenced)|production (?:has |have |was )?(?:started|began|begun|commenced)|(?:started|began|commenced) (?:commercial )?(?:production|supplies|deliveries|shipments)|ramped up|ramping up|ramp-up (?:is )?(?:progressing|continues|underway))\b/,
  9: /\b(?:(?:second|third|another|additional|new|marquee|\d+ new) (?:\w+ ){0,2}(?:customers?|clients?|oems?|geograph\w+)[^.]{0,30}\b(?:added|won|onboarded|signed|entered|secured)|(?:added|won|onboarded|signed|secured|entered)[^.]{0,30}\b(?:second|third|another|additional|new|marquee|\d+ new) (?:\w+ ){0,2}(?:customers?|clients?|oems?|geograph\w+)|(?:secured|received|won|booked)[^.]{0,20}\brepeat orders?)\b/,
  10: /\b((?:doubled|tripled|expanded|increased|raised) (?:our |its |the |total |installed |production |manufacturing )*capacity|capacity (?:has |was |been )*(?:doubled|expanded|increased) (?:to|from|by)|phase[- ]?(?:2|3|ii|iii)[^.]{0,30}(?:commissioned|operational|completed|commenced)|(?:second|third) (?:plant|line|facility)[^.]{0,30}(?:commissioned|operational|commenced))\b/,
};

const UP = '(?:grew|grown|rose|risen|increas\\w*|improv\\w*|up|doubled|tripled|higher|growing|expanded|gained|scal\\w*)';
export const TR_RE: Record<number, RegExp> = {
  2: /\b(cdmo|crams|custom (?:manufactur\w*|synthesis)|(?:shift|mov|transition|expan|enter|diversif)\w*[^.]{0,40}\bspecial(?:i)?ty|special(?:i)?ty[^.]{0,30}(?:share|contribut\w*|grew|rose|now))/,
  3: /\b(deleveraged|debt[- ]free|repaid|prepaid|net cash (?:position|positive))/,
  4: /\b(?:enter|launch|start|shift|transition|won|order|suppl|deliver|commission|develop|commenc|acquir|deploy)\w*\b[^.]{0,60}\b(semiconductor|artificial intelligence|\bai\b|data cent(?:er|re)s?|electronics|\bev\b|battery|software|digital)|\b(semiconductor|data cent(?:er|re)s?|electronics|battery|software)\b[^.]{0,40}\b(?:orders?|revenue|sales|segment|business)\b/,
  7: /\b(open offer|takeover|new promoter|new parent|change (?:in|of) (?:control|promoter|management control))/,
  9: new RegExp(`\\b(?:(?:shift|chang|better|richer|favou?rable|improv|higher|superior)\\w*[^.]{0,30}\\b(?:product |revenue |business |sales )?mix\\b|mix[^.]{0,20}\\b(?:shifted|improved|moved|towards?)|(?:value[- ]added|premium|higher[- ]margin|high[- ]margin)[^.]{0,50}\\b(?:share|${UP}|contribut\\w*|from \\d|now \\d|\\d+ ?%))`),
  10: /\b(?:entered|launched|forayed|added|started|commenced|diversified)\b[^.]{0,40}\b(?:new|adjacent|another) (?:\w+ )?(?:categor\w+|segments?|verticals?|markets?|geograph\w+|business(?:es)?|product (?:line|categor\w+))|\bdiversified into\b/,
  11: new RegExp(`\\bexports?\\b[^.]{0,50}\\b(?:${UP}|orders?|won|started|commenced|first|new|healthy|strong|\\d+ ?%)|\\b(?:${UP}|first|new|won|secured|received|strong|healthy)\\b[^.]{0,40}\\bexports?\\b`),
  12: new RegExp(`\\butili[sz]ation\\b[^.]{0,40}(?:\\b${UP}|\\d+ ?%)|\\b${UP}[^.]{0,30}\\butili[sz]ation`),
  13: /\b(recurring (?:revenue|orders?|business|income)|repeat orders?|annuity|subscription|long[- ]term (?:contracts?|agreements?|supply)|multi[- ]year)/,
  14: new RegExp(`\\bmarket share\\b[^.]{0,30}\\b(?:${UP}|gains?)|\\b(?:gain\\w*|${UP})\\b[^.]{0,20}\\bmarket share`),
};
