// zzz1483 — AUTOPILOT (pure rules): what the portal does for the owner without being asked.
//   1. price alerts it keeps itself: the sell line of every holding, a hard fall in a day, the planned price of names he waits for,
//      and a new entry for names he sold. Fixed ids (auto:…), so a line that moves changes the same alert and a sale removes it.
//   2. what every message does: now, in the two daily messages, or never; quiet hours and weekends.
//   3. trades noticed from a changed book (Zerodha sync, IBKR file) and what became of them after 30 and 90 days.
// Nothing here buys or sells, and no figure is worked out again: lines come from the sell rule and the entry plan.
import type { AlertInput, PriceAlert } from './alerts/types';
export type Mk = 'IN' | 'US';

// ── settings ────────────────────────────────────────────────────────────────
export type How = 'now' | 'digest' | 'never';
/** `only`: the messages that cannot wait for a digest (price alerts of his own have their own switches). */
export interface Topic { id: string; label: string; note: string; def: How; can: readonly How[]; phone?: boolean }
const ALL: readonly How[] = ['now', 'digest', 'never'], ONOFF: readonly How[] = ['now', 'never'];
export const TOPICS: readonly Topic[] = [
  { id: 'act-out', label: 'Sell or trim appears on the action list', note: 'Phone notice, once per reason.', def: 'now', can: ALL, phone: true },
  { id: 'act-in', label: 'Buy or add appears on the action list', note: 'Phone notice, once per reason.', def: 'digest', can: ALL, phone: true },
  { id: 'result', label: 'A company you own has reported', note: 'Phone notice with the grade.', def: 'now', can: ALL, phone: true },
  { id: 'due', label: 'A company you own reports by the next session', note: 'Phone notice the day before.', def: 'now', can: ALL, phone: true },
  { id: 'strong', label: 'Strong new results, India and USA', note: 'The same-day e-mail with the best results.', def: 'now', can: ALL },
  { id: 'support-IN', label: 'India · 50DMA and 200DMA support', note: 'One email after the close if stocks qualify. Both screens use saved Command Center filters.', def: 'now', can: ONOFF },
  { id: 'support-US', label: 'US · 50DMA and 200DMA support', note: 'One email after the close if stocks qualify. Quiet hours and weekends defer delivery to the next permitted morning.', def: 'now', can: ONOFF },
  { id: 'ipo-IN', label: 'India · IPO VWAP reclaims', note: 'One closing email for new IPO VWAP reclaims only. No EMA filter.', def: 'now', can: ONOFF },
  { id: 'ipo-US', label: 'US · IPO VWAP reclaims', note: 'One closing email for new IPO VWAP reclaims only. No EMA filter.', def: 'now', can: ONOFF },
  { id: 'picks', label: 'Best picks of the day', note: 'The e-mail at 14:40.', def: 'now', can: ALL },
  { id: 'day-end', label: 'India results of the whole day', note: 'The list after the last results.', def: 'digest', can: ALL },
  { id: 'gainers', label: 'India gainers brief', note: 'The day\'s strong movers with their news.', def: 'digest', can: ALL },
  { id: 'conviction', label: 'Conviction and catalyst brief', note: 'Catalysts of your bench.', def: 'digest', can: ALL },
  { id: 'thesis', label: 'Portfolio thesis watch', note: 'Reasons to own that changed.', def: 'digest', can: ALL },
  { id: 'regime', label: 'The market state changes', note: 'India or USA moves to another state.', def: 'digest', can: ALL },
  { id: 'cupid', label: 'New names of the Next Cupid scan', note: 'Companies that newly reach the score.', def: 'digest', can: ALL },
  { id: 'review', label: 'Week, month and year review', note: 'Sunday 17:00, the 1st of a month, 31 December.', def: 'now', can: ONOFF },
  { id: 'bot-movers', label: 'Telegram: movers in the morning', note: 'Older message. Its content is on Home.', def: 'now', can: ONOFF },
  { id: 'bot-watch', label: 'Telegram: watchlist in the morning', note: 'Older message. Its content is on Home.', def: 'now', can: ONOFF },
  { id: 'bot-top', label: 'Telegram: top results, twice a day', note: 'Older message, close to "Strong new results".', def: 'now', can: ONOFF },
  { id: 'bot-day', label: 'Telegram: summary of the day', note: 'Older message, close to the evening message.', def: 'now', can: ONOFF },
];
/** jobs that only exist to send one of the messages above: "never" skips the job */
export const JOB_TOPIC: Readonly<Record<string, string>> = { 'movers-alert': 'bot-movers', 'watchlist-alert': 'bot-watch', 'eo-blockbuster-morning': 'bot-top', 'eo-blockbuster-evening': 'bot-top', 'daily-summary': 'bot-day' };
export interface AutoSettings { /** automatic price alerts */ alerts: boolean; morning: boolean; evening: boolean; /** 23:00 to 07:00 Berlin */ quiet: boolean; /** Saturday and Sunday */ weekend: boolean; topics: Record<string, How> }
export const DEFAULTS: AutoSettings = { alerts: true, morning: true, evening: true, quiet: true, weekend: true, topics: {} };
export function readSettings(raw: unknown): AutoSettings {
  const r: any = raw && typeof raw === 'object' ? raw : {}, b = (k: 'alerts' | 'morning' | 'evening' | 'quiet' | 'weekend') => (typeof r[k] === 'boolean' ? r[k] : DEFAULTS[k]);
  const topics: Record<string, How> = {};
  for (const t of TOPICS) { const v = r.topics?.[t.id]; if (t.can.includes(v) && v !== t.def) topics[t.id] = v; }
  return { alerts: b('alerts'), morning: b('morning'), evening: b('evening'), quiet: b('quiet'), weekend: b('weekend'), topics };
}
export const howOf = (s: AutoSettings, id: string): How => s.topics[id] ?? TOPICS.find((t) => t.id === id)?.def ?? 'now';

