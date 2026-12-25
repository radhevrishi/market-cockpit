// zzz1463 — CHECK BEFORE A BUY (pure): what one more purchase does to the real book, and how big it may sensibly be.
//   • Usual size    the amount at which this share carries the risk of an average holding (risk share = 100 ÷ number of holdings, the
//                   risk share of lib/home-risk over the same year), never more than twice the middle holding.
//   • Most          the smallest of four lines, each solved for new money a with V = value of all holdings, h = what is held already:
//                     one name     (h + a) ÷ (V + a) ≤ 10%              sector      (S + a) ÷ (V + a) ≤ 30%
//                     fall         (h + a) × fall ≤ 0.5% of V           trading     (h + a) ≤ 5 days × 10% of an average day
//                   fall = distance to the owner's sell line, at least one ordinary two-week swing (daily swing × √10) and at least 5%.
//   • Moves like    correlation of two-day moves in euros over a year. A WARNING, never a limit: tested on the owner's 74 names (25 Dec
//                   2026, year against next year) an India pair at 0.5–0.6 was 0.31 a year later, a US pair 0.52. How much a share swings
//                   did carry over (0.62 India, 0.78 USA), which is why the size rests on it.
// A figure that is not known is named in `unknown`; without the risk read the answer is "partly", never "fits".
import { addRisk, alignedReturns, corrOf, cov, RISK_MIN_SESSIONS, twoDay, type AddRead, type Mk, type RiskBasis, type Series } from './home-risk';
import { LIMITS } from './command-center/control';

export const BUY_LINES = { name: LIMITS.name, sector: LIMITS.sector, lossPct: 0.5, minStopPct: 5, days: 5, ofDay: 0.1, alike: 0.6, usualTimes: 1.5, least: 100 } as const;
export type BuyState = 'fits' | 'large' | 'over' | 'full' | 'rule' | 'partly';
export type LimitId = 'name' | 'sector' | 'stop' | 'trading';
export interface BuyLimit { id: LimitId; /** most new money, euros (0 = none) */ maxEur: number; text: string }
export interface BuyHolding { key: string; market: Mk; valueEur: number; sector: string | null }
export interface BuyInput {
  key: string; market: Mk; amount: number;
  book: readonly BuyHolding[]; basis: RiskBasis | null; hist: Series | null;
  sector: string | null; /** average day's trading in euros */ dayEur: number | null;
  /** the owner's sell line: distance of the price above it in %, negative = under it */
  stop: { pct: number; line: string; exit: boolean } | null;
}
export interface BuyCheck {
  key: string; market: Mk; amount: number; state: BuyState;
  heldEur: number; maxEur: number | null; usualEur: number | null; middleEur: number;
  limits: BuyLimit[]; /** the line that decides the most */ by: LimitId | null;
  name: { before: number; after: number };
  sector: { label: string; before: number; after: number; names: string[] } | null;
  risk: AddRead | null; alike: Array<{ key: string; market: Mk; corr: number; pct: number }>;
  /** the fall that is counted with, %, and what it would cost with this purchase */ fallPct: number | null; lossEur: number | null; warnings: string[]; unknown: string[];
}

/** New money that brings a part P of a total V to the share s (0–1); below zero = already over. */
const room = (P: number, V: number, s: number) => (s * V - P) / (1 - s);
const down = (v: number) => (v <= 0 ? 0 : v >= 1000 ? Math.floor(v / 100) * 100 : Math.floor(v / 10) * 10);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : 0; };
const p1 = (v: number) => `${v.toFixed(1)}%`;

/** Euro returns of the candidate on the book's own calendar, only the days it traded. */
function candidate(b: RiskBasis, market: Mk, hist: Series | null): { at: number[]; X: number[] } | null {
  if (!hist?.c.length || hist.d[hist.d.length - 1] < b.cal[Math.max(0, b.cal.length - 10)]) return null;
  const own = alignedReturns(hist, b.cal), at = b.cal.map((d, i) => (own.has(d) ? i : -1)).filter((i) => i >= 0);
  if (at.length < RISK_MIN_SESSIONS) return null;
  return { at, X: at.map((i) => (1 + own.get(b.cal[i])!) * (1 + (b.fx[market].get(b.cal[i]) ?? 0)) - 1) };
}
/** Total position (euros) at which the share carries `share` (0–1) of the whole book's variance; `cap` when it never gets there. */
export function sizeForRisk(X: readonly number[], rest: readonly number[], share: number, cap: number): number {
  const of = (v: number) => { const N = X.map((x) => v * x), P = N.map((x, i) => x + rest[i]), w = cov(P, P); return w > 0 ? cov(N, P) / w : 0; };
  if (of(cap) <= share) return cap;
  let lo = 0, hi = cap; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (of(m) > share) hi = m; else lo = m; }
  return lo;
}

