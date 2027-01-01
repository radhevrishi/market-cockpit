// zzz1428 — reading the owner's book and its prices (moved out of MorningBrief unchanged): Home and the glance window use the same code.
import { currentIndiaBook } from '@/lib/current-india-book';
import { dropSeriesTwins } from '@/lib/holding-twins';

export type Mk = 'IN' | 'US';
export interface Held { sym: string; market: Mk; qty: number; cost: number | null }
export interface Px { price: number; chg: number | null; prev: number | null; name?: string; close?: boolean }
export const norm = (s: string) => String(s || '').toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, '').replace(/-(BE|BZ|SM|ST)$/, '').trim();
function validChange(raw: unknown) {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > -100 ? n : null;
}
export function completeQuotes(symbols: string[], prices: Map<string, Px>) {
  return symbols.every(k => {
    const quote = prices.get(k);
    return quote && !quote.close && Number.isFinite(quote.price) && quote.price > 0;
  });
}
/** The close before the last price. */
export const prevOf = (q: Px): number | null => q.prev ?? (q.chg != null ? q.price / (1 + q.chg / 100) : null);
export const usCashNow = () => usCashRead;
export const usDroppedNow = () => usDroppedRead;
export interface Fx { eurUsd: number; usdInr: number }
export interface EurHolding { sym: string; market: Mk; valueLocal: number; valueEur: number; dayEur: number | null; costEur: number | null; qty: number }
/** Every priced holding in euros. `px` keys are "IN:SYM" / "US:SYM". */
export function eurPositions(held: readonly Held[], px: ReadonlyMap<string, Px>, fx: Fx): EurHolding[] {
  return held.filter((h) => px.get(`${h.market}:${h.sym}`)).map((h) => { const q = px.get(`${h.market}:${h.sym}`)!, f = h.market === 'US' ? fx.eurUsd : fx.eurUsd * fx.usdInr, prev = prevOf(q);
    return { sym: h.sym, market: h.market, valueLocal: q.price * h.qty, valueEur: (q.price * h.qty) / f, dayEur: prev != null ? ((q.price - prev) * h.qty) / f : null, costEur: h.cost != null ? (h.cost * h.qty) / f : null, qty: h.qty }; });
}
/** Known cash in euros: rupees entered on Home + the IBKR account's dollars and euros (other currencies are left out, as on Home). */
export const cashEurOf = (inr: number | null, us: Record<string, number> | null, fx: Fx): number => (inr ?? 0) / (fx.eurUsd * fx.usdInr) + (Number(us?.USD) || 0) / fx.eurUsd + (Number(us?.EUR) || 0);
/** India cash typed on Home / Portfolio, in rupees; null = never entered. */
export function readIndiaCash(): number | null {
  try { const cp = JSON.parse(localStorage.getItem('mc_portfolio_cash_positions_v1') || '[]'); return Array.isArray(cp) && cp.length ? cp.reduce((a: number, c: any) => a + (Number(c?.amount) || 0), 0) : null; } catch { return null; }
}
export async function readIndia(): Promise<Held[] | null> {
  const raw = await currentIndiaBook();
  if (!raw) return null;
  try {
    const out = new Map<string, Held>();
    for (const h of dropSeriesTwins(Array.isArray(raw) ? raw.filter((x: any) => x?.symbol && x.market !== 'US') : [])) {
      const q = Number(h.quantity);
      if (!Number.isFinite(q) || !(q > 0)) continue;
      const sym = norm(h.symbol);
      const prev = out.get(sym);
      const cost = Number(h.entryPrice) > 0 ? Number(h.entryPrice) : null;
      if (prev) { const tq = prev.qty + q; prev.cost = prev.cost != null && cost != null ? (prev.cost * prev.qty + cost * q) / tq : null; prev.qty = tq; }
      else out.set(sym, { sym, market: 'IN', qty: q, cost });
    }
    return [...out.values()];
  } catch { return null; }
}
let usCashRead: Record<string, number> | null = null;
let usDroppedRead: string[] = [];   // zzz1407: holdings on another exchange (Frankfurt …) are named, not silently left out
export async function readUs(): Promise<Held[] | null> {   // zzz1407: null = could not be read (never shown as an empty book)
  try {
    const j = await fetch('/api/v1/us-book', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.json() : null));
    if (!j) return null;
    usCashRead = (j?.book?.cash && typeof j.book.cash === 'object') ? j.book.cash : (j?.cash && typeof j.cash === 'object' ? j.cash : null);
    const hs = j?.book?.holdings || j?.holdings || [];
    usDroppedRead = hs.filter((h: any) => h?.ticker && h.listing != null && h.listing !== 'US' && Number(h.quantity) > 0).map((h: any) => `${h.ticker} (${h.listing})`);
    return hs.filter((h: any) => h?.ticker && (h.listing == null || h.listing === 'US') && Number(h.quantity) > 0)
      .map((h: any) => ({ sym: norm(h.ticker), market: 'US' as Mk, qty: Number(h.quantity), cost: Number(h.avgPrice) > 0 ? Number(h.avgPrice) : null }));
  } catch { return null; }
}
export async function readQuotes(m: Mk, syms: string[]): Promise<Map<string, Px>> {
  const out = new Map<string, Px>();
  if (m === 'US') {
    // the US quote list covers large caps only; the US book has its own quote route (every holding, Yahoo)
    try {
      const j = await fetch('/api/v1/us-book/quotes', { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null));
      for (const [k, q] of Object.entries<any>(j?.quotes || {})) {
        const p = Number(q?.price);
        if (!(p > 0) || q?.error) continue;
        const prev = Number(q.prevClose) > 0 ? Number(q.prevClose) : null;
        out.set(norm(k), { price: p, chg: prev ? ((p - prev) / prev) * 100 : null, prev, name: q.name || undefined });
      }
    } catch { /* stays unpriced */ }
    return out;
  }
  // zzz1477 — the quote call can take 35 s when nobody asked for a while: after 8 s the last close from our own list is used (`close`),
  // and the page reads again later. The first call goes on building on the server, so the next one is quick.
  // zzz1368 — asked twice (a cold quote call after a deploy can take 20 s+ and left the whole book "0 priced")
  const batches: string[][] = [];
  for (let i = 0; i < syms.length; i += 80) batches.push(syms.slice(i, i + 80));
  const live = (parts: string[][], ms: number) => Promise.all(parts.map(async (part) => {
    try {
      const j = await fetch(`/api/market/quotes?market=${m === 'IN' ? 'india' : 'us'}&fields=ticker,company,price,changePercent,previousClose&tickers=${encodeURIComponent(part.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(ms) }).then((r) => (r.ok ? r.json() : null));
      for (const s of j?.stocks || []) {
        const p = Number(s?.price);
        if (!s?.ticker || !(p > 0)) continue;
        const prev = Number(s.previousClose) > 0 ? Number(s.previousClose) : null;
        out.set(norm(s.ticker), { price: p, chg: validChange(s.changePercent), prev, name: s.company || undefined });
      }
    } catch { /* the last close is used, then asked once more */ }
  }));
  await live(batches, 8_000);
  // anything still unpriced: the last close from our own stock-screener snapshot (after hours this IS the price)
  const left = syms.filter((x) => !out.has(norm(x)));
  if (left.length) {
    try {
      const j = await fetch(`/api/v1/stock-screener?market=${m}&tickers=${encodeURIComponent(left.join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(25_000) }).then((r) => (r.ok ? r.json() : null));
      for (const r of (Array.isArray(j?.rows) ? j.rows : [])) {
        const p = Number(r?.px);
        if (!r?.t || !(p > 0)) continue;
        const chg = validChange(r.chg);
        out.set(norm(r.t), { price: p, chg, prev: chg != null ? p / (1 + chg / 100) : null, name: r.n || undefined, close: true });
      }
    } catch { /* stays unpriced */ }
  }
  // the second try only when most names still have no price at all (our own list did not answer either)
  if (syms.filter((x) => !out.has(norm(x))).length > syms.length / 2) await live(batches, 30_000);
  // zzz1370c — BSE-only names (TANFACIND) are in neither list: the chart quote tries the NSE then the BSE listing
  const left2 = syms.filter((x) => !out.has(norm(x))).slice(0, 60);
  if (left2.length) {
    try {
      const j = await fetch(`/api/v1/chart-quotes?s=${encodeURIComponent(left2.map((x) => `${m}:${x}`).join(','))}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null));
      for (const [k, q] of Object.entries<any>(j?.quotes || {})) {
        const p = Number(q?.last);
        if (!(p > 0)) continue;
        const chg = validChange(q.chgPct);
        out.set(norm(k.replace(/^(IN|US):/, '')), { price: p, chg, prev: chg != null ? p / (1 + chg / 100) : null, name: q.name || undefined });
      }
    } catch { /* stays unpriced */ }
  }
  return out;
}

