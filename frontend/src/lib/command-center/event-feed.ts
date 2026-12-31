import { addDays, dayWindows, isTradingDay, prevTradingDay, type Market } from '../exchange-calendar';
// zzz1329 — Command Center EVENTS, rebuilt (pure). Before, the chart showed only archived STRONG / BLOCKBUSTER results and a few
// archive rows for the last 180 days ("1 archived events"). Now every company has its OFFICIAL event history for up to 3 years:
//   • India — the company's own NSE announcements (results, orders, ratings, deals, fund raises, insider / promoter filings,
//     management changes, capacity, corporate actions, legal / tax notices), each classified with a plain label;
//   • USA — the company's SEC filings by 8-K item (2.02 results, 1.01 agreements, 4.02 restatements, 5.02 officers …), 10-Q / 10-K,
//     tender offers and 13D stakes;
//   • the app's own archives on top (results grade, guidance raised / cut, transformational events).
// And, the part a chart reader really wants, the MARKET'S ANSWER to each event from the daily bars: the gap, the day, 5 and 20
// sessions later, and volume against the 50-day average — plus a summary per kind ("results: 6 of 8 up the day, +4.1% avg"),
// the big moves with NO filing around them (something unpublished moved the stock), and the next results date.
// Nothing here predicts; it reports what was filed and what the price did.

export type EvKind = 'RESULTS' | 'GUIDANCE' | 'ORDER' | 'CAPACITY' | 'RATING' | 'DEAL' | 'FUNDRAISE' | 'INSIDER' | 'MGMT' | 'CORP_ACTION' | 'MEETING' | 'LEGAL' | 'REPORT' | 'OTHER';
export type EvTone = 'pos' | 'neg' | null;
export interface FeedEvent {
  id: string; date: string;
  /** exact filing time when known (ISO, UTC) — decides whether the reaction is the same session or the next */
  at?: string | null;
  kind: EvKind; title: string; detail?: string | null; url?: string | null;
  source: 'NSE' | 'SEC' | 'graded' | 'filing intelligence' | 'transformation archive';
  tone?: EvTone; grade?: string | null;
  /** 0 = noise (hidden by default) · 1 routine · 2 notable · 3 major */
  importance: 0 | 1 | 2 | 3;
}
export const KIND_META: Record<EvKind, { label: string; name: string; color: string }> = {
  RESULTS: { label: 'E', name: 'Results', color: '#2563EB' },
  GUIDANCE: { label: 'G', name: 'Guidance', color: '#7C3AED' },
  ORDER: { label: 'O', name: 'Order / contract', color: '#059669' },
  CAPACITY: { label: 'C', name: 'Capacity / plant', color: '#0D9488' },
  RATING: { label: 'R', name: 'Credit rating', color: '#0891B2' },
  DEAL: { label: 'M', name: 'Deal / M&A / JV', color: '#D97706' },
  FUNDRAISE: { label: '$', name: 'Fund raise / shares issued', color: '#B45309' },
  INSIDER: { label: 'I', name: 'Insider / promoter / stake', color: '#DB2777' },
  MGMT: { label: 'P', name: 'Management change', color: '#6B7280' },
  CORP_ACTION: { label: 'D', name: 'Dividend / bonus / split / buyback', color: '#4B5563' },
  MEETING: { label: 'B', name: 'Board meeting notice', color: '#9CA3AF' },
  LEGAL: { label: '!', name: 'Legal / tax / regulator', color: '#DC2626' },
  REPORT: { label: 'Q', name: 'Quarterly / annual report', color: '#94A3B8' },
  OTHER: { label: '·', name: 'Other filing', color: '#9CA3AF' },
};

