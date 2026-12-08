'use client';

import React, { useEffect, useState } from 'react';
import { EmptyState } from '@/components/design-system';
import { getConvictionList } from '@/lib/conviction-beats';
import { CHAT_ID } from '@/lib/config';
import { quoteForHolding, valueHolding } from '@/lib/us-book/valuation';
import type { UsHolding } from '@/lib/us-book/model';
import { getStoredHoldings } from '../portfolio/helpers';
import {
  normalizeSymbol,
  toQuoteLite,
  extractQuoteRows,
  computeHHI,
  gradeHHI,
  topNConcentration,
  valueRiskPositions,
  recentRiskMark,
  type RiskPosition,
} from '@/lib/risk-metrics';

// ── theme tokens (CSS vars only, for theme switching) ───────────────────────
const C = {
  bg0: 'var(--mc-bg-0)',
  bg1: 'var(--mc-bg-1)',
  bg2: 'var(--mc-bg-2)',
  bg3: 'var(--mc-bg-3)',
  bg4: 'var(--mc-bg-4)',
  t0: 'var(--mc-text-0)',
  t1: 'var(--mc-text-1)',
  t2: 'var(--mc-text-2)',
  t3: 'var(--mc-text-3)',
  t4: 'var(--mc-text-4)',
  b1: 'var(--mc-border-1)',
  b2: 'var(--mc-border-2)',
  b3: 'var(--mc-border-3)',
  bull: 'var(--mc-bullish)',
  bear: 'var(--mc-bearish)',
  warn: 'var(--mc-warn)',
  err: 'var(--mc-err)',
  info: 'var(--mc-info)',
  accent: 'var(--mc-accent)',
  cyan: 'var(--mc-cyan)',
  saffron: 'var(--mc-saffron)',
  purple: 'var(--mc-state-persistent)',
} as const;

const MONO = 'ui-monospace,"SF Mono",Menlo,monospace';
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', fontFamily: MONO };

// ── thresholds ──────────────────────────────────────────────────────────────
const SINGLE_NAME_FLAG = 0.15;   // 15% of book
const SECTOR_FLAG = 0.35;        // 35% of book
const DRAWDOWN_FLAG = 25;        // % off 52w high
const THIN_LIQUIDITY_ABS = 50_000; // fallback abs threshold for volume-like proxy

// Quote sectors that are too generic to trust — a real sector source should win over these.
const GENERIC_SECTORS = new Set(['other', 'unknown', '-', 'n/a', 'na']);
/** A quote sector is usable only when non-empty AND not a generic placeholder. */
function usableSector(s: string | null | undefined): string | null {
  const v = (s || '').trim();
  return v && !GENERIC_SECTORS.has(v.toLowerCase()) ? v : null;
}

// ── formatting ──────────────────────────────────────────────────────────────
const pct = (n: number | null | undefined, dp = 1) =>
  n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(dp)}%`;

function money(n: number | null | undefined, currency: string | null = 'INR'): string {
  if (n == null || !Number.isFinite(n) || !currency || !/^[A-Z]{3}$/.test(currency)) return '—';
  if (currency === 'INR' && Math.abs(n) >= 1e5) {
    const crore = Math.abs(n) >= 1e7;
    return `${n < 0 ? '-' : ''}₹${(Math.abs(n) / (crore ? 1e7 : 1e5)).toFixed(2)} ${crore ? 'Cr' : 'L'}`;
  }
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
}

function quoteStamp(at: unknown): string {
  if (typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return '—';
  return new Date(at).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
}

// ── small presentational atoms ──────────────────────────────────────────────
function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      style={{
        background: C.bg1,
        border: `1px solid ${C.b1}`,
        borderRadius: 10,
        padding: 16,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: C.t1, letterSpacing: 0.3 }}>{children}</div>
      {hint ? <div style={{ fontSize: 11, color: C.t3, marginTop: 2 }}>{hint}</div> : null}
    </div>
  );
}

function Tile({
  label, value, sub, tone,
}: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'warn' | 'bad' | 'info' }) {
  const toneColor =
    tone === 'bad' ? C.err : tone === 'warn' ? C.warn : tone === 'good' ? C.bull : tone === 'info' ? C.info : C.t0;
  return (
    <Card style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, color: C.t3, textTransform: 'uppercase', letterSpacing: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
      <div style={{ ...NUM, fontSize: 24, fontWeight: 700, color: toneColor, marginTop: 6, lineHeight: 1.1 }}>{value}</div>
      {sub != null ? <div style={{ fontSize: 11, color: C.t3, marginTop: 4 }}>{sub}</div> : null}
    </Card>
  );
}

function Bar({
  label, rightLabel, frac, color, flagged,
}: { label: React.ReactNode; rightLabel: React.ReactNode; frac: number; color: string; flagged?: boolean }) {
  const w = Math.max(0, Math.min(1, frac)) * 100;
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
        <span style={{ color: flagged ? C.warn : C.t2, fontWeight: flagged ? 700 : 500, display: 'flex', gap: 6, alignItems: 'center' }}>
          {flagged ? <span aria-hidden>⚠</span> : null}{label}
        </span>
        <span style={{ ...NUM, color: C.t2 }}>{rightLabel}</span>
      </div>
      <div style={{ height: 8, background: C.bg3, borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${w}%`, height: '100%', background: color, borderRadius: 4, transition: 'width .3s' }} />
      </div>
    </div>
  );
}

