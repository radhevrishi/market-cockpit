// zzz1450 — NO INDIA RESULT MISSING, AND EVERY RESULT ON ITS OWN DAY (pure part; the reading and writing is in india-coverage-server).
//
// Found on 23 Dec 2026:
//  1. 225 companies had their September-quarter figures on screener.in and no card on Earnings Opportunities. The days were graded
//     before screener.in had the new quarter ("scheduled …, newest quarter is June") and never asked again (ITC, UPL, ABBOTINDIA …), or
//     the company was never on our results calendar.
//  2. About 1,750 cards sat on the wrong day. NSE ignores the day we ask for and sends its latest ~2,500 filings; today-live put all of
//     them on the day asked (Deepak Nitrite: filed 29 Oct, shown on 18 Oct, eleven days before the results existed).
// This file decides: which card belongs on which day, which companies are still missing, and which day a missing one gets.

import { INDIA_RENAMED } from '@/data/india-bse-codes';
import { INDIA_CONFIRMED_DAYS, INDIA_CONFIRMED_END, INDIA_RESULT_DAYS, INDIA_RESULT_DAYS_QUARTERS } from '@/data/india-result-days';
import { groupQuarter, withQuarter, type BasisRef } from './india-basis';
import { istDateOf, fyQuarterLabelForEnd } from './india-results-filing';

export const TIERS = ['BLOCKBUSTER', 'STRONG', 'MIXED', 'AVOID'] as const;
const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const up = (v: unknown) => String(v ?? '').toUpperCase().trim();
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const dayDiff = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export const plusDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const cardsOf = (p: any): any[] => TIERS.flatMap((t) => (Array.isArray(p?.by_tier?.[t]) ? p.by_tier[t] : []));
export const hasFigures = (c: any): boolean => ['sales_yoy_pct', 'net_profit_yoy_pct', 'sales_curr_cr', 'pat_curr_cr'].some((k) => num(c?.[k]) != null);

/** 'Q2 FY27' and 'H1 FY27' → '2026-09-30' (a half-year filer's half ends with that quarter). */
export function endOfLabel(label: unknown): string | null {
  const m = /^(Q[1-4]|H[12])\s*FY\s*(\d{2})$/i.exec(String(label || '').trim());
  if (!m) return null;
  const y = 2000 + +m[2], p = m[1].toUpperCase();
  return p === 'Q1' ? `${y - 1}-06-30` : p === 'Q2' || p === 'H1' ? `${y - 1}-09-30` : p === 'Q3' ? `${y - 1}-12-31` : `${y}-03-31`;
}
const MON: Record<string, string> = { Mar: '03-31', Jun: '06-30', Sep: '09-30', Dec: '12-31' };
/** 'Sep 2026' → '2026-09-30'; null for a month that ends no fiscal quarter. */
export function endOfHeader(q: unknown): string | null {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(String(q || '').trim());
  return m && MON[m[1]] ? `${m[2]}-${MON[m[1]]}` : null;
}

export const COVER_ASK_KEY = (date: string) => `graded:cover-ask:${date}`;
/** A quarter's figures from the company page the stock screener stored, for a company the live read could not give. Null when it is not there. */
export function storedFigures(e: Record<string, any>, ref: BasisRef | null | undefined, end: string): Record<string, any> | null {
  const g = groupQuarter(ref, end); if (!g) return null;
  return { ...withQuarter(e, g), latest_quarter_end_iso: end, latest_quarter_label: null, period_ended: null, quarters_dates: null, exceptional_curr_cr: null, exceptional_pct_pbt: null,
    financials_source: ref?.basis === 'consolidated' ? 'screener-group' : 'screener-stored', basis_fixed: ref?.basis === 'consolidated' || null };
}

// ── what the results calendar says ──────────────────────────────────────────
export interface HubRow { ticker: string; resultDate: string; quality?: string | null; quarter?: string | null; company?: string | null }
export interface HubDays { /** days with a results filing */ filed: string[]; /** days with only a board meeting */ meeting: string[]; /** the company's name on the calendar */ name?: string }
/** ticker → its calendar days for the quarter that ends on `end`. A row that names another quarter is left out. */
export function hubDaysFor(rows: readonly HubRow[], end: string): Map<string, HubDays> {
  const out = new Map<string, HubDays>();
  for (const r of rows) {
    const t = up(r?.ticker), d = String(r?.resultDate || '').slice(0, 10);
    if (!t || !ISO.test(d) || d <= end) continue;
    const qe = endOfLabel(r.quarter);
    if (qe && qe !== end) continue;
    let h = out.get(t); if (!h) out.set(t, h = { filed: [], meeting: [] });
    (String(r.quality || '') === 'Upcoming' ? h.meeting : h.filed).push(d);
    const n = String(r.company || '').trim(); if (!h.name && n && up(n) !== t) h.name = n;
  }
  for (const h of out.values()) { h.filed.sort(); h.meeting.sort(); }
  return out;
}