const has = (re: RegExp, s: string) => re.test(s);
/** India: one NSE announcement (desc = NSE's category, text = its summary line) → kind, tone, importance, plain title. */
export function classifyNse(descIn: string, textIn: string): { kind: EvKind; tone: EvTone; importance: FeedEvent['importance']; title: string } {
  const desc = (descIn || '').replace(/\s+/g, ' ').trim(), text = (textIn || '').replace(/\s+/g, ' ').trim();
  const all = `${desc} ${text}`;
  const t = (title: string, kind: EvKind, importance: FeedEvent['importance'], tone: EvTone = null) => ({ kind, tone, importance, title });
  // noise first: these never move a price and drown the list
  if (has(/newspaper|publication|trading window|loss of share certificate|duplicate share|reg(?:ulation)?\.?\s*74\s*\(5\)|74\(5\)|investor complaints|compliance certificate|certificate under|book closure|e-voting|postal ballot|change in (?:registered office|rta|company secretary)|copy of|intimation of (?:analyst|investor)|record of|closure of trading/i, all)
    && !has(/result|order|award|acqui|rating|preferential|allot/i, desc)) return t(desc || 'Routine filing', 'OTHER', 0);
  if (has(/analysts?\/institutional investor meet|con\.? ?call|earnings call|transcript|audio recording|investor presentation|analyst meet/i, desc))
    return t(desc.replace(/Analysts\/Institutional Investor Meet\/Con\. Call Updates/i, 'Investor meet / call update'), 'OTHER', 0);
  if (has(/financial results?|results? for the (?:quarter|half|year)|unaudited|audited (?:standalone|consolidated)/i, all) && !has(/intimation|to consider|will be held|is scheduled|prior intimation|clarification|reply to/i, all))
    return t('Results filed', 'RESULTS', 3);
  // zzz1408 — the exchange's own query is not a result; a results press release that mentions orders is a result, not an order win
  if (has(/exchange ha[sd] sought clarification/i, all) || (has(/clarification|reply to/i, all) && has(/financial results?|results?/i, all))) return t('Exchange query to the company (not a new result)', 'OTHER', 0);
  // (only when the release OPENS as a results release: "X reports Q2 FY27 revenue …"; an order "to be executed in Q4", a rating note quoting
  // Q2 revenue or an acquired company's quarter is not one)
  if (has(/press release|media release|updates?\b|outcome of board/i, desc)
    && has(/^.{0,90}\b(?:reports?|reported|announce[sd]?|posts?|posted|delivers?|registers?|records?|clocks?)\b.{0,60}\b(?:q[1-4]|h[12]|9m|quarter|half[- ]year)\b|^.{0,60}\bq[1-4] ?(?:fy)? ?\d{2,4}\b.{0,40}\b(?:results?|revenue|ebitda|pat|performance)\b/i, text)
    && has(/\b(?:revenue|total income|sales|ebitda|pat|net profit|profit after tax)\b/i, text) && has(/\d\s*(?:%|per ?cent|crore|cr\b|lakh)/i, text)
    && !has(/^.{0,80}\b(?:bags?|bagged|wins?|secures?|receives?|receipt|awarded|acquir\w*|commission\w*|crisil|icra|care ratings|rating)\b/i, text))
    return t('Results filed', 'RESULTS', 3);
  if (has(/board meeting/i, desc) && has(/result|financial/i, all)) return t('Board meeting to approve results', 'MEETING', 1);
  if (has(/credit rating/i, all)) {
    const up = has(/upgrad|positive|reaffirm(?:ed)? .*positive|enhanced/i, text), dn = has(/downgrad|negative|watch with negative|withdrawn/i, text);
    return t(up ? 'Credit rating upgraded / positive' : dn ? 'Credit rating downgraded / negative' : 'Credit rating action', 'RATING', up || dn ? 2 : 1, up ? 'pos' : dn ? 'neg' : null);
  }
  if (has(/bagging|receiving of order|award(?:ing)? of order|order(?:s)? (?:received|win|worth)|letter of (?:award|intent)|\bLoA\b|\bLoI\b|work order|purchase order|contract(?:s)? (?:awarded|received|worth)|l-?1 bidder|lowest bidder/i, all))
    return t('Order / contract received', 'ORDER', 2, 'pos');
  if (has(/commercial production|commercial operation|commission(?:ed|ing)|capacity (?:expansion|addition)|new (?:plant|facility|unit)|expansion of (?:plant|capacity)/i, all))
    return t('Capacity / plant update', 'CAPACITY', 2, 'pos');
  if (has(/regulation 29|regulation 31|sast|substantial acquisition|insider trading|regulation 7\(2\)|pledge|encumbrance|promoter (?:group )?(?:buy|sell|acqui|disposal)|change in shareholding|shareholding of promoter/i, all)) {
    const neg = has(/pledge|encumbrance|sale|disposal|sold/i, all) && !has(/release|revocation/i, all);
    return t(has(/pledge|encumbrance/i, all) ? (has(/release|revocation/i, all) ? 'Pledge released' : 'Shares pledged') : 'Insider / promoter / large-holder filing', 'INSIDER', 1, neg ? 'neg' : has(/release|revocation|acqui/i, all) ? 'pos' : null);
  }
  if (has(/acquisition|acquire|amalgamation|merger|scheme of arrangement|demerger|joint venture|\bJV\b|strategic (?:partnership|investment)|subsidiar(?:y|ies) (?:incorporat|acqui)/i, all))
    return t(has(/demerger/i, all) ? 'Demerger' : has(/joint venture|\bJV\b/i, all) ? 'Joint venture' : has(/amalgamation|merger|scheme/i, all) ? 'Merger / scheme' : 'Acquisition / investment', 'DEAL', 2);
  if (has(/\bMoU\b|memorandum of understanding|tie-?up|collaboration/i, all)) return t('MoU / tie-up (not an order)', 'DEAL', 1);
  // the company BUYS shares of its own subsidiary (often through that subsidiary's rights issue): it raises no money itself
  if (has(/\b(?:invest(?:ment|ed|ing)?|subscri(?:be[ds]?|bing|ption))\b(?:[^.]|\.(?!\s)){0,220}\bsubsidiar(?:y|ies)\b/i, text) && !has(/\bQIP\b|qualified institutions? placement|warrants?/i, all))
    return t('Money put into its own subsidiary', 'DEAL', 1);
  if (has(/preferential|qualified institutions? placement|\bQIP\b|rights issue|warrants?|allotment of (?:equity|shares|securities)|further issue|fund ?rais|ncd|debentures/i, all))
    return t(has(/warrant/i, all) ? 'Warrants / preferential issue' : has(/qip|qualified institution/i, all) ? 'QIP — shares sold to institutions' : has(/rights/i, all) ? 'Rights issue' : 'Shares / securities issued', 'FUNDRAISE', 2);
  if (has(/auditor/i, all) && has(/resign|cessation/i, all)) return t('Auditor resigned', 'LEGAL', 3, 'neg');
  if (has(/resign|appointment|cessation|change in (?:director|management|kmp|key managerial)|managing director|chief (?:executive|financial)|\bceo\b|\bcfo\b/i, all))
    return t(has(/(?:ceo|cfo|managing director|chief executive|chief financial).*resign|resign.*(?:ceo|cfo|managing director|chief)/i, all) ? 'Top executive resigned' : has(/resign|cessation/i, all) ? 'Resignation' : 'Appointment', 'MGMT', has(/ceo|cfo|managing director|chief/i, all) ? 2 : 1, has(/(?:ceo|cfo|chief).*resign|resign.*(?:ceo|cfo|chief)/i, all) ? 'neg' : null);
  if (has(/dividend|bonus|split|sub-division|buy-?back|record date/i, all))
    return t(has(/buy-?back/i, all) ? 'Buyback' : has(/bonus/i, all) ? 'Bonus issue' : has(/split|sub-division/i, all) ? 'Stock split' : 'Dividend', 'CORP_ACTION', has(/buy-?back|bonus|split/i, all) ? 2 : 1, has(/buy-?back/i, all) ? 'pos' : null);
  if (has(/litigation|penalty|show cause|demand (?:order|notice)|gst|income tax|search|raid|fraud|default|insolvency|nclt|sebi order|disputes?|arbitration/i, all))
    return t(has(/default|insolvency|fraud/i, all) ? 'Default / insolvency / fraud' : has(/arbitration/i, all) && has(/award(?:ed)? in favou?r/i, all) ? 'Arbitration award in favour' : 'Legal / tax / regulator matter', 'LEGAL', has(/default|insolvency|fraud|search|raid/i, all) ? 3 : 1, has(/in favou?r/i, all) ? 'pos' : 'neg');
  if (has(/press release|general updates?|updates?$|clarification|disclosure under regulation 30/i, desc)) return t(text ? text.slice(0, 90) : 'Company update', 'OTHER', has(/press release|clarification/i, desc) ? 1 : 0);
  return t(desc || 'Filing', 'OTHER', 0);
}