// ── clock (Berlin) ──────────────────────────────────────────────────────────
export function berlin(now: Date): { d: string; h: number; min: number; dow: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  const d = `${p.year}-${p.month}-${p.day}`;
  return { d, h: Number(p.hour), min: Number(p.minute), dow: new Date(`${d}T00:00:00Z`).getUTCDay() };
}
export const isQuiet = (s: AutoSettings, now: Date): boolean => { const b = berlin(now); return s.quiet && (b.h >= 23 || b.h < 7); };
export const isWeekend = (now: Date): boolean => [0, 6].includes(berlin(now).dow);
/** What happens with a message of this topic at this moment. A digest that is switched off turns "digest" into "now", so nothing gets lost. */
export function route(s: AutoSettings, topic: string, now: Date): How {
  const how = howOf(s, topic), can = TOPICS.find((t) => t.id === topic)?.can ?? ONOFF, daily = s.morning || s.evening;
  if (how === 'never') return 'never';
  if (how === 'digest') return daily ? 'digest' : 'now';
  return daily && can.includes('digest') && (isQuiet(s, now) || (s.weekend && isWeekend(now))) ? 'digest' : 'now';
}

// ── automatic price alerts ──────────────────────────────────────────────────
export const AUTO = 'auto:';
export const isAuto = (id: string): boolean => id.startsWith(AUTO);
export type AutoKind = 'sell' | 'fall' | 'wait' | 'back';
export const kindOf = (id: string): AutoKind | null => { const k = id.split(':')[1]; return id.startsWith(AUTO) && ['sell', 'fall', 'wait', 'back'].includes(k) ? (k as AutoKind) : null; };
export const KIND_WORD: Record<AutoKind, string> = { sell: 'Sell line of a holding', fall: 'Hard fall in a day', wait: 'Planned price reached', back: 'Sold before, back over its line' };
export const FALL_PCT = 9, MOVE_PCT = 0.3, WAIT_MAX = 60, BACK_MAX = 40, BACK_DAYS = 180;
export interface Wanted { id: string; alert: AlertInput }
const money = (m: Mk, v: number) => `${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: v < 100 ? 2 : 0 })}`;
const lvl = (v: number) => Number(v.toPrecision(5));
const base = (name: string, message: string): Omit<AlertInput, 'target' | 'conditions'> => ({ name, interval: 'D', trigger: 'per_bar', session: 'regular', expiresAt: null, message, notify: { app: true, toast: true, browser: false, telegram: false, email: false, push: true } });
const one = (kind: AutoKind, m: Mk, t: string, n: string, up: boolean, v: number, message: string): Wanted => ({ id: `${AUTO}${kind}:${m}:${t}`, alert: { ...base(`${t}: ${KIND_WORD[kind].toLowerCase()} ${money(m, v)}`, message), target: { kind: 'ticker', id: `${m}:${t}`, label: n }, conditions: [{ type: up ? 'price_cross_up' : 'price_cross_down', value: lvl(v) }] } });
export interface ExitLine { m: Mk; t: string; n: string; status: string; ref: string | null; refValue: number | null; level: number | null; px: number | null }
export interface WaitLine { m: Mk; t: string; n: string; pull: number; px: number | null; why: string }
/** One line per holding: the rule's line while the price is over it; the exit level when it is already under. None after a sell signal
 *  (the action list says it) and none for a level the price is already under. */
