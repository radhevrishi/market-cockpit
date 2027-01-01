// zzz1492 — the catalyst of a company: what happened or is announced, when, how large, from which paper. Pure and tested.
// Asked by the owner on 29 Dec 2026 ("catalyst not shown for those companies"). The text itself must say it: an order won, a plant started or
// approved, a regulator's approval, a deal, a new product or contract, promoters buying. Results, visits, court and tax letters are none.
import type { BetMarket } from './bets-chart';
import { orderValue } from './transformational/core';
import { cleanFilingLine } from './filing-text';

const decodeName = (v: string) => v.replace(/&(?:amp|#0?38);/gi, '&').replace(/&(?:apos|rsquo|#0?39|#8217);/gi, "'").replace(/&quot;/gi, '"').replace(/&nbsp;|&#160;/gi, ' ');
export type CatKind = 'ORDER' | 'PLANT' | 'APPROVAL' | 'DEAL' | 'CONTRACT' | 'PRODUCT' | 'BUYING' | 'GUIDE' | 'BACKLOG';
export const CAT_WORD: Record<CatKind, string> = { ORDER: 'Order', PLANT: 'New capacity', APPROVAL: 'Approval', DEAL: 'Deal', CONTRACT: 'New contract', PRODUCT: 'New product', BUYING: 'Promoters buy', GUIDE: 'Guidance raised', BACKLOG: 'Order book' };
export interface Cat {
  k: CatKind; t: string; /** day it became public */ d: string | null; /** happened, or still to come */ done: boolean;
  /** size against a year of sales (orders), the company's plant (capacity) or its market value (deals), in % */ pct: number | null; of: 'yearly sales' | 'net fixed assets' | 'market value' | 'capacity' | null;
  /** the sum itself, as text */ amt: string | null;
  /** told in a call or presentation without saying when it happened; `d` is the day of the paper */ told?: boolean;
  /** several orders added up (a quarter's inflow): a contractor needs that all the time, so it is no single event */ sum?: boolean;
  /** an order that runs over several years: `pct` is what it adds a year */ yrs?: number;
  /** still to come: a newer filing put it off · its own date has passed without a confirmation · nearly finished in its own words */ wait?: 'late' | 'past' | 'near';
  src: string; url: string | null; /** the company's own paper, not the press */ own: boolean;
}

// `[^.;]` in the rules below means "same statement"; `same` lets a decimal point through (19.56 lakh, ₹45.15 Cr)
const same = (r: RegExp) => new RegExp(r.source.replace(/\[\^\.;\]/g, '(?:[^.;]|\\.(?=\\d))'), r.flags);
const NOISE = /\b(audio|recording|visit|one-on-one|investor(?:s)? (?:meet|call|presentation|conference)|analyst|earnings call|transcript|newspaper|postal ballot|trading window|clarification|sought|ESOP|stock options?|split|bonus|dividend|record date|GST|tax|ITC|penalt|demand notice|arbitral|high court|\bHC\b|tribunal|litigation|guarantee|unsecured loan|lends?|loan|strike[- ]off|registered office|credit rating|export excellence|terminat\w*|resign\w*|appoint\w*|form 483|procedural observations|warning letter|fire(?![- ](?:resist|proof|retard|fight|safety))|strike|shut ?down|monitoring agency|commercial paper|debentures?|AGM|EGM|auditor|safe harbo(?:u)?r|forward-looking|risk factors|no obligation|undertakes no|webcast|scheduled for|read with para|schedule III|bankruptcy|default|recall|class action|competitors?|the exchange regarding|CCPS|capital work in progress|capitali[sz]ed|market size|industry (?:size|growth)|tender offer price)\b/i;
/** Borrowing, buybacks and accounting talk use the same words as a plant or a deal; hopes, history and conversation are no event either. */
const TALK = /\b(?:amorti[sz]ation|costs? (?:related|associated)|contribution|adjusted EBITDA|net product sales|repurchas\w*|buy-?backs?|borrowing|debt capacity|revolving|credit facilit\w*|(?:financial|funding) capacity|store count|to fund (?:growth|the)|track record|historical\w*|demoneti[sz]e|can (?:double|triple|be|expand|add|increase|do|easily)|may be|might|could|probably|either we|or plan to|is necessary|if (?:we|you|the|there)|let me|let'?s say|you (?:are|have|can|see|will|said|mention\w*)|your|sir|for example|market share|peers?|growers|the industry|I (?:sell|think|told|said|mean|guess|believe)|trillion|Government aims|highest[- ]ever|looking at|would be|kind of|wanted to|what(?:ever|'s)? (?:we|you)|expecting to get|after the scheme|originally|post-acquisition|(?:my|the) question|we (?:are|were) hoping|win rate|medium term|awaits?|(?:are|be) able to (?:acquire|onboard)|by investing in|net cash|cash (?:decreased|increased|used)|utili[sz](?:e|ing|ation)|capacity in place|debt|incorporated in|we finished last year|confident|labou?r costs?|depreciation|arbitrage|discussing|general process|going to be planning|sometime|because of various|has risen from|gone beyond|go beyond|growth priority|core key|capital expenditures? (?:during|for|in|of)|continued to (?:expand|drive|invest)|already on a|activity levels|our increased capacity|costs? increased|we think|obviously|every new|to be filed|out of this|existing facility|supplemental measure|excludes?|footnotes?|purchase order and|solar (?:power )?(?:plants?|units?|project)|roof ?top)\b|\?|\bright[?,.]?\s*$/i;
const RESULT = /\bvs\.?\s+[$₹]|\ba year ago\b|\byear[- ]over[- ]year\b|\b(?:revenue|sales|PAT|EBITDA|net income|profit)\b[^.;]{0,40}\b(?:up|rose|grew|grows|rises|falls|down|fell|increased|decreased|declined)\b[^.;]{0,20}\d|\b(?:reports?|announces?|released?|approved?)\b[^.;]{0,50}\b(?:results?|quarter(?:ly)?|EPS)\b(?![^;]*[;,] *(?:board|bhuj|plant))|\(un\)?audited/i;
/** a sample for testing brings no sales yet */
const TRIAL = /\b(?:prototypes?|samples?|trial|pilot|proto) (?:orders?|contracts?|quantit\w+)\b|\bverbal(?:ly)? (?:win|award|order)/i;
const NEG = /\b(?:not|never|denied|rejected|terminated|revoked|no (?:new )?(?:orders?|contracts?|approval)|no longer|yet to|delay(?:ed|s)?|deferred|cancel\w*|lost|withdr[ae]w\w*|shifted to|revised (?:to|completion)|postponed|unable|fail(?:ed|s)?)\b/i;
const SOON = /\bproposed\b|\bland\b[^.;]{0,30}\bfor\b|\b(?:almost|nearly) (?:through|done|complete)|\b(?:being commissioned|to commission|under commissioning|commissioning in progress)\b|\b(?:will|would|should be|taken steps to|steps to|adverse observation|to (?:set up|build|begin|start|commence|be|expand|inaugurate|acquire|invest|add|reach|launch)|plans?|planned|planning|expect\w*|propos\w*|intends?|approves?|approved|by (?:Q[1-4]|H[12]|FY|March|June|September|December|20\d\d|end)|under construction|on track|targets?|aims?|upcoming|subject to)\b/i;
const HAPPENED = /^(?:increased|expanded)\b|\b(?:commencement of|completion of|booked|totall?ed|crossed|began|begins|begun|started|starts|commenced|commences|selected|adopted|commissioned|commissions|completed?|completes|inaugurated|won|wins|secured|secures|bagged|bags|received|receives|gets|got|awarded|signed|signs|launched|launches|acquired|acquires|granted|obtained|doubled|added|adds|operational|raises?d?|becomes?)\b/i;
const WIN = String.raw`(?:won|wins?|winning|secur(?:ed|es)|bag(?:ged|s)|receiv(?:ed|es)|gets?|got|awarded|booked|landed)`;
const RULE: ReadonlyArray<[CatKind, RegExp]> = [
  ['BUYING', /\bpromoters?\b[^.;]{0,50}\b(?:acquire[sd]?|bought|buys?|purchased?|raise[sd]?|increase[sd]?)\b[^.;]{0,60}\b(?:shares?|stake)\b|\b(?:CEO|chairman|director)\b[^.;]{0,40}\bbought\b[^.;]{0,40}\bshares\b/i],
  ['APPROVAL', /\b(?:US ?FDA|FDA|EMA|MHRA|CDSCO|DCGI|ANVISA|EU[- ]GMP|WHO[- ]GMP|Health Canada|EIR|CE mark|RDSO|DGCA)\b[^.;]{0,70}\b(?:approv\w*(?! (?:block|plants?|facilit|units?|oral|therap|products?|drugs?|sites?))|clear\w*|nod|accept\w*|certif\w*|zero observations|closed)|\b(?:approv\w*|clearance|nod|certificat\w*)\b[^.;]{0,50}\b(?:US ?FDA|FDA|EMA|MHRA|CDSCO|DCGI|ANVISA|EU[- ]GMP|RDSO)\b|\b(?:adds?|gets?|receives?|granted)\b[^.;]{0,20}\b(?:marketing authori[sz]ations?|\d+ MAs?|CEP)\b/i],
  ['ORDER', new RegExp(String.raw`\b${WIN}\b[^.;]{0,70}\b(?:orders?|contracts?|LOAs?|letters? of (?:award|intent|acceptance)|mandates?|task orders?)\b|\b(?:LOA|letter of award) (?:for|worth|from)|\bnew orders? (?:worth|of|totall?ing|aggregating|valued)\b|\borders? (?:worth|aggregating|valued at) (?:[~₹$]|Rs|INR|USD|approx)|\bawarded (?:a|an|the)?[^.;]{0,40}\b(?:contract|order|project)\b`, 'i')],
  ['PLANT', /\b(?:acqui\w+|purchase[ds]?|allot\w+)\b[^.;]{0,30}\b(?:acres?|land)\b[^.;]{0,60}\b(?:plants?|facilit(?:y|ies)|factor(?:y|ies)|unit)\b|\bconstruction of\b[^.;]{0,60}\b(?:plant|facility|factory|unit)\b[^.;]{0,30}\bcompleted\b|\bcapex\b[^.;]{0,90}\b(?:almost|nearly) (?:through|done|complete[d]?)\b|\b(?:commission(?:ed|s|ing)|inaugurat\w+|commenc\w+|start(?:ed|s)|beg[aiu]ns?|set(?:s|ting)? up|build(?:s|ing)?|break(?:s|ing)? ground|opened|opens)\b[^.;]{0,70}\b(?:plants?|facilit(?:y|ies)|factor(?:y|ies)|production|commercial operations|lines?|furnace|mill|unit|warehouse|manufacturing)\b|\b(?:plants?|facilit(?:y|ies)|line|unit)\b[^.;]{0,50}\b(?:commissioned|operational|commenced|inaugurated|started|began commercial)\b|\b(?:phase|capacity)\b[^.;]{0,50}\b(?:has|have) (?:already |now )?(?:started|commenced|begun)\b|\bcapacity (?:expansion|addition)\b|\bcapacity\b[^.;]{0,50}\bfrom \d[^.;]{0,30}\bto \d|\bnew\b[^.;]{0,20}\bplant\b[^.;]{0,80}\b(?:begin|start|open|commission)\w*|\bexpansion\b[^.;]{0,90}\bcompleted\b|\bcompleted\b[^.;]{0,40}\bexpansion\b|\b(?:greenfield|brownfield|new)\b[^.;]{0,30}\b(?:facility|plant|project|unit)\b[^.;]{0,120}\b(?:outlay|capex|invest\w*)\b|\bboard (?:has )?approve[sd]\b[^.;]{0,40}\bcapex\b|\b(?:doubl\w+|tripl\w+|expand\w*|increas\w+|rais\w+|add\w*)\b[^.;]{0,40}\bcapacity\b/i],
  ['DEAL', /\b(?:complet\w+|agree[sd]? to|to|signs?|signed|board approves?|approves?|enter\w*)\b[^.;]{0,60}\b(?:acquisition|acquir\w+|merger|demerger|joint venture|JV|takeover)\b|\b(?:acquires|acquired)\b[^.;]{0,60}\b(?:stake|shares|business|company|assets|centres?|centers?|%)|\bacquisition of [A-Z][^.;]{0,90}\bcompleted\b|\bbecomes? (?:a )?wholly[- ]owned subsidiary|\bacquired\b[^.;]{0,50}\b(?:with effect from|vessels?|VLCCs?|newbuild\w*)|\bdemerger\b|\bjoint venture\b[^.;]{0,30}\b(?:with|formed)\b/i],
  ['CONTRACT', /\b(?:signed|signs|executed|executes) (?:a |an |two |the |new )*(?:developmental |development |commercial )?contracts? (?:with|for|to supply)\b|\b(?:selected|selects|adopted|chooses) [^.;]{2,45}\b(?:platform|software|solution|systems?)\b|\b(?:signs?|signed|enter(?:s|ed)|execut(?:es|ed)|gets?|secur(?:es|ed))\b[^.;]{0,60}\b(?:supply|framework|offtake|licen[cs]e|licensing|distribution|manufacturing|collaboration|long[- ]term|development|service|partnership)\b[^.;]{0,30}\b(?:agreements?|contracts?|pact|mandates?|deal|partnership)\b|\b(?:adds?|added|won|onboarded|signed)\b[^.;]{0,25}\bnew (?:customers?|clients?|OEMs?|logos|contracts)\b/i],
  ['PRODUCT', /\b(?:launch(?:es|ed)|introduc(?:es|ed)|unveil(?:s|ed))\b[^.;]{0,80}\b(?:products?|platform|range|brand|vehicle|bus|model|system|series|device|solution|therapy|tablets?|variant|line)\b/i],
];
const RULES = RULE.map(([k, re]) => [k, same(re)] as const);
/** lists and slide tables are no sentence */
const messy = (t: string) => (t.match(/\d[\d,.]*/g) ?? []).length > 11 || /\b(\w{4,} \w{4,} \w{3,})\b.*\b\1\b.*\b\1\b/i.test(t) || t.split(' ').length < 4;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const capX = (t: string): number | null => { const m = /\bcapacity\b[^.;]{0,60}\bfrom ([\d,.]+)[^.;\d]{0,25}\bto ([\d,.]+)/i.exec(t.replace(/\b(?:the )?current(?:ly)? /i, '')); if (!m) return /\b(?:doubl\w+)\b[^.;]{0,30}\bcapacity|capacity[^.;]{0,20}\bdoubled\b/i.test(t) ? 100 : null; const a = +m[1].replace(/,/g, ''), b = +m[2].replace(/,/g, ''); return a > 0 && b > a && b / a < 20 ? Math.round((b / a - 1) * 100) : null; };

const PLANNED = /\bfor (?:our|a|the|its) (?:proposed|planned)\b|\bland\b[^.;]{0,30}\bfor\b|\b(?:almost|nearly) (?:through|done|complete)|\b(?:being commissioned|to commission|under commissioning|commissioning in progress)\b|\b(?:plan(?:s|ned|ning)? to|will be|should be|steps to|adverse observation|to be (?:commissioned|completed|started|operational)|expected to|proposes? to|in the process of)\b/i;
const FIRM = /\b(?:commencement of|completion of|booked|totall?ed|won|wins|got|secured|secures|bagged|received|gets|becomes?|completed|completes|commissioned|commenced|began|begins|started|signed|signs|operational|inaugurated)\b/i;
const OPEN_MARKET = /equity shares via open market/i;
/** The amount that belongs to the order: from the statement that names it, the upper end of a range. */
function amountOf(t: string, part: string, m: BetMarket, k: CatKind): number | null {
  const say = k === 'DEAL' ? /acqui|merger|stake|\bfor\b/i : /\b(?:orders?|contracts?|LOAs?|award|mandate|agreement)\b/i;
  const list = [part, ...t.split(/;\s+/).filter((q) => say.test(q) && !/invests?|guidance/i.test(q))].flatMap((q) => sums(q, m));
  return list.length ? Math.max(...list) : null;
}
const UNIT = String.raw`(?:(?:lakhs?|lacs?)[ -]+(?:crores?|crs?\b)|crores?|cores|crs?\b|lakhs?|lacs?|million|mn\b|billion|bn\b)`;
/** Every sum in a statement, in ₹ Cr or $ million. A price a share, a turnover, a backlog and years are no sums of an order. */
function sums(q: string, m: BetMarket): number[] {
  const u = q.replace(/([₹$]\s?)[\d.,]+\s?[–-]\s?(?=\d)/g, '$1').replace(/\border ?book[^;]*$/i, '').replace(/\b(?:top ?line|turnover|collections?|backlog|revenues?)\b[^,;]{0,40}?[\d.,]+\s*(?:crores?|crs?\b|million|billion)?/gi, ' ').replace(/[\d.,]+ years?\b/gi, ' ');
  // "at ₹74.47" without a unit is a price a share; "₹91,77,77,777" is written out
  const v = m === 'IN' ? u.replace(/₹\s?([\d.,]+)(?!\s*(?:crores?|cores|crs?\b|lakhs?|lacs?|million|mn\b|billion|bn\b)|[\d.,])/gi, (z, n) => (+String(n).replace(/,/g, '') >= 100_000 ? z : ' ')).replace(new RegExp(String.raw`(^|[^₹$\d.,]\s?)(\d[\d.,]*)\s*(?=(?:crores?|cores|crs?\b)\b)`, 'gi'), '$1₹$2 ').replace(/\bcores\b/gi, 'crores') : u;
  const re = m === 'IN' ? new RegExp(String.raw`₹\s?[\d.,]+\s*${UNIT}?`, 'gi') : new RegExp(String.raw`\$\s?[\d.,]+\s*${UNIT}`, 'gi');
  return [...v.matchAll(re)].map((z) => orderValue(z[0], m)).filter((z): z is number => z != null && z > 0);
}
/** An event of last year or older told again ("in January 2025"), unless the same words name a newer year. */
function pastYear(t: string, now: number, first: boolean): boolean {
  const y = new Date(now).getUTCFullYear(), seen = [...t.matchAll(/\b((?:19|20)\d\d)\b|\bFY\s?['’]?(?:20)?(\d{2})\b/g)].map((q) => (q[1] ? +q[1] : 2000 + +q[2]));
  if (first) for (const q of t.matchAll(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ '’-]+(\d\d)\b(?!,)/g)) if (+q[1] >= 15) seen.push(2000 + +q[1]);
  return seen.length > 0 && (first ? seen[0] : Math.max(...seen)) < y;
}
const NUM: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** how many years an order runs; 0 = "lifetime" without a number, so its size cannot be compared with a year of sales */
function yearsOf(t: string): number {
  const q = /\b(?:over|across|for|within|during)\b[^.;]{0,25}?\b(?:(?:\d+|\w+) ?(?:to|[-–]) ?)?(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)[- ]years?\b|\b(\d{1,2})[- ]year\b/i.exec(t);
  const span = /\b(?:CY|FY)?\s?(20\d\d)\s?[–-]\s?(?:CY|FY)?\s?(20\d\d)\b/.exec(t), mon = /\b(\d{2})[- ]months?\b/i.exec(t);
  if (!q && span && +span[2] > +span[1] && +span[2] - +span[1] < 20) return +span[2] - +span[1] + 1;
  if (!q && mon && +mon[1] > 12) return +mon[1] / 12;
  const n = q ? NUM[(q[1] ?? '').toLowerCase()] ?? +(q[1] ?? q[2]) : 1;
  return q && n >= 2 && n <= 20 ? n : /\blife ?time|peak (?:annual )?(?:sales|revenue)/i.test(t) ? 0 : 1;
}
const SPECIFIC = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twenty) acres\b|\b(?:commencement|completion) of\b|\b(?:recently|now|already) (?:commenced|commissioned|received)\b|\bhas received\b|\bAcquired [A-Z]\w+ (?:Limited|Ltd|Inc)|\bfirst (?:commercial |export )?order|\b(?:doubl|tripl)ing\b|\bjust (?:commissioned|commenced|inaugurated)|\b\d+ new\b|(?:[₹$€]|\b(?:INR|Rs\.?|USD))\s?\d|\b\d+(?:\.\d+)?x\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:\d{1,2},? )?20\d\d|\b\d[\d,.]*\s*(?:%|crores?|cr\b|lakhs?|million|billion|mn\b|bn\b|MW|GW|KL|MT|MTPA|TPA|tons?|tonnes?|units|pieces|sq|acres|beds|lines?|kg)|\bQ[1-4]\b|\bFY ?'?\d\d/i;
export interface Raw { text: string; d: string | null; src: string; url: string | null; own: boolean; /** a size already worked out */ pct?: number | null; of?: Cat['of'] }
const SPOKEN = /earnings call|presentation|company papers|company document|SEC press/i;
const SPACED = /(?:\b[A-Z] ){4,}/;
const PAPER = /earnings call|investor presentation/i;
const WHEN = /\b20\d\d\b|\bFY ?['’]?\d\d|\bQ[1-4]\b|\bH[12]\b|\b(?:Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ '’-]+\d\d\b|\b(?:in|during|since) (?:July|August|September|October|November|December)\b|\b(?:recently|as we speak|just|yesterday)\b|\b(?:this|the|last) (?:quarter|month|half)\b/i;
const LEAD = /^(?:HIGHLIGHTS & RECENT DEVELOPMENTS [A-Z]\w+ [A-Z]\w+ [A-Z]\w+: |EX-99.{0,60}?\.html?\s*(?:EX-99\S*\s*)?(?:Document\s*)?(?:Exhibit 99\S*\s*)?|Management: |[\s·–—:•➢▪❖✓“”"'()-]+)+/i;
const LEAD2 = /^(?:[^.;]{0,120}\bpress release that (?=the board)|Press Release |(?:[A-Z]\w+ )?Transaction (?=On [A-Z])|Q[1-4] FY ?\d\d (?=In Q)|[^“]{0,90}\b(?:stated|said|commented|noted), [“"])?(?:[A-Z][\w.]+(?: [A-Z][\w.]+){1,3}: )?(?:(?:yes|so|and|also|now|okay|ok|well|see|basically|as of now|see you know|you know|secondly|further|additionally|in addition|moreover|furthermore|but|then|similarly|to add on top of that)[, ]+)*/i;
/** A statement without a date that speaks of the books "as of June 30, 2026" half a year later is old news (Tutor Perini's second-quarter awards in December). */
export const oldNews = (x: { text: string; d: string | null }, now = Date.now()): boolean => {
  if (x.d) return false; const ds = [...String(x.text || '').matchAll(/\b(?:[Aa]s of|[Ee]nded) ((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d)/g)].filter((q) => !/\b(?:from|compared|against|versus|vs)\b[^;•]{0,60}$/i.test(String(x.text).slice(0, q.index))).map((q) => Date.parse(`${q[1]} UTC`)).filter(Number.isFinite);
  return ds.length > 0 && now - Math.max(...ds) > 150 * 864e5;
};
/** the file heading the SEC puts before a press release */
export const noHead = (s: string): string => s.replace(/^EX-99.{0,60}?\.html?\s*(?:(?:EX-99\S*|Document|(?:PRESS RELEASE )?NEWS RELEASE|Exhibit 99\S*)\s*)*/i, '');
/** One piece of text → a catalyst, or nothing. `sales`, `mc` in ₹ Cr or $ million. */
/** page headings of a transcript and phrases that only look like an order or a plant */
const tidy = (t: string) => t.replace(/(?:[A-Z][\w&.'()-]* ){1,7}(?:Limited|Ltd\.?) (?:[A-Z][a-z]+ \d{1,2}, 20\d\d )?Page \d+ of \d+/g, ' ').replace(/Page \d+ of \d+ (?:[A-Z][\w&.'()-]* ){1,7}(?:Limited|Ltd\.?)(?: [A-Z][a-z]+ \d{1,2}, 20\d\d)?/g, ' ').replace(/\bin order to\b/gi, 'to').replace(/([a-z]\)|\b[A-Z]{2,}\))(?=[a-z]{3})/g, '$1 ').replace(/\b(top|bottom)[- ]line\b/gi, '$1line').replace(/\bU\.\s?S\.?(?=[\s,)])/g, 'US').replace(/ \((?:the )?[“"][^)]{2,40}[”"]\)| \(\d{1,2}\)/g, '').replace(/\b(?:[A-Z][\w&-]* ){1,4}Limited [A-Z][a-z]+ \d{1,2}, 20\d\d \d{1,2} (?=[a-z])/g, '').replace(/\s+/g, ' ');
/** Slides run together when their text is taken out: "certificationQ2", "Oct-26 11 Source", "July 2026 Foundation laid", "Solutions Opened SHIFT". Each piece is read alone. */
const VERB = 'Won|Added|Opened|Launched|Acquired|Received|Setting up|Set up|Established|Started|Crossed|Commissioned|Comissioned|Inaugurated|Merger of|Secured|Entered|Expected|Successful|Board approves|Turnover|Present in|Foundation|We received|Focus';
const PIECE = new RegExp(String.raw`(?<=[a-z]{3})(?=[A-Z]{2}|[A-Z][a-z]|\d{2,})|(?<=[a-z.)%\d]) \d{1,2} (?=[A-Z])(?!(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))|\bSource:|\bNotes?:|(?<=\b20\d\d) (?=[A-Z][a-z])|(?<=\b20\d\d\.) (?=\d)|(?<=[A-Za-z\d.)]) (?=(?:${VERB})\b)|\s(?=[A-Z]{4,}(?:, [A-Z][a-z]+ \d| [A-Z]{4,}))`);
const pieces = (t: string): string[] => t.split(PIECE).map((q) => q.trim()).filter((q) => q.length >= 14);
/** half a sentence, an answer to a question, or words that lean on the sentence before */
const LEANS = /^(?:one (?:is|of)|which|that|where|because|to(?! set up)|and|or|no|it|it's|they|he|she|after we|whatever|of|for|by|in the Q\d itself)\b(?!['’])/i;
const HISTORY = /\b(?:\d+ (?:decades|years) (?:of|in)|evolution|journey|milestones?|legacy|since inception|penetration)\b/i;
/** new orders added up over a period or over several customers */
const TOTAL = /\border inflows?\b|\byear[- ]to[- ]date\b|\bYTD\b|\bsince the (?:start|beginning)\b|\bcrores? of order ?book\b|\bas (?:of|on|at) (?:H[12]|date)\b|\bacross (?:various|multiple|all|our)\b|\bdiversified\b|\borders?\b[^.;]{0,60}\b(?:in|during|for) (?:the )?(?:Q[1-4]|H[12]|quarter|half|FY)|\b(?:Q[1-4]|H[12]|FY ?\d\d|quarter)\b[^.;]{0,60}\borders\b|\brecord\b[^.;]{0,30}\border(?:s| inflow)|\b\d+ (?:mega|large|new) orders\b|\b(?:two|three|four|five|six|seven|several|multiple) [^.;]{0,30}\borders\b/i;
const GOT = /\b(?:receiv\w+|gets?|got|granted|secured|obtained|clear(?:ed|s)|approvals? (?:for|from)|adds?|zero observations)\b/i;
const rupee = (t: string) => t.replace(/\b(?:Rs\.?|INR)\s?(?=\d)/g, '₹');
const REGULATOR = /\b(?:FDA|EMA|MHRA|CDSCO|DCGI|ANVISA|RDSO|DGCA|CEP)\b/;
/** "Backlog … $406 million … increased 166% from … a year ago", "backlog growth, up 86% year over year to $5.48 billion": the orders on hand grew. It is a total, so never a full yes by itself. */
function backlogOf(x: Raw, m: BetMarket): Cat | null {
  if (!SPOKEN.test(x.src) && !/SEC/i.test(x.src)) return null;
  // from the word itself to the next bullet or the next mention, so a figure of another line never counts
  for (const [s] of decodeName(String(x.text || '')).matchAll(/\bbacklog\b(?:(?!\bbacklog\b|[•;]).){10,230}/gi)) {
    if (!/year[- ](?:over|on)[- ]year|\b(?:prior|previous)[- ]year|\byear ago\b|corresponding period/i.test(s) || /\b(?:decreas|declin|lower|fell|cash|income|revenue|profit|orderbook|fleet)\w*/i.test(s)) continue;
    const g = [...s.matchAll(/\b(?:up|grew|growth of|increased?(?: of| by)?|rose)\s+(?:by |more than |approximately |about )*(\d{1,3}(?:\.\d+)?)\s?%/gi)].map((q) => +q[1]), top = sums(s, m)[0];
    if (!g.length || !top || Math.max(...g) < 20) continue;
    const up = Math.round(Math.max(...g)), amt = m === 'IN' ? '₹' + Math.round(top).toLocaleString('en-IN') + ' Cr' : top >= 1000 ? '$' + (top / 1000).toFixed(1) + 'B' : '$' + Math.round(top) + 'M';
    return { k: 'BACKLOG', t: `Order backlog up ${up}% on the year before to ${amt}`, d: x.d, done: true, pct: null, of: null, amt, src: x.src, url: x.url, own: x.own, sum: true };
  }
  return null;
}
export function catOf(x: Raw, m: BetMarket, sales: number | null, mc: number | null, now = Date.now()): Cat | null {
  if (oldNews(x, now)) return null;
  const spoken = SPOKEN.test(x.src), slide = /presentation/i.test(x.src), glued = slide || /company papers/i.test(x.src), call = /earnings call/i.test(x.src);
  const book = backlogOf(x, m); if (book) return book;
  const t = cleanFilingLine(tidy(rupee(decodeName(String(x.text || '')))).trim()).replace(LEAD, '').replace(LEAD2, '');
  if (t.length < 18 || SPACED.test(t) || (call && / -- |\.\.\./.test(t)) || (!glued && messy(t))) return null;
  for (const p of glued ? pieces(t) : [t]) {
    if ((glued && (messy(p) || (slide && ((p.match(/\d[\d,.]*/g) ?? []).length > 7 || /\bEPS\b|EBITDA|\bCAGR\b|^(?:commissioned|approved|commenced|received|signed) (?:by|with|,)/i.test(p))))) || (spoken && !SPECIFIC.test(p) && !REGULATOR.test(p) && !/\bcompleted (?:the|our|its) [^.;]{0,40}\bacquisition/i.test(p))) continue;
    const c = one(p, x, m, sales, mc, now, spoken, slide); if (c) return c;
  }
  return null;
}
/** the shown words end where the statement ends, not in the middle of the next one */
const ending = (s: string) => clip(s.replace(/\s+\S*[A-Za-z]{25,}.*$/, '').replace(/[,-]?\s*(?:a )?(?:Joint Venture|subsidiary) of the Company['’.\s]*$/i, '').replace(/\s+of the Company['’][.\s]*$/i, '').replace(/^([A-Z][^,.]{3,50}), we(?:['’]ve| have) (?:got|received) (?:a |an )?/, '$1: ').replace(/\s+·.*$/, '').replace(/\.\s+(?=[a-z]).*$/, '').replace(/,? (?:and (?:I (?:was|am)|there is|we are (?:additionally|confident))|because|so the order|and again|with which confidence|for which customer)\b.*$/i, '').replace(/\b(Acquisition of (?:[A-Z][\w&.-]* ?){1,4}) Acquisition\b.*$/, '$1').replace(/(?:[\s,]+(?:for|of|in|and|to|the|with|which|as|through|we|are|on|at|by|a|providing|including))+…?$/i, '').replace(/[\s.;,:–-]+$/, ''), 210);
function one(t: string, x: Raw, m: BetMarket, sales: number | null, mc: number | null, now: number, spoken: boolean, slide: boolean): Cat | null {
  // the first statement that carries an event; the rest of a line ("; board approved results") does not spoil it
  const parts = t.split(/;\s+|(?<=[a-z)%\d]{2}\.)\s+(?=[A-Z])/).flatMap((p) => (NOISE.test(p) || RESULT.test(p) || /\bPAT ₹|\brevenue ₹/i.test(p) ? p.split(/,\s+(?:and\s+)?/) : [p]));
  for (const part of parts) {
    // a fragment after a comma is only shown when it says something by itself
    if (part.length < 14 || (part.split(' ').length < 5 && !/^[₹$]?[\d,.]+ ?(?:Cr|crores?|million) \w+ expansion/i.test(part)) || (OPEN_MARKET.test(part) && !/promoter/i.test(part)) || NOISE.test(part) || NEG.test(part) || TRIAL.test(part) || RESULT.test(part) || TALK.test(part) || pastYear(part, now, slide)) continue;
    if (spoken && (LEANS.test(part) || HISTORY.test(part))) continue;
    const r = RULES.find(([k, re]) => re.test(part) && !(k === 'APPROVAL' && spoken && !GOT.test(part))); if (!r) continue;
    if (slide && part.slice(0, 110).search(r[1]) < 0) continue;
    const k = r[0], v = k === 'ORDER' || k === 'CONTRACT' || k === 'DEAL' ? amountOf(t, part, m, k) : null, sum = k === 'ORDER' && TOTAL.test(part) && /\borders\b|inflow/i.test(part);
    let long = 0;
    let pct = x.pct ?? null, of: Cat['of'] = pct != null ? x.of ?? 'yearly sales' : null;
    if (pct == null && v != null && v > 0) { const base = k === 'DEAL' ? mc : sales; const yrs = k === 'DEAL' ? 1 : yearsOf(t); if (base && yrs > 0) { pct = (100 * v) / yrs / base; if (yrs > 1) long = Math.round(yrs * 10) / 10; of = k === 'DEAL' ? 'market value' : 'yearly sales'; } }
    if (pct == null && k === 'PLANT') { pct = capX(part); of = pct != null ? 'capacity' : null; }
    // what a plant costs: only next to a word for spending, or "350 Cr capacity expansion"
    const cost = k === 'PLANT' ? /\b(?:outlay|capex|invest\w*|cost|capital work)\b|\b(?:cr|crores?|million|billion)\b [^.;,]{0,20}\bexpansion/i.test(part) ? sums(part, m)[0] ?? null : null : v;
    if (pct == null && k === 'PLANT' && cost != null && mc) { pct = (100 * cost) / mc; of = 'market value'; }
    if (pct != null && (!Number.isFinite(pct) || pct > 500 || pct <= 0)) { pct = null; of = null; }
    const told = PAPER.test(x.src) && !WHEN.test(part), shown = ending(part), done = k === 'BUYING' || (HAPPENED.test(shown) && !PLANNED.test(shown) && !(SOON.test(shown) && !FIRM.test(shown)));
    // an undated line of a slide is mostly company history: only an order of some size is kept
    if (slide && told && done && !(k === 'ORDER' && pct != null && pct >= 10)) continue;
    // a plant still to come needs a figure or a date to be more than an intention
    if (spoken && k === 'PLANT' && !done && !/\d/.test(part)) continue;
    const amt = cost == null || cost < 1 ? null : m === 'IN' ? '₹' + Math.round(cost).toLocaleString('en-IN') + ' Cr' : cost >= 1000 ? '$' + (cost / 1000).toFixed(1) + 'B' : '$' + Math.round(cost) + 'M';
    if (shown.split(' ').length < 4) continue;
    return { k, t: shown[0].toUpperCase() + shown.slice(1), d: x.d, done, pct: pct == null ? null : pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct), of, amt, src: x.src, url: x.url, own: x.own, ...(!done && NEAR.test(shown) ? { wait: 'near' as const } : !done && datePassed(part, x, m, now) ? { wait: 'past' as const } : {}), ...(told ? { told: true } : {}), ...(sum ? { sum: true } : {}), ...(long && pct != null ? { yrs: long } : {}) };
  }
  return null;
}

const NEAR = /\b(?:almost|nearly) (?:through|done|complete)/i;
const M3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MW = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
/** A plan names a day, month or Indian quarter after its own filing, and that has passed. Only dates written out count; the latest one decides. */
export function datePassed(t: string, x: Pick<Raw, 'd' | 'src'>, m: BetMarket, now: number): boolean {
  if (!x.d) return false;
  const ends: number[] = [], y0 = +x.d.slice(0, 4), end = (y: number, mo: number, d?: number) => ends.push(d ? Date.UTC(y, mo, d + 1) : Date.UTC(y, mo + 1, 1)), rest = t.toLowerCase();
  for (const q of rest.matchAll(new RegExp(String.raw`\b${MW}\.? (\d{1,2})(?:st|nd|rd|th)?\b(?:,? (20\d\d))?(?!\d)`, 'g'))) if (+q[2] <= 31) end(q[3] ? +q[3] : y0, M3.indexOf(q[1]), +q[2]);
  for (const q of rest.matchAll(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)? ${MW}\.?,? (20\d\d)\b`, 'g'))) end(+q[3], M3.indexOf(q[2]), +q[1]);
  for (const q of rest.matchAll(new RegExp(String.raw`\b${MW}\.?,?[ '’-]+(20\d\d)\b`, 'g'))) end(+q[2], M3.indexOf(q[1]));
  if (m === 'IN') for (const q of rest.matchAll(/\bq([1-4]) ?-?fy ?['’]?(?:20)?(\d\d)\b/g)) end(2000 + +q[2] - (+q[1] < 4 ? 1 : 0), [5, 8, 11, 2][+q[1] - 1]);
  // a later year or a fiscal year named beside it: the last step is still ahead, or we do not know
  if (!ends.length || /\bfy ?['’]?(?:20)?\d\d\b/.test(rest.replace(/\bq[1-4] ?-?fy ?['’]?(?:20)?\d\d\b/g, '')) || [...rest.matchAll(/\b(20\d\d)\b/g)].some((q) => +q[1] > new Date(now).getUTCFullYear())) return false;
  const last = Math.max(...ends), told = Date.parse(x.d.slice(0, 10)) + (PAPER.test(x.src) ? 31 : 1) * 86_400_000;
  return last > told && last < now;
}
const PUT_OFF = /\b(?:deferred|postponed|put on hold|delayed|pushed (?:back|out))\b/i;
/** A newer filing that puts the same plan off takes the place of the older one (Permanent Magnets, 19 Dec 2026). */
export function putOff(list: ReadonlyArray<Cat | null>, raw: readonly Raw[]): Array<Cat | null> {
  const off = raw.filter((r) => r.own && r.d && PUT_OFF.test(r.text) && !/\b(?:not|no|without) (?:been )?(?:any )?(?:deferred|postponed|delay)/i.test(r.text) && r.text.length < 400);
  if (!off.length) return [...list];
  return list.map((c) => {
    if (!c || c.done || !c.d) return c;
    const w = [...words(c.t)].filter((z) => !/^(?:20\d\d|from|with|rescheduled|facility|plant|expansion|project|capacity)$/.test(z));
    const o = off.filter((r) => r.d! > c.d! && w.filter((z) => words(r.text).has(z)).length >= Math.max(2, 0.4 * w.length)).sort((a, b) => b.d!.localeCompare(a.d!))[0];
    return o ? { ...c, t: ending(cleanFilingLine(o.text)), d: o.d, src: o.src, url: o.url, wait: 'late' as const } : c;
  });
}
/** where a catalyst stands, in the words of the page */
export const catStand = (c: Cat): string => (c.sum ? 'Total of a period' : c.done ? (c.told ? 'Told in a call, date not given' : c.own ? 'Reported by the company' : 'Reported by others') : c.wait === 'late' ? 'Put off by the company' : c.wait === 'past' ? 'Its date has passed, no confirmation found' : c.wait === 'near' ? 'Nearly finished' : 'Still to come');
/** The newest event with a size that has happened: a review must not overlook it. */
export const newestOf = (list: readonly Cat[]): Cat | null => list.filter((c) => c.d && c.done && !c.sum && !c.told && c.k !== 'GUIDE' && (c.amt || c.pct != null)).sort((a, b) => b.d!.localeCompare(a.d!))[0] ?? null;
/** The company's own page of filings, when a sentence came without its own link. */
export const filingsUrl = (t: string, m: BetMarket) => (m === 'IN' ? `https://www.screener.in/company/${encodeURIComponent(t)}/consolidated/#documents` : `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(t)}&type=8-K&count=40`);

const BIG: Record<NonNullable<Cat['of']>, number> = { 'yearly sales': 25, 'net fixed assets': 25, 'market value': 10, capacity: 50 };
export const CAT_DAYS = 200;
export const catBig = (c: Cat) => c.pct != null && c.of != null && c.pct >= BIG[c.of];
const age = (c: Cat, now: number) => (c.d ? (now - Date.parse(c.d.slice(0, 10))) / 86_400_000 : 999);
/** large, dated and from the company's own paper: the question's "yes" */
export const catFull = (c: Cat, now: number) => catBig(c) && c.own && c.done && !c.told && !c.sum && age(c, now) >= 0 && age(c, now) <= CAT_DAYS;
const W: Record<CatKind, number> = { ORDER: 30, PLANT: 28, APPROVAL: 24, DEAL: 18, CONTRACT: 22, PRODUCT: 10, BUYING: 14, GUIDE: 16, BACKLOG: 26 };
const rank = (c: Cat, now: number) => W[c.k] + (catFull(c, now) ? 100 : 0) + (catBig(c) ? (c.sum ? 12 : 30) : 0) + (c.pct != null ? Math.min(c.pct, 100) / 5 : 0) + (c.own ? 8 : 0) + (c.done ? 6 : 0) - Math.min(age(c, now), 400) / 12;
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}|\d{2,}/g) ?? []);
/** Best first; the same story told twice counts once; nothing older than a year. */
export function catsOf(list: ReadonlyArray<Cat | null>, now = Date.now(), max = 4): Cat[] {
  const out: Cat[] = [];
  for (const c of list.filter((c): c is Cat => !!c && (c.d == null || (age(c, now) >= 0 && age(c, now) <= 370))).sort((a, b) => rank(b, now) - rank(a, now))) {
    const w = words(c.t); if (out.some((o) => { /* two orders of different size, weeks apart, are two orders however alike the words */ if (o.k === 'ORDER' && c.k === 'ORDER' && o.amt && c.amt && o.amt !== c.amt && !o.told && !c.told && !o.sum && !c.sum && o.d && c.d && Math.abs(Date.parse(o.d) - Date.parse(c.d)) > 20 * 86_400_000) return false; const q = words(o.t); let n = 0; for (const x of w) if (q.has(x)) n++; return n >= (o.k === c.k ? 0.38 : 0.5) * Math.min(w.size, q.size) || (o.k === c.k && o.amt != null && o.amt === c.amt) || (o.k === c.k && o.d != null && c.d != null && Math.abs(Date.parse(o.d) - Date.parse(c.d)) < 4 * 86_400_000); })) continue;
    out.push(c); if (out.length >= max) break;
  }
  return out;
}
export const catName = (c: Cat): string => (c.sum && c.k !== 'BACKLOG' ? 'Orders in the period' : CAT_WORD[c.k]);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A call or presentation is known by its month only, so no day is shown for it. */
export const catWhen = (c: Cat): string => (!c.d ? 'Last 7 months' : PAPER.test(c.src) ? `${MON[+c.d.slice(5, 7) - 1]} ${/call/i.test(c.src) ? 'earnings call' : 'presentation'}` : `${+c.d.slice(8, 10)} ${MON[+c.d.slice(5, 7) - 1]}`);
export const sizeWord = (c: Cat): string | null => (c.pct == null || !c.of ? null : c.of === 'capacity' ? `+${c.pct}% capacity` : `${c.pct}% of ${c.of}${c.yrs ? ` a year, for ${c.yrs} years` : ''}`);

const CAND = /\b(?:orders?|contracts?|LOAs?|letters? of (?:award|intent)|commission\w*|inaugurat\w*|commenc\w*|operational|capacity|greenfield|brownfield|plants?|facilit(?:y|ies)|approv\w*|clearance|acqui\w+|joint venture|demerger|merger|launch\w*|agreement|nominat\w*|business win)\b/i;
const SLIDE = /\b(?:(?:The )?[Cc]ompany (?:has |have )?|We (?:have |also )?|Board )?(?:[Rr]eceived|[Ss]ecured|[Cc]ommissioned|[Cc]ommenced|[Ii]naugurated|[Aa]cquired|[Ss]igned|[Aa]pproved|[Bb]agged|[Ww]on|[Ss]tarted)\b(?:(?! (?:Received|Secured|Commissioned|Commenced|Inaugurated|Acquired|Signed|Approved|Started|The [Cc]ompany|Recently) ).){20,190}(?=\s)/g;
/** The sentences of a call or presentation that may tell a catalyst, most concrete first. Kept wide on purpose: `catOf` decides, so its rules can change without reading the paper again. */
export function paperLines(text: string, max = 24): string[] {
  const seen = new Set<string>(), out: Array<{ s: string; w: number }> = [];
  const body = tidy(rupee(String(text || '')).replace(/\s+/g, ' '));
  // a slide has no full stops: its statements are cut out from the verb on
  const bits = body.split(/(?<=[.!?])\s+(?=[A-Z“"(])|\s*[•➢▪❖✓●]\s*/).flatMap((q) => (q.length <= 420 ? [q] : [...q.matchAll(SLIDE)].map((z) => z[0].replace(/\s+\S*$/, ''))));
  for (const q of bits) {
    const s = q.trim(); if (s.length < 40 || s.length > 420 || !CAND.test(s) || TALK.test(s) || !(SPECIFIC.test(s) || REGULATOR.test(s)) || SPACED.test(s)) continue;
    const key = s.slice(0, 60).toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    out.push({ s, w: (RULES.some(([, re]) => re.test(s)) ? 4 : 0) + (HAPPENED.test(s) ? 1 : 0) + (/[₹$€]|\bcrores?\b|\bCr\b|\bmillion\b/i.test(s) ? 2 : 0) - (NOISE.test(s) ? 3 : 0) - (RESULT.test(s) ? 3 : 0) });
  }
  return out.filter((x) => x.w > 0).sort((a, b) => b.w - a.w).slice(0, max).map((x) => x.s);
}


const GOAL = /\b(?:expects?|expected|targets?|targeting|guidance|guid(?:ed|ing)|aims?|aspir\w*|confident of|on track (?:to|for)|will (?:reach|achieve|cross|grow))\b/i, WHAT = /\b(?:revenues?|sales|turnover|topline|top line|EBITDA|margins?|volumes?|growth)\b/i;
/** The company's own goal with a figure and a year, from its newest call or presentation: shown when it names no finished event. A goal, never a catalyst. */
export function goalOf(raw: readonly Raw[], m: BetMarket): { t: string; d: string | null; src: string; url: string | null } | null {
  const good = raw.filter((r) => r.own && r.d && PAPER.test(r.src)).flatMap((r) => rupee(r.text).split(/(?<=[a-z)%]\.)\s+(?=[A-Z])/).map((t) => ({ t: t.trim(), d: r.d, src: r.src, url: r.url }))).filter((x) => {
    if (x.t.length < 40 || x.t.length > 420 || !GOAL.test(x.t) || !WHAT.test(x.t) || !/\bFY ?['’]?(?:20)?\d\d|\b20[23]\d\b|next (?:two|three|2|3|few) years/i.test(x.t) || messy(x.t) || /\?|\b(?:industry|market size|GDP|globally|sir|you)\b/i.test(x.t)) return false;
    return sums(x.t, m).length > 0 || /\d ?%/.test(x.t);
  });
  good.sort((a, b) => b.d!.localeCompare(a.d!) || a.t.length - b.t.length);
  const g = good[0]; if (!g) return null;
  // a slide glues its headings in front of the sentence: start at the last capital word before the verb
  const at = /presentation/i.test(g.src) ? g.t.search(GOAL) : 0, from = at > 50 ? Math.max(0, g.t.slice(0, at).search(/[A-Z][^A-Z]*$/)) : 0;
  return { ...g, t: clip(g.t.slice(from), 240) };
}