/** USA: one SEC filing (form + 8-K items) → classified event fields. */
export function classifySec(form: string, items: readonly string[]): { kind: EvKind; tone: EvTone; importance: FeedEvent['importance']; title: string } | null {
  const f = form.toUpperCase().replace(/\/A$/, '');
  const it = new Set(items.map((s) => s.trim()));
  const t = (title: string, kind: EvKind, importance: FeedEvent['importance'], tone: EvTone = null) => ({ kind, tone, importance, title });
  if (f === '8-K' || f === '6-K') {
    if (it.has('4.02')) return t('Restatement — earlier figures can no longer be relied on', 'LEGAL', 3, 'neg');
    if (it.has('2.02')) return t('Results filed (8-K 2.02)', 'RESULTS', 3);
    if (it.has('1.03')) return t('Bankruptcy filing', 'LEGAL', 3, 'neg');
    if (it.has('2.01')) return t('Acquisition or sale completed', 'DEAL', 2);
    if (it.has('1.01')) return t('Material agreement signed', 'DEAL', 2);
    if (it.has('3.01')) return t('Exchange listing notice', 'LEGAL', 2, 'neg');
    if (it.has('4.01')) return t('Auditor changed', 'LEGAL', 2, 'neg');
    if (it.has('2.05') || it.has('2.06')) return t(it.has('2.06') ? 'Impairment charge' : 'Restructuring / exit costs', 'LEGAL', 2, 'neg');
    if (it.has('1.02')) return t('Material agreement ended', 'DEAL', 2, 'neg');
    if (it.has('3.02')) return t('Unregistered shares sold', 'FUNDRAISE', 2);
    if (it.has('2.03')) return t('New debt / financing', 'FUNDRAISE', 1);
    if (it.has('5.02')) return t('Officer / director change', 'MGMT', 1);
    if (it.has('5.03')) return t('Charter / by-law change', 'OTHER', 0);
    if (it.has('5.07')) return t('Shareholder vote results', 'OTHER', 0);
    if (it.has('7.01') || it.has('8.01')) return t(it.has('7.01') ? 'Investor update (Reg FD)' : 'Other material event', 'OTHER', 1);
    return f === '6-K' ? t('Foreign issuer report (6-K)', 'OTHER', 1) : t('8-K filing', 'OTHER', 0);
  }
  if (f === '10-Q' || f === '10-K' || f === '20-F' || f === '40-F') return t(`${f} filed`, 'REPORT', 1);
  if (/^SC TO|^SC 14D9/.test(f)) return t('Tender offer', 'DEAL', 3);
  if (/^SC 13D/.test(f)) return t('Activist / 5%+ holder (13D)', 'INSIDER', 2);
  if (/^S-1|^S-3|^F-1|^F-3/.test(f)) return t('Share registration (possible dilution)', 'FUNDRAISE', 1, 'neg');
  if (/^S-4|^F-4|^425|^DEFM14A|^PREM14A/.test(f)) return t('Merger documents', 'DEAL', 2);
  return null;
}

