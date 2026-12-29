// zzz1492 — the catalyst of a company: what happened or is announced, when, how large, from which paper. Pure and tested.
// Asked by the owner on 29 Dec 2026 ("catalyst not shown for those companies"). The text itself must say it: an order won, a plant started or
// approved, a regulator's approval, a deal, a new product or contract, promoters buying. Results, visits, court and tax letters are none.
import type { BetMarket } from './bets-chart';
import { orderValue } from './transformational/core';
import { cleanFilingLine } from './filing-text';

export type CatKind = 'ORDER' | 'PLANT' | 'APPROVAL' | 'DEAL' | 'CONTRACT' | 'PRODUCT' | 'BUYING' | 'GUIDE';
export const CAT_WORD: Record<CatKind, string> = { ORDER: 'Order', PLANT: 'New capacity', APPROVAL: 'Approval', DEAL: 'Deal', CONTRACT: 'New contract', PRODUCT: 'New product', BUYING: 'Promoters buy', GUIDE: 'Guidance raised' };
export interface Cat {
  k: CatKind; t: string; /** day it became public */ d: string | null; /** happened, or still to come */ done: boolean;
  /** size against a year of sales (orders), the company's plant (capacity) or its market value (deals), in % */ pct: number | null; of: 'yearly sales' | 'net fixed assets' | 'market value' | 'capacity' | null;
  /** the sum itself, as text */ amt: string | null;
  src: string; url: string | null; /** the company's own paper, not the press */ own: boolean;
}