// ── 1. the right day of a card ──────────────────────────────────────────────
export type DayBasis = 'filing time' | 'calendar' | 'board meeting' | 'looked up' | 'screener.in';
/** screener.in shows a result up to eight days after it was filed, never before: its day is the latest day possible, not the day itself. */
export const LATE_LIST_DAYS = 3;
/** The day this card belongs on when it is not `session`; null = it stays. Never a day in the future or before the quarter ended. */
export function rightDayOf(card: any, session: string, hub: HubDays | undefined, today: string, earnD?: string | null): { day: string; basis: DayBasis } | null {
  const end = endOfLabel(card?.quarter);
  const ok = (d: string | undefined | null): d is string => !!d && ISO.test(d) && d !== session && d <= today && (!end || d > end);
  const near = (d: string) => Math.abs(dayDiff(session, d)) < 3;
  const sure = end === INDIA_CONFIRMED_END ? INDIA_CONFIRMED_DAYS.get(up(card?.ticker)) : undefined;
  if (sure) return ok(sure) ? { day: sure, basis: 'looked up' } : null;
  const ft = card?.filing_time_iso ? istDateOf(String(card.filing_time_iso)) : null;
  if (ft === session) return null;
  if (ok(ft)) {
    // the exchange also lists copies of a filing (newspaper page, revised file) a day or two later: a card already on its calendar day stays
    if (ft > session && near(ft) && [...(hub?.filed || []), ...(hub?.meeting || [])].includes(session)) return null;
    return { day: ft, basis: 'filing time' };
  }
  const looked = lookedUp(card?.ticker, card?.quarter);
  if (looked) return ok(looked) && !near(looked) ? { day: looked, basis: 'looked up' } : null;
  // shown long after screener.in already had the figures (RPG Life: filed 29 Oct, a calendar row of 9 Dec): the later day is a copy or a revised file
  const listed = earnD && ISO.test(earnD) && (!end || earnD > end) && earnD <= today ? earnD : null;
  if (listed && dayDiff(listed, session) > LATE_LIST_DAYS) {
    const before = [...(hub?.meeting || []), ...(hub?.filed || [])].filter((d) => d <= listed && dayDiff(d, listed) <= 8).sort()[0];
    return { day: before || listed, basis: before ? 'calendar' : 'screener.in' };
  }
  const tooLate = (d: string) => !!listed && dayDiff(listed, d) > LATE_LIST_DAYS;
  if (hub?.filed.some(near)) return null;
  const cal = calendarDay(hub, end || '', today);
  // without the filing's own time a card is never moved back: an early calendar row can be the quarter before (Rentomojo: listed 5 Oct, filed 10 Nov)
  if (cal && !tooLate(cal.day)) return ok(cal.day) && !near(cal.day) && cal.day > session ? cal : null;
  if (cal) return null;
  const meets = hub?.meeting || [];
  if (meets.some(near) || meets.some((d) => d <= session)) return null;
  const m = meets.find((d) => d > session);                       // results cannot be out before the board has met
  return ok(m) && !tooLate(m) ? { day: m, basis: 'board meeting' } : null;
}
const lookedUp = (t: unknown, q: unknown): string | undefined => (INDIA_RESULT_DAYS_QUARTERS.includes(String(q)) ? INDIA_RESULT_DAYS.get(up(t)) : undefined);
/** The calendar notes a filing up to three days late (Coal India: filed 29 Oct 18:14, listed 30 Oct); a board meeting just before it is the day. */
export function calendarDay(hub: HubDays | undefined, end: string, today: string): { day: string; basis: DayBasis } | null {
  const f = (hub?.filed || []).find((d) => d > end && d <= today); if (!f) return null;
  const m = (hub?.meeting || []).filter((d) => d > end && d <= f && dayDiff(d, f) <= 3)[0];
  return m ? { day: m, basis: 'board meeting' } : { day: f, basis: 'calendar' };
}

