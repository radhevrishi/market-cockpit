// zzz1428 — HOME STATE (pure): the one small record of what Home knows — the book in euros, risk, what needs the owner, next results,
// and WHEN each part was read. Home writes it; the offline page, the glance window, past days, the briefing PDF and ⌘K answers read it.
// Nothing here works a figure out a second time except `bookTotals`, which Home's euro bar uses too.
export type Mk = 'IN' | 'US';
export interface StatePos { sym: string; m: Mk; eur: number; day: number | null; px?: number | null; chg?: number | null }
export interface StateAction { m: Mk; sym: string; kind: string; text: string; eur: number | null; href: string }
export interface StateNext { m: Mk; sym: string; date: string; name?: string; when?: string }
export interface HomeState {
  v: 1; at: string; day: string;                       // day = date in Kassel (one record a day is kept)
  scope: 'BOTH' | Mk;                                  // actions, risk and results cover this market choice; the book is always whole
  pricesAt: Record<Mk, number | null>; fxAsOf: string | null; actionsAt: string | null;
  total: number; shares: number; cash: number; dayEur: number; dayPct: number | null; gainEur: number | null;
  badDayEur: number | null; bets: number | null; riskTop: Array<{ m: Mk; sym: string; riskPct: number; weightPct: number }>;
  positions: StatePos[]; actions: StateAction[]; openSells: string[]; next: StateNext[]; unpriced: string[]; gaps: string[];
}
export interface TotalsPos { valueEur: number; dayEur: number | null; costEur?: number | null }
/** Whole book in euros. Last move % = Σ day ÷ value at the previous close, over the names that have a previous close. */
export function bookTotals(ps: readonly TotalsPos[], cashEur: number) {
  let value = 0, day = 0, prev = 0, gain = 0, costed = 0;
  for (const x of ps) { value += x.valueEur; if (x.dayEur != null) { day += x.dayEur; prev += x.valueEur - x.dayEur; } if (x.costEur != null) { gain += x.valueEur - x.costEur; costed++; } }
  return { value, day, dayPct: prev > 0 ? (day / prev) * 100 : null, gain: costed ? gain : null, total: value + cashEur };
}
export const kasselDay = (d: Date): string => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
export const eurText = (v: number | null | undefined, signed = false): string => (v == null || !Number.isFinite(v) ? '—' : `${Math.round(v) < 0 ? '−' : signed && Math.round(v) > 0 ? '+' : ''}€${Math.abs(Math.round(v)).toLocaleString('en-GB')}`);
export const timeText = (t: number | string | null | undefined): string => { const d = t == null ? null : new Date(t); return d && Number.isFinite(d.getTime()) ? d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) : 'time not known'; };
export function ageText(t: number | string | null | undefined, now = Date.now()): string {
  const ms = t == null ? NaN : now - new Date(t).getTime(); if (!Number.isFinite(ms)) return 'age not known';
  const min = Math.max(0, Math.round(ms / 60_000));
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 2880 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
}
export const isHomeState = (x: any): x is HomeState => !!x && x.v === 1 && typeof x.day === 'string' && Number.isFinite(x.total) && Array.isArray(x.positions) && Array.isArray(x.actions) && Array.isArray(x.next);

export interface DayChange { sym: string; m: Mk; kind: 'new' | 'gone' | 'moved'; eur: number }
/** What is different between a past day and a later one: holdings that came, went, or changed most in euros. */
export function compareDays(a: HomeState, b: HomeState, top = 6): { total: number; changes: DayChange[] } {
  const A = new Map(a.positions.map((p) => [`${p.m}:${p.sym}`, p])), B = new Map(b.positions.map((p) => [`${p.m}:${p.sym}`, p]));
  // a name whose price could not be read on one of the two days was not bought or sold
  const unread = new Set([...a.unpriced, ...b.unpriced]); const out: DayChange[] = [];
  for (const [k, p] of B) { const o = A.get(k); if (!o) { if (!unread.has(p.sym)) out.push({ sym: p.sym, m: p.m, kind: 'new', eur: p.eur }); } else if (Math.abs(p.eur - o.eur) >= 1) out.push({ sym: p.sym, m: p.m, kind: 'moved', eur: p.eur - o.eur }); }
  for (const [k, p] of A) if (!B.has(k) && !unread.has(p.sym)) out.push({ sym: p.sym, m: p.m, kind: 'gone', eur: -p.eur });
  return { total: b.total - a.total, changes: out.sort((x, y) => Math.abs(y.eur) - Math.abs(x.eur)).slice(0, top) };
}

