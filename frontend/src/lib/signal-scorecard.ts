// zzz1416 — the Home signal scorecard: every signal judged by the same rule (lib/signal-stats). Pure: takes the stored records, gives rows.
import type { SxSummary } from './screener/sell-history';
import type { ShSummary } from './screener/strong-history';
import type { TrSummary } from './eo-track-record';
import type { BoardTrack } from './transformational/track';
import type { SignalStatus } from './signal-stats';

type Mk = 'IN' | 'US';
export interface ScoreRow {
  id: string; name: string; market: Mk; n: number; from: string | null; to: string | null;
  /** middle case after 20 sessions, points against the index (sell rule: what holding on did) */
  mid: number | null; beat: number | null; vs: string;
  /** points better than the comparison group; positive = the signal helped */
  edge: number | null; lo: number | null; hi: number | null; status: SignalStatus; brier: number | null; halfLife: number | null; note: string;
}
const r1 = (v: number) => Math.round(v * 10) / 10;
const sub = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : r1(a - b));

export function scoreRows(x: { sell: Partial<Record<Mk, SxSummary | null>>; strong: Partial<Record<Mk, ShSummary | null>>; grades: Partial<Record<Mk, TrSummary | null>>; board: BoardTrack | null; buy: Partial<Record<Mk, { days: number; from: string | null; to: string | null; a: { n: number; excess: number | null; beat: number | null } | null; d: { excess: number | null } | null } | null>> }): ScoreRow[] {
  const out: ScoreRow[] = [];
  for (const m of ['IN', 'US'] as const) {
    const s = x.sell[m];
    if (s) out.push({ id: `sell-${m}`, name: 'Your sell rule', market: m, n: s.h[20].n, from: s.from, to: s.to, mid: s.h[20].signal, beat: s.lagged == null ? null : 100 - s.lagged, vs: 'the same companies on ordinary days', edge: s.h[20].edge, lo: s.interval?.lo ?? null, hi: s.interval?.hi ?? null, status: s.status, brier: s.brier?.brier ?? null, halfLife: s.halfLife, note: s.verdict });
    const c = x.strong[m], j = s?.strong;
    if (c) out.push({ id: `strong-${m}`, name: 'Strong closes (Stage 2 / 2A)', market: m, n: c.strong['20'].n, from: c.from, to: c.to, mid: c.strong['20'].median, beat: c.strong['20'].beat, vs: 'an ordinary day in the same kind of stock', edge: j?.edge ?? sub(c.strong['20'].median, c.ordinary['20'].median), lo: j?.interval?.lo ?? null, hi: j?.interval?.hi ?? null, status: j?.status ?? 'EARLY', brier: j?.brier?.brier ?? null, halfLife: j?.halfLife ?? null, note: c.verdict });
    const g = x.grades[m];
    if (g) for (const t of ['BLOCKBUSTER', 'STRONG'] as const) { const a = g.byTier[t]?.[20], b = g.byTier.AVOID?.[20]; if (a?.n) out.push({ id: `${t}-${m}`, name: `Earnings grade ${t}`, market: m, n: a.n, from: g.from, to: g.to, mid: a.medEx, beat: a.hit, vs: 'companies graded AVOID', edge: sub(a.medEx, b?.medEx), lo: null, hi: null, status: 'EARLY', brier: null, halfLife: null, note: 'One to two results seasons so far. A year of them is needed before luck can be told from skill.' }); }
    const t = x.board?.markets.find((q) => q.market === m), hi = t?.bands.find((b) => b.band === 'HIGH'), lo = t?.bands.find((b) => b.band === 'LOW');
    if (t?.n) out.push({ id: `tg-${m}`, name: 'Transformational Gainers, score 65+', market: m, n: hi?.n ?? 0, from: null, to: x.board!.at.slice(0, 10), mid: hi?.excess ?? null, beat: hi?.beat ?? null, vs: 'scores under 45', edge: sub(hi?.excess, lo?.excess), lo: null, hi: null, status: 'EARLY', brier: null, halfLife: null, note: `Measured from the day a company appeared, not after a fixed 20 sessions. ${t.verdict}` });
    const b = x.buy[m];
    if (b?.a) out.push({ id: `buy-${m}`, name: 'Command Center buy score A', market: m, n: b.a.n, from: b.from, to: b.to, mid: b.a.excess == null ? null : r1(b.a.excess), beat: b.a.beat == null ? null : Math.round(b.a.beat), vs: 'grade D, 5 sessions', edge: sub(b.a.excess, b.d?.excess), lo: null, hi: null, status: 'EARLY', brier: null, halfLife: null, note: `Recorded on ${b.days} evenings so far, judged after 5 sessions against the middle company of the same day.` });
  }
  return out;
}

