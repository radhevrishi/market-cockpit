// zzz1310d — ANCHORED VWAP from daily bars: "IPO VWAP" (anchored on the listing day) and "Earnings VWAP" (anchored on the
// session that first traded on the latest results). Pure, no network — used by the screener build (lib/screener/pine.ts
// techEntry), Company Lab, the Entry Desk and the /charts indicators.
//
// The maths (TradingView's anchored VWAP, source hlc3):
//   typical price  = (high + low + close) ÷ 3
//   VWAP           = Σ(typical × volume) ÷ Σ volume, from the anchor bar to this bar
//   band (k σ)     = VWAP ± k × √( Σ(volume × typical²) ÷ Σ volume − VWAP² )   (volume-weighted standard deviation)
// A bar with no volume adds nothing. While no volume has traded since the anchor the VWAP is not known (null).
//
// Anchors:
//   • IPO: the first bar of the series — only when the series really starts at the listing (Yahoo's first-trade date within 10
//     days of the first bar). When the history is cut (the company listed before the data starts) there is no IPO anchor; the
//     chart may still draw "from the first bar in the data", labelled so.
//   • Earnings: the most recent results date. Released before / during the session → that session; after the close → the next
//     session. Most of our sources give the date but not the time: then the bar with the larger volume of the results day and
//     the next session is taken (the session the market reacted in). A results date on a holiday / weekend → the next session.
//   • No results date known: an ESTIMATE — the latest gap (open 4%+ from the previous close, or close 6%+) on 2.5× the
//     50-session average volume within the last ~70 sessions. Always labelled "estimated".

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY = 86_400_000;
const isoDays = (iso: string): number => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);

export interface VwapBars { d: readonly string[]; h: readonly number[]; l: readonly number[]; c: readonly number[]; v: readonly number[]; o?: readonly number[] }

/** VWAP and its volume-weighted standard deviation for every bar from `from` on (null before `from` and while no volume). */
export function anchoredVwapSeries(b: Pick<VwapBars, 'h' | 'l' | 'c' | 'v'>, from: number): { vwap: (number | null)[]; sd: (number | null)[] } {
  const n = b.c.length;
  const vwap: (number | null)[] = new Array(n).fill(null), sd: (number | null)[] = new Array(n).fill(null);
  if (!(from >= 0) || from >= n) return { vwap, sd };
  let pv = 0, pv2 = 0, vol = 0;
  for (let i = Math.floor(from); i < n; i++) {
    const h = b.h[i], l = b.l[i], c = b.c[i], v = b.v[i];
    if (fin(c) && fin(v) && v > 0) {
      const tp = ((fin(h) ? h : c) + (fin(l) ? l : c) + c) / 3;
      pv += tp * v; pv2 += tp * tp * v; vol += v;
    }
    if (vol > 0) {
      const m = pv / vol;
      vwap[i] = m;
      sd[i] = Math.sqrt(Math.max(0, pv2 / vol - m * m));
    }
  }
  return { vwap, sd };
}
/** The last VWAP value (and σ) from `from`; null when nothing traded since. */
export function anchoredVwapLast(b: Pick<VwapBars, 'h' | 'l' | 'c' | 'v'>, from: number): { vwap: number; sd: number } | null {
  const s = anchoredVwapSeries(b, from);
  const n = b.c.length;
  return n && s.vwap[n - 1] != null ? { vwap: s.vwap[n - 1] as number, sd: s.sd[n - 1] as number } : null;
}
/** Price vs VWAP, % (2 decimals); null when either is missing. */
export const pctFromVwap = (px: number | null | undefined, vwap: number | null | undefined): number | null =>
  fin(px) && fin(vwap) && vwap > 0 ? Math.round((px / vwap - 1) * 10000) / 100 : null;

// ── IPO anchor ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type IpoAnchor =
  | { kind: 'ipo'; i: 0; date: string }                 // the series starts at the listing
  | { kind: 'before'; firstBar: string; listed: string | null };   // listed before the data starts (or the start is not the listing)
/** `firstTrade` = Yahoo's first-trade (listing) date, ISO; `historyFrom` = the first day the history was asked for (to tell a
 *  series that starts late because the company listed late from one cut by the request). */