// `[^.;]` in the rules below means "same statement"; `same` lets a decimal point through (19.56 lakh, ₹45.15 Cr)
const same = (r: RegExp) => new RegExp(r.source.replace(/\[\^\.;\]/g, '(?:[^.;]|\\.(?=\\d))'), r.flags);
const NOISE = /\b(audio|recording|visit|one-on-one|investor(?:s)? (?:meet|call|presentation|conference)|analyst|earnings call|transcript|newspaper|postal ballot|trading window|clarification|sought|ESOP|stock options?|split|bonus|dividend|record date|GST|tax|ITC|penalt|demand notice|arbitral|high court|\bHC\b|tribunal|litigation|guarantee|unsecured loan|lends?|loan|strike[- ]off|registered office|credit rating|export excellence|terminat|resign|appoint|form 483|procedural observations|warning letter|fire|strike|shut ?down|monitoring agency|commercial paper|debentures?|AGM|EGM|auditor|safe harbo(?:u)?r|forward-looking|risk factors|no obligation|undertakes no|webcast|scheduled for|bankruptcy|default|recall|class action|competitors?|market size|industry (?:size|growth)|tender offer price)\b/i;
const RESULT = /\bvs\.?\s+[$₹]|\ba year ago\b|\byear[- ]over[- ]year\b|\b(?:revenue|sales|PAT|EBITDA|net income|profit)\b[^.;]{0,40}\b(?:up|rose|grew|down|fell|increased|decreased|declined)\b[^.;]{0,20}\d|\b(?:reports?|announces?|released?|approved?)\b[^.;]{0,50}\b(?:results?|quarter(?:ly)?|EPS)\b(?![^;]*[;,] *(?:board|bhuj|plant))|\(un\)?audited/i;
const NEG = /\b(?:not|never|no longer|yet to|delay(?:ed|s)?|deferred|cancel\w*|lost|withdr[ae]w\w*|shifted to|revised (?:to|completion)|postponed|unable|fail(?:ed|s)?)\b/i;
const SOON = /\b(?:will|would|to (?:set up|build|begin|start|commence|be|expand|inaugurate|acquire|invest|add|reach|launch)|plans?|planned|planning|expect\w*|propos\w*|intends?|approves?|approved|by (?:Q[1-4]|H[12]|FY|March|June|September|December|20\d\d|end)|under construction|on track|targets?|aims?|upcoming|subject to)\b/i;
const HAPPENED = /\b(?:began|begins|begun|started|starts|commenced|commences|commissioned|commissions|completed?|completes|inaugurated|won|wins|secured|secures|bagged|bags|received|receives|gets|got|awarded|signed|signs|launched|launches|acquired|acquires|granted|obtained|doubled|added|adds|operational|raises?d?|now)\b/i;
const WIN = String.raw`(?:won|wins?|winning|secur(?:ed|es)|bag(?:ged|s)|receiv(?:ed|es)|gets?|got|awarded|booked|landed)`;
const RULE: ReadonlyArray<[CatKind, RegExp]> = [
  ['BUYING', /\bpromoters?\b[^.;]{0,50}\b(?:acquire[sd]?|bought|buys?|purchased?|raise[sd]?|increase[sd]?)\b[^.;]{0,60}\b(?:shares?|stake)\b|\b(?:CEO|chairman|director)\b[^.;]{0,40}\bbought\b[^.;]{0,40}\bshares\b/i],
  ['APPROVAL', /\b(?:US ?FDA|FDA|EMA|MHRA|CDSCO|DCGI|ANVISA|EU[- ]GMP|WHO[- ]GMP|Health Canada|EIR|CE mark|RDSO|DGCA)\b[^.;]{0,70}\b(?:approv\w*|clear\w*|nod|accept\w*|certif\w*|zero observations|closed)|\b(?:approv\w*|clearance|nod|certificat\w*)\b[^.;]{0,50}\b(?:US ?FDA|FDA|EMA|MHRA|CDSCO|DCGI|ANVISA|EU[- ]GMP|RDSO)\b|\b(?:adds?|gets?|receives?|granted)\b[^.;]{0,20}\b(?:marketing authori[sz]ations?|\d+ MAs?|CEP)\b/i],
  ['ORDER', new RegExp(String.raw`\b${WIN}\b[^.;]{0,70}\b(?:orders?|contracts?|LOAs?|letters? of (?:award|intent|acceptance)|mandates?|task orders?)\b|\b(?:LOA|letter of award) (?:for|worth|from)|\bnew orders? (?:worth|of|totall?ing|aggregating|valued)\b|\borders? (?:worth|aggregating|valued at) (?:[~₹$]|Rs|INR|USD|approx)|\bawarded (?:a|an|the)?[^.;]{0,40}\b(?:contract|order|project)\b`, 'i')],
  ['PLANT', /\b(?:commission(?:ed|s|ing)|inaugurat\w+|commenc\w+|start(?:ed|s)|beg[aiu]ns?|set(?:s|ting)? up|build(?:s|ing)?|break(?:s|ing)? ground|opened|opens)\b[^.;]{0,70}\b(?:plants?|facilit(?:y|ies)|factor(?:y|ies)|production|commercial operations|lines?|furnace|mill|unit|warehouse|manufacturing)\b|\b(?:plants?|facilit(?:y|ies)|line|unit)\b[^.;]{0,50}\b(?:commissioned|operational|commenced|inaugurated|started|began commercial)\b|\bcapacity (?:expansion|addition)\b|\b(?:doubl\w+|tripl\w+|expand\w*|increas\w+|rais\w+|add\w*)\b[^.;]{0,40}\bcapacity\b/i],
  ['DEAL', /\b(?:complet\w+|agree[sd]? to|to|signs?|signed|board approves?|approves?|enter\w*)\b[^.;]{0,60}\b(?:acquisition|acquir\w+|merger|demerger|joint venture|JV|takeover)\b|\b(?:acquires|acquired)\b[^.;]{0,60}\b(?:stake|shares|business|company|assets|centres?|centers?|%)|\bdemerger\b|\bjoint venture\b[^.;]{0,30}\b(?:with|formed)\b/i],
  ['CONTRACT', /\b(?:signs?|signed|enter(?:s|ed)|execut(?:es|ed)|gets?|secur(?:es|ed))\b[^.;]{0,60}\b(?:supply|framework|offtake|licen[cs]e|licensing|distribution|manufacturing|collaboration|long[- ]term|development|service|partnership)\b[^.;]{0,30}\b(?:agreements?|contracts?|pact|mandates?|deal|partnership)\b|\b(?:adds?|added|won|onboarded|signed)\b[^.;]{0,25}\bnew (?:customers?|clients?|OEMs?|logos)\b/i],
  ['PRODUCT', /\b(?:launch(?:es|ed)|introduc(?:es|ed)|unveil(?:s|ed))\b[^.;]{0,80}\b(?:products?|platform|range|brand|vehicle|bus|model|system|series|device|solution|therapy|tablets?|variant|line)\b/i],
];
const RULES = RULE.map(([k, re]) => [k, same(re)] as const);
/** lists and slide tables are no sentence */
const messy = (t: string) => (t.match(/\d[\d,.]*/g) ?? []).length > 11 || /\b(\w{4,} \w{4,} \w{3,})\b.*\b\1\b.*\b\1\b/i.test(t) || t.split(' ').length < 4;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const capX = (t: string): number | null => { const m = /\bcapacity\b[^.;]{0,60}\bfrom ([\d,.]+)[^.;\d]{0,25}\bto ([\d,.]+)/i.exec(t); if (!m) return /\b(?:doubl\w+)\b[^.;]{0,30}\bcapacity|capacity[^.;]{0,20}\bdoubled\b/i.test(t) ? 100 : null; const a = +m[1].replace(/,/g, ''), b = +m[2].replace(/,/g, ''); return a > 0 && b > a && b / a < 20 ? Math.round((b / a - 1) * 100) : null; };