// ── 2. the share move of the right day ──────────────────────────────────────
/** One company's NSE day: [close, previous close, volume, open …] */
export type Bar = readonly (number | null | undefined)[];
export interface Reaction { gap_pct: number | null; d1_pct: number | null; d2_pct: number | null; move_pct: number | null }
const pct = (r: number) => Math.round((r - 1) * 1e6) / 1e4;
/** First session on or after the filing day (same rule as lib/nse-bhavcopy). `days` = trading days oldest first; NSE corrects the previous
 *  close for splits, so the chain of ratios is a split-proof move. Null when the company did not trade within 5 days. */
export function reactionOf(ticker: string, filed: string, days: ReadonlyArray<{ d: string; px: Record<string, Bar> }>): Reaction | null {
  const t = up(ticker);
  const bars = days.filter((x) => x.d >= filed).map((x) => ({ d: x.d, b: x.px[t] })).filter((x) => x.b && Number(x.b[0]) > 0 && Number(x.b[1]) > 0) as Array<{ d: string; b: Bar }>;
  if (!bars.length || dayDiff(filed, bars[0].d) > 5) return null;
  const r = bars.map((x) => Number(x.b[0]) / Number(x.b[1]));
  const o = Number(bars[0].b[3]);
  return { gap_pct: o > 0 ? pct(o / Number(bars[0].b[1])) : null, d1_pct: pct(r[0]), d2_pct: r.length > 1 ? pct(r[0] * r[1]) : null, move_pct: pct(r.reduce((a, b) => a * b, 1)) };
}

/** The card on its right day: same figures, that day's share move, graded again by `regrade` (null = keep the grade, change the day). */
export function cardOnDay(card: any, day: string, basis: string, reaction: Reaction | null, regrade: (c: any) => any | null): any {
  const rx = { gap_pct: reaction?.gap_pct ?? null, d1_pct: reaction?.d1_pct ?? null, move_pct: reaction?.move_pct ?? null };
  const gi = card.grade_input ? { ...card.grade_input, filing_date: day, ...rx } : undefined;
  const base = { ...card, filing_date: day, ...rx, ...(gi ? { grade_input: gi } : {}) };
  let next: any = null;
  try { next = gi ? regrade(base) : null; } catch { next = null; }
  const out = next && (TIERS as readonly string[]).includes(next.tier) ? { ...next, filing_date: day, ...rx, grade_input: gi } : base;
  out.day_basis = basis; out.day_was = card.day_was || card.filing_date || null;
  return out;
}

const sortTier = (a: any[]) => a.sort((x, y) => (Number(y.composite_score) || 0) - (Number(x.composite_score) || 0));
const emptyDay = (d: string) => ({ filing_date: d, candidates_total: 0, raw_items_total: 0, by_tier: { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] }, sources_polled: 0 });
const sameQuarter = (a: unknown, b: unknown) => { const x = endOfLabel(a), y = endOfLabel(b); return x && y ? x === y : up(a) === up(b); };

/** company + quarter: a new listing can file two quarters on one day */
export const cardKey = (c: any) => `${up(c?.ticker)}|${endOfLabel(c?.quarter) || up(c?.quarter)}`;
/** A stored day with cards taken off (by cardKey) and / or put on. A company already there with figures for that quarter is not put on twice. */
export function changeDay(payload: any, date: string, off: ReadonlySet<string>, on: readonly any[], now = new Date()): { payload: any; added: any[] } {
  const p = payload?.by_tier ? payload : emptyDay(date);
  const by: Record<string, any[]> = {};
  for (const t of TIERS) by[t] = (p.by_tier[t] || []).filter((c: any) => !off.has(cardKey(c)));
  const added: any[] = [];
  for (const c of on) {
    const t = up(c.ticker); let has = false;
    for (const k of TIERS) for (const x of by[k]) if (up(x.ticker) === t && sameQuarter(x.quarter, c.quarter) && (hasFigures(x) || !hasFigures(c))) has = true;
    if (has) continue;
    for (const k of TIERS) by[k] = by[k].filter((x) => cardKey(x) !== cardKey(c));
    by[c.tier].push(c); added.push(c);
  }
  for (const t of TIERS) sortTier(by[t]);
  const gone = new Set(TIERS.flatMap((t) => by[t].map((c) => up(c.ticker))));
  const dropped = (Array.isArray(p._dropped) ? p._dropped : []).filter((d: any) => !gone.has(up(d?.ticker)));
  const other = (Array.isArray(p._other_day_cards) ? p._other_day_cards : []).filter((c: any) => !gone.has(up(c?.ticker)));
  const total = TIERS.reduce((n, t) => n + by[t].length, 0);
  const { _other_day_cards: _x, ...rest } = p;
  return { payload: { ...rest, by_tier: by, candidates_total: total, raw_items_total: total + dropped.length, _dropped: dropped, ...(other.length ? { _other_day_cards: other } : {}), coverage_at: now.toISOString() }, added };
}

