// zzz1490 — "Multibagger Bets" (/bets): the owner's ten questions for every small and mid cap, answered from what the other tabs already hold.
// Pure and tested; the server part is lib/bets-server, the chart half lib/bets-chart.
//  · A missing figure is "not known". It never passes, and it never fails a company either: it is listed as proof to find by hand.
//  · No combined score. The order is: how many of the ten are answered yes, then how close the price is to the pivot.
//  · All ten yes = every rule met. Company right, chart not = watchlist. Chart right, company fails = left alone (his own three outcomes).
//  · Limits come from his strategy text and playbook of 29 Dec 2026. They are proposals; only the price rules could be tested (bets-proof).
import type { BetMarket, ChartRead, St } from './bets-chart';
export type { BetMarket, ChartRead, St } from './bets-chart';

/** zzz1491: does the text itself name an event of the business? A results headline or a letterhead is not a catalyst, whatever label the event carries. */
const EVENT_WORD = /\b(orders?|contracts?|award(?:ed)?|bag(?:ged|s)|plants?|facilit(?:y|ies)|capacity|commission(?:ed|ing|s)?|commenc(?:ed|es|ement)|inaugurat\w*|expansion|acqui\w+|merger|demerger|agreements?|licen[cs]\w*|approv(?:al|als|ed)|clearance|launch\w*|supply|partnership|joint venture|backlog)\b/i;
const RESULT_TEXT = /\bvs\.?\s+[$₹]|\ba year ago\b|\b(?:reports?|announces?|approved)\b.{0,60}\b(?:results?|quarter(?:ly)?|revenue|EPS)\b|\b(?:un)?audited (?:financial )?results\b/i;
export const namesEvent = (head: string): boolean => EVENT_WORD.test(head) && !RESULT_TEXT.test(head);

export const BET_RULES = { need: 24.6, roce: 18, cash: 0.8, debt: 0.75, forensic: 72, forensicNo: 60, event: 25, years: 5, stressPe: 25 } as const;
export type QId = 'theme' | 'edge' | 'growth' | 'change' | 'trust' | 'cash' | 'triple' | 'trend' | 'base' | 'break';
export const QUESTIONS: ReadonlyArray<{ id: QId; short: string; q: string; side: 'company' | 'chart' }> = [
  { id: 'theme', short: 'Tailwind', q: 'Is there a strong structural tailwind?', side: 'company' },
  { id: 'edge', short: 'Catalyst', q: 'Does the company benefit directly, with a large and dated event?', side: 'company' },
  { id: 'growth', short: 'Growth', q: 'Are sales and earnings speeding up?', side: 'company' },
  { id: 'change', short: 'Change', q: 'Is the business becoming better?', side: 'company' },
  { id: 'trust', short: 'Trust', q: 'Can the accounts and the management be trusted?', side: 'company' },
  { id: 'cash', short: 'Cash', q: 'Does profit become cash, with good returns and little debt?', side: 'company' },
  { id: 'triple', short: '3x', q: 'Can it triple in five years without a higher P/E?', side: 'company' },
  { id: 'trend', short: 'Uptrend', q: 'Is the share in a confirmed uptrend?', side: 'chart' },
  { id: 'base', short: 'Base', q: 'Is there a good base with drying volume?', side: 'chart' },
  { id: 'break', short: 'Entry', q: 'Is the breakout confirmed, with an acceptable stop?', side: 'chart' },
];
export const STAGES = ['', 'Existing business', 'Investing in something new', 'Customers and orders', 'New sales speeding up', 'Margin and returns rising', 'Scaling, widely known'];
export interface Line { s: St; t: string; url?: string | null }
export interface Q { id: QId; s: St; lines: Line[]; /** what he can only settle by reading */ hand?: string }
export type Group = 'buy' | 'proof' | 'watch' | 'ignore';
export interface Plant { stage: string; amount: string | null; size: string | null; product: string | null; use: number | null; due: string | null; delays: number; funding: string[]; date: string; url: string | null }
export interface Bet {
  t: string; n: string; ind: string | null; mc: number | null; px: number | null; chg: number | null; adv: number | null;
  g: Group; qs: Q[]; yes: number; co: 'pass' | 'open' | 'fail'; /** yes answers among growth, trust, cash and triple */ core: number; /** 1–6, his transformation stages; null = no proof on file */ stage: number | null; stageWhy: string | null;
  theme: string | null; fig: { sales: number | null; eps: number | null; roce: number | null; cash: number | null; debt: number | null; fsc: number | null; pe: number | null; g5: number | null; g5Src: 'guided' | 'pace' | null };
  /** price multiple after five years at an unchanged P/E, and if the P/E falls to 25 */ mult: { same: number; stress: number } | null;
  plant: Plant | null; next: Line | null; ch: ChartRead | null;
}

