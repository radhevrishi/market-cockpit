// zzz1372 — the two Concall Intelligence analytics blocks the owner wants on Home (8 Dec): "Top 10 by keyword hit count" and
// "Cross-stream evidence convergence" (a name in 2+ of: warrant filing · bullish concall · keyword watch). Same rules as
// concall-intel/ConcallAnalyticsTab, plus the Home filters: small / mid only (≤ ₹30,000 Cr; unknown value stays) and
// extended names out (lib/extended). Pure — the card supplies the payloads and the slim screener rows.
import { extendedReason } from './extended';

export type Stream = 'warrant' | 'bullish' | 'keyword';
export interface KwRow { symbol: string; company: string; hits: number; groups: string[]; keywords: string[]; url?: string; filed?: string }
export interface CrossRow { symbol: string; company: string; streams: Stream[]; count: number }
export interface Slim { mc?: number | null; px?: number | null; ema21?: number | null; sma50?: number | null; atrP?: number | null }
export const SMALL_MID_MAX_CR = 30_000;

const sym = (s: unknown) => String(s || '').toUpperCase().replace(/\.(NS|BO)$/, '').trim();
const list = (p: any): any[] => (Array.isArray(p?.filings) ? p.filings : []);

/** Keyword-watch filings ranked by hit count, one row per company (its strongest filing). */
export function topKeywordHits(kw: any): KwRow[] {
  const best = new Map<string, KwRow>();
  for (const f of list(kw)) {
    const s = sym(f.symbol); if (!s) continue;
    const r: KwRow = { symbol: s, company: String(f.company_name || s), hits: Number(f.hit_count) || 0, groups: f.hit_groups || [], keywords: f.hit_keywords || [], url: f.source_url, filed: f.filing_datetime };
    const old = best.get(s); if (!old || r.hits > old.hits) best.set(s, r);
  }
  return [...best.values()].sort((a, b) => b.hits - a.hits);
}

/** Names in 2+ independent streams, most streams first. */
export function crossStreams(warrant: any, bullish: any, kw: any): CrossRow[] {
  const src: [Stream, any][] = [['warrant', warrant], ['bullish', bullish], ['keyword', kw]];
  const by = new Map<string, CrossRow>();
  for (const [st, p] of src) for (const f of list(p)) {
    const s = sym(f.symbol); if (!s) continue;
    const r = by.get(s) || { symbol: s, company: String(f.company_name || s), streams: [], count: 0 };
    if (!r.streams.includes(st)) { r.streams.push(st); r.count++; }
    by.set(s, r);
  }
  return [...by.values()].filter((r) => r.count >= 2).sort((a, b) => b.count - a.count || a.symbol.localeCompare(b.symbol));
}

/** Why a name is left out on Home (large company or extended), or null to keep it. */
export function homeDrop(slim: Slim | undefined): { kind: 'large' | 'extended'; why: string } | null {
  if (!slim) return null;
  const mc = Number(slim.mc);
  if (mc > SMALL_MID_MAX_CR) return { kind: 'large', why: `₹${Math.round(mc).toLocaleString('en-IN')} Cr, above the small / mid line` };
  const ext = extendedReason({ px: slim.px, ema21: slim.ema21, sma50: slim.sma50, atrP: slim.atrP });
  return ext ? { kind: 'extended', why: ext } : null;
}

export const STREAM_WORD: Record<Stream, string> = { warrant: 'warrants', bullish: 'bullish concall', keyword: 'keyword watch' };