const FIRM = /\b(?:won|wins|secured|secures|bagged|received|gets|completed|completes|commissioned|commenced|began|begins|started|signed|signs|operational|inaugurated)\b/i;
const OPEN_MARKET = /equity shares via open market/i;
/** The amount that belongs to the order: from the statement that names it, the upper end of a range. */
function amountOf(t: string, part: string, m: BetMarket, k: CatKind): number | null {
  const say = k === 'DEAL' ? /acqui|merger|stake|\bfor\b/i : /\b(?:orders?|contracts?|LOAs?|award|mandate|agreement)\b/i;
  const vals = [part, ...t.split(/;\s+/).filter((q) => say.test(q) && !/order ?book|backlog|guidance|invests?|inflow/i.test(q))].map((q) => orderValue(q.replace(/([₹$]\s?)[\d.,]+\s?[–-]\s?(?=\d)/g, '$1').replace(/order ?book[^;]*$/i, ''), m)).filter((v): v is number => v != null && v > 0);
  return vals.length ? Math.max(...vals) : null;
}
export interface Raw { text: string; d: string | null; src: string; url: string | null; own: boolean; /** a size already worked out */ pct?: number | null; of?: Cat['of'] }
/** One piece of text → a catalyst, or nothing. `sales`, `mc` in ₹ Cr or $ million. */
export function catOf(x: Raw, m: BetMarket, sales: number | null, mc: number | null): Cat | null {
  const t = cleanFilingLine(String(x.text || '').replace(/\s+/g, ' ').trim()).replace(/^[\s–—:•-]+/, '');
  if (t.length < 18 || messy(t)) return null;
  // the first statement that carries an event; the rest of a line ("; board approved results") does not spoil it
  const parts = t.split(/;\s+|(?<=[a-z)%\d]{2}\.)\s+(?=[A-Z])/).flatMap((p) => (NOISE.test(p) || RESULT.test(p) ? p.split(/,\s+(?:and\s+)?/) : [p]));
  for (const part of parts) {
    // a fragment after a comma is only shown when it says something by itself
    if (part.length < 14 || part.split(' ').length < 5 || (OPEN_MARKET.test(part) && !/promoter/i.test(part)) || NOISE.test(part) || NEG.test(part) || RESULT.test(part)) continue;
    const r = RULES.find(([, re]) => re.test(part)); if (!r) continue;
    const k = r[0], v = k === 'ORDER' || k === 'CONTRACT' || k === 'DEAL' ? amountOf(t, part, m, k) : null;
    let pct = x.pct ?? null, of: Cat['of'] = pct != null ? x.of ?? 'yearly sales' : null;
    if (pct == null && v != null && v > 0) { const base = k === 'DEAL' ? mc : sales; if (base) { pct = (100 * v) / base; of = k === 'DEAL' ? 'market value' : 'yearly sales'; } }
    if (pct == null && k === 'PLANT') { pct = capX(part); of = pct != null ? 'capacity' : null; }
    if (pct != null && (pct > 500 || pct <= 0)) { pct = null; of = null; }
    const amt = v == null || v < 1 ? null : m === 'IN' ? '₹' + Math.round(v).toLocaleString('en-IN') + ' Cr' : v >= 1000 ? '$' + (v / 1000).toFixed(1) + 'B' : '$' + Math.round(v) + 'M';
    return { k, t: clip(part[0].toUpperCase() + part.slice(1).replace(/[.;,]\s*$/, ''), 170), d: x.d, done: k === 'BUYING' || (HAPPENED.test(part) && !(SOON.test(part) && !FIRM.test(part))), pct: pct == null ? null : pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct), of, amt, src: x.src, url: x.url, own: x.own };
  }
  return null;
}