// ── market reaction ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface RxBar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface Reaction {
  /** index of the reaction session in the bars (null = not traded yet) */ s: number | null;
  sessionDate: string | null;
  gap: number | null; day: number | null; d5: number | null; d20: number | null; volX: number | null;
  /** close today vs the close before the event */ sinceNow: number | null;
  sameDay: boolean;
}
const CLOSE_MIN: Record<'IN' | 'US', number> = { IN: 15 * 60 + 30, US: 16 * 60 };
const TZ: Record<'IN' | 'US', string> = { IN: 'Asia/Kolkata', US: 'America/New_York' };
function localParts(iso: string, m: 'IN' | 'US'): { date: string; min: number } | null {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return null;
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ[m], year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (k: string) => p.find((x) => x.type === k)?.value || '';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, min: (Number(g('hour')) % 24) * 60 + Number(g('minute')) };
}
const pct = (a: number, b: number) => (b > 0 && a > 0 ? Math.round((a / b - 1) * 1000) / 10 : null);
export const barDate = (t: number, m: 'IN' | 'US') => localParts(new Date(t < 1e12 ? t * 1000 : t).toISOString(), m)?.date ?? new Date(t).toISOString().slice(0, 10);

/** The session that answered the event. Filing time known: during / before the session → that day, after the close or on a
 *  holiday → the next session. Date only (SEC): the filing day or the next session, whichever traded more heavily
 *  (results are filed before the open or after the close). */