export interface Answer { key: string; label: string; detail: string; href: string }
const cc = (m: Mk, s: string) => `/command-center?symbol=${encodeURIComponent(s)}&market=${m}`;
/** Fast answers in ⌘K from the last Home reading: riskiest position, next results, what needs me, total, biggest move. */
export function searchAnswers(s: HomeState | null, term: string, now = Date.now()): Answer[] {
  const q = term.trim().toLowerCase(); if (!s || q.length < 4) return [];
  const out: Answer[] = []; const as = `Home, ${ageText(s.at, now)}`;
  // a short start ("port", "resu") stays with pages and companies: only a clear question is answered
  const hit = (...w: string[]) => w.some((x) => q.startsWith(x) || (q.length >= 6 && x.startsWith(q)));
  if (hit('riskiest', 'biggest risk', 'most risk')) for (const r of s.riskTop.slice(0, 3)) out.push({ key: `r-${r.m}:${r.sym}`, label: `Riskiest: ${r.sym}`, detail: `${r.riskPct.toFixed(1)}% of the risk, ${r.weightPct.toFixed(1)}% of the money · ${as}`, href: cc(r.m, r.sym) });
  if (hit('next result', 'next earnings')) {
    const today = kasselDay(new Date(now)); const n = s.next.filter((x) => x.date >= today).slice(0, 3);
    for (const x of n) out.push({ key: `n-${x.m}:${x.sym}`, label: `Next results: ${x.sym}`, detail: `${x.date}${x.when ? ` ${x.when}` : ''} · ${as}`, href: cc(x.m, x.sym) });
    if (!n.length) out.push({ key: 'n-none', label: 'Next results: none of your holdings within 10 days', detail: as, href: '/earnings-hub?tab=calendar' });
  }
  if (hit('what needs me', 'needs me', 'what now', 'top action', 'sell signal')) {
    for (const a of s.actions.slice(0, 3)) out.push({ key: `a-${a.kind}-${a.m}:${a.sym}`, label: `${a.sym}: ${a.kind}`, detail: `${a.text} · ${as}`, href: a.href });
    if (!s.actions.length) out.push({ key: 'a-none', label: s.gaps.length ? 'Nothing new found, but the check was incomplete' : 'Nothing new needed you', detail: as, href: '/' });
  }
  if (hit('euro total', 'book total', 'book value', 'my book', 'whole book')) out.push({ key: 't', label: `Whole book ${eurText(s.total)}`, detail: `last move ${eurText(s.dayEur, true)} · ${as}`, href: '/#home-book' });
  return out;
}

/** The briefing as plain lines (PDF). Every part carries the time it was read. */
export function briefingSections(s: HomeState): Array<{ title: string; note?: string; rows: string[][] }> {
  const big = [...s.positions].sort((a, b) => b.eur - a.eur), prices = (['IN', 'US'] as Mk[]).filter((m) => s.pricesAt[m]).map((m) => `${m === 'IN' ? 'India' : 'USA'} prices ${timeText(s.pricesAt[m])}`).join(' · ');
  const moves = s.positions.filter((p) => p.day != null && Math.abs(p.day) >= 1).sort((a, b) => Math.abs(b.day!) - Math.abs(a.day!)).slice(0, 8);
  return [
    { title: 'Your book', note: prices || 'prices not read', rows: [['Whole book', eurText(s.total)], ['Shares / cash', `${eurText(s.shares)} / ${eurText(s.cash)}`], ['Last move', `${eurText(s.dayEur, true)}${s.dayPct != null ? ` (${s.dayPct.toFixed(2)}%)` : ''}`],
      ['Bad day (1 in 20)', s.badDayEur != null ? eurText(-s.badDayEur) : 'not shown'], ['Independent bets', s.bets != null ? s.bets.toFixed(1) : 'not shown']] },
    { title: 'Needs you', note: `${s.scope === 'BOTH' ? '' : `${s.scope === 'IN' ? 'India' : 'USA'} only · `}read ${timeText(s.actionsAt ?? s.at)}`, rows: s.actions.length ? s.actions.map((a) => [a.sym, a.kind, a.text, a.eur != null ? eurText(a.eur) : '']) : [[s.gaps.length ? 'Nothing new found, but the check was incomplete' : 'Nothing new']] },
    ...(s.openSells.length ? [{ title: 'Older sell signals still open', rows: [[s.openSells.join(', ')]] }] : []),
    { title: 'Next results of your holdings (10 days)', rows: s.next.length ? s.next.map((n) => [n.date, n.sym, n.name || '', n.when || '']) : [['none found']] },
    { title: 'Where the risk sits', rows: s.riskTop.length ? s.riskTop.map((r) => [r.sym, `${r.riskPct.toFixed(1)}% of risk`, `${r.weightPct.toFixed(1)}% of money`]) : [['not shown']] },
    { title: 'Biggest moves in euros', rows: moves.length ? moves.map((p) => [p.sym, eurText(p.day, true), p.chg != null ? `${p.chg > 0 ? '+' : ''}${p.chg.toFixed(1)}%` : '']) : [['none']] },
    { title: 'Largest holdings', rows: big.slice(0, 12).map((p) => [p.sym, eurText(p.eur), s.shares > 0 ? `${((p.eur / s.shares) * 100).toFixed(1)}%` : '']) },
    ...(s.gaps.length || s.unpriced.length ? [{ title: 'Could not be checked', rows: [...s.gaps.map((g) => [g]), ...(s.unpriced.length ? [[`No price: ${s.unpriced.join(', ')}`]] : [])] }] : []),
  ];
}