const BIG: Record<NonNullable<Cat['of']>, number> = { 'yearly sales': 25, 'net fixed assets': 25, 'market value': 10, capacity: 50 };
export const CAT_DAYS = 200;
export const catBig = (c: Cat) => c.pct != null && c.of != null && c.pct >= BIG[c.of];
const age = (c: Cat, now: number) => (c.d ? (now - Date.parse(c.d.slice(0, 10))) / 86_400_000 : 999);
/** large, dated and from the company's own paper: the question's "yes" */
export const catFull = (c: Cat, now: number) => catBig(c) && c.own && c.done && age(c, now) <= CAT_DAYS;
const W: Record<CatKind, number> = { ORDER: 30, PLANT: 28, APPROVAL: 24, DEAL: 18, CONTRACT: 22, PRODUCT: 10, BUYING: 14, GUIDE: 16 };
const rank = (c: Cat, now: number) => W[c.k] + (catFull(c, now) ? 100 : 0) + (catBig(c) ? 30 : 0) + (c.pct != null ? Math.min(c.pct, 100) / 5 : 0) + (c.own ? 8 : 0) + (c.done ? 6 : 0) - Math.min(age(c, now), 400) / 12;
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}|\d{2,}/g) ?? []);
/** Best first; the same story told twice counts once; nothing older than a year. */
export function catsOf(list: ReadonlyArray<Cat | null>, now = Date.now(), max = 4): Cat[] {
  const out: Cat[] = [];
  for (const c of list.filter((c): c is Cat => !!c && (c.d == null || age(c, now) <= 370)).sort((a, b) => rank(b, now) - rank(a, now))) {
    const w = words(c.t); if (out.some((o) => { const q = words(o.t); let n = 0; for (const x of w) if (q.has(x)) n++; return n >= (o.k === c.k ? 0.38 : 0.5) * Math.min(w.size, q.size) || (o.k === c.k && o.d != null && c.d != null && Math.abs(Date.parse(o.d) - Date.parse(c.d)) < 4 * 86_400_000); })) continue;
    out.push(c); if (out.length >= max) break;
  }
  return out;
}
export const sizeWord = (c: Cat): string | null => (c.pct == null || !c.of ? null : c.of === 'capacity' ? `+${c.pct}% capacity` : `${c.pct}% of ${c.of}`);
