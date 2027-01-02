// zzz1490 — "Multibagger Bets" (/bets): the owner's ten questions for every small and mid cap, answered from what the other tabs already hold.
// Pure and tested; the server part is lib/bets-server, the chart half lib/bets-chart.
//  · A missing figure is "not known". It never passes, and it never fails a company either: it is listed as proof to find by hand.
//  · No combined score. The order (zzz1492): an entry signal today, then the measured chance of one within 20 sessions (lib/bets-chance), then how
//    many of the ten are answered yes, then how close the price is to the pivot.
//  · All ten yes = every rule met. Company right, chart not = watchlist. Chart right, company fails = left alone (his own three outcomes).
//  · Limits come from his strategy text and playbook of 29 Dec 2026. They are proposals; only the price rules could be tested (bets-proof).
import {entryRange,riskBlock} from './bets-risk';
import type { BetMarket, ChartRead, St } from './bets-chart';
import { catStand, catFull, catName, catWhen, sizeWord, type Cat } from './bets-catalyst';
import { chanceOf, type Chance } from './bets-chance';
export type { BetMarket, ChartRead, St } from './bets-chart';

export const BET_RULES = { need: 24.6, roce: 18, cash: 0.8, debt: 0.75, forensic: 72, forensicNo: 60, years: 5, stressPe: 25, /** very few companies keep more for five years */ maxGrowth: 40, /** points an industry must be ahead of / behind the middle industry */ indUp: 4, indDown: 8 } as const;
export type QId = 'theme' | 'edge' | 'growth' | 'change' | 'trust' | 'cash' | 'triple' | 'trend' | 'base' | 'break';
export const QUESTIONS: ReadonlyArray<{ id: QId; short: string; q: string; side: 'company' | 'chart' }> = [
  { id: 'theme', short: 'Tailwind', q: 'Does the industry pull the company along?', side: 'company' },
  { id: 'edge', short: 'Catalyst', q: 'Is there a large, dated event from the company itself?', side: 'company' },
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
export interface Q { id: QId; unchecked?:string[]; s: St; lines: Line[]; /** what he can only settle by reading */ hand?: string }
export type Group = 'buy' | 'proof' | 'watch' | 'ignore';
export interface Plant { stage: string; amount: string | null; size: string | null; product: string | null; use: number | null; due: string | null; delays: number; funding: string[]; date: string; url: string | null }
export interface Bet {
  quality?: { roe: number|null; promoter: number|null; pledge: number|null; epsTtm: number|null; salesTtm: number|null; period: string|null; invalidDebt: boolean };
  t: string; n: string; ind: string | null; mc: number | null; px: number | null; chg: number | null; adv: number | null;
  g: Group; qs: Q[]; yes: number; co: 'pass' | 'open' | 'fail'; /** yes answers among growth, trust, cash and triple */ core: number; /** 1–6, his transformation stages; null = no proof on file */ stage: number | null; stageWhy: string | null;
  theme: string | null; fig: { sales: number | null; eps: number | null; roce: number | null; cash: number | null; debt: number | null; fsc: number | null; pe: number | null; /** net profit above operating profit: a one-time gain or tax credit helps */ once?: boolean; /** profit growth comes from a tiny year before */ low: boolean; g5: number | null; g5Src: 'guided' | 'pace' | null };
  /** price multiple after five years at an unchanged P/E, and if the P/E falls to 25 */ mult: { same: number; stress: number } | null;
  /** what happened or is announced, best first */ cats: Cat[]; /** the company's own papers were read */ read: boolean; missed?: string[]; notice?: string[]; goal?: { t: string; d: string | null; src: string; url: string | null };
  /** measured chance of an entry signal; null = signal is there, or too few cases */ chance: Chance | null;
  /** how full its plants are, in its own words */ util?: { t: string; d: string | null; src: string; url: string | null }; projects?: Plant[]; plant: Plant | null; next: Line | null; ch: ChartRead | null;
}

/** What the server collects for one company. Every part may be missing. */
export interface BetIn {
  m: BetMarket; r: Record<string, any>;
  book: { tier: string; q: string | null; fd: string } | null;
  theme: { name: string; structural: boolean; /** money flowing in (true), out (false) */ flow: boolean | null; x3: number | null; /** middle sales growth of the industry's companies, 12 months; the same for the middle industry of the market */ g: number | null; gAll: number | null; label: string | null } | null;
  cats: Cat[]; /** where we looked for a catalyst */ looked: string[]; read: boolean; /** newest papers that could not be opened */ missed?: string[]; /** its own goal, when it names no event */ goal?: { t: string; d: string | null; src: string; url: string | null }; /** death, resignation, lost customer, warning letter of the last months, in the company's words */ notice?: string[];
  raise: { kind: string; d: string; change: string; cred: { label: string; p: number } | null; url: string | null } | null;
  guide: { metric: string; period: string; text: string; low: number; date: string | null; url: string | null } | null;
  ladder: { stage: number; why: string } | null;
  util?: Bet['util']; projects?: Plant[]; plant: Plant | null; cyclical: boolean; chart: ChartRead | null;
}

/** The four questions the figures decide. All four yes = the company passes; fewer than two = too little is known to list it. */
export const CORE: readonly QId[] = ['growth', 'trust', 'cash', 'triple'], MIN_CORE = 2;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1)}%`;
const f1 = (v: number) => (Math.abs(v) >= 100 ? String(Math.round(v)) : v.toFixed(1).replace('-', '−'));
const dd = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** the five-year figure with a lower P/E is only worth a second number when it says something else */
export const falls = (x: { same: number; stress: number } | null, pe: number | null) => !!x && pe != null && pe > BET_RULES.stressPe && x.stress <= x.same * 0.9;
/** The row's price, market value and price multiples at the close the chart was read at. The stock list can be a session older (30 Dec 2026: 112 of 127 Indian names were off). */
export function atClose<R extends Record<string, any>>(r: R, close: number, before: number | null): R {
  const px = num(r.px), k = px && close > 0 ? close / px : null;
  // more than a few daily limits away is a split or another share, not a day's move
  if (k == null || k < 0.6 || k > 1.6) return r;
  const x = (v: unknown, d: number) => { const q = num(v); return q == null ? v : Math.round(q * k * d) / d; };
  return { ...r, px: close, chg: before && Number.isFinite(before) && before > 0 ? Math.round((close / before - 1) * 1e4) / 100 : null, mc: x(r.mc, 10), pe: x(r.pe, 100), ps: x(r.ps, 1000) };
}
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
  if (x.guide && Number.isFinite(x.guide.low)) return { v: x.guide.low, src: 'guided' };
  if (sales == null || eps == null || !Number.isFinite(sales) || !Number.isFinite(eps)) return null;
  return { v: Math.min(eps, sales > 0 ? sales * 1.5 : sales), src: 'pace' };
}

/** The group's place in the rotation (now) and its 3 months can differ: both are said, so the line never contradicts itself. */
export function flowWords(flow: boolean | null | undefined, x3: number | null | undefined): string {
  if (flow == null) return 'Money flow into the group is not known.';
  const v = x3 == null ? '' : ` (${sg(x3)} against the index in 3 months)`;
  if (flow) return x3 != null && x3 < 0 ? `The group has started to turn up, but is still behind the market${v}.` : `The group beats the market${v}.`;
  return x3 != null && x3 > 0 ? `The group is still ahead of the market${v}, but is losing strength.` : `The group is behind the market${v}.`;
}

export function answer(x: BetIn): Bet {
  const r = x.r, B = BET_RULES, qs: Q[] = [];
  const sq = num(r.revQYoY), eq = num(r.epsQYoY), st = num(r.revTTMYoY) ?? num(r.revAYoY), et = num(r.epsTTMYoY), roce = num(r.roceTTM ?? r.roceFY), roce0 = num(x.m === 'IN' ? r.roceP : r.roceTTM != null ? r.roceFY : r.roceP),
    cash = num(r.cp3), rawDebt = num(r.de), invalidDebt = rawDebt != null && (rawDebt < 0 || rawDebt === 99), debt = invalidDebt ? null : rawDebt, fsc = num(r.fsc), pe = num(r.pe), om = num(r.opmTTM), om0 = num(r.opmFY), sh = num(r.bb), plg = num(r.plg);
  const put = (id: QId, lines: Line[], hand?: string, s: St = sum(lines)) => qs.push({ id, s, lines, ...(hand ? { hand } : {}) });

  // 1 tailwind: a long-running theme, an industry whose sales grow faster than the others, money moving into the group. Two of three = yes.
  const T = x.theme, up = T?.g != null && T.gAll != null ? T.g - T.gAll : null;
  const L1: Line[] = T ? [
    { s: T.structural ? 'yes' : 'part', t: `${T.name}: ${T.structural ? 'a long-running spending theme' : 'not one of the long-running spending themes'}.` },
    { s: up == null ? '?' : up >= B.indUp ? 'yes' : 'part', t: up == null ? 'Growth of the industry is not known (too few companies).' : `Its industry${T.label && T.label !== T.name ? ` (${T.label})` : ''}: sales ${sg(T.g!)} in 12 months; the middle industry ${sg(T.gAll!)}.` },
    { s: T.flow == null ? '?' : T.flow && (T.x3 ?? 0) >= 0 ? 'yes' : 'part', t: flowWords(T.flow, T.x3) }] : [];
  const y1 = L1.filter((l) => l.s === 'yes').length;
  put('theme', L1, 'Who is spending? Look for a customer tender, purchase plan or volumes, and a second source.', !T ? '?' : y1 >= 2 ? 'yes' : y1 === 0 && up != null && up <= -B.indDown && T.flow === false ? 'no' : 'part');

  // 2 catalyst: large, dated, from the company itself
  const now = Date.now();
  put('edge', x.cats.length ? x.cats.map((c) => ({ s: catFull(c, now) ? 'yes' as const : 'part' as const, t: `${catWhen(c)}, ${catName(c).toLowerCase()}${c.done ? '' : `, ${catStand(c).toLowerCase()}`}${c.told && c.done ? ' (when it happened is not stated)' : ''}: ${c.t}. ${sizeWord(c) ? `Size: ${c.amt ? `${c.amt}, ` : ''}${sizeWord(c)}.` : c.amt ? `Size: ${c.amt}.` : 'The size is not stated.'} ${c.sum ? 'A total of several orders: such companies need new orders all the time, so it does not count as one large event. ' : ''}Source: ${c.src}.`, url: c.url }))
    : [{ s: '?', t: x.read ? `No qualifying match in available material. Sources checked: ${x.looked.join(', ')}.` : `${x.missed?.length ? `Its filings were read, but its newest ${x.missed.join(' and ')} could not be opened. It is tried again at every run` : 'Its own papers could not be read yet'}. No match in: ${x.looked.join(', ')}.` }],
  'Is it a binding contract with dispatch dates? How hard is it for the customer to change supplier?', x.cats.some((c) => catFull(c, now)) ? 'yes' : x.cats.length ? 'part' : '?');

  // 3 growth
  // +1,300% after a year of almost no profit says nothing about speed: sales decide then
  const low = eq != null && eq > 100 && (sq == null || eq > 5 * Math.max(sq, 1)), slack = st == null ? 2 : Math.max(2, st * 0.15);
  const L3: Line[] = [
    { s: grade(sq, (v) => v >= 15, (v) => v < 0), t: sq == null ? 'Sales growth of the last quarter is not known.' : `Sales ${sg(sq)} in ${r.q || 'the last quarter'}.` },
    { s: low ? (sq != null && sq >= 15 && st != null && st >= 15 ? 'yes' : 'part') : grade(eq, (v) => v >= 25, (v) => v < 0), t: eq == null ? 'Profit growth of the last quarter is not known.' : low ? `Profit per share ${sg(eq)}, but from a very small profit a year ago. It is not counted; sales decide.` : `Profit per share ${sg(eq)}.` },
    { s: sq == null || st == null ? '?' : sq >= st - slack ? 'yes' : 'part', t: sq == null || st == null ? 'Whether growth speeds up is not known.' : sq >= st - slack ? `Not slowing: 12 months ${sg(st)}.` : `Slower than the last 12 months (${sg(st)}).` }];
  if (x.book) L3.push({ s: x.book.tier === 'AVOID' ? 'no' : x.book.tier === 'MIXED' ? 'part' : 'yes', t: `Our grade for ${x.book.q || 'the last result'}: ${x.book.tier[0] + x.book.tier.slice(1).toLowerCase()}.` });
  if (x.raise && (x.raise.kind === 'RAISE' || x.raise.kind === 'CUT')) L3.push({ s: x.raise.kind === 'CUT' ? 'no' : 'yes', t: `Guidance ${x.raise.kind === 'CUT' ? 'cut' : 'raised'} on ${dd(x.raise.d)}: ${x.raise.change}.`, url: x.raise.url });
  put('growth', L3, 'Take out one-off gains, acquisitions and pure price rises.');

  // 4 change of the business: the figures decide, the story is shown beside them
  const stage = x.ladder ? stageOfLadder(x.ladder.stage) : null, mq = num(r.jcMarginStep), dm = mq ?? (om != null && om0 != null ? om - om0 : null), dr = roce != null && roce0 != null ? roce - roce0 : null;
  const L4: Line[] = [
    { s: grade(dm, (v) => v >= 1, (v) => v <= -3), t: dm == null ? 'Margin change is not known.' : mq != null ? `Operating margin ${dm >= 0 ? 'up' : 'down'} ${f1(Math.abs(dm))} points on the year before.` : `Operating margin ${f1(om!)}%, last full year ${f1(om0!)}%.` },
    { s: grade(dr, (v) => v >= 0, (v) => v <= -5), t: dr == null ? 'Change of the return on capital is not known.' : `Return on capital ${f1(roce0!)}% → ${f1(roce!)}%.` }];
  put('change', stage == null ? L4 : [...L4, { s: stage >= 3 ? 'yes' : 'part', t: `Stage ${stage} of 6 in its papers: ${STAGES[stage].toLowerCase()}.` }], 'What share of sales and profit comes from the new product, now and a year ago?', sum(L4));

  // 5 trust
  const W = Array.isArray(r.fscW) && r.fscW.length ? r.fscW.length : 0;
  const L5: Line[] = [{ s: grade(fsc, (v) => v >= B.forensic, (v) => v <= B.forensicNo), t: fsc == null ? 'No forensic score.' : `Forensic score ${fsc} of 100${W ? `, ${W} warning${W > 1 ? 's' : ''}` : ''}; under ${B.forensic} means pause.` }];
  if (plg != null) L5.push({ s: plg > 25 ? 'no' : plg > 0 ? 'part' : 'yes', t: `${f1(plg)}% of the promoter shares are pledged.` });
  if (sh != null) L5.push({ s: sh < -10 ? 'no' : sh < -3 ? 'part' : 'yes', t: sh < 0 ? `${f1(-sh)}% more shares than a year ago.` : 'No new shares in the last year.' });
  if (x.raise?.cred && x.raise.cred.label !== 'Thin record') L5.push({ s: x.raise.cred.label === 'Reliable' ? 'yes' : x.raise.cred.label === 'Unreliable' ? 'no' : 'part', t: `Guidance record: ${x.raise.cred.label.toLowerCase()}.` });
  put('trust', L5, `Compare the last two targets with what was delivered. Read the auditor's notes${sh == null ? ', and check for new shares' : ''}.`);

  // The owner's score uses observed checks only. Disclose the evidence gaps separately.
  qs[qs.length-1].unchecked=[
    ...(x.m==='IN' && plg==null?['promoter pledges']:[]),
    ...(sh==null?['share count']:[]),
    ...(!x.raise?.cred||x.raise.cred.label==='Thin record'?['guidance record']:[]),
  ];

  // 6 cash, returns, debt
  put('cash', [
    { s: grade(cash, (v) => v >= B.cash, (v) => v < 0.5), t: cash == null ? 'Three-year cash conversion is not known.' : `${f1(cash)} of cash for every 1 of profit in three years; ${B.cash} is wanted.` },
    { s: grade(roce, (v) => v >= B.roce, (v) => v < 12), t: roce == null ? 'Return on capital is not known.' : `Return on capital ${f1(roce)}%; ${B.roce}% is wanted.` },
    invalidDebt ? { s: 'no', t: rawDebt === 99 ? 'Nonpositive equity. Debt/equity cannot be compared.' : 'Negative debt/equity. Verify equity and debt before relying on leverage.' } : { s: grade(debt, (v) => v < B.debt, (v) => v > 1.5), t: debt == null ? 'Debt is not known.' : `Debt ${debt.toFixed(2)} times equity; under ${B.debt} is wanted.` }]);

  // 7 triple
  const G = growthFor(x, st, et), g5 = G && G.v > -100 ? Math.min(G.v, B.maxGrowth) : null;
  // A near miss must not be printed as 3× in any of the row, details or dilution views.
  const displayMultiple=(n:number)=>n>=2.95 && n<3 ? Math.floor(n*1000)/1000 : Math.round(n*10)/10;
  const raw=g5!=null?(1+g5/100)**B.years:null;
  const mult=raw!=null && pe!=null && pe>0 ? {same:displayMultiple(raw),stress:displayMultiple(raw*Math.min(1,B.stressPe/pe))} : null;
  const L7: Line[] = [{ s: G && G.v <= -100 ? 'no' : grade(g5, (v) => v >= B.need, (v) => v < 12), t: G == null ? 'No growth figure to work with.' : G.v <= -100 ? 'Growth of −100% or worse cannot support a positive earnings projection.' : `${G.src === 'guided' ? `The company guides ${x.guide!.text} for ${x.guide!.period}` : `At the pace of the last 12 months: about ${Math.round(g5!)}% a year${G.v > B.maxGrowth ? ` (now ${Math.round(G.v)}%, but we count ${B.maxGrowth}% at most)` : ''}`}; ${B.need}% a year for five years is needed.`, url: G?.src === 'guided' ? x.guide!.url : undefined }];
  if (x.cyclical && G && g5! >= B.need) L7.push({ s: 'part', t: 'Cyclical business: growth at the peak does not last five years.' });
  // a one-time gain or tax credit lifts the net profit above the operating profit: the P/E looks too low and the growth too high
  const ps = num(r.ps), nm = pe != null && pe > 0 && ps != null ? (100 * ps) / pe : null, once = nm != null && om != null && nm - om >= 1 && nm >= om * 1.1;
  if (once) L7.push({ s: 'part', t: `Net profit is ${f1(nm!)}% of sales, more than the operating profit (${f1(om!)}%). A one-time gain, other income or a tax credit helps, so the real P/E is higher.` });
  if (pe != null && pe > 0) L7.push({ s: pe <= 60 ? 'yes' : 'part', t: `P/E ${Math.round(pe)}${mult ? `. Price in five years: ${mult.same} times at the same P/E${falls(mult, pe) ? `, ${mult.stress} times if the P/E falls to ${B.stressPe}` : ''}` : ''}.` });
  else L7.push({ s: '?', t: 'The five-year case needs positive earnings and a positive P/E. One or both are missing or nonpositive.' });
  put('triple', L7, 'Check the growth against plant output, prices and new shares.');

  // 8–10 chart
  const c = x.chart;
  if (!c) for (const id of ['trend', 'base', 'break'] as const) put(id, [{ s: '?', t: 'Not enough price history.' }]);
  else {
    put('trend', c.trendMiss.length ? c.trendMiss.map((t) => ({ s: t.includes('not known') ? '?' as const : c.trend === 'no' ? 'no' as const : 'part' as const, t: `${t[0].toUpperCase()}${t.slice(1)}.` })) : [{ s: 'yes', t: `Price above a rising 50-day and 200-day average, ${sg(c.rel!)} against the index in 20 sessions.` }], undefined, c.trend);
    put('base', [
      ...(c.base ? [{ s: c.setup === 'FAILED' || c.setup === 'REJECTED' || c.setup === 'MISSED' ? 'no' as const : 'yes' as const, t: `${c.base.name}, ${c.base.weeks} weeks${c.base.depth != null ? `, ${c.base.depth}% deep` : ''}, pivot ${c.base.pivot} marked on ${dd(c.base.marked)}.` }] : [{ s: 'no' as const, t: 'No cup, handle, flat base or VCP now.' }]),
      ...(c.dry != null ? [{ s: c.dry <= 0.85 ? 'yes' as const : 'part' as const, t: `Volume before the pivot ${c.dry} times the weeks before; 0.85 or less is dry.` }] : []),
      ...(c.base && c.sell != null ? [{ s: c.sell <= 1 ? 'yes' as const : 'part' as const, t: c.sell <= 1 ? 'Falling days trade less than rising days.' : 'Falling days trade more than rising days.' }] : []),
      ...(c.heavyBreak ? [{ s: 'no' as const, t: `Broke its 20-day low on heavy volume on ${dd(c.heavyBreak)}.` }] : []),
      ...(c.supply != null ? [{ s: 'part' as const, t: `Older buyers wait just above: high of the year ${c.supply}.` }] : [])], undefined, c.baseState);
    put('break', [{ s: c.buy, t: c.buyWhy }, ...(c.sig ? [{ s: c.sig.ok ? 'yes' as const : 'part' as const, t: `${dd(c.sig.d)}: volume ${c.sig.volX ?? 'not known'}${c.sig.volX != null ? ' times average' : ''}, closed at ${c.sig.close ?? '–'}% of the day's range, Volume Score ${c.sig.score ?? 'missing'}.${c.setup !== 'RETEST' && c.setup !== 'EMA50' ? '' : `${(c.sig.volX ?? 1) < 1 ? ' Low volume is normal when a price comes back.' : ''}${(c.sig.close ?? 50) < 40 ? ' It closed in the lower part of the day: a weak sign, so wait for the price to pass the high of that day.' : ''}`}` }] : [])], undefined, c.buy);
  }

  const of = (id: QId) => qs.find((q) => q.id === id)!.s, comp = QUESTIONS.filter((q) => q.side === 'company').map((q) => of(q.id));
  const core = CORE.filter((id) => of(id) === 'yes').length, co = comp.some((v, i) => v === 'no' && QUESTIONS[i].id !== 'theme') ? 'fail' : core === CORE.length ? 'pass' : 'open';
  const chart = of('trend') === 'yes' && of('base') === 'yes' && of('break') === 'yes';
  const g: Group = co === 'fail' ? 'ignore' : !chart ? 'watch' : co === 'pass' ? 'buy' : 'proof';
  return { t: String(r.t), n: String(r.n || r.t), ind: r.ind ?? r.sec ?? null, mc: num(r.mc), px: num(r.px), chg: num(r.chg), adv: num(r['adv$']), g, qs, yes: qs.filter((q) => q.s === 'yes').length, co, core, stage, stageWhy: x.ladder?.why ?? null, cats: x.cats, read: x.read, ...(x.missed?.length ? { missed: x.missed } : {}), ...(x.goal && !x.cats.length ? { goal: x.goal } : {}), ...(x.notice?.length ? { notice: x.notice } : {}), chance: chanceOf(x.m, c),
    quality: { roe:num(r.roeTTM) ?? num(r.roeFY), promoter:num(r.prom), pledge:plg, epsTtm:et, salesTtm:num(r.revTTMYoY), period:typeof r.q === 'string' ? r.q : null, invalidDebt },
    theme: T?.name ?? null, fig: { sales: sq, eps: eq, roce, cash, debt, fsc, pe, low, g5, g5Src: G?.src ?? null, ...(once ? { once } : {}) }, mult, projects:x.projects, plant: x.plant, ...(x.util ? { util: x.util } : {}),
    next: x.guide ? { s: '?', t: `${x.guide.metric} ${x.guide.text} for ${x.guide.period}`, url: x.guide.url } : null, ch: c };
}