export function ipoAnchor(d: readonly string[], firstTrade: string | null | undefined, historyFrom?: string | null): IpoAnchor | null {
  if (!d.length) return null;
  const d0 = d[0];
  if (firstTrade && /^\d{4}-\d{2}-\d{2}/.test(firstTrade)) {
    const gap = isoDays(d0) - isoDays(firstTrade);
    return gap <= 10 && gap >= -3 ? { kind: 'ipo', i: 0, date: d0 } : { kind: 'before', firstBar: d0, listed: firstTrade.slice(0, 10) };
  }
  // no listing date given: the first bar counts as the listing only when the history starts well after the window asked for
  if (historyFrom && isoDays(d0) - isoDays(historyFrom) > 30) return { kind: 'ipo', i: 0, date: d0 };
  return { kind: 'before', firstBar: d0, listed: null };
}

// ── earnings anchor ────────────────────────────────────────────────────────────────────────────────────────────────────
export type ResultsTiming = 'pre' | 'during' | 'post';
/** Where a results date came from: EO = Earnings Opportunities (exchange / SEC filing date), screener.in = the results
 *  announcement on screener.in, seen = the day the new quarter first appeared in our weekly read (approximate), manual = set on
 *  the chart by the owner. */
export type ResultsSrc = 'EO' | 'screener.in' | 'seen' | 'manual';
export interface ResultsDate { date: string; src: ResultsSrc; timing?: ResultsTiming | null }
/** How the anchor bar was chosen. */
export type ErnHow = 'date' | 'next' | 'vol' | 'est';
export interface ErnAnchor { i: number; date: string; results: string | null; src: ResultsSrc | 'est'; how: ErnHow }

/** Index of the first bar dated on or after `iso` (-1 = none). */
function firstOnOrAfter(d: readonly string[], iso: string): number {
  let lo = 0, hi = d.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] >= iso) { ans = m; hi = m - 1; } else lo = m + 1; }
  return ans;
}

/** The anchor bar for a KNOWN results date (null when the date is after the last bar — the market has not traded on it yet, or
 *  an after-close release whose next session has not come). */
export function earningsAnchorFromDate(b: Pick<VwapBars, 'd' | 'v'>, r: ResultsDate): ErnAnchor | null {
  const date = r.date.slice(0, 10);
  const i0 = firstOnOrAfter(b.d, date);
  if (i0 < 0) return null;
  const base = { results: date, src: r.src } as const;
  if (b.d[i0] !== date) return { ...base, i: i0, date: b.d[i0], how: 'next' };   // released on a day without a session
  if (r.timing === 'post') return i0 + 1 < b.d.length ? { ...base, i: i0 + 1, date: b.d[i0 + 1], how: 'next' } : null;
  if (r.timing === 'pre' || r.timing === 'during' || r.src === 'manual') return { ...base, i: i0, date, how: 'date' };
  // time of day not known: the session that reacted (the larger volume of the results day and the next session)
  if (i0 + 1 < b.d.length && fin(b.v[i0 + 1]) && fin(b.v[i0]) && b.v[i0 + 1] > b.v[i0]) return { ...base, i: i0 + 1, date: b.d[i0 + 1], how: 'vol' };
  return { ...base, i: i0, date, how: 'date' };
}

/** ESTIMATE of the latest results session from price and volume alone: the newest bar within the last `lookback` sessions
 *  (optionally only between `from` and `to`, ISO) that gapped 4%+ at the open (or moved 6%+ close to close) on at least 2.5×
 *  the average volume of the 50 sessions before it (20 at least). Null when there is none. */
export function estimateResultsBar(b: VwapBars, opts: { lookback?: number; from?: string; to?: string } = {}): number | null {
  const n = b.c.length;
  const stop = Math.max(1, n - (opts.lookback ?? 70));
  for (let k = n - 1; k >= stop; k--) {
    if (opts.to && b.d[k] > opts.to) continue;
    if (opts.from && b.d[k] < opts.from) break;
    const pc = b.c[k - 1];
    if (!(pc > 0)) continue;
    const gap = b.o && fin(b.o[k]) && b.o[k] > 0 ? Math.abs(b.o[k] / pc - 1) : 0;
    const move = Math.abs(b.c[k] / pc - 1);
    if (gap < 0.04 && move < 0.06) continue;
    const s = Math.max(0, k - 50);
    if (k - s < 20) continue;
    let sum = 0;
    for (let j = s; j < k; j++) sum += fin(b.v[j]) ? b.v[j] : 0;
    const avg = sum / (k - s);
    if (avg > 0 && b.v[k] >= 2.5 * avg) return k;
  }
  return null;
}