/** What the server collects for one company. Every part may be missing. */
export interface BetIn {
  m: BetMarket; r: Record<string, any>;
  book: { tier: string; q: string | null; fd: string } | null;
  theme: { name: string; structural: boolean; /** money flowing in (true), out (false) */ flow: boolean | null; x3: number | null } | null;
  event: { d: string; head: string; big: boolean; pct: number | null; official: boolean; check: boolean; url: string | null } | null;
  raise: { kind: string; d: string; change: string; cred: { label: string; p: number } | null; url: string | null } | null;
  guide: { metric: string; period: string; text: string; low: number; date: string | null; url: string | null } | null;
  ladder: { stage: number; why: string } | null;
  plant: Plant | null; cyclical: boolean; chart: ChartRead | null;
}

/** The four questions the figures decide. All four yes = the company passes; fewer than two = too little is known to list it. */
export const CORE: readonly QId[] = ['growth', 'trust', 'cash', 'triple'], MIN_CORE = 2;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1)}%`;
const f1 = (v: number) => (Math.abs(v) >= 100 ? String(Math.round(v)) : v.toFixed(1).replace('-', '−'));
const dd = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** one "no" decides; otherwise all must be yes; a gap shows as developing when something else is known */
export function sum(l: readonly Line[]): St {
  if (l.some((x) => x.s === 'no')) return 'no';
  if (l.length && l.every((x) => x.s === 'yes')) return 'yes';
  return !l.length || l.every((x) => x.s === '?') ? '?' : 'part';
}
const grade = (v: number | null, yes: (v: number) => boolean, no: (v: number) => boolean): St => (v == null ? '?' : yes(v) ? 'yes' : no(v) ? 'no' : 'part');

/** his six stages from the site's ten-step ladder (AI Screeners, Transformation) */
export const stageOfLadder = (s: number): number | null => (s <= 0 ? null : s <= 3 ? 2 : s <= 5 ? 3 : s <= 7 ? 4 : s === 8 ? 5 : 6);

/** Yearly growth of profit per share to reckon with. The company's own guidance first; else the pace of the last 12 months, where profit may
 *  outrun sales only by half: margins cannot rise for five years. */
export function growthFor(x: Pick<BetIn, 'guide'>, sales: number | null, eps: number | null): { v: number; src: 'guided' | 'pace' } | null {
  if (x.guide) return { v: x.guide.low, src: 'guided' };
  if (sales == null || eps == null) return null;
  return { v: Math.min(eps, sales > 0 ? sales * 1.5 : sales), src: 'pace' };
}

export function answer(x: BetIn): Bet {
  const r = x.r, B = BET_RULES, qs: Q[] = [];
  const sq = num(r.revQYoY), eq = num(r.epsQYoY), st = num(r.revTTMYoY) ?? num(r.revAYoY), et = num(r.epsTTMYoY), roce = num(r.roceTTM ?? r.roceFY), roce0 = num(x.m === 'IN' ? r.roceP : r.roceTTM != null ? r.roceFY : r.roceP),
    cash = num(r.cp3), debt = num(r.de), fsc = num(r.fsc), pe = num(r.pe), om = num(r.opmTTM), om0 = num(r.opmFY), sh = num(r.bb), plg = num(r.plg);
  const put = (id: QId, lines: Line[], hand?: string, s: St = sum(lines)) => qs.push({ id, s, lines, ...(hand ? { hand } : {}) });

  // 1 tailwind: which theme, and does money flow into it. Orders of customers are not in our data.
  const T = x.theme;
  put('theme', T ? [{ s: T.structural ? 'yes' : 'part', t: `${T.name}: ${T.structural ? 'on our list of long-running themes' : 'not on our list of long-running themes'}.` },
    { s: T.flow == null ? '?' : T.flow ? 'yes' : 'part', t: T.flow == null ? 'Money flow into the group is not known.' : `${T.flow ? 'Money is flowing into the group' : 'The group is behind the market'}${T.x3 != null ? ` (${sg(T.x3)} against the index in 3 months)` : ''}.` }] : [],
  'Who is spending? Look for a customer tender, purchase plan or volumes, and a second source.');

  // 2 event: large (25% of yearly sales), dated, from the company itself
  const E = x.event;
  put('edge', E ? [{ s: E.check || !E.official ? 'part' : 'yes', t: `${dd(E.d)}: ${E.head}${E.check ? ' (to check: the text is not certain)' : E.official ? '' : ' (press, not a filing)'}`, url: E.url },
    { s: E.pct == null ? (E.big ? 'yes' : '?') : E.pct >= B.event ? 'yes' : 'part', t: E.pct == null ? (E.big ? 'We rate the event as large for the company.' : 'Its size against yearly sales is not known.') : `Worth ${Math.round(E.pct)}% of yearly sales; ${B.event}% is wanted.` }]
    : x.plant ? [{ s: 'part', t: `No large order on file. New plant: ${x.plant.stage.toLowerCase()}${x.plant.size ? `, ${x.plant.size}` : ''}${x.plant.due ? `, due ${x.plant.due}` : ''}.`, url: x.plant.url }] : [],
  'Is it a binding contract with dispatch dates? How hard is it for the customer to change supplier?');

  // 3 growth
  const L3: Line[] = [
    { s: grade(sq, (v) => v >= 15, (v) => v < 0), t: sq == null ? 'Sales growth of the last quarter is not known.' : `Sales ${sg(sq)} in ${r.q || 'the last quarter'}.` },
    { s: grade(eq, (v) => v >= 25, (v) => v < 0), t: eq == null ? 'Profit growth of the last quarter is not known.' : `Profit per share ${sg(eq)}.` },
    { s: sq == null || st == null ? '?' : sq >= st - 2 ? 'yes' : 'part', t: sq == null || st == null ? 'Whether growth speeds up is not known.' : sq >= st - 2 ? `Not slowing: 12 months ${sg(st)}.` : `Slower than the last 12 months (${sg(st)}).` }];
  if (x.book) L3.push({ s: x.book.tier === 'AVOID' ? 'no' : x.book.tier === 'MIXED' ? 'part' : 'yes', t: `Our grade for ${x.book.q || 'the last result'}: ${x.book.tier[0] + x.book.tier.slice(1).toLowerCase()}.` });
  if (x.raise && (x.raise.kind === 'RAISE' || x.raise.kind === 'CUT')) L3.push({ s: x.raise.kind === 'CUT' ? 'no' : 'yes', t: `Guidance ${x.raise.kind === 'CUT' ? 'cut' : 'raised'} on ${dd(x.raise.d)}: ${x.raise.change}.`, url: x.raise.url });
  put('growth', L3, 'Take out one-off gains, acquisitions and pure price rises.');

  // 4 change of the business
  const stage = x.ladder ? stageOfLadder(x.ladder.stage) : null, dm = om != null && om0 != null ? om - om0 : null, dr = roce != null && roce0 != null ? roce - roce0 : null;
  put('change', [
    { s: stage == null ? '?' : stage === 2 ? 'part' : 'yes', t: stage == null ? 'No order, plant or new product on file that shows a change.' : `Stage ${stage} of 6, ${STAGES[stage].toLowerCase()}: ${x.ladder!.why}` },
    { s: grade(dm, (v) => v >= 1, (v) => v <= -3), t: dm == null ? 'Margin change is not known.' : `Operating margin ${f1(om!)}%, last full year ${f1(om0!)}%.` },
    { s: grade(dr, (v) => v >= 0, (v) => v <= -5), t: dr == null ? 'Change of the return on capital is not known.' : `Return on capital ${f1(roce0!)}% → ${f1(roce!)}%.` }],
  'What share of sales and profit comes from the new product, now and a year ago?');

  // 5 trust
  const W = Array.isArray(r.fscW) && r.fscW.length ? r.fscW.length : 0;
  const L5: Line[] = [{ s: grade(fsc, (v) => v >= B.forensic, (v) => v <= B.forensicNo), t: fsc == null ? 'No forensic score.' : `Forensic score ${fsc} of 100${W ? `, ${W} warning${W > 1 ? 's' : ''}` : ''}; under ${B.forensic} means pause.` }];
  if (plg != null) L5.push({ s: plg > 25 ? 'no' : plg > 0 ? 'part' : 'yes', t: `${f1(plg)}% of the promoter shares are pledged.` });
  if (sh != null) L5.push({ s: sh < -10 ? 'no' : sh < -3 ? 'part' : 'yes', t: sh < 0 ? `${f1(-sh)}% more shares than a year ago.` : 'No new shares in the last year.' });
  if (x.raise?.cred && x.raise.cred.label !== 'Thin record') L5.push({ s: x.raise.cred.label === 'Reliable' ? 'yes' : x.raise.cred.label === 'Unreliable' ? 'no' : 'part', t: `Guidance record: ${x.raise.cred.label.toLowerCase()}.` });
  put('trust', L5, `Compare the last two targets with what was delivered. Read the auditor's notes${sh == null ? ', and check for new shares' : ''}.`);

  // 6 cash, returns, debt
  put('cash', [
    { s: grade(cash, (v) => v >= B.cash, (v) => v < 0.5), t: cash == null ? 'Three-year cash conversion is not known.' : `${Math.abs(cash) > 10 ? 'More than 10' : f1(cash)} of cash for every 1 of profit in three years; ${B.cash} is wanted.` },
    { s: grade(roce, (v) => v >= B.roce, (v) => v < 12), t: roce == null ? 'Return on capital is not known.' : `Return on capital ${f1(roce)}%; ${B.roce}% is wanted.` },
    { s: grade(debt, (v) => v < B.debt, (v) => v > 1.5), t: debt == null ? 'Debt is not known.' : `Debt ${debt.toFixed(2)} times equity; under ${B.debt} is wanted.` }]);

  // 7 triple
  const G = growthFor(x, st, et), g5 = G ? Math.min(G.v, 60) : null, mult = g5 != null && pe != null && pe > 0 ? { same: Math.round((1 + g5 / 100) ** B.years * 10) / 10, stress: Math.round((1 + g5 / 100) ** B.years * Math.min(1, B.stressPe / pe) * 10) / 10 } : null;
  const L7: Line[] = [{ s: grade(g5, (v) => v >= B.need, (v) => v < 12), t: G == null ? 'No growth figure to work with.' : `${G.src === 'guided' ? `The company guides ${x.guide!.text} for ${x.guide!.period}` : `At the pace of the last 12 months: about ${Math.round(g5!)}% a year`}; ${B.need}% a year for five years is needed.`, url: G?.src === 'guided' ? x.guide!.url : undefined }];
  if (x.cyclical && G && g5! >= B.need) L7.push({ s: 'part', t: 'Cyclical business: growth at the peak does not last five years.' });
  if (pe != null && pe > 0) L7.push({ s: pe <= 60 ? 'yes' : 'part', t: `P/E ${Math.round(pe)}${mult ? `. Price in five years: ${f1(mult.same)} times at the same P/E${pe > B.stressPe ? `, ${f1(mult.stress)} times if the P/E falls to ${B.stressPe}` : ''}` : ''}.` });
  else if (pe == null) L7.push({ s: '?', t: 'No P/E: no profit in the last 12 months, or not known.' });
  put('triple', L7, 'Check the growth against plant output, prices and new shares.');

  // 8–10 chart
  const c = x.chart;
  if (!c) for (const id of ['trend', 'base', 'break'] as const) put(id, [{ s: '?', t: 'Not enough price history.' }]);
  else {
    put('trend', c.trendMiss.length ? c.trendMiss.map((t) => ({ s: t.includes('not known') ? '?' as const : c.trend === 'no' ? 'no' as const : 'part' as const, t: `${t[0].toUpperCase()}${t.slice(1)}.` })) : [{ s: 'yes', t: `Price above a rising 50-day and 200-day average, ${sg(c.rel!)} against the index in 20 sessions.` }], undefined, c.trend);
    put('base', [
      ...(c.base ? [{ s: c.setup === 'FAILED' || c.setup === 'REJECTED' ? 'no' as const : 'yes' as const, t: `${c.base.name}, ${c.base.weeks} weeks${c.base.depth != null ? `, ${c.base.depth}% deep` : ''}, pivot ${c.base.pivot} marked on ${dd(c.base.marked)}.` }] : [{ s: 'no' as const, t: 'No cup, handle, flat base or VCP now.' }]),
      ...(c.dry != null ? [{ s: c.dry <= 0.85 ? 'yes' as const : 'part' as const, t: `Volume before the pivot ${c.dry} times the weeks before; 0.85 or less is dry.` }] : []),
      ...(c.base && c.sell != null ? [{ s: c.sell <= 1 ? 'yes' as const : 'part' as const, t: c.sell <= 1 ? 'Falling days trade less than rising days.' : 'Falling days trade more than rising days.' }] : []),
      ...(c.heavyBreak ? [{ s: 'no' as const, t: `Broke its 20-day low on heavy volume on ${dd(c.heavyBreak)}.` }] : []),
      ...(c.supply != null ? [{ s: 'part' as const, t: `Older buyers wait just above: high of the year ${c.supply}.` }] : [])], undefined, c.baseState);
    put('break', [{ s: c.buy, t: c.buyWhy }, ...(c.sig ? [{ s: c.sig.ok ? 'yes' as const : 'part' as const, t: `${dd(c.sig.d)}: volume ${c.sig.volX ?? 'not known'}${c.sig.volX != null ? ' times average' : ''}, closed at ${c.sig.close ?? '–'}% of the day's range, Volume Score ${c.sig.score ?? 'missing'}.` }] : [])], undefined, c.buy);
  }

  const of = (id: QId) => qs.find((q) => q.id === id)!.s, comp = QUESTIONS.filter((q) => q.side === 'company').map((q) => of(q.id));
  const core = CORE.filter((id) => of(id) === 'yes').length, co = comp.includes('no') ? 'fail' : core === CORE.length ? 'pass' : 'open';
  const chart = of('trend') === 'yes' && of('base') === 'yes' && of('break') === 'yes';
  const g: Group = co === 'fail' ? 'ignore' : !chart ? 'watch' : co === 'pass' ? 'buy' : 'proof';
  return { t: String(r.t), n: String(r.n || r.t), ind: r.ind ?? r.sec ?? null, mc: num(r.mc), px: num(r.px), chg: num(r.chg), adv: num(r['adv$']), g, qs, yes: qs.filter((q) => q.s === 'yes').length, co, core, stage, stageWhy: x.ladder?.why ?? null,
    theme: T?.name ?? null, fig: { sales: sq, eps: eq, roce, cash, debt, fsc, pe, g5: g5 == null ? null : Math.round(g5), g5Src: G?.src ?? null }, mult, plant: x.plant,
    next: x.guide ? { s: '?', t: `${x.guide.metric} ${x.guide.text} for ${x.guide.period}`, url: x.guide.url } : null, ch: c };
}