export function sellLine(x: ExitLine): Wanted | null {
  if (x.status === 'EXIT') return null;
  const over = x.refValue && (!x.px || x.px > x.refValue), v = over ? x.refValue! : x.level && (!x.px || x.px > x.level) ? x.level : null;
  if (!v) return null;
  return one('sell', x.m, x.t, x.n, false, v, over
    ? `{{ticker}} fell under ${money(x.m, v)}, the ${x.ref || 'line'} its sell rule watches. Price {{price}}. One day is not a sell signal; three closes under it start the count.`
    : `{{ticker}} fell under its sell level ${money(x.m, v)}. Price {{price}}. A close under it is the sell signal.`);
}
export const waitLine = (x: WaitLine): Wanted | null => (x.pull > 0 && (!x.px || x.px > x.pull) ? one('wait', x.m, x.t, x.n, false, x.pull, `{{ticker}} reached ${money(x.m, x.pull)}, the price to wait for (${x.why}). Price {{price}}.`) : null);
export const backLine = (x: ExitLine): Wanted | null => (x.refValue && x.px && x.px < x.refValue ? one('back', x.m, x.t, x.n, true, x.refValue, `{{ticker}}, which you sold, is back over ${money(x.m, x.refValue)} (${x.ref || 'its line'}). Price {{price}}. Worth a new look.`) : null);
export function fallAlert(m: Mk): Wanted {
  const land = m === 'IN' ? 'India' : 'US';
  return { id: `${AUTO}fall:${m}`, alert: { ...base(`${land} holdings: down ${FALL_PCT}% or more in a day`, '{{ticker}} is down {{change}} today. Price {{price}}. Look for the reason before you act.'), target: { kind: m === 'IN' ? 'book-in' : 'book-us', label: `${land} book` }, conditions: [{ type: 'move_down_pct', value: FALL_PCT, bars: 1 }] } };
}
export interface Diff { create: Wanted[]; update: Array<{ id: string; version: number; alert: AlertInput }>; remove: string[] }
/** `done`: kinds and markets that could be read completely; only those may lose alerts. `gone`: automatic alerts he deleted by hand. */
export function diffAlerts(want: readonly Wanted[], have: readonly PriceAlert[], o: { done: (id: string) => boolean; gone: ReadonlySet<string> }): Diff {
  const old = new Map(have.filter((a) => isAuto(a.id)).map((a) => [a.id, a])), out: Diff = { create: [], update: [], remove: [] }, seen = new Set<string>();
  for (const w of want) {
    if (seen.has(w.id)) continue; seen.add(w.id);
    const a = old.get(w.id); if (!a) { if (!o.gone.has(w.id)) out.create.push(w); continue; }
    const x = a.conditions[0]?.value ?? 0, y = w.alert.conditions[0]?.value ?? 0;
    if (a.conditions[0]?.type !== w.alert.conditions[0]?.type || !x || Math.abs(y / x - 1) * 100 > MOVE_PCT) out.update.push({ id: a.id, version: a.version, alert: { ...w.alert, notify: a.notify } });
  }
  for (const a of old.values()) if (!seen.has(a.id) && o.done(a.id)) out.remove.push(a.id);
  return out;
}
/** His own alerts that end within two days and only had the usual 30-day life run 30 days longer. */
export function toExtend(have: readonly PriceAlert[], now: Date): PriceAlert[] {
  const t = now.getTime(), D = 86_400_000;
  const month = (a: PriceAlert) => { const life = (Date.parse(a.expiresAt!) - Date.parse(a.createdAt)) / D, n = Math.round(life / 30); return n >= 1 && Math.abs(life - n * 30) < 0.1; };
  return have.filter((a) => !isAuto(a.id) && a.status === 'active' && !!a.expiresAt && Date.parse(a.expiresAt) > t && Date.parse(a.expiresAt) - t < 2 * D && month(a));
}

