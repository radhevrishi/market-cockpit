// zzz1474 — ONE DAILY ACTION LIST (pure): buy, add, trim, sell or wait for every holding and for the few new names worth a look, each with its
// reasons. Nothing is measured here: every fact comes from the part of the site that owns it —
//   sell rule (lib/exit-rule) · reason to own it (lib/thesis-check) · result grade · raised or cut guidance (Raise board) · forensic score ·
//   entry prices after news (lib/entry-timing) · size for this book (lib/buy-check) · results calendar · state of the market.
// Order of the questions (the first yes decides):
//   SELL  the owner's sell rule says out · the reason HE wrote is broken · three or more separate warnings
//   TRIM  more than 10% of the book, or an ordinary fall costs far more than the size limit · an automatic reason is broken · two warnings
//   ADD / BUY  a good result or a raise with the price at a tested entry price, or a top grade resting on support in an uptrend — and no
//         warning, room in the book, the market not in a downtrend, no result within two days
//   WAIT  everything else; `look` = something happened that deserves his eyes today
// A fact that could not be read is named (`missing`) and never read as good: without the sell rule or the size check nothing is bought.
// How facts are combined is a set of plain rules chosen by us. It was NOT tested on later prices; the names are stored each session (list
// record) so that it can be judged later. "Decided" hides a row until one of its facts changes (`id`).
import type { BuyCheck } from './buy-check';
import type { EntryPlan } from './entry-timing-server';
import type { ExitRead } from './exit-rule';
import { exitHomeLine } from './exit-home';
import { NEW_SELL_SESSIONS } from './home-actions';
import { evDay, gradeWord } from './evidence-page';
import { DANGER_LINE, type Mk, type ThesisFacts } from './thesis-check';

export type Act = 'SELL' | 'TRIM' | 'ADD' | 'BUY' | 'WAIT';
export const ACT_ORDER: readonly Act[] = ['SELL', 'TRIM', 'ADD', 'BUY', 'WAIT'];
export const ACTION_RULES = { nameMax: 10, lossTimes: 1.5, cutDays: 120, avoidDays: 100, dueDays: 2, freshDays: 3, nearPct: 3, fellPct: 9, minEur: 100, supportGradeDays: 100, supportPts: 70, topBuys: 5 } as const;