const SETUP_RANK: Record<string, number> = { BREAKOUT: 0, RETEST: 0, EMA50: 0, FORMING: 1, NEAR: 1, LATE: 2, FAILED: 3, REJECTED: 3, NONE: 4 };
/** Order inside a group: companies that pass in full first, then a base near its pivot, then the number of yes answers. */
export function order(a: Bet, b: Bet): number {
  const co = (x: Bet) => (x.co === 'pass' ? 0 : x.co === 'open' ? 1 : 2), su = (x: Bet) => SETUP_RANK[x.ch?.setup ?? 'NONE'] + (x.ch?.trend === 'yes' ? 0 : x.ch?.trend === 'part' ? 0.5 : 2);
  return co(a) - co(b) || (a.co === 'open' ? b.core - a.core : 0) || su(a) - su(b) || b.yes - a.yes || Math.abs(a.ch?.toPivot ?? 99) - Math.abs(b.ch?.toPivot ?? 99) || a.t.localeCompare(b.t);
}
/** What would move a watched company on: said in one line. */
export function waitFor(b: Bet): string {
  const c = b.ch; if (!c) return 'Too little price history.';
  if (c.trend === 'no') return 'Wait for an uptrend.';
  if (!c.base || c.setup === 'FAILED' || c.setup === 'REJECTED' || c.heavyBreak) return 'Wait for a new base.';
  if (c.buy === 'yes') return c.trend !== 'yes' ? 'Entry signal, but the uptrend is not complete.' : c.baseState !== 'yes' ? 'Entry signal, but volume did not dry up in the base.' : c.buyWhy;
  return c.buyWhy;
}

/** His own ticks for what no data source can settle, kept per company. */
export interface OwnMark { ok: QId[]; note?: string; at: string }
export type OwnMarks = Record<string, OwnMark>;
export const OWN_KEY = 'mc:bets:own:v1';
export const HAND: readonly QId[] = ['theme', 'edge', 'change'];
/** Answers with his ticks. A tick can settle an open question, never a "no" and never a chart rule. */
export function withMarks(b: Bet, m: OwnMark | undefined): Bet {
  if (!m?.ok.length) return b;
  const qs = b.qs.map((q) => (HAND.includes(q.id) && m.ok.includes(q.id) && (q.s === 'part' || q.s === '?') ? { ...q, s: 'yes' as const } : q));
  return { ...b, qs, yes: qs.filter((q) => q.s === 'yes').length };
}

export interface BetsAnswer { ok: true; v: number; market: BetMarket; at: string; session: string | null; dataAt: string | null; seen: number; scored: number; /** no "no", but too little known */ thin: number; charts: number; bets: Bet[]; counts: Record<Group, number> & { pass: number }; failed: string[]; out: Record<string, number> }
export const BETS_V = 2;