/** The Earnings VWAP anchor: the known results date (newest first) when it is within `maxAgeDays` of the last bar, else the
 *  estimate. A date only "seen in our weekly read" is approximate: a reaction bar in the 12 days up to it wins over it. */
export function earningsAnchor(b: VwapBars, known: ResultsDate | null | undefined, opts: { maxAgeDays?: number } = {}): ErnAnchor | null {
  const n = b.d.length;
  if (!n) return null;
  const lastDays = isoDays(b.d[n - 1]);
  if (known?.date && /^\d{4}-\d{2}-\d{2}/.test(known.date) && lastDays - isoDays(known.date) <= (opts.maxAgeDays ?? 200)) {
    if (known.src === 'seen') {
      const from = new Date((isoDays(known.date) - 12) * DAY).toISOString().slice(0, 10);
      const k = estimateResultsBar(b, { lookback: 120, from, to: known.date.slice(0, 10) });
      if (k != null) return { i: k, date: b.d[k], results: known.date.slice(0, 10), src: 'seen', how: 'vol' };
    }
    const a = earningsAnchorFromDate(b, known);
    if (a) return a;
  }
  const k = estimateResultsBar(b);
  return k == null ? null : { i: k, date: b.d[k], results: null, src: 'est', how: 'est' };
}

/** Pick the newest results date from several sources (each may be missing). On the same day the more exact source is kept. */
export function newestResultsDate(list: ReadonlyArray<ResultsDate | null | undefined>): ResultsDate | null {
  const rank: Record<ResultsSrc, number> = { manual: 4, EO: 3, 'screener.in': 2, seen: 1 };
  let best: ResultsDate | null = null;
  for (const r of list) {
    if (!r?.date || !/^\d{4}-\d{2}-\d{2}/.test(r.date)) continue;
    const x = { ...r, date: r.date.slice(0, 10) };
    if (!best || x.date > best.date || (x.date === best.date && rank[x.src] > rank[best.src])) best = x;
  }
  // zzz1311 — the graded results filing (EO) is the results date. A newer date from a weaker source (screener.in's announcement
  // list also carries results newspaper notices, investor meets …) wins only when it is a new quarter: 45+ days after the EO date.
  const eo = list.filter((r): r is ResultsDate => !!r?.date && r.src === 'EO').map((r) => ({ ...r, date: r.date.slice(0, 10) })).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (best && eo && best.src !== 'EO' && best.src !== 'manual' && (Date.parse(best.date) - Date.parse(eo.date)) / 86_400_000 < 45) return eo;
  return best;
}

// ── hold / reclaim reading ─────────────────────────────────────────────────────────────────────────────────────────────
/** H = above every close since the anchor · R = above now after closing below (reclaimed) · L = below now after closing above
 *  (lost) · B = below every close since the anchor. `ago` = sessions since the last cross (null for H / B). */