export function reactionOf(e: Pick<FeedEvent, 'date' | 'at'>, bars: readonly RxBar[], m: 'IN' | 'US', dates?: readonly string[]): Reaction {
  const ds = dates ?? bars.map((b) => barDate(b.t, m));
  const empty: Reaction = { s: null, sessionDate: null, gap: null, day: null, d5: null, d20: null, volX: null, sinceNow: null, sameDay: false };
  if (!bars.length) return empty;
  let date = e.date, after = false, timed = false;
  if (e.at) { const lp = localParts(e.at, m); if (lp) { date = lp.date; after = lp.min >= CLOSE_MIN[m]; timed = true; } }
  let i = ds.findIndex((d) => d >= date);
  if (i < 0) return empty;
  if (ds[i] === date && after) i++;
  if (!timed && ds[i] === date && i + 1 < bars.length) {
    const vx = (k: number) => bars[k].v / Math.max(1, avgVol(bars, k));
    if (vx(i + 1) > vx(i) * 1.3) i++;
  }
  if (i >= bars.length) return empty;
  return measureSession(i, bars, ds, date);
}

function measureSession(i:number, bars:readonly RxBar[], ds:readonly string[], date:string):Reaction {
  const prev = i > 0 ? bars[i - 1].c : null;
  const at = (k: number) => (k < bars.length && prev ? pct(bars[k].c, prev) : null);
  const av = avgVol(bars, i);
  return {
    s: i, sessionDate: ds[i], sameDay: ds[i] === date,
    gap: prev ? pct(bars[i].o, prev) : null, day: at(i), d5: at(i + 4), d20: at(i + 19),
    volX: av > 0 ? Math.round((bars[i].v / av) * 10) / 10 : null,
    sinceNow: prev ? pct(bars[bars.length - 1].c, prev) : null,
  };
}
/** Pick from publication metadata alone. The older volume heuristic in reactionOf
 * remains available for legacy studies, never for a chart or its VWAP. */
export function filingSession(e: Pick<FeedEvent,'date'|'at'>, m:Market) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !Number.isFinite(Date.parse(e.date)) || addDays(e.date,0)!==e.date) return null;
  const stamp = e.at && /T\d{2}:\d{2}.*(?:Z|[+-]\d\d:\d\d)$/.test(e.at) ? localParts(e.at,m) : null;
  // Some archived NSE records have midnight filled in for a date without a time.
  const timed = stamp && stamp.min!==0 ? stamp : null;
  const published = timed?.date ?? e.date;
  const hours = dayWindows(m,published);
  const timing = !timed ? 'date only' : !hours ? 'closed' : timed.min>=hours.regular[1] ? 'after close' :
    timed.min<hours.regular[0] ? 'before open' : 'in session';
  let session = published;
  if (!timed || !hours || timed.min>=hours.regular[1]) {
    session=addDays(published,1);
    for(let i=0;i<20 && !isTradingDay(m,session);i++) session=addDays(session,1);
    if(!isTradingDay(m,session)) return null;
  }
  return {published,session,timing};
}

export type ChartReaction = Reaction & { timing:string; expected:string|null; published:string };
export function reactionForChart(e:Pick<FeedEvent,'date'|'at'>, bars:readonly RxBar[], m:Market, dates?:readonly string[]):ChartReaction {
  const basis = filingSession(e,m);
  const ds = dates ?? bars.map(b=>barDate(b.t,m));
  const i = basis ? ds.indexOf(basis.session) : -1;
  const meta = {timing:basis?.timing??'invalid date', expected:basis?.session??null, published:basis?.published??e.date};
  if (!basis || i<0 || !bars[i]) return {...meta,s:null,sessionDate:null,gap:null,day:null,d5:null,d20:null,volX:null,sinceNow:null,sameDay:false};
  const r = measureSession(i,bars,ds,basis.published);
  if (!i || ds[i-1]!==prevTradingDay(m,basis.session)) {
    r.gap=r.day=r.d5=r.d20=r.sinceNow=null;
  } else {
    if (basis.timing==='in session') r.gap=null;
    for(let k=i+1;k<=i+19 && k<ds.length;k++){
      if (ds[k-1]!==prevTradingDay(m,ds[k])) {
        if (k<=i+4) r.d5=null;
        r.d20=null;
        break;
      }
    }
  }
  return {...r,...meta};
}