// ── links between companies that a document states ──
export interface DocLink { holding: string; other: string; name: string; line: string; date: string | null; tool: string }
const TIE_RE = /\b(customers?|clients?|suppl(?:y|ies|ied|ier|iers)|vendor|orders? (?:from|by|received|worth)|contract (?:from|with)|joint venture|JV with|subsidiary|promoter|partner(?:ship)?|agreement with|off-?take|tie-?up)\b/i;
const TAIL_RE = /\b(limited|ltd|inc|corp|corporation|company|co|plc|the|holdings?|group|india|industries|technologies)\b\.?/gi;
/** Only a name that cannot be an ordinary word: two or more distinctive words, matched whole. */
export function nameKey(name: string): string | null {
  let full = name.replace(/&amp;/g, '&').replace(/\b(limited|ltd|inc|corp|plc)\b\.?.*$/i, '').replace(/[^A-Za-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
  while (full.split(' ').length > 2 && /\s(company|co|corporation|enterprises|holdings?|group)$/i.test(full)) full = full.replace(/\s\S+$/, '');   // documents write "Tata Power", not "Tata Power Company"
  const own = full.replace(TAIL_RE, ' ').split(/\s+/).filter((w) => w.length > 2);
  return full.split(' ').length >= 2 && own.length >= 1 && full.length >= 9 ? full.toLowerCase() : null;
}
/** Large customers and partners documents call by a short name. Matched with their capitals, so an ordinary word is never one. */
const KNOWN: ReadonlyArray<[string, RegExp]> = ([
  ['Indian Railways', 'Indian Railways'], ['NTPC', 'NTPC'], ['ONGC', 'ONGC'], ['Indian Oil', 'Indian Oil|IOCL'], ['BHEL', 'BHEL'], ['Hindustan Aeronautics', 'HAL'], ['Bharat Electronics', 'BEL'], ['Power Grid', 'PGCIL|Power ?Grid'], ['DRDO', 'DRDO'], ['ISRO', 'ISRO'],
  ['Larsen & Toubro', 'L&T|Larsen (?:&|and) Toubro'], ['Tata Motors', 'Tata Motors'], ['Maruti Suzuki', 'Maruti'], ['Mahindra', 'M&M|Mahindra (?:&|and) Mahindra'], ['Reliance Industries', 'RIL|Reliance Industries'],
  ['Microsoft', 'Microsoft'], ['Amazon', 'Amazon|AWS'], ['Google', 'Google'], ['Meta Platforms', 'Meta Platforms'], ['NVIDIA', 'NVIDIA|Nvidia'], ['Oracle', 'Oracle'], ['Broadcom', 'Broadcom'], ['TSMC', 'TSMC'], ['Intel', 'Intel'], ['Samsung', 'Samsung'], ['Micron', 'Micron'], ['Boeing', 'Boeing'], ['Airbus', 'Airbus'], ['Lockheed Martin', 'Lockheed Martin'], ['Northrop Grumman', 'Northrop Grumman'], ['Raytheon (RTX)', 'RTX|Raytheon'], ['GE Vernova', 'GE Vernova'], ['Siemens', 'Siemens'], ['Caterpillar', 'Caterpillar'], ['NASA', 'NASA'], ['U.S. Space Force', 'Space Force'], ['U.S. Army', 'U\\.?S\\.? Army'], ['OpenAI', 'OpenAI'],
] as Array<[string, string]>).map(([n, r]) => [n, new RegExp(`(?<![A-Za-z&])(?:${r})(?![A-Za-z&])`)]);

/** The sentence without the SEC cover text a press release starts with ("EX-99.1 2 file.htm … FOR IMMEDIATE RELEASE"). */
export function quoteLine(line: string): string {
  let t = line.replace(/\s+/g, ' ').trim();
  if (/^(?:EX-\d|Exhibit \d)/i.test(t)) t = t.replace(/^.{0,160}?FOR IMMEDIATE RELEASE:?\s*/i, '').replace(/^(?:(?:EX-|Exhibit )[\d.]+\s*|\d+\s+\S+\.html?\s*)+/i, '');
  return t.length <= 260 ? t : `${t.slice(0, 259).replace(/\s+\S*$/, '')}…`;
}

/** A sentence of one company that names another and says how they are tied. `names` = every listed company of the market. */
export function docLinks(by: Record<string, ReadonlyArray<{ line: string; date?: string | null; tool?: string }>>, names: ReadonlyMap<string, string>, holdings: ReadonlySet<string>): DocLink[] {
  const keys = [...names].map(([t, n]) => ({ t, n, k: nameKey(n) })).filter((x): x is { t: string; n: string; k: string } => !!x.k);
  // looked up by first word: one pass over the words of a sentence instead of 2,600 names tried on every sentence
  const byWord = new Map<string, typeof keys>(); for (const x of keys) { const w = x.k.split(' ')[0], a = byWord.get(w); if (a) a.push(x); else byWord.set(w, [x]); }
  const out = new Map<string, DocLink>();
  for (const [t, lines] of Object.entries(by)) for (const e of lines) {
    if (!TIE_RE.test(e.line)) continue;
    if (holdings.has(t)) for (const [n, re] of KNOWN) if (re.test(e.line) && !(names.get(t) ?? '').toLowerCase().includes(n.toLowerCase().split(' ')[0])) out.set(`${t}|${n}`, { holding: t, other: n, name: n, line: quoteLine(e.line), date: e.date ?? null, tool: e.tool ?? 'document' });
    const text = ` ${e.line.replace(/[^A-Za-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').toLowerCase()} `;
    const heldT = holdings.has(t);
    for (const w of new Set(text.split(' '))) for (const x of byWord.get(w) ?? []) {
      if (x.t === t || (!heldT && !holdings.has(x.t)) || !text.includes(` ${x.k} `)) continue;
      const own = nameKey(names.get(t) ?? ''); if (own && (own.includes(x.k) || x.k.includes(own))) continue;   // same family name
      const holding = holdings.has(t) ? t : x.t, other = holding === t ? x.t : t;
      out.set(`${holding}|${other}`, { holding, other, name: names.get(other) ?? other, line: quoteLine(e.line), date: e.date ?? null, tool: e.tool ?? 'document' });
    }
  }
  return [...out.values()];
}
