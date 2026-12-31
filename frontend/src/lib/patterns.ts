/** Indexes are stable and zero-based except for the 1–10 milestone ladder.
 * A hit is an evidence lead in supplied text, never an investment recommendation.
 * Do not assume intermediate milestones on the strength of a later observation.
 */
export const patterns = [
  'Low → high margin', 'Commodity → CDMO', 'Debt → growth', 'Traditional → technology',
  'Capacity inflection', 'Customer inflection', 'Parent transformation', 'Acquisition transformation',
  'Product-mix shift', 'TAM expansion', 'Export inflection', 'Utilisation inflection',
  'Recurring revenue', 'Consolidation winner', 'Perception transformation',
] as const;

export const stages = [
  'Strategy announced', 'Partnership / capex', 'Facility ready', 'Customer qualification',
  'First commercial order', 'First revenue', 'Revenue accelerates', 'Margin expands',
  'Second / third customer', 'Capacity expanded again',
] as const;

export const evidenceLabels = [
  'Management statement', 'Quantified guidance', 'Capex approved or partnership signed',
  'Facility ready', 'Customer qualification or product approval', 'Commercial order',
  'Commercial production', 'Revenue visibility', 'Margin improvement',
  'Cash flow improvement', 'Additional customer, product or market',
] as const;