/** Filing descriptions are cues for inspection, never inferred delivery or booking. */
export function markerLabel(e:FeedEvent):string {
  const text = e.title+' '+(e.detail??'');
  if (/\b(?:revised|revision|restatements?|restated|corrigendum|amended|withdrawn)\b/i.test(text) || /^(?:8-K|10-[QK])\/A\b/.test(e.detail??'')) return 'Rev';
  if (e.kind==='CAPACITY' && /\b(?:commissioned|commenced commercial production|commercial production (?:has )?commenced)\b/i.test(text) &&
      !/\b(?:no|not|never|yet|proposed|expects?|expected|to be|plans?|targets?|scheduled|will|may|could|would|delayed|pending|if|by)\b/i.test(text)) return 'Exec';
  if (e.kind==='RESULTS' && e.grade) return /BLOCKBUSTER/.test(e.grade)?'BB':/STRONG/.test(e.grade)?'E+':/AVOID/.test(e.grade)?'E-':'E';
  return KIND_META[e.kind].label;
}

function avgVol(bars: readonly RxBar[], i: number): number {
  let s = 0, n = 0;
  for (let k = Math.max(0, i - 50); k < i; k++) { if (bars[k].v > 0) { s += bars[k].v; n++; } }
  return n ? s / n : 0;
}

export interface KindSummary { kind: EvKind; n: number; withDay: number; up: number; avgDay: number | null; medDay: number | null; avg5: number | null; avg20: number | null; best: number | null; worst: number | null }
const avg = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
const med = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return Math.round((s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) * 10) / 10; };
export function summarize(rows: ReadonlyArray<{ e: FeedEvent; r: Reaction }>): KindSummary[] {
  const by = new Map<EvKind, Array<{ e: FeedEvent; r: Reaction }>>();
  for (const x of rows) { if (x.e.importance < 1) continue; const a = by.get(x.e.kind) || []; a.push(x); by.set(x.e.kind, a); }
  return [...by].map(([kind, xs]) => {
    // one reaction per session: two filings answered by the same session count once
    const seen = new Set<number>(); const u = xs.filter((x) => x.r.s != null && !seen.has(x.r.s) && (seen.add(x.r.s), true));
    const day = u.map((x) => x.r.day).filter((v): v is number => v != null);
    return { kind, n: xs.length, withDay: day.length, up: day.filter((v) => v > 0).length, avgDay: avg(day), medDay: med(day),
      avg5: avg(u.map((x) => x.r.d5).filter((v): v is number => v != null)), avg20: avg(u.map((x) => x.r.d20).filter((v): v is number => v != null)),
      best: day.length ? Math.max(...day) : null, worst: day.length ? Math.min(...day) : null };
  }).sort((a, b) => b.n - a.n);
}

/** Big sessions with NO filing on that day or the day before: a move the filings do not explain (news, sector, block deal …). */
export function unexplainedMoves(bars: readonly RxBar[], m: 'IN' | 'US', eventSessions: ReadonlySet<number>, fromIdx = 0, max = 12): Array<{ s: number; date: string; day: number; volX: number | null }> {
  const moves: number[] = [];
  for (let i = 1; i < bars.length; i++) moves.push(Math.abs(bars[i].c / bars[i - 1].c - 1) * 100);
  const out: Array<{ s: number; date: string; day: number; volX: number | null }> = [];
  for (let i = Math.max(1, fromIdx); i < bars.length; i++) {
    const window = moves.slice(Math.max(0, i - 61), i - 1);
    const typical = med(window) ?? 1.5;
    const day = (bars[i].c / bars[i - 1].c - 1) * 100;
    const av = avgVol(bars, i), vx = av > 0 ? bars[i].v / av : null;
    if (Math.abs(day) < Math.max(5, 3 * typical) || (vx != null && vx < 1.8)) continue;
    if (eventSessions.has(i) || eventSessions.has(i - 1) || eventSessions.has(i + 1)) continue;
    out.push({ s: i, date: barDate(bars[i].t, m), day: Math.round(day * 10) / 10, volX: vx == null ? null : Math.round(vx * 10) / 10 });
  }
  return out.sort((a, b) => Math.abs(b.day) - Math.abs(a.day)).slice(0, max).sort((a, b) => b.s - a.s);
}