export type VwapState = 'H' | 'R' | 'L' | 'B';
export function vwapState(c: readonly number[], vwap: readonly (number | null)[], from: number): { st: VwapState; ago: number | null } | null {
  const n = c.length;
  if (!(from >= 0) || from >= n || vwap[n - 1] == null) return null;
  const above = (i: number) => c[i] >= (vwap[i] as number);
  const now = above(n - 1);
  let last = -1;
  for (let i = n - 2; i >= from; i--) { if (vwap[i] != null && above(i) !== now) { last = i; break; } }
  if (last < 0) return { st: now ? 'H' : 'B', ago: null };
  return { st: now ? 'R' : 'L', ago: n - 1 - last };
}
/** The plain-English note for the Earnings VWAP state. */
export function ernVwapNote(st: VwapState | null | undefined, ago?: number | null): string | null {
  const s = ago === 0 ? 'today' : ago != null && ago > 0 ? `${ago} session${ago === 1 ? '' : 's'} ago` : '';
  switch (st) {
    case 'H': return 'Above the Earnings VWAP on every close since results — buyers since results are in profit';
    case 'R': return `Back above the Earnings VWAP${s ? ` (reclaimed ${s})` : ''} — buyers since results are back in profit`;
    case 'L': return `Fell below the Earnings VWAP${s ? ` ${s}` : ''} — buyers since results are now at a loss`;
    case 'B': return 'Below the Earnings VWAP since results — buyers since results are at a loss';
    default: return null;
  }
}
/** Short words for where a results date came from and how the anchor bar was picked. */
export function ernSourceText(src: ResultsSrc | 'est' | string | null | undefined, how?: ErnHow | string | null): string {
  const s = src === 'EO' ? 'results filing (Earnings Opportunities)' : src === 'screener.in' ? 'results announcement (screener.in)' : src === 'seen' ? 'approximate results date (first seen in our weekly read)' : src === 'manual' ? 'set by you on the chart' : src === 'est' ? 'ESTIMATED from a gap on heavy volume — no results date known' : 'not known';
  const h = how === 'next' ? ' · anchored on the next session (released after the close or on a day without trading)' : how === 'vol' ? ' · time of release not known: anchored on the session with the larger volume' : '';
  return s + (src === 'est' ? '' : h);
}

// ── what the screener keeps per company ────────────────────────────────────────────────────────────────────────────────
/** Fields kept with the price figures (tech store) and copied to the screener row. Dates are days since 1970 (like ipoD). */
export interface VwapFigures {
  avwapIpo?: number | null; avwapIpoD?: number | null;
  /** 'ipo' = anchored on the listing day · 'before' = listed before the price data starts (no IPO VWAP) · 'none' = no volume */
  avwapIpoSt?: 'ipo' | 'before' | 'none';
  avwapErn?: number | null; avwapErnD?: number | null; avwapErnR?: number | null;
  avwapErnSrc?: ResultsSrc | 'est' | null; avwapErnHow?: ErnHow | null;
  avwapErnSt?: VwapState | null; avwapErnX?: number | null;
}
export const VWAP_ROW_KEYS = ['avwapIpo', 'avwapIpoD', 'avwapIpoSt', 'avwapErn', 'avwapErnD', 'avwapErnR', 'avwapErnSrc', 'avwapErnHow', 'avwapErnSt', 'avwapErnX'] as const;
const p12 = (v: number) => Number(v.toPrecision(12));
/** Both anchored VWAPs from one company's daily bars (oldest first; the full history held). */
export function vwapFigures(b: VwapBars, firstTrade: string | null, known: ResultsDate | null, historyFrom?: string | null): VwapFigures {
  const out: VwapFigures = {};
  const n = b.c.length;
  if (!n) return out;
  const ipo = ipoAnchor(b.d, firstTrade, historyFrom);
  if (ipo?.kind === 'ipo') {
    const last = anchoredVwapLast(b, 0);
    if (last) { out.avwapIpo = p12(last.vwap); out.avwapIpoD = isoDays(ipo.date); out.avwapIpoSt = 'ipo'; }
    else out.avwapIpoSt = 'none';
  } else if (ipo) out.avwapIpoSt = 'before';
  const a = earningsAnchor(b, known);
  if (a) {
    const s = anchoredVwapSeries(b, a.i);
    const v = s.vwap[n - 1];
    if (v != null) {
      const st = vwapState(b.c, s.vwap, a.i);
      Object.assign(out, {
        avwapErn: p12(v), avwapErnD: isoDays(a.date), avwapErnR: a.results ? isoDays(a.results) : null, avwapErnSrc: a.src, avwapErnHow: a.how,
        avwapErnSt: st?.st ?? null, avwapErnX: st?.ago ?? null,
      });
    }
  }
  return out;
}
/** The two "% from" figures for a row, against the row's own price. */
export function vwapPcts(px: number | null | undefined, f: Pick<VwapFigures, 'avwapIpo' | 'avwapErn'>): { pctFromIpoVwap: number | null; pctFromErnVwap: number | null } {
  return { pctFromIpoVwap: pctFromVwap(px, f.avwapIpo), pctFromErnVwap: pctFromVwap(px, f.avwapErn) };
}
/** Days since 1970 → ISO date ('' when missing). */
export const isoOfDays = (d: number | null | undefined): string => (fin(d) ? new Date(d * DAY).toISOString().slice(0, 10) : '');