/** After cards moved: a later day that says "already shown on <old day>" names the new day; an earlier day no longer lists the company. */
export function fixOtherDayNotes(payload: any, date: string, moved: ReadonlyMap<string, string>): any | null {
  const key = (c: any) => `${up(c?.ticker)}|${endOfLabel(c?.quarter) || ''}`;
  let changed = false;
  const other = (Array.isArray(payload?._other_day_cards) ? payload._other_day_cards : []).flatMap((c: any) => {
    const to = moved.get(key(c)); if (!to || to === c._first_shown) return [c];
    changed = true; return to < date ? [{ ...c, _first_shown: to }] : [];
  });
  const byT = new Map<string, string>(); for (const [k, d] of moved) byT.set(k.split('|')[0], d);
  const dropped = (Array.isArray(payload?._dropped) ? payload._dropped : []).flatMap((x: any) => {
    const to = byT.get(up(x?.ticker)); const m = /shown on (\d{4}-\d{2}-\d{2})/.exec(String(x?.reason || ''));
    if (!to || !m || m[1] === to) return [x];
    changed = true; return to < date ? [{ ...x, reason: String(x.reason).replace(m[1], to) }] : [];
  });
  return changed ? { ...payload, _other_day_cards: other, _dropped: dropped } : null;
}

// ── 3. who is still missing ─────────────────────────────────────────────────
export interface SnapRow { t: string; n?: string | null; q?: string | null; mc?: number | null; ipoD?: number | null; earnD?: number | null }
export interface SeenCard { t: string; c?: string | null; q: string | null; fig?: boolean }
export interface Missing { t: string; n: string | null; quarter: string; end: string; mc: number | null; day: string | null; dayBasis: string; known: boolean }

