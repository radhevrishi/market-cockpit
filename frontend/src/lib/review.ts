// zzz1485 — REVIEWS (pure): week, month and year of the owner's book. Which days a review covers, what is ticked by itself, and the text
// of the message. Every figure comes from a source that exists already; nothing is estimated here.
import { ACT_WORD, type Act } from './action-list';
import { TRADE_WORD, type AutoTrade, type Check, type Mk } from './autopilot';
import { addDays, isNyseEarlyClose, isTradingDay } from './exchange-calendar';

export type Period = 'week' | 'month' | 'year';
export interface Span { p: Period; /** first day */ from: string; /** last day, never after today */ to: string; label: string; /** the period is over */ over: boolean }
const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The week runs Monday to Sunday. `today` = Berlin date. */
export function spanOf(p: Period, today: string): Span {
  if (p === 'week') { const from = addDays(today, -((dow(today) + 6) % 7)); return { p, from, to: today, label: `Week of ${day(from, { day: 'numeric', month: 'long' })}`, over: [0, 6].includes(dow(today)) }; }
  if (p === 'month') { const from = `${today.slice(0, 7)}-01`; return { p, from, to: today, label: day(from, { month: 'long', year: 'numeric' }), over: addDays(today, 1).slice(0, 7) !== today.slice(0, 7) }; }
  return { p, from: `${today.slice(0, 4)}-01-01`, to: today, label: today.slice(0, 4), over: today.slice(5) === '12-31' };
}
/** The span that is worth reading now: on the first days of a new week, month or year the one that just ended. */
export function readSpan(p: Period, today: string): Span {
  const early = p === 'week' ? dow(today) === 1 : p === 'month' ? Number(today.slice(8)) <= 3 : today.slice(5) <= '01-20';
  if (!early) return spanOf(p, today);
  const last = p === 'week' ? addDays(today, -1) : addDays(`${today.slice(0, p === 'month' ? 7 : 4)}${p === 'month' ? '-01' : '-01-01'}`, -1);
  return { ...spanOf(p, last), over: true };
}

// ── days the exchanges are closed ───────────────────────────────────────────
const LAND: Record<Mk, string> = { IN: 'India', US: 'the USA' };
/** Weekdays without trading from the day after `today`, `n` days ahead. */
export function closedDays(today: string, n: number): Array<{ m: Mk; d: string; early: boolean }> {
  const out: Array<{ m: Mk; d: string; early: boolean }> = [];
  for (let i = 1; i <= n; i++) { const d = addDays(today, i); if ([0, 6].includes(dow(d))) continue; for (const m of ['IN', 'US'] as Mk[]) { if (!isTradingDay(m, d)) out.push({ m, d, early: false }); else if (m === 'US' && isNyseEarlyClose(d)) out.push({ m, d, early: true }); } }
  return out;
}
/** For the day before: a closed or short next weekday (on Friday that is Monday). */
export function holidayAhead(today: string): string[] {
  let d = addDays(today, 1); while ([0, 6].includes(dow(d))) d = addDays(d, 1);
  const when = d === addDays(today, 1) ? 'tomorrow' : `on ${day(d, { weekday: 'long' })}`, xs = closedDays(addDays(d, -1), 1);
  const shut = xs.filter((x) => !x.early).map((x) => x.m);
  return [...(shut.length ? [`No trading ${when} (${day(d, { day: 'numeric', month: 'long' })}) in ${shut.map((m) => LAND[m]).join(' and ')}.`] : []), ...(xs.some((x) => x.early) ? [`US shares trade only until 19:00 ${when}.`] : [])];
}

// ── reminders about his own data ────────────────────────────────────────────
export interface DataAge { /** last import of the US statement */ us: string | null; /** Zerodha login: null = not known */ kite: 'ok' | 'login' | null; kiteLast: string | null; /** typed India cash */ cash: string | null }
export const AGE_LIMIT = { us: 14, kite: 7, cash: 14 } as const;
const age = (at: string | null, now: number) => (at && Number.isFinite(Date.parse(at)) ? Math.floor((now - Date.parse(at)) / 86_400_000) : null);
export interface Remind { id: 'us' | 'kite' | 'cash'; text: string; href: string }
/** Only what is old enough to make other pages wrong. Something he never used is not a reminder. */
export function remindersOf(x: DataAge, now: Date): Remind[] {
  const t = now.getTime(), us = age(x.us, t), kite = age(x.kiteLast, t), cash = age(x.cash, t), out: Remind[] = [];
  if (us != null && us > AGE_LIMIT.us) out.push({ id: 'us', text: `Your US statement is ${us} days old. Drop a new Interactive Brokers file on any page.`, href: '/us-portfolio-book?tab=manage' });
  if (x.kite === 'login' && kite != null && kite >= AGE_LIMIT.kite) out.push({ id: 'kite', text: `Zerodha needs a login. The last check of your holdings was ${kite} days ago.`, href: '/portfolio' });
  if (cash != null && cash > AGE_LIMIT.cash) out.push({ id: 'cash', text: `The India cash you typed is ${cash} days old.`, href: '/#home-book' });
  return out;
}