/** zzz1310d — the screener-row fields from a stored tech entry, the "% from" figures against the row's own price. Nothing when the
 *  entry was read before the anchored VWAP existed (blank = not known, never 0). */
export function vwapRowFields(tf: VwapFigures | null | undefined, px: number | null | undefined): Record<string, unknown> {
  if (!tf || (tf.avwapIpoSt == null && tf.avwapErn == null)) return {};
  const out: Record<string, unknown> = {};
  for (const k of VWAP_ROW_KEYS) { const v = (tf as any)[k]; if (v != null) out[k] = v; }
  const p = vwapPcts(px, tf);
  if (p.pctFromIpoVwap != null) out.pctFromIpoVwap = p.pctFromIpoVwap;
  if (p.pctFromErnVwap != null) out.pctFromErnVwap = p.pctFromErnVwap;
  return out;
}

/** zzz1310d — the hold / reclaim note against a LIVE price: the stored state was read on the last close, so a price that crossed the
 *  Earnings VWAP since then is said as such. */
export function liveErnNote(pct: number | null | undefined, st: VwapState | null | undefined, ago?: number | null): string | null {
  if (!fin(pct)) return null;
  const aboveNow = pct >= 0;
  const storedAbove = st === 'H' || st === 'R' ? true : st === 'L' || st === 'B' ? false : null;
  if (storedAbove != null && storedAbove !== aboveNow) return aboveNow ? 'Back above the Earnings VWAP today — buyers since results are back in profit' : 'Slipped below the Earnings VWAP today — buyers since results are now at a loss';
  if (st) return ernVwapNote(st, ago);
  return aboveNow ? 'Above the Earnings VWAP — buyers since results are in profit' : 'Below the Earnings VWAP — buyers since results are at a loss';
}

/** zzz1310d — one company's anchored-VWAP read for a page (Company Lab): values, anchors, % from each and the plain notes. */
export interface VwapSummary {
  ipo: number | null; ipoAt: string | null; ipoPct: number | null;
  ipoNote: string;              // 'from the listing day …' / 'listed before the price data starts (…)' / 'no volume data'
  ern: number | null; ernAt: string | null; ernPct: number | null; ernResults: string | null;
  ernSrc: ResultsSrc | 'est' | null; ernSource: string; ernNote: string | null;
}
export function vwapSummary(b: VwapBars, firstTrade: string | null, known: ResultsDate | null, px: number | null, historyFrom?: string | null): VwapSummary {
  const f = vwapFigures(b, firstTrade, known, historyFrom);
  const ipo = ipoAnchor(b.d, firstTrade, historyFrom);
  const ipoNote = f.avwapIpoSt === 'ipo' ? `from the listing day ${isoOfDays(f.avwapIpoD)}`
    : ipo?.kind === 'before' ? `listed before the price data starts (${ipo.firstBar})${ipo.listed ? ` — listing ${ipo.listed}` : ''}` : f.avwapIpoSt === 'none' ? 'no volume data' : 'not known';
  const p = vwapPcts(px ?? (b.c.length ? b.c[b.c.length - 1] : null), f);
  return {
    ipo: f.avwapIpo ?? null, ipoAt: f.avwapIpoD != null ? isoOfDays(f.avwapIpoD) : null, ipoPct: p.pctFromIpoVwap, ipoNote,
    ern: f.avwapErn ?? null, ernAt: f.avwapErnD != null ? isoOfDays(f.avwapErnD) : null, ernPct: p.pctFromErnVwap,
    ernResults: f.avwapErnR != null ? isoOfDays(f.avwapErnR) : null, ernSrc: f.avwapErnSrc ?? null,
    ernSource: f.avwapErn != null ? ernSourceText(f.avwapErnSrc, f.avwapErnHow) : 'no results date known and no results-like gap in the last ~70 sessions',
    ernNote: liveErnNote(p.pctFromErnVwap, f.avwapErnSt, f.avwapErnX),
  };
}