/** Next results date: a board-meeting notice dated in the future wins; else the last results date + 91 days (an estimate). */
export function nextResults(events: readonly FeedEvent[], today: string): { date: string; estimated: boolean; basis: string } | null {
  const meet = events.filter((e) => e.kind === 'MEETING' && e.detail).map((e) => ({ e, d: futureDateIn(e.detail!, today) })).filter((x) => x.d).sort((a, b) => a.d!.localeCompare(b.d!))[0];
  if (meet) return { date: meet.d!, estimated: false, basis: 'board meeting notice' };
  const last = events.filter((e) => e.kind === 'RESULTS').map((e) => e.date).sort().pop();
  if (!last) return null;
  const d = new Date(Date.parse(last) + 91 * 86_400_000).toISOString().slice(0, 10);
  return { date: d, estimated: true, basis: `last results ${last} + 91 days` };
}
const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function futureDateIn(text: string, today: string): string | null {
  const found: string[] = [];
  const iso = (y: number, mo: number, d: number) => (y > 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
  for (const m of text.matchAll(/\b(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})\b/g)) { const v = iso(+m[3], +m[2], +m[1]); if (v) found.push(v); }
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})[ ,-]+(\d{4})\b/g)) { const v = iso(+m[3], MON[m[2].slice(0, 3).toLowerCase()] || 0, +m[1]); if (v) found.push(v); }
  for (const m of text.matchAll(/\b([A-Za-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/g)) { const v = iso(+m[3], MON[m[1].slice(0, 3).toLowerCase()] || 0, +m[2]); if (v) found.push(v); }
  return found.filter((d) => d >= today).sort()[0] ?? null;
}

/** NSE's time stamps (IST) → ISO UTC. Seen forms: "05-Dec-2026 18:30:12", "2026-12-05 18:30:12", "05-12-2026 18:30:12", "05/12/2026". */
export function nseTimeToIso(s: string): string | null {
  const t = (s || '').trim();
  let y = 0, mo = 0, d = 0, hh = 0, mi = 0, ss = 0;
  let m = /^(\d{1,2})[-/ ]([A-Za-z]{3})[a-z]*[-/ ](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t);
  if (m) { d = +m[1]; mo = MON[m[2].toLowerCase()] || 0; y = +m[3]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t))) { y = +m[1]; mo = +m[2]; d = +m[3]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t))) { d = +m[1]; mo = +m[2]; y = +m[3]; hh = +(m[4] || 0); mi = +(m[5] || 0); ss = +(m[6] || 0); }
  if (!y || !mo || mo > 12 || !d || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d, hh, mi, ss) - 330 * 60_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
/** The same filing reported twice (NSE often files an outcome and its attachment separately) is one event. */
export function dedupeFeed(events: readonly FeedEvent[]): FeedEvent[] {
  const seen = new Map<string, FeedEvent>();
  for (const e of events) {
    const label=markerLabel(e);
    const variant=label==='Rev'||label==='Exec' ? e.id : e.kind==='OTHER' ? e.title : e.kind==='INSIDER' ? e.tone || '' : '';
    const k = [e.date,e.kind,variant].join('|');
    const old = seen.get(k);
    if (!old) {seen.set(k,e);continue;}
    const preferOfficial = e.kind==='RESULTS' && (e.source==='NSE' || e.source==='SEC');
    const keep = e.kind==='RESULTS' && (old.source==='NSE'||old.source==='SEC') ? old :
      preferOfficial || e.importance>old.importance || (e.grade && !old.grade) ? e : old;
    const other=keep===e?old:e;
    seen.set(k,{...keep,grade:keep.grade??other.grade,tone:keep.tone??other.tone,url:keep.url??other.url});

  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date) || b.importance - a.importance);
}