// ── the review ──────────────────────────────────────────────────────────────
export interface Move { t: string; n: string; pct: number; /** share of the market's total move, points */ part: number }
export interface Part { m: Mk; pct: number | null; idx: number | null; index: string; read: number; of: number; up: Move[]; down: Move[]; end: string | null }
export interface OpenItem { m: Mk; t: string; n: string; act: Act; todo: string }
export interface Task { id: string; text: string; done: boolean; how: string; href: string }
export interface YearRow { t: string; pnl: number; pct: number | null }
export interface YearPart { m: Mk; /** money-weighted return for the window, % */ pct: number | null; idx: number | null; index: string; gain: number | null; dividends: number; from: string; to: string; closed: number; won: number; best: YearRow[]; worst: YearRow[]; note: string | null }
export interface Review {
  ok: true; at: string; span: Span; parts: Part[]; year: YearPart[]; trades: AutoTrade[]; open: OpenItem[]; waiting: Array<{ m: Mk; t: string; d: string }>; next: Array<{ m: Mk; t: string; d: string }>;
  shut: ReturnType<typeof closedDays>; checks: { days: number; good: number; n: number }[]; tasks: Task[]; remind: Remind[]; gaps: string[];
}
export interface Line { t: string; n: string; qty: number; p0: number | null; p1: number | null }
/** The names held now, over the period. A name without a price at the start (new listing, no history) is left out and counted. */
export function partOf(m: Mk, lines: readonly Line[], idx: number | null, index: string, end: string | null): Part {
  const xs = lines.filter((l) => l.p0 && l.p1 && l.qty > 0), v0 = xs.reduce((s, l) => s + l.qty * l.p0!, 0), v1 = xs.reduce((s, l) => s + l.qty * l.p1!, 0);
  const mv = xs.map((l) => ({ t: l.t, n: l.n, pct: (l.p1! / l.p0! - 1) * 100, part: (l.qty * (l.p1! - l.p0!)) / v0 * 100 })).sort((a, b) => b.part - a.part);
  return { m, pct: v0 > 0 ? (v1 / v0 - 1) * 100 : null, idx, index, read: xs.length, of: lines.length, up: mv.filter((x) => x.part > 0).slice(0, 4), down: mv.filter((x) => x.part < 0).slice(-4).reverse(), end };
}
/** closes on or before a day; `strict` = before it */
export function closeAt(bars: ReadonlyArray<{ d: string; c: number }>, d: string, strict = false): { d: string; c: number } | null { let v: { d: string; c: number } | null = null; for (const b of bars) { if (strict ? b.d >= d : b.d > d) break; v = b; } return v; }
export function scoreChecks(checks: Readonly<Record<string, readonly Check[]>>): Review['checks'] {
  const xs = Object.values(checks).flat(); return ([30, 90] as const).map((days) => { const f = xs.filter((c) => c.days === days); return { days, n: f.length, good: f.filter((c) => c.good).length }; }).filter((x) => x.n);
}
export function tasksOf(x: { open: readonly OpenItem[] | null; /** some sources of the action list were not read */ partly?: boolean; broken: number | null; stale: number | null; due: number; remind: readonly Remind[]; checks: Review['checks'] }): Task[] {
  const sells = (x.open || []).filter((o) => o.act === 'SELL' || o.act === 'TRIM').length, adds = (x.open || []).length - sells, none = x.partly ? 'Nothing open so far, but not everything could be read.' : 'Nothing open.';
  return [
    { id: 'sell', text: 'Every sell and trim is decided', done: !!x.open && !sells && !x.partly, how: !x.open ? 'The action list could not be read.' : sells ? `${sells} still open` : none, href: '/?show=actions' },
    { id: 'buy', text: 'Every buy and add is decided', done: !!x.open && !adds && !x.partly, how: !x.open ? 'The action list could not be read.' : adds ? `${adds} still open` : none, href: '/?show=actions' },
    { id: 'why', text: 'The reason to own holds for every company', done: x.broken === 0, how: x.broken == null ? 'The reasons could not be read.' : x.broken ? `${x.broken} with a broken rule` : 'No rule broken.', href: '/journal?view=thesis' },
    { id: 'wait', text: 'No watch mark is older than three months', done: x.stale === 0, how: x.stale == null ? 'The logbook could not be read.' : x.stale ? `${x.stale} old mark${x.stale > 1 ? 's' : ''}: buy, reject or drop` : 'All recent.', href: '/journal' },
    { id: 'data', text: 'Your own data is fresh', done: !x.remind.length, how: x.remind.length ? x.remind.map((r) => r.text).join(' ') : 'Statement, login and cash are recent.', href: x.remind[0]?.href || '/us-portfolio-book?tab=manage' },
  ];
}
const pc = (v: number, n = 1) => `${v > 0 ? '+' : ''}${v.toFixed(n)}%`, NAME: Record<Mk, string> = { IN: 'India', US: 'USA' };
export const against = (pct: number, idx: number) => { const x = pct - idx; return Math.abs(x) < 0.05 ? 'level with it' : `${Math.abs(x).toFixed(1)} points ${x > 0 ? 'better' : 'worse'}`; };
export function reviewText(r: Review, site: string): { subject: string; text: string } {
  const out: string[] = [], add = (h: string, xs: readonly string[]) => { if (xs.length) out.push(`${h}\n${xs.join('\n')}`); }, d = (s: string) => day(s, { weekday: 'short', day: 'numeric', month: 'short' });
  const P = r.span.p === 'year' && r.year.some((y) => y.pct != null);
  if (P) add('YOUR BOOK', r.year.map((y) => (y.pct == null ? `- ${NAME[y.m]}: ${y.note || 'not known'}` : `- ${NAME[y.m]}: ${pc(y.pct)}${y.idx != null ? `, ${y.index} ${pc(y.idx)} (${against(y.pct, y.idx)})` : ''}${y.closed ? `. ${y.closed} positions closed, ${y.won} with a gain` : ''}`)));
  else add('YOUR BOOK', r.parts.filter((p) => p.pct != null).map((p) => `- ${NAME[p.m]}: ${pc(p.pct!)}${p.idx != null ? `, ${p.index} ${pc(p.idx)} (${against(p.pct!, p.idx)})` : ''}`));
  const one = (k: 'up' | 'down') => r.parts.flatMap((p) => p[k].slice(0, 3).map((x) => `${x.t} ${pc(x.pct)}`));
  if (P) for (const y of r.year) { add(`BEST IN ${NAME[y.m].toUpperCase()}`, y.best.slice(0, 5).map((x) => `- ${x.t}${x.pct != null ? ` ${pc(x.pct, 0)}` : ''}`)); add(`WORST IN ${NAME[y.m].toUpperCase()}`, y.worst.slice(0, 5).map((x) => `- ${x.t}${x.pct != null ? ` ${pc(x.pct, 0)}` : ''}`)); }
  else { add('HELPED MOST', one('up').length ? [one('up').join(', ')] : []); add('COST MOST', one('down').length ? [one('down').join(', ')] : []); }
  add(`STILL OPEN (${r.open.length})  ${site}/?show=actions`, r.open.slice(0, 12).map((o) => `- ${ACT_WORD[o.act]} ${o.t}: ${o.todo}`));
  add('TRADES', r.trades.slice(0, 12).map((t) => `- ${TRADE_WORD[t.k]} ${t.t}`));
  if (r.checks.length) add('YOUR DECISIONS LATER', r.checks.map((c) => `- after ${c.days} days ${c.good} of ${c.n} were right`));
  if (r.span.p === 'week') { add('NEXT WEEK, YOUR COMPANIES REPORT', r.next.slice(0, 15).map((x) => `- ${d(x.d)} ${x.t}`)); add('CLOSED DAYS', r.shut.map((x) => `- ${d(x.d)}: ${x.early ? 'US shares trade only until 19:00' : `no trading in ${LAND[x.m]}`}`)); }
  add('YOUR DATA', r.remind.map((x) => `- ${x.text}`));
  if (r.gaps.length) out.push(`Not readable this time: ${r.gaps.join(', ')}.`);
  const head = P ? r.year.filter((y) => y.pct != null).map((y) => `${NAME[y.m]} ${pc(y.pct!)}`) : r.parts.filter((p) => p.pct != null).map((p) => `${NAME[p.m]} ${pc(p.pct!)}`);
  return { subject: `${r.span.p === 'week' ? 'Your week' : r.span.p === 'month' ? `Your ${r.span.label}` : `Your year ${r.span.label}`}: ${head.join(', ') || 'review'}`, text: `${out.join('\n\n')}\n\nThe whole review: ${site}/weekly-review?p=${r.span.p}` };
}
/** Which review goes out now? Weekly Sunday 17:00, monthly on the 1st 09:30, the year on 31 December 22:40, all Berlin time. */
export function reviewDue(b: { d: string; h: number; dow: number }): Period | null {
  if (b.d.slice(5) === '12-31' && b.h === 22) return 'year';
  if (b.d.slice(8) === '01' && b.h === 9) return 'month';
  return b.dow === 0 && b.h === 17 ? 'week' : null;
}