// ── holdings and quote sources ──────────────────────────────────────────────
interface DeskData {
  positions: RiskPosition[];
  totalValueInr: number;
  indiaSource: 'Saved book' | 'Browser copy' | 'Unavailable';
  usSource: 'Saved book' | 'Unavailable';
  indiaSnapshot: string | null;
  usdInr: { rate: number; at: string } | null;
}

type RiskInput = Omit<RiskPosition, 'marketValue' | 'marketValueInr' | 'weight'>;
const REGION_COLORS = [C.accent, C.cyan, C.saffron, C.purple, C.info, C.bull];
const INDIA_FIELDS = 'ticker,symbol,price,sector,industry,staleEOD,pctOf52wHigh,week52High,yearHigh,distFrom52wHigh,volume,totalTradedVolume';
const US_FIELDS = 'ticker,symbol,sector,industry';

async function readRiskJson(path: string, signal: AbortSignal) {
  if (signal.aborted) return null;
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 25_000);
  try {
    const response = await fetch(path, { cache: 'no-store', signal: request.signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

async function loadDesk(signal: AbortSignal): Promise<DeskData> {
  const read = (path: string) => readRiskJson(path, signal);
  const [india, foreign] = await Promise.all([
    read(`/api/portfolio?chatId=${encodeURIComponent(CHAT_ID)}`),
    read('/api/v1/us-book'),
  ]);
  const indiaKnown = Array.isArray(india?.holdings) && typeof india.exists === 'boolean';
  const local = getStoredHoldings();
  const useLocal = (!indiaKnown || !india.exists) && Array.isArray(local) && local.length > 0;
  const indiaHoldings = (useLocal ? local : indiaKnown ? india.holdings as typeof local : [])
    .filter(h => h && typeof h.symbol === 'string');
  const usKnown = foreign?.ok === true && Array.isArray(foreign.book?.holdings);
  const foreignHoldings: UsHolding[] = usKnown ? foreign.book.holdings : [];
  const indiaTickers = Array.from(new Set(indiaHoldings.map(h => normalizeSymbol(h.symbol)).filter(Boolean)));
  const usTickers = Array.from(new Set(foreignHoldings.filter(h => h.listing === 'US').map(h => h.ticker)));
  const tickerQuery = (tickers: string[]) => encodeURIComponent(tickers.join(','));
  const [indiaQuotes, foreignQuotes, usSectors, screener, grades] = await Promise.all([
    indiaTickers.length ? read(`/api/market/quotes?market=india&fields=${INDIA_FIELDS}&tickers=${tickerQuery(indiaTickers)}`) : null,
    foreignHoldings.length ? read('/api/v1/us-book/quotes?includeInr=1') : null,
    usTickers.length ? read(`/api/market/quotes?market=us&fields=${US_FIELDS}&tickers=${tickerQuery(usTickers)}`) : null,
    indiaTickers.length ? read('/api/market/sector-map') : null,
    indiaTickers.length ? read(`/api/v1/portfolio/earnings-grades?tickers=${tickerQuery(indiaTickers)}`) : null,
  ]);

  const indiaMarks = new Map(extractQuoteRows(indiaQuotes).map(row => [normalizeSymbol(row?.ticker ?? row?.symbol), row]));
  const usSector = new Map(extractQuoteRows(usSectors).map(row => [normalizeSymbol(row?.ticker ?? row?.symbol), usableSector(row?.sector ?? row?.industry)]));
  const gradeSector = new Map(Object.entries(grades?.results || {}).map(([symbol, row]) =>
    [normalizeSymbol(symbol), usableSector((row as { sector?: string } | null)?.sector)]));
  let convictionSector = new Map<string, string | null>();
  try { convictionSector = new Map(getConvictionList().map(e => [normalizeSymbol(e.ticker), usableSector(e.sector)])); } catch {}
  const usdQuote = foreignQuotes?.usdToInr;
  const now = Date.now();
  const recentIndiaSnapshot = recentRiskMark(indiaQuotes?.updatedAt, now);
  const usdInr = usdQuote && typeof usdQuote.rate === 'number' && Number.isFinite(usdQuote.rate) && usdQuote.rate > 0
    && recentRiskMark(usdQuote.at, now) ? { rate: usdQuote.rate, at: usdQuote.at } : null;
  const ratesToInr: Record<string, number> = {};
  if (usdInr) {
    ratesToInr.USD = usdInr.rate;
    for (const [currency, detail] of Object.entries(foreignQuotes?.fxDetail ?? {})) {
      const fx = detail as { rate?: unknown; at?: unknown } | null;
      if (typeof fx?.rate === 'number' && Number.isFinite(fx.rate) && fx.rate > 0 && recentRiskMark(fx.at, now)) {
        ratesToInr[currency] = fx.rate * usdInr.rate;
      }
    }
  }

  const rows: RiskInput[] = [];
  for (const h of indiaHoldings) {
    const symbol = normalizeSymbol(h.symbol);
    const quantity = Number(h.quantity);
    if (!symbol || !Number.isFinite(quantity) || quantity <= 0) continue;
    const raw = indiaMarks.get(symbol);
    // zzz1361: the last close (staleEOD = the exchange's end-of-day price) is a fair mark for weights and risk;
    // dropping it left every India holding without a value outside market hours.
    const quote = !recentIndiaSnapshot ? null : toQuoteLite(raw, 'india');
    const livePrice = quote?.price && quote.price > 0 ? quote.price : null;
    const cost = Number(h.entryPrice);
    const entryPrice = Number.isFinite(cost) && cost > 0 ? cost : null;
    rows.push({
      id: `IN:${h.symbol}`, symbol, venue: 'India book', currency: 'INR', quantity, entryPrice, region: 'india',
      livePrice, pnlPct: livePrice !== null && entryPrice !== null ? (livePrice / entryPrice - 1) * 100 : null,
      sector: usableSector(screener?.sectors?.[symbol]) ?? usableSector(quote?.sector) ?? gradeSector.get(symbol) ?? convictionSector.get(symbol) ?? 'Unclassified',
      distFromHigh: livePrice === null ? null : quote?.distFromHigh ?? null,
      liquidity: livePrice === null ? null : Number(raw?.volume ?? raw?.totalTradedVolume) || null,
      quoteTime: livePrice === null ? null : indiaQuotes?.updatedAt ?? null,
    });
  }

  for (const h of foreignHoldings) {
    const q = quoteForHolding(h, foreignQuotes?.quotes ?? {});
    const quote = q?.currency === h.currency && recentRiskMark(q.marketTime, now) ? q : null;
    const value = valueHolding(h, quote);
    const price = value.price;
    rows.push({
      id: `FOREIGN:${h.ticker}:${h.exchange}`, symbol: h.ticker, venue: h.exchange || 'US book', currency: h.currency,
      quantity: h.quantity, entryPrice: h.avgPrice, region: 'us', livePrice: price, pnlPct: value.pnlPct,
      sector: h.listing === 'US' ? usSector.get(normalizeSymbol(h.ticker)) ?? 'Unclassified' : 'Unclassified',
      distFromHigh: price !== null && quote?.week52High && quote.week52High > 0 ? Math.max(0, 100 * (1 - price / quote.week52High)) : null,
      liquidity: price !== null ? quote?.volume ?? null : null,
      quoteTime: quote?.marketTime ?? null,
    });
  }
  const { positions, totalValueInr } = valueRiskPositions(rows, ratesToInr);
  positions.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  return {
    positions, totalValueInr,
    indiaSource: useLocal ? 'Browser copy' : indiaKnown ? 'Saved book' : 'Unavailable',
    usSource: usKnown ? 'Saved book' : 'Unavailable',
    indiaSnapshot: typeof indiaQuotes?.updatedAt === 'string' ? indiaQuotes.updatedAt : null,
    usdInr,
  };
}

export default function RiskDeskPage() {
  const [desk, setDesk] = useState<DeskData | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    void loadDesk(ctl.signal).then(result => {
      if (!ctl.signal.aborted) setDesk(result);
    }).catch(() => {
      if (!ctl.signal.aborted) setDesk({ positions: [], totalValueInr: 0, indiaSource: 'Unavailable',
        usSource: 'Unavailable', indiaSnapshot: null, usdInr: null });
    }).finally(() => {
      if (!ctl.signal.aborted) setLoading(false);
    });
    return () => ctl.abort();
  }, [attempt]);

  const complete = desk?.indiaSource === 'Saved book' && desk.usSource === 'Saved book';
  return (
    <Page>
      <Header loading={loading} onRefresh={() => setAttempt(n => n + 1)} />
      {desk && (
        <p role="status" style={{ fontSize: 12, color: complete ? C.t3 : C.warn, margin: '10px 0' }}>
          India · {desk.indiaSource} · US book · {desk.usSource}
          {desk.indiaSnapshot && <> · India quote snapshot {quoteStamp(desk.indiaSnapshot)}</>}
        </p>
      )}
      {!desk ? <Card style={{ marginTop: 16, color: C.t3 }}>Reading saved positions…</Card>
        : desk.positions.length > 0 ? <DeskBody desk={desk} />
        : <Card style={{ marginTop: 16 }}>
          <EmptyState icon="🛡️" title={complete ? 'No saved positions' : 'Position data is unavailable'}
            hint={complete ? 'Add positions to either portfolio book to see their concentration and currency exposure.' : 'Refresh the saved books to check for positions.'} pad={5} />
        </Card>}
    </Page>
  );
}

// ── layout shells ────────────────────────────────────────────────────────────
function Page({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ background: C.bg0, minHeight: '100%', padding: 20, color: C.t1, fontFamily: 'inherit' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>{children}</div>
    </div>
  );
}

function Header({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: C.t0 }}>Risk &amp; Concentration Desk</h1>
        <p style={{ fontSize: 13, color: C.t3, margin: '4px 0 0' }}>Position, sector and currency exposure across your portfolio books.</p>
      </div>
      <button type="button" disabled={loading} onClick={onRefresh}
        style={{ border: `1px solid ${C.b2}`, borderRadius: 6, color: C.t1, background: C.bg2, padding: '7px 10px' }}>
        {loading ? 'Reading market data…' : 'Refresh risk data'}
      </button>
    </div>
  );
}