export function checkBuy(x: BuyInput): BuyCheck {
  const L = BUY_LINES, book = x.book.filter((h) => h.valueEur > 0), V = book.reduce((a, h) => a + h.valueEur, 0), a = x.amount;
  const same = (h: { key: string; market: Mk }) => h.key === x.key && h.market === x.market, held = book.filter(same).reduce((s, h) => s + h.valueEur, 0);
  const middle = median(book.filter((h) => !same(h)).map((h) => h.valueEur)), limits: BuyLimit[] = [], warnings: string[] = [], unknown: string[] = [];
  const put = (id: LimitId, v: number, text: string) => limits.push({ id, maxEur: down(v), text });
  put('name', room(held, V, L.name / 100), `one company stays under ${L.name}% of the book`);

  let sector: BuyCheck['sector'] = null;
  if (x.sector) {
    const peers = book.filter((h) => h.sector === x.sector), S = peers.reduce((s, h) => s + h.valueEur, 0) + (held && !peers.some(same) ? held : 0);
    sector = { label: x.sector, before: (S / V) * 100, after: ((S + a) / (V + a)) * 100, names: peers.filter((h) => !same(h)).sort((p, q) => q.valueEur - p.valueEur).map((h) => h.key) };
    put('sector', room(S, V, L.sector / 100), `${x.sector} stays under ${L.sector}% of the book`);
  } else unknown.push('sector');

  const b = x.basis, c = b ? candidate(b, x.market, x.hist) : null;
  // how far it can fall: to the sell line, but never less than an ordinary two-week swing (a line just under the price is jumped over)
  const swing = c ? Math.max(L.minStopPct, Math.sqrt(cov(c.X, c.X)) * Math.sqrt(10) * 100) : null, under = !!x.stop && (x.stop.exit || x.stop.pct <= 0);
  const toLine = x.stop && !under ? (x.stop.pct / (100 + x.stop.pct)) * 100 : null, fallPct = toLine == null && swing == null ? null : Math.max(toLine ?? 0, swing ?? L.minStopPct);
  if (!x.stop) unknown.push('sell line');
  else if (under) warnings.push(x.stop.exit ? `Your sell rule says out: the price closed under its ${x.stop.line} line.` : `The price is ${p1(-x.stop.pct)} under its ${x.stop.line} line, the line of your sell rule.`);
  const lossEur = fallPct == null ? null : (held + a) * (fallPct / 100);
  if (fallPct != null) put('stop', (V * L.lossPct) / fallPct - held, `a fall of ${fallPct.toFixed(0)}% (${toLine != null && toLine >= fallPct ? 'to your sell line' : 'an ordinary two-week swing'}) costs at most ${L.lossPct}% of the book`);
  if (x.dayEur != null && x.dayEur > 0) put('trading', x.dayEur * L.ofDay * L.days - held, `you can sell all of it within ${L.days} days without moving the price much`);
  else unknown.push('daily trading');

  let risk: AddRead | null = null, usual: number | null = null, alike: BuyCheck['alike'] = [];
  if (b) risk = addRisk(b, { key: x.key, market: x.market, hist: x.hist }, a);
  if (b && c) {
    const rest = c.at.map((i) => b.rows.reduce((s, h) => s + (same(h) ? 0 : h.valueEur * h.r[i]), 0)), n = Math.max(1, b.rows.filter((h) => !same(h)).length + 1);
    const total = sizeForRisk(c.X, rest, 1 / n, Math.max(2 * middle, 1)); usual = down(total - held);
    const X2 = twoDay(c.X);
    alike = b.rows.filter((h) => !same(h)).map((h) => ({ key: h.key, market: h.market, corr: Math.round(corrOf(X2, twoDay(c.at.map((i) => h.r[i]))) * 100) / 100, pct: (h.valueEur / V) * 100 })).sort((p, q) => q.corr - p.corr).slice(0, 3);
    const close = alike.filter((h) => h.corr >= L.alike);
    if (close.length) warnings.push(`It has moved much like ${close.map((h) => h.key).join(', ')} over the past year, so it adds less spread than a different share would.`);
  } else unknown.push('risk');
  const by = [...limits].sort((p, q) => p.maxEur - q.maxEur)[0], max = by.maxEur, most = usual == null ? null : Math.min(usual, max);
  if (sector && sector.before <= L.sector && sector.after > L.sector) warnings.push(`${sector.label} would pass ${L.sector}% of the book.`);
  const state: BuyState = x.stop?.exit ? 'rule' : max < L.least ? 'full' : a > max ? 'over' : unknown.length ? 'partly' : a > Math.max(L.least, most! * L.usualTimes) ? 'large' : 'fits';
  return { key: x.key, market: x.market, amount: a, state, heldEur: held, maxEur: max, usualEur: most, middleEur: middle, limits, by: by.id, name: { before: V ? (held / V) * 100 : 0, after: ((held + a) / (V + a)) * 100 }, sector, risk, alike, fallPct, lossEur, warnings, unknown };
}

const eur = (v: number) => `€${Math.round(v).toLocaleString('en-GB')}`;
/** The answer in one line. Never a call to buy: it speaks about size and risk only. */
export function buyLine(c: BuyCheck): { word: string; text: string; tone: 'good' | 'warn' | 'bad' } {
  const why = c.limits.find((l) => l.id === c.by)?.text ?? '', most = c.maxEur ?? 0, usual = c.usualEur, held = c.heldEur > 0 ? 'more ' : '';
  if (c.state === 'full') return { word: 'No room', tone: 'bad', text: `There is no room for ${held || 'any '}of it, so that ${why}.` };
  if (c.state === 'over') return { word: 'Too big', tone: 'bad', text: `At most ${eur(most)} ${held}so that ${why}.` };
  if (c.state === 'rule') return { word: 'Against your sell rule', tone: 'bad', text: `Your own rule would sell this share now.${most >= BUY_LINES.least ? ` The size limits alone would allow ${eur(most)}${held ? ' more' : ''}.` : ''}` };
  const typical = usual == null ? '' : usual < BUY_LINES.least ? 'You already hold as much risk in it as in an average holding. ' : `${eur(usual)} ${held}carries the risk of an average holding of yours. `;
  if (c.state === 'large') return { word: 'Bigger than usual', tone: 'warn', text: `${typical}The most is ${eur(most)}${held ? ' more' : ''}.` };
  if (c.state === 'partly') return { word: 'Only partly checked', tone: 'warn', text: `Not known: ${c.unknown.join(', ')}. The other lines allow at most ${eur(most)}.` };
  return { word: 'Fits your book', tone: 'good', text: `${typical}The most is ${eur(most)}${held ? ' more' : ''}.` };
}
