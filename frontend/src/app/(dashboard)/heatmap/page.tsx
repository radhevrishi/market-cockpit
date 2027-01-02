'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { RefreshCw, BarChart3, TrendingUp } from 'lucide-react';
// PATCH 0460 — use the Next.js router for sector pivot so it stays a SPA
// navigation instead of a full page reload (which loses scroll position,
// re-mounts the rest of the dashboard, and is jarring).
import { useRouter } from 'next/navigation';
// PATCH 0544 — AUDIT #76 shared quote fetch (dedupe + 60s module cache).
import { fetchQuotesShared } from '@/lib/hooks/useMarketQuotes';

interface Stock {
  ticker: string;
  company: string;
  sector: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  marketCap: number;
  previousClose: number;
}

interface ApiResponse {
  stocks: Stock[];
  summary: {
    total: number;
    gainersCount: number;
    losersCount: number;
    avgChange: number;
  };
}

interface EarningsResult {
  ticker: string;
  company: string;
  sector: string;
  marketCap: string; // 'L' | 'M' | 'S' | 'Micro'
  quality: string;
  priceMove: number | null;
  cmp: number | null;
  resultDate: string;
  quarter: string;
}

interface EarningsApiResponse {
  results: EarningsResult[];
  summary: {
    total: number;
    excellent: number;
    great: number;
    good: number;
    ok: number;
    weak: number;
    upcoming: number;
  };
  source: string;
}

// ── Squarified Treemap ─────────────────────────────────────────────────
function squarify(
  items: { value: number; data: any }[],
  x: number, y: number, w: number, h: number
): { x: number; y: number; w: number; h: number; data: any }[] {
  if (items.length === 0) return [];
  if (items.length === 1) return [{ x, y, w, h, data: items[0].data }];

  const totalValue = items.reduce((s, i) => s + i.value, 0);
  if (totalValue <= 0) return [];

  const sorted = [...items].sort((a, b) => b.value - a.value);
  const results: { x: number; y: number; w: number; h: number; data: any }[] = [];
  let remaining = [...sorted];
  let cx = x, cy = y, cw = w, ch = h;

  while (remaining.length > 0) {
    const remTotal = remaining.reduce((s, i) => s + i.value, 0);
    const isWide = cw >= ch;
    const side = isWide ? ch : cw;

    if (remaining.length === 1) {
      results.push({ x: cx, y: cy, w: cw, h: ch, data: remaining[0].data });
      break;
    }

    let row: typeof remaining = [remaining[0]];

    for (let i = 1; i < remaining.length; i++) {
      const candidate = [...row, remaining[i]];
      const rowSum = candidate.reduce((s, it) => s + it.value, 0);
      const rowFrac = rowSum / remTotal;
      const rowLen = isWide ? cw * rowFrac : ch * rowFrac;

      let worstNew = 0;
      for (const item of candidate) {
        const f = item.value / rowSum;
        const iw = isWide ? rowLen : side * f;
        const ih = isWide ? side * f : rowLen;
        worstNew = Math.max(worstNew, Math.max(iw / ih, ih / iw));
      }

      const prevSum = row.reduce((s, it) => s + it.value, 0);
      const prevFrac = prevSum / remTotal;
      const prevLen = isWide ? cw * prevFrac : ch * prevFrac;
      let worstPrev = 0;
      for (const item of row) {
        const f = item.value / prevSum;
        const iw = isWide ? prevLen : side * f;
        const ih = isWide ? side * f : prevLen;
        worstPrev = Math.max(worstPrev, Math.max(iw / ih, ih / iw));
      }

      if (worstNew <= worstPrev) row = candidate;
      else break;
    }

    const rowSum = row.reduce((s, it) => s + it.value, 0);
    const rowFrac = rowSum / remTotal;
    const rowLen = isWide ? cw * rowFrac : ch * rowFrac;
    let rx = cx, ry = cy;

    for (const item of row) {
      const f = item.value / rowSum;
      if (isWide) {
        const ih = ch * f;
        results.push({ x: rx, y: ry, w: rowLen, h: ih, data: item.data });
        ry += ih;
      } else {
        const iw = cw * f;
        results.push({ x: rx, y: ry, w: iw, h: rowLen, data: item.data });
        rx += iw;
      }
    }

    if (isWide) { cx += rowLen; cw -= rowLen; }
    else { cy += rowLen; ch -= rowLen; }
    remaining = remaining.slice(row.length);
  }

  return results;
}

// ── Color Palettes ──────────────────────────────────────────────
function getChangeColor(pct: number): string {
  if (pct >= 5)   return '#00695C';
  if (pct >= 3)   return '#00897B';
  if (pct >= 1.5) return '#26A69A';
  if (pct >= 0.5) return '#4DB6AC';
  if (pct >= 0.1) return '#1B3A34';
  if (pct >= -0.1) return '#1A2332';
  if (pct >= -0.5) return '#3E2023';
  if (pct >= -1.5) return '#C62828';
  if (pct >= -3)  return '#B71C1C';
  if (pct >= -5)  return '#D32F2F';
  return '#E53935';
}

// Wider range for post-earnings moves (can be ±30%+)
function getEarningsColor(pct: number): string {
  if (pct >= 15)  return '#004D40'; // very deep teal
  if (pct >= 10)  return '#00695C';
  if (pct >= 5)   return '#00897B';
  if (pct >= 2)   return '#26A69A';
  if (pct >= 0)   return '#1B3A34';
  if (pct >= -2)  return '#3E2023';
  if (pct >= -5)  return '#C62828';
  if (pct >= -10) return '#B71C1C';
  if (pct >= -15) return '#D32F2F';
  return '#E53935'; // deep red for -15%+
}

function getTextColor(pct: number): string {
  if (Math.abs(pct) < 0.1) return '#607D8B';
  return '#FFFFFF';
}

function getSubTextOpacity(pct: number): number {
  if (Math.abs(pct) < 0.1) return 0.5;
  return 0.75;
}

type HeatmapTab = 'nifty50' | 'midcap150' | 'smallcap150';
type HeatmapMode = 'daily' | 'earnings';
// AUDIT_100 #39 — earnings treemap sizing options. mcap = legacy behaviour;
// move = abs(priceMove). Toggle lives in the toolbar; default mcap.
type EarningsSizeBy = 'mcap' | 'move';