function DeskBody({ desk }: { desk: DeskData }) {
  const { positions, totalValueInr } = desk;
  const priced = positions.filter((p): p is RiskPosition & { weight: number } => p.weight !== null);
  const pricedCount = priced.length;
  const missingQuotes = positions.filter(p => p.marketValue === null).length;
  const missingFx = positions.length - pricedCount - missingQuotes;
  const weights = priced.map(p => p.weight);
  const largest = priced[0];
  const hhi = pricedCount > 0 ? computeHHI(weights) : null;
  const grade = hhi === null ? null : gradeHHI(hhi);
  const top5 = pricedCount > 0 ? topNConcentration(weights, 5) : null;
  const byCurrency = new Map<string, number>();
  for (const p of priced) {
    if (p.currency) byCurrency.set(p.currency, (byCurrency.get(p.currency) ?? 0) + p.weight);
  }
  const currencies = Array.from(byCurrency).sort((a, b) => b[1] - a[1]);
  const foreignPositions = positions.filter(p => p.region === 'us');

  // sector aggregation
  const sectorMap = new Map<string, number>();
  for (const p of priced) sectorMap.set(p.sector, (sectorMap.get(p.sector) || 0) + p.weight);
  const sectors = [...sectorMap.entries()].map(([name, w]) => ({ name, w })).sort((a, b) => b.w - a.w);

  // drawdown stats
  const drawdownRows = priced.filter((p) => p.distFromHigh != null).sort((a, b) => (b.distFromHigh || 0) - (a.distFromHigh || 0));
  const deepDrawRows = drawdownRows.filter((p) => (p.distFromHigh || 0) > DRAWDOWN_FLAG);
  const bookOffHighsPct = deepDrawRows.reduce((a, p) => a + p.weight, 0) * 100;
  const deepDrawCount = deepDrawRows.length;

  // Compare share volume within each venue.
  const volumes = new Map<string, number[]>();
  for (const p of positions) {
    if (p.liquidity !== null && Number.isFinite(p.liquidity) && p.liquidity > 0) {
      const group = volumes.get(p.venue) ?? [];
      group.push(p.liquidity);
      volumes.set(p.venue, group);
    }
  }
  const cutoffs = new Map(Array.from(volumes, ([venue, group]) => {
    group.sort((a, b) => a - b);
    return [venue, group.length >= 4 ? Math.max(THIN_LIQUIDITY_ABS, group[Math.floor(group.length / 4)]) : THIN_LIQUIDITY_ABS];
  }));
  const thinRows = positions.filter(p => p.liquidity !== null && p.liquidity > 0 && p.liquidity < (cutoffs.get(p.venue) ?? 0));

  // ── risk flags ──────────────────────────────────────────────────────────
  const flags: { tone: 'bad' | 'warn'; text: string }[] = [];
  if (missingQuotes > 0) flags.push({ tone: 'warn', text: `${missingQuotes} of ${positions.length} positions lack a usable quote.` });
  if (missingFx > 0) flags.push({ tone: 'warn', text: `${missingFx} ${missingFx === 1 ? 'position needs' : 'positions need'} a recent exchange rate for an INR weight.` });
  for (const p of priced) {
    if (p.weight > SINGLE_NAME_FLAG) {
      flags.push({ tone: p.weight > 0.25 ? 'bad' : 'warn', text: `${p.symbol} is ${(p.weight * 100).toFixed(0)}% of priced exposure.` });
    }
  }
  for (const s of sectors) {
    if (s.w > SECTOR_FLAG) flags.push({ tone: 'bad', text: `${s.name} is ${(s.w * 100).toFixed(0)}% of priced exposure.` });
  }
  if (hhi !== null && hhi > 2500) flags.push({ tone: 'warn', text: `HHI for priced equity is ${Math.round(hhi)}.` });
  if (top5 !== null && top5 > 70 && pricedCount > 5) flags.push({ tone: 'warn', text: `Top-5 names are ${top5.toFixed(0)}% of priced exposure.` });
  if (deepDrawCount > 0) {
    flags.push({ tone: deepDrawCount >= 3 ? 'bad' : 'warn', text: `${deepDrawCount} holding${deepDrawCount > 1 ? 's sit' : ' sits'} >${DRAWDOWN_FLAG}% below the 52-week high.` });
  }
  if (thinRows.length > 0) {
    flags.push({ tone: 'warn', text: `${thinRows.length} holding${thinRows.length > 1 ? 's show' : ' shows'} low quoted share volume.` });
  }

  return (
    <>
      {/* 1. SUMMARY TILES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginTop: 16 }}>
        <Tile label="Positions" value={positions.length} sub={`${pricedCount} of ${positions.length} valued in INR`} />
        <Tile
          label="Largest position"
          value={largest ? pct(largest.weight * 100, 0) : '—'}
          sub={largest ? largest.symbol : undefined}
          tone={largest ? (largest.weight > SINGLE_NAME_FLAG ? 'bad' : 'good') : undefined}
        />
        <Tile label="Top-5 concentration" value={pct(top5, 0)} sub={pricedCount > 0 ? `of ${pricedCount} priced holdings` : undefined} tone={top5 !== null && top5 > 70 ? 'warn' : undefined} />
        <Tile label="HHI" value={hhi === null ? '—' : Math.round(hhi)} sub={grade?.label} tone={grade?.tone} />
        <Tile label="Gross priced exposure" value={pricedCount > 0 ? money(totalValueInr) : '—'} sub="INR · long and short positions" tone="info" />
      </div>

      {/* 2 + 4 side by side on wide screens */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 16, marginTop: 16 }}>
        {/* 2. CONCENTRATION */}
        <Card>
          <SectionTitle hint="Share of priced exposure in INR. Names over 15% flagged.">Position concentration</SectionTitle>
          {pricedCount === 0 && <span style={{ color: C.t3 }}>Waiting for usable prices.</span>}
          {priced.map((p, i) => (
            <Bar
              key={p.id}
              label={<span>{p.symbol} · {p.venue}</span>}
              rightLabel={pct(p.weight * 100)}
              frac={p.weight}
              color={p.weight > SINGLE_NAME_FLAG ? C.err : REGION_COLORS[i % REGION_COLORS.length]}
              flagged={p.weight > SINGLE_NAME_FLAG}
            />
          ))}
        </Card>

        {/* 3. SECTOR */}
        <Card>
          <SectionTitle hint="Aggregated by sector. Any sector over 35% flagged.">Sector exposure</SectionTitle>
          {pricedCount === 0 && <span style={{ color: C.t3 }}>Waiting for usable prices.</span>}
          {sectors.map((s) => (
            <Bar
              key={s.name}
              label={s.name}
              rightLabel={pct(s.w * 100)}
              frac={s.w}
              color={s.w > SECTOR_FLAG ? C.err : C.accent}
              flagged={s.w > SECTOR_FLAG}
            />
          ))}
        </Card>
      </div>

      {pricedCount > 0 && (
        <Card style={{ marginTop: 16 }}>
          <SectionTitle hint="Share of gross exposure after conversion to INR.">Exposure by currency</SectionTitle>
          {currencies.map(([currency, share], i) => (
            <Bar key={currency} label={currency} rightLabel={pct(100 * share)} frac={share}
              color={REGION_COLORS[i % REGION_COLORS.length]} />
          ))}
        </Card>
      )}

      {foreignPositions.length > 0 && (
        <Card style={{ marginTop: 16 }}>
          <SectionTitle hint={desk.usdInr
            ? `Yahoo Finance · USD/INR ${desk.usdInr.rate.toFixed(2)} as of ${quoteStamp(desk.usdInr.at)}`
            : 'Yahoo Finance · USD/INR unavailable'}>
            US book prices and currency conversion
          </SectionTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 620 }}>
              <thead><tr style={{ background: C.bg3, color: C.t3 }}>
                {['Symbol', 'Venue', 'Quote as of', 'Currency', 'Native value', 'INR value'].map((h, i) => (
                  <th key={h} style={{ padding: '8px 12px', textAlign: i > 3 ? 'right' : 'left' }}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {foreignPositions.map(p => <tr key={p.id} style={{ borderTop: `1px solid ${C.b3}` }}>
                  <td style={{ padding: '8px 12px', fontWeight: 600 }}>{p.symbol}</td>
                  <td style={{ padding: '8px 12px' }}>{p.venue}</td>
                  <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>{quoteStamp(p.quoteTime)}</td>
                  <td style={{ padding: '8px 12px' }}>{p.currency}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', ...NUM }}>{money(p.marketValue, p.currency)}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', ...NUM }}>{money(p.marketValueInr)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 12, color: C.t3, margin: '10px 0 0' }}>P&amp;L uses each holding’s native currency. INR values use exchange rates from Yahoo Finance.</p>
        </Card>
      )}

      {/* 5. DRAWDOWN (only if data available) */}
      {drawdownRows.length > 0 ? (
        <Card style={{ marginTop: 16 }}>
          <SectionTitle hint={`Distance below 52-week high. ${pct(bookOffHighsPct, 0)} of priced exposure sits >${DRAWDOWN_FLAG}% off highs.`}>
            Drawdown / distance from 52-week high
          </SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: '0 24px' }}>
            {drawdownRows.map((p) => (
              <Bar
                key={p.id}
                label={<span>{p.symbol} · {p.venue}</span>}
                rightLabel={`-${(p.distFromHigh || 0).toFixed(0)}%`}
                frac={(p.distFromHigh || 0) / 100}
                color={(p.distFromHigh || 0) > DRAWDOWN_FLAG ? C.warn : C.t4}
                flagged={(p.distFromHigh || 0) > DRAWDOWN_FLAG}
              />
            ))}
          </div>
        </Card>
      ) : null}

      {/* 6. LIQUIDITY (only if data available) */}
      {thinRows.length > 0 ? (
        <Card style={{ marginTop: 16 }}>
          <SectionTitle hint="Low share volume in the latest available session, compared within the same venue.">
            Liquidity / thin-float watch
          </SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {thinRows.map((p) => (
              <span key={p.id} style={{ ...NUM, fontSize: 12, background: C.bg2, border: `1px solid ${C.warn}`, color: C.t1, borderRadius: 6, padding: '4px 10px' }}>
                {p.symbol} · {p.venue} · {p.liquidity?.toLocaleString()} shares
              </span>
            ))}
          </div>
        </Card>
      ) : null}

      {/* 7. RISK FLAGS */}
      <Card style={{ marginTop: 16 }}>
        <SectionTitle hint="Concrete warnings derived from the metrics above.">Risk flags</SectionTitle>
        {flags.length === 0 ? (
          <div style={{ fontSize: 13, color: C.bull, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span aria-hidden>✓</span> No material concentration, sector, drawdown or liquidity warnings.
          </div>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {flags.map((f, i) => (
              <li key={i} style={{ fontSize: 13, color: f.tone === 'bad' ? C.err : C.warn, lineHeight: 1.4 }}>{f.text}</li>
            ))}
          </ul>
        )}
      </Card>

      {/* 8. POSITIONS TABLE */}
      <Card style={{ marginTop: 16, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 16, paddingBottom: 8 }}>
          <SectionTitle hint="Native quotes and values. Weights use gross exposure in INR.">Positions</SectionTitle>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 760 }}>
            <thead>
              <tr style={{ background: C.bg3, color: C.t3, textAlign: 'right' }}>
                {['Symbol', 'Book / venue', 'Sector', 'Qty', 'Entry', 'Quote', 'Value', 'Weight', 'P&L%', 'Off high'].map((h, i) => (
                  <th key={h} style={{ padding: '8px 12px', textAlign: i <= 2 ? 'left' : 'right', fontWeight: 600, whiteSpace: 'nowrap', position: 'sticky', top: 0 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.id} style={{ borderTop: `1px solid ${C.b3}` }}>
                  <td style={{ padding: '8px 12px', color: C.t1, fontWeight: 600, whiteSpace: 'nowrap' }}>{p.symbol}</td>
                  <td style={{ padding: '8px 12px' }}>{p.venue}</td>
                  <td style={{ padding: '8px 12px', color: C.t2, whiteSpace: 'nowrap', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.sector}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: C.t2, ...NUM }}>{p.quantity.toLocaleString()}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: C.t2, ...NUM }}>{money(p.entryPrice, p.currency)}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: p.livePrice == null ? C.t4 : C.t1, ...NUM }}>{money(p.livePrice, p.currency)}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: C.t1, ...NUM }}>{money(p.marketValue, p.currency)}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: (p.weight ?? 0) > SINGLE_NAME_FLAG ? C.err : C.t1, fontWeight: (p.weight ?? 0) > SINGLE_NAME_FLAG ? 700 : 400, ...NUM }}>{p.weight === null ? '—' : pct(p.weight * 100)}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: p.pnlPct == null ? C.t4 : p.pnlPct >= 0 ? C.bull : C.bear, ...NUM }}>
                    {p.pnlPct == null ? '—' : `${p.pnlPct >= 0 ? '+' : ''}${p.pnlPct.toFixed(1)}%`}
                  </td>
                  <td style={{ padding: '8px 12px', textAlign: 'right', color: (p.distFromHigh || 0) > DRAWDOWN_FLAG ? C.warn : C.t3, ...NUM }}>
                    {p.distFromHigh == null ? '—' : `-${p.distFromHigh.toFixed(0)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div style={{ fontSize: 11, color: C.t4, marginTop: 14, lineHeight: 1.5 }}>
        Gross weights include the absolute value of long and short positions with usable prices and exchange rates. Cash balances are tracked separately in each book.
      </div>
    </>
  );
}