/** an entry signal stands today, in an uptrend that is at least building */
export const signalNow = (b: Bet) => b.ch?.buy === 'yes' && !riskBlock(b.ch) && !b.ch.heavyBreak && !DEAD.includes(b.ch.setup) && b.ch.trend !== 'no' && b.co !== 'fail';
/** "Closest to a buy": the signal is there, or the measured chance within 20 sessions is at least four times the usual one (see bets-chance), and the company has no "no". */
export const CLOSE_P: Record<BetMarket, number> = { IN: 4, US: 3 };
/** no entry can come from this base. A breakout that fell back is not dead: with the uptrend intact it often tries again (measured). */
export const DEAD = ['NONE', 'REJECTED', 'MISSED', 'FAILED', 'LATE'];
export const isClose = (b: Bet, m: BetMarket) => b.co !== 'fail' && !riskBlock(b.ch) && (signalNow(b) || (!!b.ch?.base && b.ch.toPivot != null && !b.ch.heavyBreak && b.ch.trend !== 'no' && !DEAD.includes(b.ch.setup) && (b.chance?.p20 ?? 0) >= CLOSE_P[m]));
/** which of the ten are not answered yes yet */
export const missing = (b: Bet) => b.qs.filter((q) => q.s !== 'yes').map((q) => QUESTIONS.find((z) => z.id === q.id)!.short);
/** Every rule met, then a signal today, then the chance of one, then yes answers, then the distance to the pivot. */
export function order(a: Bet, b: Bet): number {
  const g = (x: Bet) => (x.g === 'buy' ? 0 : x.co === 'fail' ? 3 : signalNow(x) ? 1 : 2);
  return g(a) - g(b) || (b.chance?.p20 ?? -1) - (a.chance?.p20 ?? -1) || b.yes - a.yes || Math.abs(a.ch?.toPivot ?? 99) - Math.abs(b.ch?.toPivot ?? 99) || a.t.localeCompare(b.t);
}
/** The owner's line (30 Dec 2026): the last close above the 200-day EMA, the exponential average. Without a chart it is not known, so it does not pass. */
export const above200 = (b: Pick<Bet, 'ch'>) => b.ch != null && Number.isFinite(b.ch.c) && Number.isFinite(b.ch.ema200) && b.ch.ema200 > 0 && b.ch.c > b.ch.ema200;
/** Buy level and stop by the site's chart rules, and the 200-day EMA. No base = no level, never an invented one. */
export function levelsOf(b: Bet, m: BetMarket): { buy: string; stop: string | null; line: string | null } {
  const c = b.ch, p = (v: number) => (m === 'IN' ? '₹' : '$') + v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : v < 1000 ? 1 : 0 });
  const line = c && c.ema200 > 0 ? `${p(c.ema200)}; the price ${p(c.c)} is ${Math.abs(Math.round((c.c / c.ema200 - 1) * 100))}% ${c.c >= c.ema200 ? 'above' : 'below'} it` : null;
  if (!c?.base || !c.entry || c.heavyBreak || c.trend === 'no' || ['NONE', 'REJECTED', 'MISSED', 'FAILED', 'LATE'].includes(c.setup)) return { buy: `No buy level today. ${waitFor(b)}`, stop: null, line };
  const block=riskBlock(c),range=entryRange(c.entry);
  if(block||!range)return {buy:'No buy level today. '+(block??'Invalid entry range.'),stop:null,line};
  const e = {...c.entry,to:range.to,risk:Math.round(range.risk*10)/10}, stop = `${p(e.stop)}, ${f1(e.risk)}% under the buy level`, piv = p(c.base.pivot);
  const buy = c.setup === 'RETEST' || c.setup === 'EMA50' ? (c.buy === 'yes' ? `Above ${p(e.trigger)}, not higher than ${p(e.to)}` : `${p(e.trigger)}, the high of the last test day, but only after a day that confirms it. The last one did not: ${(c.sig?.miss ?? []).join(', ') || c.buyWhy}`)
    : c.setup === 'FORMING' ? `Close above ${piv} on 1.5 times the usual volume, not higher than ${p(e.to)}` : c.buy === 'yes' ? `Now, not higher than ${p(e.to)}` : `Between ${piv} and ${p(e.to)}, not confirmed yet. ${c.buyWhy}`;
  return { buy, stop, line };
}
export interface Glance { state: 'signal' | 'level' | 'test' | 'wide' | 'wait'; word: string; buy: string | null; stop: string | null; risk: number | null; /** price above the 200-day EMA, % */ ema: number | null }
/** The chart of one company in a few words, for an overview. The same rules as levelsOf. */
export function glanceOf(b: Bet, m: BetMarket): Glance {
  const c = b.ch, l = levelsOf(b, m), ema = c && c.ema200 > 0 ? Math.round((c.c / c.ema200 - 1) * 100) : null;
  if (!l.stop || !c?.entry) return { state: c?.entry && riskBlock(c) ? 'wide' : 'wait', word: c?.entry && riskBlock(c) ? (/^Stop/.test(riskBlock(c)!) ? 'Stop too far away' : 'Price has run too far') : 'Wait for a setup', buy: null, stop: null, risk: null, ema };
  const [stop] = l.stop.split(', '), risk = Math.round(entryRange(c.entry)!.risk * 10) / 10, buy = l.buy.match(/[₹$][\d,.]*\d/)?.[0] ?? null, now = signalNow(b);
  return now ? { state: 'signal', word: 'Entry signal', buy, stop, risk, ema } : c.setup === 'FORMING' ? { state: 'level', word: 'Buy level set', buy, stop, risk, ema } : { state: 'test', word: 'Not confirmed yet', buy, stop, risk, ema };
}
/** What would move a watched company on: said in one line. */
export function waitFor(b: Bet): string {
  const c = b.ch; if (!c) return 'Too little price history.';
  
  const block=riskBlock(c);if(block)return block;
  if (c.heavyBreak) return `Fell through its 20-day low on heavy volume on ${dd(c.heavyBreak)}. Wait for a new base.`;
  if (c.setup === 'FAILED') return 'Failed breakout. Wait for a fresh breakout or a new base.';
  if (c.setup === 'REJECTED' || c.setup === 'LATE') return c.buyWhy;
  if (c.trend === 'no') return 'Wait for an uptrend.';
  if (c.setup === 'MISSED') return c.buyWhy;
  if (!c.base) return 'Wait for a new base.';

  if (c.buy === 'yes' && c.trend === 'yes' && c.baseState === 'yes' && (c.setup === 'RETEST' || c.setup === 'EMA50') && c.entry) return `${c.setup === 'RETEST' ? 'Came back to the pivot and held it' : 'Came back to the 50-day average and held it'}. Buy only if it trades above ${c.entry.trigger}, the high of that day.`;
  if (c.buy === 'yes') return c.trend !== 'yes' ? 'Entry signal, but the uptrend is not complete.' : c.baseState !== 'yes' ? (c.dry==null?'Signal only. Base volume history is missing.':c.dry>0.85?'Entry signal, but volume did not dry up in the base.':'Signal only. Falling days carry more volume than rising days.') : c.buyWhy;
  return c.buyWhy;
}