const nameKey = (n: unknown) => String(n || '').toLowerCase().replace(/&amp;/g, '&').replace(/\b(limited|ltd|the)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const fromEpochDay = (n: number | null | undefined): string | null => (num(n) != null ? new Date((n as number) * DAY).toISOString().slice(0, 10) : null);
/** normal filers publish within 60 days of the quarter's end (extensions included ~120); a company listed after the quarter ended may take longer */
export const LATE_LISTING_DAYS = 240;

/** The day a missing result gets, best evidence first. */
export function dayForMissing(t: string, quarter: string, end: string, today: string, hub: HubDays | undefined, archive: string | undefined, earnD: string | null): { day: string | null; basis: string } {
  const ok = (d: string | null | undefined): d is string => !!d && ISO.test(d) && d > end && d <= today;
  const looked = (end === INDIA_CONFIRMED_END ? INDIA_CONFIRMED_DAYS.get(up(t)) : undefined) || lookedUp(t, quarter);
  if (ok(looked)) return { day: looked, basis: 'looked up' };
  const cal = calendarDay(hub, end, today);
  if (cal) return ok(earnD) && earnD < cal.day && dayDiff(earnD, cal.day) <= 3 ? { day: earnD, basis: 'screener.in' } : cal;
  // screener.in lists the filing up to two days late; a board meeting just before it is the results day
  const meets = (hub?.meeting || []).filter(ok);
  if (meets.length) {
    const m = ok(earnD) ? meets.filter((d) => dayDiff(d, earnD) >= -1).pop() : meets[meets.length - 1];
    if (m) return { day: m, basis: 'board meeting' };
  }
  if (ok(archive) && (!ok(earnD) || dayDiff(archive, earnD) >= -3)) return { day: archive, basis: 'exchange filing' };
  if (ok(earnD)) return { day: earnD, basis: 'screener.in (can be a day or two late)' };
  return { day: null, basis: 'day not known' };
}

/** Companies whose newest quarter has figures and no card (with figures) on any day. Biggest first. */
export function findMissing(rows: readonly SnapRow[], seen: readonly SeenCard[], hubFor: (end: string) => Map<string, HubDays>, archive: ReadonlyMap<string, string>, today: string): { expected: number; shown: number; missing: Missing[] } {
  const haveT = new Set<string>(), haveN = new Set<string>();
  for (const s of seen) { if (s.fig === false) continue; const e = endOfLabel(s.q); if (!e) continue; haveT.add(`${up(s.t)}|${e}`); const nk = nameKey(s.c); if (nk.length >= 4) haveN.add(`${nk}|${e}`); }
  // the season = the newest quarter most companies already have
  const count = new Map<string, number>(); for (const r of rows) { const e = endOfHeader(r.q); if (e) count.set(e, (count.get(e) || 0) + 1); }
  const newest = [...count].filter(([e, n]) => n >= 25 && dayDiff(e, today) <= 135).map(([e]) => e).sort().pop() || null;
  const hubs = new Map<string, Map<string, HubDays>>(); const hub = (e: string) => { let h = hubs.get(e); if (!h) hubs.set(e, h = hubFor(e)); return h; };
  let expected = 0, shown = 0; const missing: Missing[] = [];
  for (const r of rows) {
    const end = endOfHeader(r.q), t = up(r.t); if (!end || !t) continue;
    const age = dayDiff(end, today); const ipo = fromEpochDay(r.ipoD), earn = fromEpochDay(r.earnD);
    const listedLate = !!ipo && ipo > end && age <= LATE_LISTING_DAYS;
    if (!(newest && end >= newest) && !listedLate) continue;
    expected++;
    const quarter = fyQuarterLabelForEnd(end)!;
    if (haveT.has(`${t}|${end}`) || haveN.has(`${nameKey(r.n)}|${end}`)) { shown++; continue; }
    const at = dayForMissing(t, quarter, end, today, hub(end).get(t), archive.get(t), earn);
    missing.push({ t, n: r.n ?? null, quarter, end, mc: num(r.mc), day: at.day, dayBasis: at.basis, known: true });
  }
  // calendar companies without the new quarter in the screener list (small and SME listings, or a page not updated yet): the results filing or the board meeting is there, no card
  if (newest) {
    // zzz1453: a listed company still on an older quarter in our list counts here too (its new quarter may be out: GICL, 14 Nov)
    const now = rows.filter((r) => (endOfHeader(r.q) || '') >= newest);
    const listed = new Set(now.map((r) => up(r.t))), names = new Set(now.map((r) => nameKey(r.n)).filter((k) => k.length >= 4));
    const q = fyQuarterLabelForEnd(newest)!;
    for (const [t, h] of hub(newest)) {
      const nowT = INDIA_RENAMED.get(t) || t;
      if (listed.has(nowT) || haveT.has(`${t}|${newest}`) || haveT.has(`${nowT}|${newest}`)) continue;
      const nk = nameKey(h.name); if (nk.length >= 4 && (names.has(nk) || haveN.has(`${nk}|${newest}`))) continue;   // the same company under another ticker
      const day = h.filed.find((d) => d <= today) || h.meeting.filter((d) => dayDiff(d, today) >= 2).pop();
      if (!day) continue;
      missing.push({ t, n: h.name ?? null, quarter: q, end: newest, mc: null, day, dayBasis: h.filed.length ? 'calendar' : 'board meeting', known: false });
    }
  }
  missing.sort((a, b) => Number(b.known) - Number(a.known) || (b.mc ?? 0) - (a.mc ?? 0) || (a.t < b.t ? -1 : 1));
  return { expected, shown, missing };
}

// ── 4. when to ask again ────────────────────────────────────────────────────
export interface Tried { at: string; n: number; why: string }
/** A company with figures is asked again after ~20 hours; one we only know from the calendar after 1, 2, 4 … up to 14 days. */
export function dueAgain(m: Pick<Missing, 'known'>, tried: Tried | undefined, now = Date.now()): boolean {
  if (!tried) return true;
  const wait = m.known ? 20 * 3_600_000 : Math.min(14, 2 ** Math.max(0, tried.n - 1)) * DAY - 4 * 3_600_000;
  return now - Date.parse(tried.at) >= wait;
}

/** zzz1461 — why a company without figures is still open, in words that hold. The grader's own text says "figures being read" and "results filing
 *  confirmed for Q2", but it only knows that SOME results were filed: most late filers had filed the quarter before. The results-PDF reader gives up
 *  after about four days, so after five nothing is being read any more. Pure. */
export function openWhy(why: string, day: string | null, now = Date.now()): string {
  if (!/figures being read/.test(why)) return why;
  const have = fyQuarterLabelForEnd(why.match(/newest quarter is (\d{4}-\d{2}-\d{2})/)?.[1]);
  const newest = have ? `the newest figures we have are for ${have}` : 'the newest figures we have are for an older quarter';
  const old = !!day && now - Date.parse(`${day}T12:00:00Z`) > 5 * 86_400_000;
  return old ? `late filer: no figures for this quarter found, ${newest}` : `results filed, not known yet for which quarter: ${newest}`;
}