export interface Subject {
  m: Mk; t: string; n: string;
  /** euros held; 0 = not held, null = held but without a price */ eur: number | null; /** share of the holdings, % */ pct: number | null;
  exit: (Pick<ExitRead, 'status' | 'ref' | 'refValue' | 'refPct' | 'level' | 'levelPct' | 'count' | 'exit' | 'sessionsSinceExit' | 'touchedAt' | 'ema50' | 'ema200' | 'close' | 'at' | 'extThresholdPct' | 'extended' | 'young'> & { live?: number | null; liveAt?: string | null; move?: { pct: number; d: string } | null }) | null;
  /** `lines` = rules newly broken, `known` = the line of a weak point that was there from the start */
  thesis: { state: 'broken' | 'warn' | 'known' | 'unclear' | 'blind' | 'ok'; own: boolean; lines: string[]; known: string | null; id: string } | null;
  f: Pick<ThesisFacts, 'res' | 'guide' | 'fsc' | 'fscAt' | 'lender' | 'rev' | 'eps' | 'q'> | null;
  plan: EntryPlan | null; fit: BuyCheck | null; due: { d: string; when?: string } | null;
  /** a top grade that meets his criteria (Conviction Beats): points and where the price stands */ pick: { pts: number; ph: 'READY' | 'HOLD' | 'WAIT' | 'EXT' | 'FADE'; tier: string; d: string } | null;
}
export interface Market { kind: string }
export interface ActionRow {
  id: string; act: Act; m: Mk; t: string; n: string; eur: number | null; pct: number | null;
  /** what to do, one sentence */ todo: string; /** euros to buy or to sell; null = no amount can be given */ amount: number | null;
  /** strongest first */ why: string[]; /** what speaks against it */ but: string[]; missing: string[];
  /** needs his eyes today */ look: boolean; /** sell signal older than three sessions */ old: boolean; rank: number; href: string;
}
export type WarnKind = 'price' | 'business' | 'guidance' | 'danger';
const cur = (m: Mk, v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${m === 'IN' ? '₹' : '$'}${v.toLocaleString(m === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`);
const eur = (v: number) => `€${Math.round(v).toLocaleString('en-GB')}`;
const round = (v: number) => (v >= 1000 ? Math.round(v / 100) * 100 : Math.max(0, Math.round(v / 10) * 10));
const daysTo = (d: string, today: string) => Math.round((Date.parse(d.slice(0, 10)) - Date.parse(today.slice(0, 10))) / 86_400_000);
const inWords = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(0)}%`;
const gradeOf = (g: string | null | undefined) => (g || '').split('·')[0].trim();
const dot = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Separate kinds of warning; the same bad quarter read twice (grade and broken rule) counts once. */
export function warningsOf(x: Subject, today: string): Array<{ k: WarnKind; text: string }> {
  const R = ACTION_RULES, out: Array<{ k: WarnKind; text: string }> = [], f = x.f, broke = x.thesis && (x.thesis.state === 'broken' || x.thesis.state === 'warn') ? x.thesis.lines : [];
  const has = (re: RegExp) => broke.find((l) => re.test(l));
  if (x.exit && (x.exit.status === 'TOUCHED' || x.exit.status === 'ARMED')) out.push({ k: 'price', text: x.exit.status === 'TOUCHED' ? `The price dipped under its sell level ${cur(x.m, x.exit.level)} but closed above it` : `Three closes under its ${x.exit.ref === 'EMA50' ? '50-day' : '200-day'} line. A close under ${cur(x.m, x.exit.level)} is the sell` });
  const bad = f?.res && gradeOf(f.res.g) === 'AVOID' && -daysTo(f.res.d, today) <= R.avoidDays, other = broke.filter((l) => !/^(Guidance|Forensic|Price )/.test(l));
  if (bad || other.length) out.push({ k: 'business', text: other.length ? other.join('. ') : `${f!.res!.q ? `${f!.res!.q} result` : 'The last result'} graded ${gradeWord(f!.res!.g!)} on ${evDay(f!.res!.d)}` });
  const cut = f?.guide?.k === 'CUT' && -daysTo(f.guide.d, today) <= R.cutDays;
  if (cut || has(/^Guidance/)) out.push({ k: 'guidance', text: cut ? `Guidance cut on ${evDay(f!.guide!.d)}: ${f!.guide!.text}` : has(/^Guidance/)! });
  if (f?.fsc != null && f.fsc <= DANGER_LINE) out.push({ k: 'danger', text: `Forensic score ${f.fsc} of 100, the danger zone${f.fscAt ? ` (accounts to ${f.fscAt})` : ''}` });
  return out;
}

/** How much is too much: over 10% of the book, or an ordinary fall costs more than 1.5 times the limit of the size check. */
export function excessOf(x: Subject): { eur: number; text: string } | null {
  const R = ACTION_RULES, held = x.eur ?? 0; if (!(held > 0) || x.pct == null) return null;
  const book = held / (x.pct / 100);
  // selling takes the money out of the holdings, so the total shrinks with it: (h − a) ÷ (V − a) = 10%
  if (x.pct > R.nameMax) { const a = (held - (R.nameMax / 100) * book) / (1 - R.nameMax / 100); return { eur: a, text: `It is ${x.pct.toFixed(1)}% of your holdings, over the ${R.nameMax}% line for one company` }; }
  const fall = x.fit?.fallPct; if (!fall) return null;
  const ok = (book * 0.5) / fall;   // the same half percent of the book as in the size check
  return held > ok * R.lossTimes ? { eur: held - ok, text: `An ordinary fall of ${fall.toFixed(0)}% would cost ${((held * fall) / book).toFixed(1)}% of your holdings, the limit is 0.5%` } : null;
}

interface Entry { now: boolean; half: boolean; text: string; at: number | null; news: boolean }
/** Is there a price to buy at today? The tested entry after news first, then a top grade resting on support. */
export function entryOfDay(x: Subject, today: string): Entry | null {
  const p = x.plan, R = ACTION_RULES;
  if (p?.open) {
    const what = p.on === 'raise' ? `Guidance raised on ${evDay(p.date)}` : `${p.tier ? gradeWord(p.tier) : 'Good'} result on ${evDay(p.date)}`, pull = p.levels.pull;
    if (p.step === 'PULL') return { now: true, half: false, news: true, at: p.px, text: `${what}, and the price has come back to the pullback price ${cur(x.m, pull)}` };
    if (p.group === 'STRONG_UP' || p.group === 'RAISE') return { now: true, half: true, news: true, at: pull, text: `${what}, and the price is still ${p.step === 'FIRST' ? 'near' : 'not far above'} its first-day close ${cur(x.m, p.levels.first)}` };
    return { now: false, half: false, news: true, at: pull, text: `${what}. No hurry: the pullback price ${cur(x.m, pull)} is enough` };
  }
  // the news has a verdict of its own: given back, in a downtrend or run away means no support entry either
  if (p && (p.down || p.step === 'GIVEN' || p.step === 'RAN')) return p.step === 'RAN' && p.group !== 'OTHER' ? { now: false, half: false, news: true, at: p.levels.first, text: `It ran away after the news of ${evDay(p.date)}. Wait for ${cur(x.m, p.levels.first)} or lower` } : null;
  const k = x.pick;
  if (k && k.ph === 'READY' && k.pts >= R.supportPts && -daysTo(k.d, today) <= R.supportGradeDays) return { now: true, half: false, news: false, at: null, text: `${gradeWord(k.tier)} result on ${evDay(k.d)} (${k.pts} of 100 points), weekly uptrend, and the price rests just above one of its averages` };
  return null;
}

/** Closes under the line so far; the rule needs three. */
const countText = (x: Subject) => `${x.exit!.count} of 3 closes under its ${x.exit!.ref === 'EMA50' ? '50-day' : '200-day'} line ${cur(x.m, x.exit!.refValue)}. A close back above it ends the count`;
const chart = (x: Subject) => `/command-center?symbol=${encodeURIComponent(x.t)}&market=${x.m}`;
export function decide(x: Subject, mk: Market | null, today: string): ActionRow {
  const R = ACTION_RULES, held = x.eur == null || x.eur > 0, w = warningsOf(x, today), why: string[] = [], but: string[] = [], missing: string[] = [];
  const row = (act: Act, key: string, o: Partial<ActionRow> & { todo: string }): ActionRow => ({ id: `${act}:${x.m}:${x.t}:${key}`, act, m: x.m, t: x.t, n: x.n, eur: x.eur, pct: x.pct, amount: null, why, but, missing, look: act !== 'WAIT', old: false, rank: 0, href: chart(x), ...o });
  if (!x.exit) missing.push('sell rule'); if (!x.f) missing.push('company figures'); else if (x.f.fsc == null && !x.f.lender) missing.push('forensic score');
  if (!x.fit) missing.push('size check');
  const due = x.due ? daysTo(x.due.d, today) : null, soon = due != null && due >= 0 && due <= R.dueDays, dueText = soon ? `Results ${inWords(due!)}${x.due!.when ? ` ${x.due!.when}` : ''}` : null;
  const warnKey = w.map((y) => (y.k === 'price' ? `p${x.exit?.status}${x.exit?.level}` : y.k === 'guidance' ? `g${x.f?.guide?.d ?? ''}` : y.k === 'danger' ? `d${x.f?.fscAt ?? ''}` : `b${x.f?.res?.d ?? ''}${x.thesis?.id ?? ''}`)).join('|');
  const goodNews = x.f?.guide?.k === 'RAISE' && -daysTo(x.f.guide.d, today) <= R.cutDays ? `Guidance raised on ${evDay(x.f.guide.d)}` : null, goodResult = x.f?.res && ['STRONG', 'BLOCKBUSTER'].includes(gradeOf(x.f.res.g)) ? `${x.f.res.q || 'The last'} result graded ${gradeWord(x.f.res.g!)}` : null;

  // zzz1477 — a hard fall in the newest session deserves a look, whatever the rules say
  const mv = x.exit?.move, md = mv ? -daysTo(mv.d, today) : 99, fell = mv && md >= 0 && md <= 1 && mv.pct <= -R.fellPct ? `Fell ${Math.abs(mv.pct).toFixed(0)}% ${md === 0 ? 'today' : `on ${evDay(mv.d)}`}` : null;

  if (held) {
    // ── sell ──
    if (x.exit?.status === 'EXIT') {
      const l = exitHomeLine(x.exit as any, (v) => cur(x.m, v)), old = (x.exit.sessionsSinceExit ?? 0) > NEW_SELL_SESSIONS;
      why.push(`Your sell rule says out: ${l.sub.charAt(0).toLowerCase()}${l.sub.slice(1)}`, ...w.map((y) => y.text)); if (goodResult) but.push(goodResult); if (goodNews) but.push(goodNews); if (dueText) but.push(dueText);
      return row('SELL', x.exit.exit?.date ?? 'open', { todo: old ? `Sell signal open for ${x.exit.sessionsSinceExit} sessions: sell, or say why you keep it` : 'Sell the whole holding', amount: x.eur, old });
    }
    if (x.thesis?.own && x.thesis.state === 'broken') {
      why.push(`The reason you wrote no longer holds: ${x.thesis.lines.join('. ')}`, ...w.filter((y) => y.k === 'price' || y.k === 'danger').map((y) => y.text)); if (goodNews) but.push(goodNews);
      return row('SELL', x.thesis.id, { todo: 'Sell, or write a new reason to own it', amount: x.eur, href: `/journal?view=thesis&open=${encodeURIComponent(x.m === 'US' ? `US:${x.t}` : x.t)}` });
    }
    if (w.length >= 3) { why.push(...w.map((y) => y.text)); if (goodNews) but.push(goodNews); if (dueText) but.push(dueText); return row('SELL', warnKey, { todo: `Sell: ${w.length} separate warnings at once`, amount: x.eur }); }
    // ── trim ──
    const over = excessOf(x);
    if (over && over.eur >= R.minEur) { why.push(over.text, ...w.map((y) => y.text)); if (goodResult) but.push(goodResult); return row('TRIM', `size${Math.round((x.pct ?? 0) / 2)}`, { todo: `Sell about ${eur(round(over.eur))} of ${eur(x.eur!)}`, amount: round(over.eur) }); }
    if (w.length === 2 || x.thesis?.state === 'broken') {
      why.push(...(w.length ? w.map((y) => y.text) : x.thesis!.lines)); if (goodResult && !w.some((y) => y.k === 'business')) but.push(goodResult); if (goodNews) but.push(goodNews); if (dueText) but.push(dueText);
      return row('TRIM', warnKey || x.thesis!.id, { todo: x.eur ? `Sell about half (${eur(round(x.eur / 2))}) or write down why you keep it all` : 'Sell about half or write down why you keep it all', amount: x.eur ? round(x.eur / 2) : null });
    }
  }
  // ── add / buy ──
  const e = entryOfDay(x, today), act: Act = held ? 'ADD' : 'BUY';
  if (e) {
    const fit = x.fit, max = fit?.maxEur ?? null, usual = fit?.usualEur ?? null, size = usual ?? null, stops: string[] = [];
    if (w.length) stops.push(...w.map((y) => y.text));
    else if (x.exit?.status === 'EXIT') stops.push('Your sell rule says out');
    if (x.exit?.status === 'COUNTING') stops.push(`${x.exit.count} of 3 closes under its sell line`);
    if (fell) stops.push(`${fell}: find out why first`);
    if (!x.exit) stops.push('Its sell rule could not be read');
    if (!x.f) stops.push('We hold no figures for this company');
    if (x.f?.res && gradeOf(x.f.res.g) === 'MIXED' && !e.news) stops.push('The last result is only graded Mixed');
    if (soon) stops.push(`${dueText}. Decide after them`);
    if (mk?.kind === 'BEAR') stops.push('The market is in a downtrend: no new buys');
    if (!mk || mk.kind === 'UNKNOWN') stops.push('The state of the market could not be read');
    if (!fit || size == null || max == null) stops.push('The size for your book could not be worked out');
    else if (Math.min(size, max) < R.minEur) stops.push(max < R.minEur ? `No room in your book: ${fit.limits.find((l) => l.id === fit.by)?.text ?? 'a size limit is reached'}` : 'You already hold as much risk in it as in an average holding');
    const key = e.news ? `${x.plan!.on}${x.plan!.date}` : `sup${x.pick!.d}`;
    if (e.now && !stops.length) {
      const weak = mk!.kind === 'CORRECTION', amount = round(Math.min(size!, max!) * (weak ? 0.5 : 1)), now = e.half ? round(amount / 2) : amount;
      if (amount >= R.minEur) {
        why.push(e.text); if (goodNews && x.plan?.on !== 'raise') why.push(goodNews);
        if (held && x.pct != null) why.push(`You hold ${eur(x.eur!)} (${x.pct.toFixed(1)}%), less risk than an average holding`);
        if (x.f?.fsc != null && x.f.fsc > 60) why.push(`Forensic score ${x.f.fsc} of 100`); else if (x.f?.fsc != null) but.push(`Forensic score ${x.f.fsc} of 100 is weak`);
        if (weak) but.push('The market is in a correction, so half the usual size');
        if (e.news) but.push(x.plan!.words.trust); else but.push('Buying at support did not beat the index in our own tests');
        but.push(...fit!.warnings);
        return row(act, key, { amount, todo: e.half ? `${held ? 'Add' : 'Buy'} about ${eur(now)} now, the other ${eur(amount - now)} at ${cur(x.m, e.at)}` : `${held ? 'Add' : 'Buy'} about ${eur(amount)}`, rank: (e.news ? 100 : 0) + (goodNews && goodResult ? 20 : 0) + (x.pick?.pts ?? 0) / 10 });
      }
    }
    why.push(e.text); but.push(...stops);
    if (!held) return row('WAIT', key, { todo: e.now ? 'Do not buy yet' : `Buy only at ${cur(x.m, e.at)} or lower`, rank: x.pick?.pts ?? 0 });
  } else if (!held) return row('WAIT', 'none', { todo: 'No entry today' });

  // ── a holding that waits ──
  const fresh = x.f?.res && -daysTo(x.f.res.d, today) <= R.freshDays && daysTo(x.f.res.d, today) <= 0 ? x.f.res : null;
  if (soon) return row('WAIT', `due${x.due!.d}`, { look: true, todo: 'Decide before the result whether to hold through it', why: [dueText!, ...(fell ? [fell] : []), ...w.map((y) => y.text), ...why] });
  if (fresh) return row('WAIT', `res${fresh.d}`, { look: true, todo: 'Read the result, then keep it', why: [`${fresh.q ? `${fresh.q} result` : 'Result'} on ${evDay(fresh.d)}, ${fresh.g ? `graded ${gradeWord(fresh.g)}` : 'not graded yet'}${x.f!.rev != null ? `. Sales ${sg(x.f!.rev)}` : ''}${x.f!.eps != null ? `, profit per share ${sg(x.f!.eps)}` : ''}`, ...(fell ? [fell] : []), ...w.map((y) => y.text)] });
  if (fell) return row('WAIT', `fell${mv!.d}`, { look: true, todo: 'Read why it fell before you add or sell', why: [fell, ...w.map((y) => y.text), ...(x.exit?.status === 'COUNTING' ? [countText(x)] : [])] });
  const ownWarn = x.thesis?.state === 'warn' || x.exit?.status === 'TOUCHED';
  if (ownWarn) return row('WAIT', `w${warnKey}`, { look: true, todo: x.exit?.status === 'TOUCHED' ? `Keep it. Sell only on a close under ${cur(x.m, x.exit.level)}` : 'Keep it, but check this point', why: [...new Set([...w.map((y) => y.text), ...(w.length ? [] : x.thesis!.lines)])] });
  if (x.exit?.status === 'ARMED' && x.exit.levelPct != null && x.exit.levelPct <= R.nearPct) return row('WAIT', `n${warnKey}`, { look: true, todo: `Keep it for now. It is ${Math.max(0, x.exit.levelPct).toFixed(1)}% above its sell level ${cur(x.m, x.exit.level)}`, why: w.map((y) => y.text) });
  if (x.exit?.status === 'COUNTING' && x.exit.count >= 2) return row('WAIT', `c${x.exit.ref}${warnKey}`, { look: true, todo: 'Keep it, but watch the next close', why: [countText(x), ...w.map((y) => y.text)] });
  if (e) return row('WAIT', `e${warnKey}`, { todo: 'Keep it, do not add today' });
  const line = !x.exit ? 'Its sell rule could not be read just now' : x.exit.status === 'COUNTING' ? countText(x) : x.exit?.ref && x.exit.refPct != null ? `The price is ${Math.abs(x.exit.refPct).toFixed(Math.abs(x.exit.refPct) < 2 ? 1 : 0)}% ${x.exit.refPct >= 0 ? 'above' : 'under'} its ${x.exit.ref === 'EMA50' ? '50-day' : '200-day'} sell line` : null;
  return row('WAIT', `k${warnKey}`, { todo: !x.exit ? 'Keep it for now, the sell rule is not checked' : w.length ? 'Keep it, do not add' : 'Keep it', why: [...w.map((y) => y.text), ...(!w.length && x.thesis?.known ? [x.thesis.known] : []), ...(goodNews ? [goodNews] : []), ...(line ? [line] : [])].slice(0, 3) });
}

/** Sells first (new before old, more money first), then trims, adds, buys by strength; waiting rows that need his eyes before the quiet ones. */
export function orderRows(rows: readonly ActionRow[]): ActionRow[] {
  const o = (r: ActionRow) => ACT_ORDER.indexOf(r.act);
  return [...rows].sort((a, b) => o(a) - o(b) || Number(a.old) - Number(b.old) || Number(b.look) - Number(a.look) || (a.act === 'BUY' || a.act === 'ADD' ? b.rank - a.rank : 0) || (b.eur ?? 0) - (a.eur ?? 0) || b.rank - a.rank || a.t.localeCompare(b.t));
}
export interface ActionList { ok: true; at: string; rows: ActionRow[]; /** new names that wait for a price, or that qualify but rank lower */ watch: ActionRow[]; market: Record<Mk, string | null>; /** sources that could not be read */ failed: string[]; holdings: number; checked: number; left: string[]; stale?: boolean }
/** What he has to look at today: everything with an action, plus waiting rows marked `look`; old sell signals and decided rows are apart. */
export function splitRows(rows: readonly ActionRow[], decided: Readonly<Record<string, string>>): { today: ActionRow[]; old: ActionRow[]; quiet: ActionRow[]; done: ActionRow[] } {
  const done = rows.filter((r) => decided[r.id] && (r.look || r.act !== 'WAIT')), rest = rows.filter((r) => !done.includes(r));
  return { done, old: rest.filter((r) => r.old), today: rest.filter((r) => !r.old && r.look), quiet: rest.filter((r) => !r.old && !r.look) };
}
/** Keeps the marks of rows that still exist and of the last 120 days: a fact that returns with a new date is asked again. */
export function markDecided(was: Readonly<Record<string, string>>, id: string, on: boolean, now: string): Record<string, string> {
  const out: Record<string, string> = {}, from = Date.parse(now) - 120 * 86_400_000;
  for (const [k, v] of Object.entries(was)) if (Date.parse(v) >= from && k !== id) out[k] = v;
  if (on) out[id] = now;
  return out;
}
export const DECIDED_KEY = 'mc:action-list:decided:v1';
export const ACT_WORD: Record<Act, string> = { SELL: 'Sell', TRIM: 'Trim', ADD: 'Add', BUY: 'Buy', WAIT: 'Wait' };
export const sentence = (xs: readonly string[]) => xs.map(dot).join(' ');
