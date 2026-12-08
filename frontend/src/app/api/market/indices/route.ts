import { NextResponse } from 'next/server';
import { nseApiFetch } from '@/lib/nse';
import { rateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

// In-memory cache: refresh every 60 seconds
let _cache: { data: any[]; ts: number } | null = null;
const CACHE_TTL = 60_000;

/**
 * GET /api/market/indices
 * Returns global market indices for the ticker bar.
 * Direct NSE fetch — no FastAPI dependency.
 */
// zzz1358 — answered from memory at once; a stale copy is served while ONE refresh runs behind it. Before, every miss
// waited on NSE (blocked from Railway → timeout) and then Yahoo in series: the Portfolio page waited 11 s for this call.
let _inflight: Promise<any[]> | null = null;
const raceTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

export async function GET(request: Request) {
  const limited = rateLimitResponse(request, 180, 60_000); // generous: polled every 60s
  if (limited) return limited;
  if (_cache && Date.now() - _cache.ts < CACHE_TTL) return NextResponse.json(_cache.data);
  if (!_inflight) _inflight = buildIndices().finally(() => { _inflight = null; });
  if (_cache) return NextResponse.json(_cache.data);   // stale-while-revalidate
  return NextResponse.json(await _inflight);
}

async function buildIndices(): Promise<any[]> {
  const indices: any[] = [];

  try {
    // NSE (often blocked from the server) and Yahoo are asked AT THE SAME TIME; NSE wins where it answers.
    const yahoo = async (yf: string, ui: string) => {
      try {
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${yf}?range=2d&interval=1d`,
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) });
        if (!r.ok) return null;
        const j = await r.json();
        const m = j?.chart?.result?.[0]?.meta;
        if (!m || !Number.isFinite(m.regularMarketPrice)) return null;
        const last = Number(m.regularMarketPrice);
        const prev = Number(m.chartPreviousClose || m.previousClose || 0);
        const pct = prev > 0 ? ((last - prev) / prev) * 100 : null;
        return { symbol: ui, price: last, change_pct: pct, change: prev > 0 ? last - prev : null };
      } catch { return null; }
    };
    const [niftyData, bankNiftyData, yNifty, yBank, ySensex] = await Promise.all([
      raceTimeout(nseApiFetch('/api/equity-stockIndices?index=NIFTY%2050', 60000), 5000),
      raceTimeout(nseApiFetch('/api/equity-stockIndices?index=NIFTY%20BANK', 60000), 5000),
      yahoo('%5ENSEI', 'NIFTY 50'), yahoo('%5ENSEBANK', 'BANK NIFTY'), yahoo('%5EBSESN', 'SENSEX'),
    ]);

    // PATCH 0445 BUG-001 — Derive a real change_pct from (last - prevClose)
    // when NSE's pChange is missing/zero.
    const realPct = (last: any, prev: any, pChange: any): number | null => {
      const lastN = Number(last);
      const prevN = Number(prev);
      const pcN = Number(pChange);
      if (Number.isFinite(pcN) && Math.abs(pcN) > 0.0001) return pcN;
      if (Number.isFinite(lastN) && Number.isFinite(prevN) && prevN > 0) {
        const computed = ((lastN - prevN) / prevN) * 100;
        if (Number.isFinite(computed) && Math.abs(computed) > 0.0001) return computed;
      }
      if (Number.isFinite(pcN)) return pcN;
      return null;
    };
    const fromNse = (d: any, ui: string) => {
      const m = d?.metadata; if (!m) return null;
      return { symbol: ui, price: m.last || m.previousClose || 0, change_pct: realPct(m.last, m.previousClose, m.pChange), change: m.change ?? null };
    };

    const nifty = fromNse(niftyData, 'NIFTY 50') || yNifty;
    if (nifty) indices.push(nifty);
    // zzz1358 — SENSEX is the real BSE index from Yahoo. It used to be "estimated" as NIFTY × 3.28 whenever NSE answered —
    // a made-up number shown as a quote. No answer → no SENSEX row.
    if (ySensex) indices.push(ySensex);
    const bank = fromNse(bankNiftyData, 'BANK NIFTY') || yBank;
    if (bank) indices.push(bank);

    // zzz883: the live rate (lib/fx) instead of a fixed 85.50
    { const { getUsdInr } = await import('@/lib/fx'); const fx = await getUsdInr();
      indices.push({ symbol: 'USD/INR', price: fx.usdInr, change_pct: null, change: null, ...(fx.live ? {} : { stale: true }) } as any); }

    if (indices.length) _cache = { data: indices, ts: Date.now() };
    return indices;
  } catch (error) {
    console.error('[Indices] Error:', error);
    return _cache ? _cache.data : [];
  }
}