// ── trades noticed from the book ────────────────────────────────────────────
export interface BookCopy { at: string; by: Record<string, { q: number; p: number | null; n?: string }> }
export type TradeKind = 'NEW' | 'MORE' | 'LESS' | 'OUT';
export const TRADE_WORD: Record<TradeKind, string> = { NEW: 'Bought', MORE: 'Added', LESS: 'Reduced', OUT: 'Sold out' };
export interface AutoTrade { id: string; d: string; m: Mk; t: string; n: string; k: TradeKind; q: number; left: number; px: number | null; /** what the action list said that day */ said: string | null }
/** A holding whose number of shares and price moved in opposite directions by the same factor had a split or bonus, not a trade. */
const splitLike = (q0: number, q1: number, p0: number | null, p1: number | null) => { const f = q1 / q0; return !!p0 && !!p1 && (f >= 1.2 || f <= 0.8) && Math.abs((p1 * f) / p0 - 1) < 0.12; };
export function tradesOf(m: Mk, was: BookCopy | null, by: BookCopy['by'], d: string, said: (t: string) => string | null): AutoTrade[] {
  if (!was || !Object.keys(was.by).length || !Object.keys(by).length) return [];
  const out: AutoTrade[] = [];
  for (const t of new Set([...Object.keys(was.by), ...Object.keys(by)])) {
    const a = was.by[t], b = by[t], q0 = a?.q || 0, q1 = b?.q || 0; if (Math.abs(q1 - q0) < 1e-6 || (q0 && q1 && splitLike(q0, q1, a?.p ?? null, b?.p ?? null))) continue;
    out.push({ id: `${m}:${t}:${d}:${q1}`, d, m, t, n: b?.n || a?.n || t, k: !q0 ? 'NEW' : !q1 ? 'OUT' : q1 > q0 ? 'MORE' : 'LESS', q: Math.abs(q1 - q0), left: q1, px: b?.p ?? a?.p ?? null, said: said(t) });
  }
  return out;
}
export const AGES = [30, 90] as const;
export interface Check { days: 30 | 90; /** share move, % */ pct: number; /** against the small company index, points */ ex: number; good: boolean }
type Bars = ReadonlyArray<{ d: string; c: number }>;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const at = (b: Bars, d: string) => { let v: number | null = null; for (const x of b) { if (x.d > d) break; v = x.c; } return v; };
/** `buy`: the decision is right when the share did better than the index, else when it did worse. */
export function checksOf(bars: Bars, idx: Bars, d: string, buy: boolean, today: string): Check[] {
  const p0 = at(bars, d), i0 = at(idx, d), last = bars.at(-1)?.d, out: Check[] = []; if (!p0 || !i0 || !last) return out;
  for (const days of AGES) { const e = addDays(d, days); if (e > today || addDays(last, 7) < e) continue; const p = at(bars, e), i = at(idx, e); if (!p || !i) continue; const pct = (p / p0 - 1) * 100, ex = pct - (i / i0 - 1) * 100; out.push({ days, pct, ex, good: buy ? ex > 0 : ex < 0 }); }
  return out;
}

