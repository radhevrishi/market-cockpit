// zzz1428 — BOOK ALERTS (pure): what about the owner's holdings is worth a push notice.
//   urgent = a new sell signal (last 3 sessions, the same line Home counts) · results due by the next session · a broken reason to own it
//   all    = urgent + a holding's fresh result + a single side rule of a reason that broke
// Each fact has a key and is sent once. One run = one notice, so several facts never buzz several times.
import { sellKind } from './home-actions';
import { thesisKey, type ThesisAlert } from './thesis-check';
import type { PushPayload } from './push/contract';
export type Mk = 'IN' | 'US';
export type BookMode = 'urgent' | 'all' | 'off';
export const isMode = (x: unknown): x is BookMode => x === 'urgent' || x === 'all' || x === 'off';
export interface BookFact { key: string; kind: 'SELL' | 'DUE' | 'RESULT' | 'REASON' | 'ACT'; /** zzz1483: act-out / act-in for ACT */ topic?: string; m: Mk; sym: string; text: string; url: string }

const dm = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The last day "due soon" reaches: the next weekday after `today` (Friday and Saturday reach Monday). */
export function dueUntil(today: string): string { let d = addDays(today, 1); while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, 1); return d; }
const chart = (m: Mk, s: string) => `/command-center?symbol=${encodeURIComponent(s)}&market=${m}`;

export function bookFacts(x: { m: Mk; today: string; exits: Record<string, any>; due: Array<{ sym: string; date: string; when?: string }>; results: Array<{ sym: string; date: string; grade?: string | null; sales?: number | null; profit?: number | null }>; reasons?: ReadonlyArray<ThesisAlert> }, mode: BookMode): BookFact[] {
  if (mode === 'off') return [];
  const cur = x.m === 'IN' ? '₹' : '$', out: BookFact[] = [], n0 = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? `${cur}${n.toLocaleString(x.m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}` : null; };
  for (const [sym, r] of Object.entries(x.exits)) {
    if (sellKind(r?.status, r?.sessionsSinceExit) !== 'SELL_NEW' || !r.exit?.date) continue;
    const level = n0(r.exit.level), back = n0(r.refValue);
    out.push({ key: `SELL:${x.m}:${sym}:${r.exit.date}`, kind: 'SELL', m: x.m, sym, url: chart(x.m, sym), text: `closed under its sell level${level ? ` ${level}` : ''} on ${dm(r.exit.date)}${back ? `; cancels on a close above ${back}` : ''}` });
  }
  const until = dueUntil(x.today);
  for (const d of x.due) if (d.date >= x.today && d.date <= until) out.push({ key: `DUE:${x.m}:${d.sym}:${d.date}`, kind: 'DUE', m: x.m, sym: d.sym, url: chart(x.m, d.sym), text: `results ${d.date === x.today ? 'today' : dm(d.date)}${d.when ? ` ${d.when}` : ''}; decide whether to hold through them` });
  for (const a of x.reasons || []) if (a.m === x.m && (a.state === 'broken' || mode === 'all')) out.push({ key: `REASON:${a.id}`, kind: 'REASON', m: x.m, sym: a.t, url: `/journal?view=thesis&open=${encodeURIComponent(thesisKey(a.m, a.t))}`, text: `${a.state === 'broken' ? 'why you own it no longer holds' : 'one rule of why you own it broke'}: ${a.lines.join('; ')}` });
  if (mode === 'all') { const from = addDays(x.today, -3), p = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
    for (const r of x.results) if (r.date >= from) out.push({ key: `RESULT:${x.m}:${r.sym}:${r.date}`, kind: 'RESULT', m: x.m, sym: r.sym, url: `${x.m === 'US' ? '/us-earnings-opportunities' : '/earnings-opportunities'}?d=${r.date}`,
      text: ['reported', r.grade ? `grade ${r.grade}` : '', p(r.sales) ? `sales ${p(r.sales)}` : '', p(r.profit) ? `profit ${p(r.profit)}` : ''].filter(Boolean).join(', ') }); }
  return out;
}
/** zzz1483 — rows of the daily action list that ask for something. They already hold the sell signal and the broken reason, so those two
 *  kinds are left out while the list was read. */
export function actFacts(m: Mk, rows: ReadonlyArray<{ id: string; act: string; m: Mk; t: string; todo: string }>, decided: Readonly<Record<string, unknown>>): BookFact[] {
  const W: Record<string, string> = { SELL: 'Sell', TRIM: 'Trim', ADD: 'Add', BUY: 'Buy' };
  return rows.filter((r) => r.m === m && W[r.act] && !decided[r.id]).map((r) => ({ key: `ACT:${r.id}`, kind: 'ACT', topic: r.act === 'SELL' || r.act === 'TRIM' ? 'act-out' : 'act-in', m, sym: r.t, text: `${W[r.act].toLowerCase()}. ${r.todo}`, url: '/?show=actions' }));
}
export const topicOf = (f: BookFact): string => f.topic || (f.kind === 'DUE' ? 'due' : f.kind === 'RESULT' ? 'result' : 'act-out');
const HEAD: Record<BookFact['kind'], string> = { SELL: 'Sell signal', DUE: 'Results due', RESULT: 'New result', REASON: 'Reason to own it', ACT: 'To do' };
export function bookPush(fs: readonly BookFact[]): PushPayload | null {
  if (!fs.length) return null;
  const f = fs[0], tag = `mc-book-${f.m}`;
  if (fs.length === 1) return { title: `${HEAD[f.kind]}: ${f.sym}`, body: f.text.charAt(0).toUpperCase() + f.text.slice(1), url: f.url, tag, eventId: null, button: f.kind === 'ACT' ? 'Open the list' : f.kind === 'RESULT' ? 'Open the result' : f.kind === 'REASON' ? 'Open the reason' : 'Open the chart' };
  const lines = fs.slice(0, 5).map((x) => `${x.sym}: ${x.text}`);
  return { title: `${fs.length} things on your ${f.m === 'IN' ? 'India' : 'US'} book`, body: (lines.join('\n') + (fs.length > 5 ? `\n+${fs.length - 5} more` : '')).slice(0, 400), url: '/?show=actions', tag, eventId: null, button: 'Open the list' };
}