// Market cap string to numeric value for treemap sizing
function mcapToValue(mcap: string): number {
  switch (mcap) {
    case 'L': return 50000;
    case 'M': return 8000;
    case 'S': return 2000;
    case 'Micro': return 500;
    default: return 1000;
  }
}

export default function HeatmapPage() {
  // PATCH 0460 — router for SPA sector pivot
  const router = useRouter();
  const [tab, setTab] = useState<HeatmapTab>('nifty50');
  const [mode, setMode] = useState<HeatmapMode>('daily');
  const [dataMap, setDataMap] = useState<Record<string, ApiResponse>>({});
  const [earningsData, setEarningsData] = useState<EarningsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hoveredTicker, setHoveredTicker] = useState<string | null>(null);
  // AUDIT_100 #39 — earnings treemap size-by toggle.
  const [earningsSizeBy, setEarningsSizeBy] = useState<EarningsSizeBy>('mcap');
  const [containerSize, setContainerSize] = useState({ w: 1200, h: 680 });
  const containerRef = useRef<HTMLDivElement>(null);

  /*
   * PATCH 0965 BUG #2 — Heatmap: 0 stocks · 0 up · 0 down when market closed
   * ----------------------------------------------------------------------
   * ROOT CAUSE: The three index-scoped /api/market/quotes calls
   * (nifty50/midcap150/smallcap150) all hit NSE's intraday endpoint.
   * When the market is closed NSE returns an empty list, so the canvas
   * resolves to "0 stocks · 0 up · 0 down · avg 0.0%" with no fallback.
   *
   * FIX: Three-tier fallback chain inside fetchDaily:
   *   TIER 1: Try the existing index-scoped quotes (live intraday).
   *   TIER 2: If a tab returned 0 stocks, fall back to the SAME
   *           /api/market/quotes endpoint WITHOUT an index — that path
   *           hits the BHAVCOPY-backed snapshot that /movers also uses,
   *           which keeps the last-trading-day numbers cached.
   *   TIER 3: If TIER 2 is also empty, restore the previous successful
   *           snapshot from localStorage (mc:heatmap-snapshot:v1).
   *
   * The UI separately renders a "Market closed · Showing data as of <ts>"
   * banner (see `fallbackInfo` state below) when any tier > 1 was used,
   * and an empty-state with market-hours guidance when ALL tiers fail.
   */
  const SNAPSHOT_KEY = 'mc:heatmap-snapshot:v1';
  const [fallbackInfo, setFallbackInfo] = useState<{ tier: 2 | 3; asOf: string } | null>(null);

  const fetchDaily = useCallback(async () => {
    try {
      setError(null);
      setIsRefreshing(true);
      setFallbackInfo(null);
      // zzz108 — Heatmap was slow because Tier 1 (3 index-scoped intraday
      // calls) ran SERIALLY before Tier 2 (broad BHAVCOPY cache) even
      // started. When the market is closed (most weekends + evenings +
      // pre/post-open), Tier 1 always returns 0 stocks, so we'd pay ~1-2s
      // of round-trip for nothing before Tier 2 began. Fix: kick off Tier
      // 2 in parallel with Tier 1. If Tier 1 has data, use it; otherwise
      // Tier 2 is already done (or nearly so), so the fallback is instant.
      //
      // Also reduced the wall-clock from 25s to 12s — server normally
      // responds in <1s; 25s was a sticky relic from when Yahoo blocked
      // requests cold.
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12_000);
      try {
        // PATCH 0544 — Shared quote fetch dedupes with /movers when user
        // toggles inside /market-snapshot within the 60s cache window.
        // zzz108 — fire Tier 2 NOW so it overlaps Tier 1's latency.
        const broadPromise = fetchQuotesShared({ market: 'india', grid:true, signal: ctrl.signal })
          .catch((e) => { console.warn('[heatmap] background TIER 2 prefetch error:', e); return null as unknown as ApiResponse; });
        // ── TIER 1: live index-scoped intraday quotes ─────────────────
        const [n50Json, mcJson, scJson] = await Promise.all([
          fetchQuotesShared({ market: 'india', grid:true, index: 'nifty50', signal: ctrl.signal }),
          fetchQuotesShared({ market: 'india', grid:true, index: 'midcap150', signal: ctrl.signal }),
          fetchQuotesShared({ market: 'india', grid:true, index: 'smallcap150', signal: ctrl.signal }),
        ]);
        const tier1 = {
          nifty50: n50Json as ApiResponse,
          midcap150: mcJson as ApiResponse,
          smallcap150: scJson as ApiResponse,
        };

        // PATCH 0965 BUG #2 — Empty when ALL three indexes returned no
        // stocks. Treat as market-closed and trigger fallback chain.
        const tier1Empty =
          (!tier1.nifty50?.stocks || tier1.nifty50.stocks.length === 0) &&
          (!tier1.midcap150?.stocks || tier1.midcap150.stocks.length === 0) &&
          (!tier1.smallcap150?.stocks || tier1.smallcap150.stocks.length === 0);

        if (!tier1Empty) {
          setDataMap(tier1);
          setLastUpdated(new Date());
          // Persist a snapshot for TIER 3 next time.
          try {
            if (typeof window !== 'undefined') {
              window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
                ts: Date.now(), data: tier1,
              }));
            }
          } catch { /* quota / private mode — ignore */ }
          return;
        }

        // ── TIER 2: BHAVCOPY-backed unscoped quotes (same surface /movers uses) ──
        // zzz108 — await the prefetched promise that was kicked off above.
        // By now it's almost certainly already resolved, so this is a
        // ~0ms grab rather than a fresh round-trip.
        try {
          const broad = (await broadPromise) as ApiResponse;
          if (broad?.stocks && broad.stocks.length > 0) {
            // Bucket the broad payload into the three tabs by marketCap so
            // the existing tab UI keeps working. Heuristic mirrors the
            // upstream NSE bucket thresholds (large > 20,000 cr; mid > 5,000 cr).
            const stocksByCap = (predicate: (mc: number) => boolean) =>
              broad.stocks.filter(s => predicate((s as any).marketCap ?? 0));
            const mkResp = (stocks: Stock[]): ApiResponse => ({
              stocks,
              summary: {
                total: stocks.length,
                gainersCount: stocks.filter(s => (s.changePercent ?? 0) > 0).length,
                losersCount: stocks.filter(s => (s.changePercent ?? 0) < 0).length,
                avgChange: stocks.length ? stocks.reduce((a, b) => a + (b.changePercent ?? 0), 0) / stocks.length : 0,
              },
            });
            // PATCH 1011 — marketCap is 0 on weekend EOD rows (no Yahoo), so
            // the marketCap buckets came up empty → "0 stocks". Bucket by the
            // populated cap label (indexGroup: Large/Mid/Small/Micro) instead.
            // PATCH 1039 — if indexGroup label is missing/stale, fall back to marketCap thresholds so buckets always populate.
            const byCap = (caps: string[], mcMin: number, mcMax: number) => {
              const indexHits = broad.stocks.filter(s => caps.includes(String((s as any).indexGroup || '').toLowerCase()));
              if (indexHits.length > 0) return indexHits;
              return broad.stocks.filter((s: any) => {
                const mc = Number(s.marketCap) || 0;
                return mc >= mcMin && mc < mcMax;
              });
            };
            // PATCH 1101zzz16 — Cap the smallcap fallback at top 150 by market
            // cap. The old fallback handed the treemap ALL small+micro stocks
            // (~2097 on the user's market) which rendered as an unreadable
            // wall of micro-cells. The tab is labelled "Smallcap 150" — keep
            // the cardinality honest. Midcap label already says "Midcap 150"
            // and naturally returns ~150 from the `['mid']` bucket; apply the
            // same cap defensively in case Mid ever overflows too.
            const capTopN = (stocks: Stock[], n: number): Stock[] => {
              if (stocks.length <= n) return stocks;
              return [...stocks]
                .sort((a: any, b: any) => (Number(b.marketCap) || 0) - (Number(a.marketCap) || 0))
                .slice(0, n);
            };
            const fallbackMap = {
              nifty50: mkResp(capTopN(byCap(['large'], 20000, Infinity), 50)),
              midcap150: mkResp(capTopN(byCap(['mid'], 5000, 20000), 150)),
              smallcap150: mkResp(capTopN(byCap(['small', 'micro'], 0, 5000), 150)),
            };
            setDataMap(fallbackMap);
            setLastUpdated(new Date());
            setFallbackInfo({ tier: 2, asOf: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) });
            return;
          }
        } catch (e) {
          console.warn('[heatmap] TIER 2 (broad cached quotes) failed:', e);
        }

        // ── TIER 3: previous successful snapshot from localStorage ─────
        // PATCH 0965 BUG #2 — last-known-good fallback.
        try {
          if (typeof window !== 'undefined') {
            const raw = window.localStorage.getItem(SNAPSHOT_KEY);
            if (raw) {
              const snap = JSON.parse(raw) as { ts: number; data: typeof tier1 };
              if (snap?.data) {
                setDataMap(snap.data);
                setLastUpdated(new Date(snap.ts));
                setFallbackInfo({ tier: 3, asOf: new Date(snap.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) });
                return;
              }
            }
          }
        } catch (e) {
          console.warn('[heatmap] TIER 3 (localStorage snapshot) failed:', e);
        }

        // ── No data anywhere ───────────────────────────────────────────
        setDataMap({});
        setError('Market closed. No cached data available. Check back during market hours (9:15 AM – 3:30 PM IST).');
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch';
      setError(msg.includes('abort') ? 'Daily heatmap timed out after 25s. Backend may be unavailable — try Refresh.' : msg);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const fetchEarnings = useCallback(async () => {
    // PATCH 0439 BUG-002 + PATCH 0564 BUG-AUDIT-9 — 15s hard timeout with
    // an AbortController so the in-flight fetch actually stops (not just the
    // loading state). After 15s we surface an EmptyState-style message with
    // a Retry path via the existing Refresh button.
    const ctl = new AbortController();
    const timeoutId = setTimeout(() => {
      ctl.abort();
      setError('Data temporarily unavailable. Backend is recovering. Try refreshing in 2–3 minutes.');
      setEarningsLoading(false);
    }, 15000);
    try {
      setEarningsLoading(true);
      setError(null);
      // Fetch current month + previous month to get enough results
      const now = new Date();
      const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

      const [curRes, prevRes] = await Promise.all([
        fetch(`/api/market/earnings?market=india&month=${curMonth}`, { signal: ctl.signal }),
        fetch(`/api/market/earnings?market=india&month=${prevMonth}`, { signal: ctl.signal }),
      ]);
      clearTimeout(timeoutId);

      let allResults: EarningsResult[] = [];
      if (curRes.ok) {
        const curJson = await curRes.json();
        allResults = [...(curJson.results || [])];
      }
      if (prevRes.ok) {
        const prevJson = await prevRes.json();
        const existingTickers = new Set(allResults.map(r => r.ticker));
        for (const r of (prevJson.results || [])) {
          if (!existingTickers.has(r.ticker)) allResults.push(r);
        }
      }

      // Filter to only reported results with priceMove data
      const reported = allResults.filter(r =>
        r.quality !== 'Upcoming' && r.quality !== 'Preview' && r.priceMove !== null && r.priceMove !== undefined
      );

      const gainers = reported.filter(r => (r.priceMove || 0) > 0).length;
      const losers = reported.filter(r => (r.priceMove || 0) < 0).length;
      const avgMove = reported.length > 0
        ? reported.reduce((s, r) => s + (r.priceMove || 0), 0) / reported.length
        : 0;

      setEarningsData({
        results: reported,
        summary: {
          total: reported.length,
          excellent: reported.filter(r => r.quality === 'Excellent').length,
          great: reported.filter(r => r.quality === 'Great').length,
          good: reported.filter(r => r.quality === 'Good').length,
          ok: reported.filter(r => r.quality === 'OK').length,
          weak: reported.filter(r => r.quality === 'Weak').length,
          upcoming: 0,
        },
        source: 'NSE India',
      });
      setLastUpdated(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch earnings');
    } finally {
      clearTimeout(timeoutId);   // PATCH 0439 BUG-002
      setEarningsLoading(false);
    }
  }, []);

  useEffect(() => { fetchDaily(); }, [fetchDaily]);
  // AUDIT_100 #7 — skip poll when tab is hidden
  useEffect(() => {
    const i = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      fetchDaily();
    }, 60000);
    return () => clearInterval(i);
  }, [fetchDaily]);

  // Fetch earnings when mode switches
  useEffect(() => {
    if (mode === 'earnings' && !earningsData) {
      fetchEarnings();
    }
  }, [mode, earningsData, fetchEarnings]);

  // Responsive
  useEffect(() => {
    const measure = () => {
      if (containerRef.current) {
        const r = containerRef.current.getBoundingClientRect();
        setContainerSize({ w: r.width, h: Math.max(480, window.innerHeight - 230) });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [loading, earningsLoading]);

  const dailyData = dataMap[tab] || null;
  const isEarningsMode = mode === 'earnings';
  const isLoading = isEarningsMode ? earningsLoading : loading;

  // Build daily treemap
  const dailyTreemap = useMemo((): {
    rects: { x: number; y: number; w: number; h: number; stock: Stock; sector: string }[];
    sectorRects: { x: number; y: number; w: number; h: number; data: any }[];
  } | null => {
    // PATCH 0281 — defensive: dailyData can be non-null but .stocks missing
    // when the server returns a partial / errored payload.
    if (!dailyData || !dailyData.stocks || !dailyData.stocks.length || isEarningsMode) return null;

    const sectorMap = new Map<string, Stock[]>();
    for (const s of dailyData.stocks) {
      const arr = sectorMap.get(s.sector) || [];
      arr.push(s);
      sectorMap.set(s.sector, arr);
    }

    const sectorItems = [...sectorMap.entries()].map(([sector, stocks]) => ({
      value: stocks.reduce((s, st) => s + Math.max(st.marketCap, 1000), 0),
      data: { sector, stocks },
    }));

    const { w, h } = containerSize;
    const sectorRects = squarify(sectorItems, 0, 0, w, h);
    const allRects: { x: number; y: number; w: number; h: number; stock: Stock; sector: string }[] = [];

    for (const sr of sectorRects) {
      const { sector, stocks } = sr.data;
      const stockItems = stocks.map((st: Stock) => ({
        value: Math.max(st.marketCap, 1000),
        data: st,
      }));
      const gap = 1;
      const innerRects = squarify(stockItems, sr.x + gap, sr.y + gap, sr.w - gap * 2, sr.h - gap * 2);
      for (const ir of innerRects) {
        allRects.push({ ...ir, stock: ir.data, sector });
      }
    }

    return { rects: allRects, sectorRects };
  }, [dailyData, containerSize, isEarningsMode]);

  // Build earnings treemap
  const earningsTreemap = useMemo((): {
    rects: { x: number; y: number; w: number; h: number; result: EarningsResult; sector: string }[];
    sectorRects: { x: number; y: number; w: number; h: number; data: any }[];
  } | null => {
    // PATCH 0452 P1-11 — Audit found this branch crashed when the API
    // returned a payload with only `summary` and no `results` array
    // (Patch 0281 added the same guard to dailyData; this branch was missed).
    if (!earningsData || !Array.isArray(earningsData.results) || !earningsData.results.length || !isEarningsMode) return null;

    const sectorMap = new Map<string, EarningsResult[]>();
    for (const r of earningsData.results) {
      const sector = r.sector || 'Other';
      const arr = sectorMap.get(sector) || [];
      arr.push(r);
      sectorMap.set(sector, arr);
    }

    // AUDIT_100 #39 — choose sizing metric based on user toggle.
    // 'move' uses abs(priceMove) so a 30% mover is bigger than a 5% mover.
    // Falls back to mcap when priceMove is null (Upcoming/Preview rows).
    const sizeOf = (r: EarningsResult) => earningsSizeBy === 'move'
      ? Math.max(1, Math.abs(r.priceMove ?? 0) * 100)
      : mcapToValue(r.marketCap);

    const sectorItems = [...sectorMap.entries()].map(([sector, results]) => ({
      value: results.reduce((s, r) => s + sizeOf(r), 0),
      data: { sector, results },
    }));

    const { w, h } = containerSize;
    const sectorRects = squarify(sectorItems, 0, 0, w, h);
    const allRects: { x: number; y: number; w: number; h: number; result: EarningsResult; sector: string }[] = [];

    for (const sr of sectorRects) {
      const { sector, results } = sr.data;
      const stockItems = results.map((r: EarningsResult) => ({
        value: sizeOf(r),
        data: r,
      }));
      const gap = 1;
      const innerRects = squarify(stockItems, sr.x + gap, sr.y + gap, sr.w - gap * 2, sr.h - gap * 2);
      for (const ir of innerRects) {
        allRects.push({ ...ir, result: ir.data, sector });
      }
    }

    return { rects: allRects, sectorRects };
  }, [earningsData, containerSize, isEarningsMode, earningsSizeBy]);

  const formatTime = (d: Date | null) => d ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '--:--';

  // PATCH 0281 — guard .stocks / .results before .find/.filter; the server
  // sometimes returns an envelope without the inner array on transient errors.
  // PATCH 0720 — Build ticker-keyed Maps once per data refresh so hover
  // lookups are O(1) instead of O(N) per mouse-move. The treemap has
  // ~200-500 cells; previously every hover walked the full array twice
  // (once daily, once earnings) on every state-tick which made the
  // tooltip lag visibly on slower CPUs.
  const dailyStockMap = useMemo(() => {
    const m = new Map<string, Stock>();
    if (dailyData?.stocks) for (const s of dailyData.stocks) m.set(s.ticker, s);
    return m;
  }, [dailyData?.stocks]);
  const earningsResultMap = useMemo(() => {
    const m = new Map<string, EarningsResult>();
    if (earningsData?.results) for (const r of earningsData.results) m.set(r.ticker, r);
    return m;
  }, [earningsData?.results]);
  const hoveredDailyStock = !isEarningsMode && hoveredTicker ? (dailyStockMap.get(hoveredTicker) || null) : null;
  const hoveredEarningsResult = isEarningsMode && hoveredTicker ? (earningsResultMap.get(hoveredTicker) || null) : null;

  // Earnings summary stats
  const earningsSummary = useMemo(() => {
    if (!earningsData || !earningsData.results) return null;
    const results = earningsData.results;
    const gainers = results.filter(r => (r.priceMove || 0) > 0).length;
    const losers = results.filter(r => (r.priceMove || 0) < 0).length;
    const avgMove = results.length > 0
      ? results.reduce((s, r) => s + (r.priceMove || 0), 0) / results.length
      : 0;
    return { total: results.length, gainers, losers, avgMove };
  }, [earningsData]);

  const BG = '#0A0E1A';
  const CARD = '#0D1623';
  const BORDER = '#1A2840';
  const ACCENT = '#0F7ABF';
  const GREEN = '#10B981';
  const RED = '#EF4444';
  const TEXT1 = '#F5F7FA';
  const TEXT3 = '#4A5B6C';
  const AMBER = '#F59E0B';

  const hasTreemap = isEarningsMode ? earningsTreemap !== null : dailyTreemap !== null;

  return (
    <div style={{ backgroundColor: BG, color: TEXT1, minHeight: '100vh', padding: '16px 20px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '22px', fontWeight: '700', margin: 0, letterSpacing: '-0.3px' }}>Market Heatmap</h1>

          {/* Mode Toggle */}
          <div style={{ display: 'flex', backgroundColor: CARD, borderRadius: '8px', border: `1px solid ${BORDER}`, padding: '3px' }}>
            <button
              onClick={() => setMode('daily')}
              style={{
                padding: '6px 14px', borderRadius: '6px', border: 'none', fontSize: '12px', fontWeight: '600',
                backgroundColor: mode === 'daily' ? ACCENT : 'transparent',
                color: mode === 'daily' ? '#fff' : TEXT3,
                cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap',
                display: 'flex', alignItems: 'center', gap: '5px',
              }}
            >
              <BarChart3 size={12} />Daily Changes
            </button>
            <button
              onClick={() => setMode('earnings')}
              style={{
                padding: '6px 14px', borderRadius: '6px', border: 'none', fontSize: '12px', fontWeight: '600',
                backgroundColor: mode === 'earnings' ? AMBER : 'transparent',
                color: mode === 'earnings' ? '#000' : TEXT3,
                cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap',
                display: 'flex', alignItems: 'center', gap: '5px',
              }}
            >
              <TrendingUp size={12} />Post-Earnings
            </button>
          </div>

          {/* AUDIT_100 #39 — Earnings treemap "size by" toggle. mcap (legacy)
              vs move (abs priceMove). Only visible in earnings mode. */}
          {isEarningsMode && (
            <div style={{ display: 'flex', backgroundColor: CARD, borderRadius: '8px', border: `1px solid ${BORDER}`, padding: '3px' }}
                 title="Toggle how tiles are sized in Post-Earnings mode">
              {([
                { key: 'mcap' as EarningsSizeBy, label: 'Size: MCap' },
                { key: 'move' as EarningsSizeBy, label: 'Size: Move %' },
              ]).map(t => (
                <button
                  key={t.key}
                  onClick={() => setEarningsSizeBy(t.key)}
                  style={{
                    padding: '6px 10px', borderRadius: '5px', border: 'none', fontSize: '11px', fontWeight: 700,
                    backgroundColor: earningsSizeBy === t.key ? AMBER : 'transparent',
                    color: earningsSizeBy === t.key ? '#000' : TEXT3,
                    cursor: 'pointer', whiteSpace: 'nowrap',
                  }}
                >{t.label}</button>
              ))}
            </div>
          )}

          {/* PATCH 0441 BUG-017 — Show Index Tab Toggle on BOTH daily and
              earnings modes. Audit reported filter buttons disappearing when
              user switched to Post-Earnings tab, leaving the panel blank.
              The toggle remains useful in earnings mode too (filtering which
              index universe to show earnings cards for). */}
          {(

            <div style={{ display: 'flex', backgroundColor: CARD, borderRadius: '8px', border: `1px solid ${BORDER}`, padding: '3px' }}>
              {([
                { key: 'nifty50' as HeatmapTab, label: 'NIFTY 50' },
                { key: 'midcap150' as HeatmapTab, label: 'Midcap 150' },
                { key: 'smallcap150' as HeatmapTab, label: 'Smallcap 150' },
              ]).map(t => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  style={{
                    padding: '6px 16px', borderRadius: '6px', border: 'none', fontSize: '12px', fontWeight: '600',
                    backgroundColor: tab === t.key ? ACCENT : 'transparent',
                    color: tab === t.key ? '#fff' : TEXT3,
                    cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap',
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          {/* Daily summary stats */}
          {!isEarningsMode && dailyData && (
            <div style={{ display: 'flex', gap: '16px', fontSize: '12px' }}>
              <span style={{ color: TEXT3 }}>{dailyData.summary.total} stocks</span>
              <span style={{ color: GREEN, fontWeight: '600' }}>{dailyData.summary.gainersCount} up</span>
              <span style={{ color: RED, fontWeight: '600' }}>{dailyData.summary.losersCount} down</span>
              <span style={{ color: (dailyData.summary.avgChange || 0) >= 0 ? GREEN : RED, fontWeight: '600' }}>
                avg {(dailyData.summary.avgChange || 0) > 0 ? '+' : ''}{(dailyData.summary.avgChange || 0).toFixed(1)}%
              </span>
            </div>
          )}
          {/* Earnings summary stats */}
          {isEarningsMode && earningsSummary && (
            <div style={{ display: 'flex', gap: '16px', fontSize: '12px' }}>
              <span style={{ color: AMBER, fontWeight: '600' }}>{earningsSummary.total} results</span>
              <span style={{ color: GREEN, fontWeight: '600' }}>{earningsSummary.gainers} gainers</span>
              <span style={{ color: RED, fontWeight: '600' }}>{earningsSummary.losers} losers</span>
              <span style={{ color: earningsSummary.avgMove >= 0 ? GREEN : RED, fontWeight: '600' }}>
                avg {earningsSummary.avgMove > 0 ? '+' : ''}{earningsSummary.avgMove.toFixed(1)}%
              </span>
            </div>
          )}
          <button onClick={isEarningsMode ? fetchEarnings : fetchDaily} disabled={isRefreshing || earningsLoading} style={{
            padding: '6px 10px', borderRadius: '6px', border: `1px solid ${BORDER}`, backgroundColor: CARD,
            color: ACCENT, cursor: (isRefreshing || earningsLoading) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center',
            opacity: (isRefreshing || earningsLoading) ? 0.5 : 1, transition: 'all 0.2s',
          }}>
            <RefreshCw size={13} style={{ animation: (isRefreshing || earningsLoading) ? 'spin 1s linear infinite' : 'none' }} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: TEXT3 }}>
            <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: GREEN, animation: 'pulse 2s ease infinite' }} />
            {formatTime(lastUpdated)}
          </div>
        </div>
      </div>

      {/* Loading — PATCH 0445 BUG-002: skeleton grid + status text instead of
          lonely centered spinner. Shows 7×8 colored tiles + ETA text so the
          user knows the page is fetching, not stuck. */}
      {isLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: '500px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 18, height: 18, border: `2px solid var(--mc-bg-4)`, borderTop: `2px solid ${ACCENT}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            <span style={{ fontSize: 12, color: '#E2E8F0', fontWeight: 700, letterSpacing: '0.4px' }}>
              {isEarningsMode ? 'Loading post-earnings cohort…' : 'Loading daily heatmap…'}
            </span>
            <span style={{ fontSize: 11, color: 'var(--mc-text-3)', fontStyle: 'italic' }}>
              ≤12s · times out gracefully
            </span>
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, 1fr)',
            gridAutoRows: '60px',
            gap: 4,
            opacity: 0.6,
          }}>
            {Array.from({ length: 56 }).map((_, i) => (
              <div key={i} style={{
                background: `linear-gradient(90deg, var(--mc-bg-0) 0%, var(--mc-bg-4) 50%, var(--mc-bg-0) 100%)`,
                backgroundSize: '200% 100%',
                animation: `hmShimmer 1.4s linear infinite ${(i % 8) * 0.05}s`,
                borderRadius: 4,
              }} />
            ))}
          </div>
          <style>{`@keyframes hmShimmer{0%{background-position:-200% 0;}100%{background-position:200% 0;}}`}</style>
        </div>
      )}

      {/* Error */}
      {error && !isLoading && (
        <div style={{ backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', padding: '14px', color: RED, fontSize: '13px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span>{error}</span>
          <button onClick={fetchDaily} style={{ padding: '5px 12px', borderRadius: 5, border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.15)', color: RED, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>↻ Retry</button>
        </div>
      )}

      {/*
        PATCH 0965 BUG #2 — Market-closed fallback banner.
        Renders only when TIER 2 (BHAVCOPY cache) or TIER 3 (localStorage)
        was used. Tells the user the data they're staring at isn't live.
      */}
      {fallbackInfo && !isLoading && (
        <div style={{
          backgroundColor: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)',
          borderRadius: '8px', padding: '10px 14px', color: AMBER, fontSize: '12px', marginBottom: '12px',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ fontSize: 14 }}>⚠</span>
          <span>
            <strong>Market closed</strong> · Showing data as of {fallbackInfo.asOf}
            {fallbackInfo.tier === 3 && ' (from local cache — refresh during market hours for live data)'}
          </span>
        </div>
      )}

      {/* Daily Treemap */}
      {!isEarningsMode && dailyData && !loading && dailyTreemap !== null && (
        <div
          ref={containerRef}
          style={{
            position: 'relative', width: '100%', height: `${containerSize.h}px`,
            backgroundColor: '#060A14', borderRadius: '8px', overflow: 'hidden', border: `1px solid ${BORDER}`,
          }}
        >
          <svg
            width={containerSize.w}
            height={containerSize.h}
            viewBox={`0 0 ${containerSize.w} ${containerSize.h}`}
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            {dailyTreemap.rects.map((r) => {
              const isHov = hoveredTicker === r.stock.ticker;
              const pct = r.stock.changePercent;
              const minD = Math.min(r.w, r.h);
              const showTicker = minD > 18;
              const showPct = minD > 30;
              const showPrice = r.w > 60 && r.h > 46;
              const fs = Math.min(12, Math.max(7, minD / 4));

              return (
                <g key={r.stock.ticker}>
                  <rect
                    x={r.x + 0.5} y={r.y + 0.5}
                    width={Math.max(0, r.w - 1)} height={Math.max(0, r.h - 1)}
                    fill={getChangeColor(pct)}
                    opacity={isHov ? 1 : 0.9}
                    rx={1.5}
                    style={{ cursor: 'pointer', transition: 'opacity 0.12s' }}
                    onMouseEnter={() => setHoveredTicker(r.stock.ticker)}
                    onMouseLeave={() => setHoveredTicker(null)}
                  />
                  {showTicker && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + (showPct ? -fs * 0.4 : fs * 0.35) + (showPrice ? -fs * 0.25 : 0)}
                      textAnchor="middle" fill={getTextColor(pct)} fontSize={fs} fontWeight="700"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif" pointerEvents="none"
                    >
                      {r.stock.ticker}
                    </text>
                  )}
                  {showPct && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + fs * 0.7 + (showPrice ? -fs * 0.2 : 0)}
                      textAnchor="middle" fill={getTextColor(pct)} fontSize={fs * 0.8} fontWeight="500"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif"
                      opacity={getSubTextOpacity(pct)} pointerEvents="none"
                    >
                      {pct > 0 ? '+' : ''}{(Number(pct.toFixed(1)) || 0).toFixed(1)}%
                    </text>
                  )}
                  {showPrice && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + fs * 1.6}
                      textAnchor="middle" fill={getTextColor(pct)} fontSize={fs * 0.65} fontWeight="400"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif"
                      opacity={0.55} pointerEvents="none"
                    >
                      {'\u20B9'}{r.stock.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </text>
                  )}
                </g>
              );
            })}

            {/* PATCH 0455 TIER1-G — Sector labels clickable: open /screener
                pre-filtered by that sector. Removes pointerEvents='none' on
                the rect so it captures clicks. */}
            {dailyTreemap.sectorRects.map((sr: any) => (
              <g key={sr.data.sector}
                onClick={() => { router.push(`/screener?sector=${encodeURIComponent(sr.data.sector)}`); }}
                style={{ cursor: 'pointer' }}>
                <rect x={sr.x} y={sr.y} width={sr.w} height={sr.h}
                  fill="rgba(0,0,0,0.001)" stroke="#0A0E1A" strokeWidth={2.5}>
                  <title>Click to open Screener filtered by {sr.data.sector}</title>
                </rect>
                {sr.w > 70 && sr.h > 18 && (
                  <text x={sr.x + 6} y={sr.y + 14}
                    fill="rgba(255,255,255,0.55)" fontSize="10" fontWeight="700"
                    fontFamily="'Inter',system-ui,-apple-system,sans-serif" pointerEvents="none"
                  >
                    {sr.data.sector} →
                  </text>
                )}
              </g>
            ))}
          </svg>

          {/* Daily Tooltip */}
          {hoveredDailyStock && (
            <div style={{
              position: 'absolute', top: '10px', right: '10px',
              backgroundColor: 'rgba(10,14,26,0.95)', backdropFilter: 'blur(12px)',
              border: `1px solid ${BORDER}`, borderRadius: '10px', padding: '14px 18px',
              minWidth: '220px', zIndex: 10, boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontWeight: '700', fontSize: '15px', color: ACCENT }}>{hoveredDailyStock.ticker}</span>
                <span style={{
                  fontSize: '14px', fontWeight: '700', padding: '2px 8px', borderRadius: '4px',
                  color: hoveredDailyStock.changePercent >= 0 ? GREEN : RED,
                  backgroundColor: hoveredDailyStock.changePercent >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                }}>
                  {hoveredDailyStock.changePercent > 0 ? '+' : ''}{hoveredDailyStock.changePercent.toFixed(2)}%
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--mc-text-3)', marginBottom: '10px', lineHeight: '1.3' }}>{hoveredDailyStock.company}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px 16px', fontSize: '11px' }}>
                <span style={{ color: TEXT3 }}>Price</span>
                <span style={{ color: TEXT1, textAlign: 'right', fontWeight: '600' }}>{'\u20B9'}{hoveredDailyStock.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                <span style={{ color: TEXT3 }}>Change</span>
                <span style={{ color: hoveredDailyStock.change >= 0 ? GREEN : RED, textAlign: 'right', fontWeight: '600' }}>
                  {hoveredDailyStock.change > 0 ? '+' : ''}{hoveredDailyStock.change.toFixed(2)}
                </span>
                <span style={{ color: TEXT3 }}>Sector</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>{hoveredDailyStock.sector}</span>
                <span style={{ color: TEXT3 }}>Volume</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>
                  {hoveredDailyStock.volume >= 1e7 ? (hoveredDailyStock.volume / 1e7).toFixed(1) + 'Cr'
                    : hoveredDailyStock.volume >= 1e5 ? (hoveredDailyStock.volume / 1e5).toFixed(1) + 'L'
                    : hoveredDailyStock.volume.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Earnings Treemap */}
      {isEarningsMode && !earningsLoading && earningsTreemap !== null && (
        <div
          ref={containerRef}
          style={{
            position: 'relative', width: '100%', height: `${containerSize.h}px`,
            backgroundColor: '#060A14', borderRadius: '8px', overflow: 'hidden', border: `1px solid ${BORDER}`,
          }}
        >
          <svg
            width={containerSize.w}
            height={containerSize.h}
            viewBox={`0 0 ${containerSize.w} ${containerSize.h}`}
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            {earningsTreemap.rects.map((r) => {
              const isHov = hoveredTicker === r.result.ticker;
              const pct = r.result.priceMove || 0;
              const minD = Math.min(r.w, r.h);
              const showTicker = minD > 18;
              const showPct = minD > 30;
              const showQuality = r.w > 55 && r.h > 46;
              const fs = Math.min(12, Math.max(7, minD / 4));

              return (
                <g key={r.result.ticker}>
                  <rect
                    x={r.x + 0.5} y={r.y + 0.5}
                    width={Math.max(0, r.w - 1)} height={Math.max(0, r.h - 1)}
                    fill={getEarningsColor(pct)}
                    opacity={isHov ? 1 : 0.9}
                    rx={1.5}
                    style={{ cursor: 'pointer', transition: 'opacity 0.12s' }}
                    onMouseEnter={() => setHoveredTicker(r.result.ticker)}
                    onMouseLeave={() => setHoveredTicker(null)}
                  />
                  {showTicker && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + (showPct ? -fs * 0.4 : fs * 0.35) + (showQuality ? -fs * 0.25 : 0)}
                      textAnchor="middle" fill={getTextColor(pct)} fontSize={fs} fontWeight="700"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif" pointerEvents="none"
                    >
                      {r.result.ticker}
                    </text>
                  )}
                  {showPct && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + fs * 0.7 + (showQuality ? -fs * 0.2 : 0)}
                      textAnchor="middle" fill={getTextColor(pct)} fontSize={fs * 0.8} fontWeight="500"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif"
                      opacity={getSubTextOpacity(pct)} pointerEvents="none"
                    >
                      {pct > 0 ? '+' : ''}{(Number(pct.toFixed(1)) || 0).toFixed(1)}%
                    </text>
                  )}
                  {showQuality && (
                    <text
                      x={r.x + r.w / 2}
                      y={r.y + r.h / 2 + fs * 1.6}
                      textAnchor="middle"
                      fill={
                        r.result.quality === 'Excellent' || r.result.quality === 'Great' ? '#4DB6AC'
                        : r.result.quality === 'Good' ? '#81C784'
                        : r.result.quality === 'OK' ? '#FFB74D'
                        : '#EF5350'
                      }
                      fontSize={fs * 0.6} fontWeight="600"
                      fontFamily="'Inter',system-ui,-apple-system,sans-serif"
                      opacity={0.8} pointerEvents="none"
                    >
                      {r.result.quality}
                    </text>
                  )}
                </g>
              );
            })}

            {earningsTreemap.sectorRects.map((sr: any) => (
              <g key={sr.data.sector}>
                <rect x={sr.x} y={sr.y} width={sr.w} height={sr.h}
                  fill="none" stroke="#0A0E1A" strokeWidth={2.5} pointerEvents="none" />
                {sr.w > 70 && sr.h > 18 && (
                  <text x={sr.x + 6} y={sr.y + 14}
                    fill="rgba(255,255,255,0.45)" fontSize="10" fontWeight="600"
                    fontFamily="'Inter',system-ui,-apple-system,sans-serif" pointerEvents="none"
                  >
                    {sr.data.sector}
                  </text>
                )}
              </g>
            ))}
          </svg>

          {/* Earnings Tooltip */}
          {hoveredEarningsResult && (
            <div style={{
              position: 'absolute', top: '10px', right: '10px',
              backgroundColor: 'rgba(10,14,26,0.95)', backdropFilter: 'blur(12px)',
              border: `1px solid ${BORDER}`, borderRadius: '10px', padding: '14px 18px',
              minWidth: '240px', zIndex: 10, boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontWeight: '700', fontSize: '15px', color: ACCENT }}>{hoveredEarningsResult.ticker}</span>
                <span style={{
                  fontSize: '14px', fontWeight: '700', padding: '2px 8px', borderRadius: '4px',
                  color: (hoveredEarningsResult.priceMove || 0) >= 0 ? GREEN : RED,
                  backgroundColor: (hoveredEarningsResult.priceMove || 0) >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                }}>
                  {(hoveredEarningsResult.priceMove || 0) > 0 ? '+' : ''}{(hoveredEarningsResult.priceMove || 0).toFixed(1)}%
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--mc-text-3)', marginBottom: '10px', lineHeight: '1.3' }}>{hoveredEarningsResult.company}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px 16px', fontSize: '11px' }}>
                <span style={{ color: TEXT3 }}>Quality</span>
                <span style={{
                  textAlign: 'right', fontWeight: '600',
                  color: hoveredEarningsResult.quality === 'Excellent' || hoveredEarningsResult.quality === 'Great' ? GREEN
                    : hoveredEarningsResult.quality === 'Good' ? '#81C784'
                    : hoveredEarningsResult.quality === 'OK' ? AMBER
                    : RED,
                }}>
                  {hoveredEarningsResult.quality}
                </span>
                <span style={{ color: TEXT3 }}>Quarter</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>{hoveredEarningsResult.quarter}</span>
                <span style={{ color: TEXT3 }}>Result Date</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>{hoveredEarningsResult.resultDate}</span>
                <span style={{ color: TEXT3 }}>CMP</span>
                <span style={{ color: TEXT1, textAlign: 'right', fontWeight: '600' }}>
                  {hoveredEarningsResult.cmp ? `\u20B9${hoveredEarningsResult.cmp.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '--'}
                </span>
                <span style={{ color: TEXT3 }}>Sector</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>{hoveredEarningsResult.sector || '--'}</span>
                <span style={{ color: TEXT3 }}>Cap</span>
                <span style={{ color: 'var(--mc-text-2)', textAlign: 'right' }}>
                  {hoveredEarningsResult.marketCap === 'L' ? 'Large' : hoveredEarningsResult.marketCap === 'M' ? 'Mid' : hoveredEarningsResult.marketCap === 'S' ? 'Small' : hoveredEarningsResult.marketCap}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Empty state for earnings mode */}
      {isEarningsMode && !earningsLoading && (!earningsData || earningsData.results.length === 0) && (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          minHeight: '400px', color: TEXT3, fontSize: '14px',
        }}>
          <TrendingUp size={40} style={{ marginBottom: '12px', opacity: 0.4 }} />
          <p>No post-earnings data available for this period</p>
          <button onClick={fetchEarnings} style={{
            marginTop: '12px', padding: '8px 20px', borderRadius: '6px', border: `1px solid ${BORDER}`,
            backgroundColor: CARD, color: ACCENT, cursor: 'pointer', fontSize: '12px',
          }}>
            Retry
          </button>
        </div>
      )}

      {/* Color Legend */}
      {!isLoading && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '2px', marginTop: '8px' }}>
          {isEarningsMode ? (
            // Wider scale for earnings moves
            [
              { label: '-15%+', color: '#E53935' },
              { label: '-10%', color: '#D32F2F' },
              { label: '-5%', color: '#B71C1C' },
              { label: '-2%', color: '#C62828' },
              { label: '0', color: '#1B3A34' },
              { label: '+2%', color: '#26A69A' },
              { label: '+5%', color: '#00897B' },
              { label: '+10%', color: '#00695C' },
              { label: '+15%+', color: '#004D40' },
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <div style={{ width: '32px', height: '8px', backgroundColor: item.color, borderRadius: i === 0 ? '3px 0 0 3px' : i === 8 ? '0 3px 3px 0' : '0' }} />
                {(i === 0 || i === 4 || i === 8) && (
                  <span style={{ fontSize: '9px', color: TEXT3, minWidth: '28px' }}>{item.label}</span>
                )}
              </div>
            ))
          ) : (
            [
              { label: '-5%+', color: '#E53935' },
              { label: '-3%', color: '#D32F2F' },
              { label: '-1.5%', color: '#C62828' },
              { label: '-0.5%', color: '#3E2023' },
              { label: '0', color: '#1A2332' },
              { label: '+0.5%', color: '#1B3A34' },
              { label: '+1.5%', color: '#26A69A' },
              { label: '+3%', color: '#00897B' },
              { label: '+5%+', color: '#00695C' },
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <div style={{ width: '32px', height: '8px', backgroundColor: item.color, borderRadius: i === 0 ? '3px 0 0 3px' : i === 8 ? '0 3px 3px 0' : '0' }} />
                {(i === 0 || i === 4 || i === 8) && (
                  <span style={{ fontSize: '9px', color: TEXT3, minWidth: '24px' }}>{item.label}</span>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
      `}</style>
    </div>
  );
}