// ── the two daily messages ──────────────────────────────────────────────────
export interface Queued { at: string; topic: string; subject: string; text: string }
export interface DigestIn {
  kind: 'morning' | 'evening'; d: string; site: string;
  acts: Array<{ m: Mk; t: string; act: string; todo: string }> | null;
  due: Array<{ t: string; when: string }> | null; fired: string[]; movers: Array<{ t: string; pct: number }>; trades: AutoTrade[]; queue: Queued[]; faults: string[];
  /** zzz1485 — closed days ahead (evening) and what is old in his own data (Monday morning) */ days?: string[]; remind?: string[];
}
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf('\n', n) > n / 2 ? s.lastIndexOf('\n', n) : n)}\n(shortened)`);
export function digestText(x: DigestIn): { subject: string; text: string } | null {
  const out: string[] = [], add = (h: string, xs: readonly string[]) => { if (xs.length) out.push(`${h}\n${xs.join('\n')}`); }, day = new Date(`${x.d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const W: Record<string, string> = { SELL: 'SELL', TRIM: 'TRIM', ADD: 'ADD', BUY: 'BUY' }, acts = (x.acts || []).filter((a) => W[a.act]);
  add(`TO DO (${acts.length})  ${x.site}/?show=actions`, acts.slice(0, 15).map((a) => `- ${W[a.act]} ${a.t}: ${a.todo}`));
  if (!x.acts) out.push('TO DO\nThe action list could not be read just now. Open Home to see it.');
  add('RESULTS OF YOUR COMPANIES', (x.due || []).map((r) => `- ${r.t}: ${r.when}`));
  add('THE EXCHANGES', (x.days || []).map((s) => `- ${s}`));
  add('ALERTS THAT FIRED', x.fired.slice(0, 15).map((s) => `- ${s}`));
  add('BIGGEST MOVES IN YOUR BOOK', x.movers.slice(0, 8).map((r) => `- ${r.t} ${r.pct > 0 ? '+' : ''}${r.pct.toFixed(1)}%`));
  add(`TRADES NOTED IN YOUR LOGBOOK  ${x.site}/journal`, x.trades.slice(0, 12).map((t) => `- ${TRADE_WORD[t.k]} ${t.t}: ${t.q} shares`));
  for (const q of x.queue) out.push(`${q.subject.toUpperCase()}\n${cut(q.text.trim(), 2_500)}`);
  add('YOUR OWN DATA', (x.remind || []).map((s) => `- ${s}`));
  add('JOBS WITH A PROBLEM', x.faults.map((s) => `- ${s}`));
  if (!out.length) return null;
  const bits = [acts.length ? `${acts.length} to do` : 'nothing to do', x.due?.length ? `${x.due.length} result${x.due.length > 1 ? 's' : ''}` : '', x.queue.length ? `${x.queue.length} report${x.queue.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
  return { subject: `${x.kind === 'morning' ? 'Good morning' : 'Your evening'}: ${bits}`, text: `${day}\n\n${out.join('\n\n')}\n\nWhat comes in this message: ${x.site}/alerts-center?view=auto` };
}