const margin = /\b(?:gross|operating|ebitda|ebit|opm|profit) margins? (?:has |have )?(?:expanded|improved|rose|increased|grew|up|widened)\b|\b(?:opm|ebitda margin) (?:gain|expansion|improvement) of [\d.]+ (?:bps|basis points)|\bopm (?:rose|expanded|improved|increased|up)\b|\bmargins? (?:expanded|improved|rose|widened) by [\d.]+ (?:bps|basis points)/;
const ready = /\b(?:commissioned|inaugurated|operationalised|operationalized) (?:\w+ ){0,5}(?:plant|unit|facility|production line|factory|capacity)\b|\b(?:facility|plant|unit|production line|factory) (?:is |was |has been |now ){0,2}(?:ready for production|commissioned|operational|began production|started operations)\b/;
const repeatCapacity = /\b(?:capacity (?:was |has been )?(?:expanded|increased) again|(?:commissioned|opened) (?:\w+ ){0,2}(?:second|third|another|additional|2nd|3rd) (?:\w+ ){0,3}(?:plant|unit|facility|production line|factory))\b/;
const approved = /\b(?:approved|sanctioned|cleared) (?:\w+ ){0,4}(?:capex|capital expenditure|capacity expansion)|\b(?:capex|capital expenditure|capacity expansion) (?:of .{1,26}? )?(?:was |has been )?approved\b|\b(?:signed|formed|entered into) (?:\w+ ){0,3}(?:joint venture|jv|strategic partnership)\b|\b(?:strategic partnership|joint venture|jv) (?:was )?signed\b/;
const qualified = /\b(?:customer|oem|client|vendor|product) (?:qualification|approval) (?:was |has been )?(?:received|completed|obtained|secured|granted)\b|\b(?:received|obtained|secured|completed|passed) (?:\w+ ){0,3}(?:customer|oem|client|product|vendor) (?:qualification|approval)\b|\b(?:qualified|approved) (?:as (?:a |an )?(?:supplier|vendor)|by (?:\w+ ){0,2}(?:customer|client|oem))\b/;
const order = /\b(?:received|secured|won|landed|bagged|signed|awarded|booked) (?:\w+ ){0,5}(?:(?:purchase|commercial|supply|firm|export|repeat|first|maiden|binding|initial|work) orders?|(?:offtake|off take|supply|commercial|customer|export) (?:contract|agreement)s?)\b|\b(?:commercial|purchase|supply|first|maiden|repeat|export) orders? (?:was |were )?(?:won|secured|received|booked)\b|\b(?:receipt of|received|secured|bagged|won|wins|secures|awarded) (?:\w+ ){0,3}orders? (?:from|for|worth|valued at|aggregating|amounting to)\b|\b(?:receipt of|received|secured) (?:a |the )?letter of award\b/;
const extraCustomer = /\b(?:added|onboarded|won|signed|secured|acquired) (?:\w+ ){0,2}(?:second|third|2nd|3rd|another|additional|multiple|two new|three new) (?:\w+ ){0,2}(?:customers?|clients?|oems?)\b/;
const newMarket = /\b(?:entered|entered into|penetrated|expanded into|launched in) (?:\w+ ){0,3}(?:new|additional|adjacent) (?:\w+ ){0,2}(?:markets?|categories|category|geographies|countries|segments?|verticals?)\b|\b(?:addressable market|tam) (?:grew|expanded|increased|doubled)\b/;
const commercial = /\b(?:started|commenced|began|ramped up) (?:\w+ ){0,3}commercial (?:production|supply|dispatches|shipments|operations)\b|\bcommercial (?:production|supply|dispatches|shipments|operations) (?:has |have )?(?:commenced|began|started|ramped up)\b/;
const patternsByText = [
  /\bpremi(?:umi[sz]ation|um products? share (?:increased|rose))\b/,
  /\b(?:cdmo|crams|custom manufacturing|contract development and manufacturing) (?:business |segment |division )?(?:contract|order|sales grew|revenue grew|expanded|commercial supply|win|launched)\b|\b(?:entered|expanded|started|launched|commenced|shifted to|moved into|transitioned to|won) (?:\w+ ){0,4}(?:cdmo|crams|custom manufacturing|contract development and manufacturing)\b/,
  /\b(?:net debt|borrowings|debt|interest costs?|finance costs?) (?:has |have |was )?(?:fell|declined|reduced|down|halved|repaid|decreased|cut)\b|\b(?:repaid|reduced|cut|retired) (?:\w+ ){0,3}(?:debt|borrowings|loans)|\b(?:turned|became|now) debt free\b|\bdeleveraged\b/,
  /\b(?:entered|launched|started|commissioned|formed|signed|developed|adopted|deployed) (?:\w+ ){0,4}(?:semiconductor|advanced technology|advanced technologies|robotics|digital platform|ai platform|automation platform|new technology|technology transfer)\b/,
  /\b(?:installed|production|manufacturing|annual|plant) capacity (?:rose|increased|expanded|grew|doubled|tripled)|\b(?:added|doubled|expanded|increased) (?:\w+ ){0,3}capacity\b(?! utili[sz]ation)|\bcapacity (?:expanded|increased|doubled) (?:by|to|from)\b/,
  /\b(?:added|won|signed|onboarded|secured) (?:\w+ ){0,3}(?:new|first|major|global) (?:\w+ ){0,2}(?:customers?|clients?|oems?)\b/,
  /\b(?:new parent company|new controlling shareholder|change of control completed|(?:became|becomes) (?:a |the )?(?:majority shareholder|new promoter|subsidiary of)|(?:was |been )?acquired by|promoter changed to)\b/,
  /\b(?:completed|closed|finalised|finalized|concluded) (?:\w+ ){0,3}(?:acquisition|takeover|merger)\b|\bacquisition (?:of .{1,45}? )?(?:was |has been )?completed\b|\bacquired (?:a |an |the )?(?:majority|controlling|[\d.]+%|entire) (?:equity )?(?:stake|interest|business|shareholding)\b/,
  /\b(?:product|revenue|sales) mix (?:has )?(?:shifted|improved|enriched|upgraded)|\b(?:shift(?:ed)? (?:towards?|to)|higher (?:share|contribution) (?:of|from)|increased (?:contribution|share) (?:of|from)) (?:\w+ ){0,2}(?:premium|high value|higher value|value added|high margin|higher margin|specialty|speciality) products?\b/,
  newMarket,
  /\b(?:exports?|export (?:sales|revenue|volumes?|share)|international sales|overseas sales|global sales) (?:have |has )?(?:accelerated|rose|grew|surged|increased|doubled|tripled|expanded|up)\b|\b(?:began|started|commenced) exports? to\b/,
  /\b(?:capacity |plant |factory )?utili[sz]ation (?:levels? )?(?:at (?:the |our )?(?:[a-z0-9]+ ){0,4}(?:plant|unit|facility|factory) )?(?:has |have )?(?:improved|increased|rose|grew|climbed|ramped up|up)\b|\b(?:improved|higher|increased) (?:plant |capacity )utili[sz]ation\b/,
  /\b(?:recurring revenue|subscription revenue|arr) (?:increased|rose|grew|doubled|expanded|up)|\b(?:received|secured|won|booked|signed) (?:\w+ ){0,3}(?:repeat orders?|repeat commercial supply|(?:multi year|long term) (?:supply|offtake|commercial) (?:agreements?|contracts?))\b/,
  /\b(?:market share (?:has )?(?:increased|rose|grew|improved|expanded|gained|up)|(?:gained|grew|increased|expanded|captured|improved) (?:\w+ ){0,3}market share|market share gains? of [\d.]+ (?:bps|basis points))\b/,
  /\b(?:returned to profit(?:ability)?|turned profitable|back in the black|achieved (?:a )?(?:profit|operating|financial) turnaround|swung (?:from loss )?to (?:a )?profit|loss to profit turnaround)\b/,
] as const;