// ── zzz1368 — promoter / insider trades (India, NSE insider-trading disclosures under SEBI PIT Reg 7) ─────────────────────────
// NSE's /api/corporates-pit list (filtered by symbol, unlike its announcement list). One event per disclosure day and direction:
// "Promoter group bought 1.2 lakh shares (₹1.8 Cr) · market purchase". Open-market trades by promoters / directors / KMP are the
// ones that say something (importance 2, 3 when ≥ ₹5 Cr); gifts, inter-se transfers, ESOPs and pledges are routine (0–1).
const pnum = (v: unknown) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const fmtShares = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr shares` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} lakh shares` : `${Math.round(n).toLocaleString('en-IN')} shares`;
const fmtRs = (v: number) => v >= 1e7 ? `₹${(v / 1e7).toFixed(v >= 1e9 ? 0 : 1)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`;
export function pitEvents(rows: readonly any[], symbol: string, from: string, to: string): FeedEvent[] {
  type G = { date: string; at: string | null; dir: 'buy' | 'sell' | 'other'; who: Set<string>; cats: Set<string>; shares: number; value: number; open: boolean; modes: Set<string>; names: Set<string>; trade: string };
  const groups = new Map<string, G>();
  for (const r of rows || []) {
    if (r?.symbol && String(r.symbol).toUpperCase() !== symbol.toUpperCase()) continue;
    const at = nseTimeToIso(String(r?.date || r?.intimDt || r?.acqtoDt || ''));
    if (!at) continue;
    const date = new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10);
    if (date < from || date > to) continue;
    if (r?.secType && !/equity/i.test(String(r.secType))) continue;
    const tt = String(r?.tdpTransactionType || ''), mode = String(r?.acqMode || '').trim();
    const dir: G['dir'] = /pledge|revok|invoc|encumb/i.test(`${tt} ${mode}`) ? 'other' : /buy|acqui|purchase/i.test(tt) || /purchase/i.test(mode) ? 'buy' : /sell|sale|dispos/i.test(tt) || /sale/i.test(mode) ? 'sell' : 'other';
    const cat = String(r?.personCategory || '').trim();
    const k = `${date}|${dir}`;
    const g = groups.get(k) || { date, at, dir, who: new Set<string>(), cats: new Set<string>(), shares: 0, value: 0, open: false, modes: new Set<string>(), names: new Set<string>(), trade: String(r?.acqfromDt || '') };
    if (cat) g.cats.add(cat);
    if (r?.acqName) g.names.add(String(r.acqName).trim());
    if (mode) g.modes.add(mode);
    g.shares += pnum(r?.secAcq); g.value += pnum(r?.secVal);
    if (/market (?:purchase|sale)|on market/i.test(mode)) g.open = true;
    groups.set(k, g);
  }
  const out: FeedEvent[] = [];
  for (const g of groups.values()) {
    const cats = [...g.cats];
    const role = cats.some((c) => /promoter/i.test(c)) ? 'Promoter group' : cats.some((c) => /director/i.test(c)) ? 'Director' : cats.some((c) => /key managerial|kmp/i.test(c)) ? 'Key manager' : cats.length ? cats[0] : 'Insider';
    const insider = /Promoter|Director|Key manager/.test(role);
    const verb = g.dir === 'buy' ? 'bought' : g.dir === 'sell' ? 'sold' : 'pledge / other change in';
    const rawMode = [...g.modes][0]?.toLowerCase() || '';
    // zzz1370 — NSE's "Others" mode is an off-market / other transfer; say so in words
    const modeTxt = g.open ? (g.dir === 'sell' ? 'market sale' : 'market purchase') : /^others?$/.test(rawMode) ? 'off-market / other transfer' : rawMode;
    const title = `${role} ${verb} ${g.shares > 0 ? fmtShares(g.shares) : 'shares'}${g.value > 0 ? ` (${fmtRs(g.value)})` : ''}${modeTxt ? ` · ${modeTxt}` : ''}`;
    const big = g.value >= 5e7;
    const importance: FeedEvent['importance'] = g.dir === 'other' ? 1 : g.open && insider ? (big ? 3 : 2) : g.open ? 1 : 0;
    const names = [...g.names].slice(0, 4).join(', ');
    out.push({ id: `pit:${g.date}:${g.dir}`, date: g.date, at: g.at, kind: 'INSIDER', title, importance,
      tone: g.dir === 'buy' && g.open ? 'pos' : g.dir === 'sell' && g.open ? 'neg' : g.dir === 'other' ? 'neg' : null,
      detail: [names && `by ${names}${g.names.size > 4 ? ` +${g.names.size - 4} more` : ''}`, cats.length && `as ${cats.join(' / ')}`, g.trade && `trade date ${g.trade}`, 'NSE insider-trading disclosure (SEBI PIT)'].filter(Boolean).join(' · '),
      url: `https://www.nseindia.com/companies-listing/corporate-filings-insider-trading?symbol=${encodeURIComponent(symbol)}`, source: 'NSE' });
  }
  return out;
}