/** His own ticks for what no data source can settle, kept per company. */
export interface OwnMark { snapshot?: import('./bets-saved-proof').SavedAnswers; ok: QId[]; note?: string; at: string }
export type OwnMarks = Record<string, OwnMark>;
export const OWN_KEY = 'mc:bets:own:v1';
export const HAND: readonly QId[] = ['theme', 'edge', 'change'];
/** Answers with his ticks. A tick can settle an open question, never a "no" and never a chart rule. */
export function withMarks(b: Bet, m: OwnMark | undefined): Bet {
  if (!m?.ok.length) return b;
  const qs = b.qs.map((q) => (HAND.includes(q.id) && m.ok.includes(q.id) && (q.s === 'part' || q.s === '?') ? { ...q, s: 'yes' as const } : q));
  return { ...b, qs, yes: qs.filter((q) => q.s === 'yes').length };
}

export interface CheckedCompany { t:string; n:string; core:number; state:'listed'|'thin'|'fail'; gaps:QId[] }
export interface BetsAnswer { checked?:CheckedCompany[]; ok: true; v: number; market: BetMarket; at: string; session: string | null; dataAt: string | null; seen: number; scored: number; /** no "no", but too little known */ thin: number; charts: number; bets: Bet[]; counts: Record<Group, number> & { pass: number }; failed: string[]; /** companies whose own papers were read */ docs?: { read: number; of: number }; out: Record<string, number> }
export const BETS_V = 14;
/** Filter and sort on unrounded arithmetic. Display rounding must not affect the hurdle. */
export function stressedMultiple(b: Bet): number|null {
  const {g5, pe} = b.fig;
  if (!b.quality || g5 == null || !Number.isFinite(g5) || g5 <= -100 || pe == null || !Number.isFinite(pe) || pe <= 0) return null;
  return (1 + g5 / 100) ** BET_RULES.years * Math.min(1, BET_RULES.stressPe / pe);
}

// Weekly price stage is independent of the business transformation ladder.
// The original snapshot remains intact for dated AI reviews and linked evidence.
export function stageBets(full:BetsAnswer, stage:{enabled:boolean;pass:(t:string,market:BetMarket)=>boolean}){
  if(!stage.enabled)return full;
  const eligible=(r:{t:string})=>stage.pass(r.t,full.market);
  const bets=full.bets.filter(eligible);
  const checked=full.checked?.length?full.checked.filter(eligible):undefined;
  return {...full,bets,checked,scored:checked?.length??bets.length,thin:checked?.filter(b=>b.state==='thin').length??0};
}