const firstOrder = /\b(?:first|maiden|initial) (?:\w+ ){0,3}(?:order|offtake agreement|supply agreement|commercial contract)\b/;
const milestones = [
  /\b(?:announced|unveiled|outlined) (?:\w+ ){0,4}(?:strategy|roadmap)\b/,
  approved, ready, qualified, firstOrder,
  /\b(?:generated|booked|recorded|reported|recognised|recognized|earned) (?:\w+ ){0,3}(?:first|initial|maiden) (?:commercial )?(?:sales|revenue|revenues)\b|\b(?:first|maiden) (?:commercial )?revenue (?:booked|recognised|generated|recorded|earned)\b/,
  /\b(?:sales|revenue) (?:growth |run rate )?(?:has )?accelerated\b|\b(?:sales|revenue) growth (?:rose|increased|improved) from\b/,
  margin, extraCustomer, repeatCapacity,
] as const;

const checklist = [
  /\bmanagement (?:said|stated|confirmed|reported|disclosed|announced)|\b(?:on|during) (?:the )?(?:earnings call|concall)\b/,
  /\b(?:guidance|guided for|guided to) .{0,55}\d(?:\.\d+)?\s*(?:%|cr\b|crore|million|billion|bps)/,
  approved, ready, qualified, order, commercial,
  /\b(?:order book|backlog) (?:stood at |of |at |reached |rose to |grew to )?(?:rs\.?|inr|usd|₹|\$)?\s*\d/,
  margin,
  /\b(?:free cash flow|operating cash flow|cash flow from operations|ocf|fcf) (?:has )?(?:turned positive|rose|grew|increased|improved|doubled|up)\b/,
  /\b(?:launched|commercialised|commercialized) (?:\w+ ){0,3}new (?:product|category|platform)s?\b/,
] as const;

// Work at clause level to retain completed events alongside separate forward guidance.
// Conservative by design. A missed candidate can be reviewed. A plan must not become an order.
const uncertain = /\b(?:no|not|never|cannot|without|neither|failed|denied|awaiting|pending|delayed|postponed|cancellation|cancelled|canceled|termination|terminated|rumou?red|speculative|proposed|potential|plans?|planning|planned|intent|outlook|unlikely|hopes?|exploring|possible|potentially|awaits?|likely|will|would|may|might|could|should|expected|expects?|targets?|aims?|projected|forecast|anticipates?|intends?|if|yet to|to be|due to be|is to|set to|under discussion|subject to|seeking|seeks|non binding|notified of cancellation|reversed|risk of|delays?|stalled|rumors?|speculation|hypothetical|not yet|under review|unconfirmed)\b|n['’]t\b|\?/;
export function disputedOrder(text:string){
  return /\b(?:orders?|award|contract)\b/i.test(text)&&/\b(?:gst|cgst|sgst|igst|tax|tribunal|court|adjudication|litigation|penalt\w*|sebi|commissioner|show cause|regulatory action|cancel\w*|terminat\w*|withdrawn|rescinded|revoked|annulled)\b/i.test(text);
}
function clauses(text: string) {
  if (typeof text !== 'string') return [];
  return text.split(/[\n;!|•]+|\.(?=\s|$)/).filter(sentence=>!disputedOrder(sentence)).join(';').toLowerCase().replace(/[-–—]/g, ' ').replace(/\b(announced|unveiled|outlined) (?:a |the )?(?:new )?expansion plans?\b/g, '$1 expansion strategy').split(/[\n;!|•]+|\.(?=\s|$)|,\s+(?=[a-z])|\b(?:but|whereas|however|while)\b/)
    .map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>x && !uncertain.test(x));
}

export function classify(text:string,observed?:Set<number>): {patterns:number[];stage:number|null} {
  const found = new Set<number>();
  let stage:number|null = null;
  const mark=(n:number)=>{observed?.add(n);return Math.max(stage??0,n)};
  for (const x of clauses(text)) {
    patternsByText.forEach((rule,i)=>{ if(rule.test(x))found.add(i); });
    if(margin.test(x))found.add(0);
    if(ready.test(x)||repeatCapacity.test(x)||/\b(?:commencement of commercial production|commercial production (?:has )?commenced|commenced commercial production) (?:at|from|in) (?:\w+ ){0,5}(?:plant|unit|facility|factory)\b/.test(x))found.add(4);
    if(approved.test(x)&&/\bcapacity expansion\b/.test(x))found.add(4);
    if(order.test(x)||extraCustomer.test(x))found.add(5);
    if(commercial.test(x)&&/\b(?:plant|unit|facility|factory)\b/.test(x))stage=mark(3);
    milestones.forEach((rule,i)=>{
      if(rule.test(x) && (i!==4 || order.test(x))) stage=mark(i+1);
    });
  }
  return {patterns:[...found].sort((a,b)=>a-b),stage};
}

export function evidenceOf(text:string):number[] {
  const parts=clauses(text);
  return checklist.flatMap((rule,i)=>parts.some(x=>rule.test(x) || (i===10 && (newMarket.test(x)||extraCustomer.test(x))))?[i]:[]);
}
