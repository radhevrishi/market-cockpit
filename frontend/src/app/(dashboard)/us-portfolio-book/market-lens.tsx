// US PORTFOLIO BOOK — market check: how each holding and the whole book stand in the market
// (trend, relative strength, 3-month / 1-year move, distance from highs) and today vs the S&P 500.  (zzz1388)
// Figures from our US stock-screener (slim answer) and the S&P 500 from the options-ideas market panel.
'use client';

import { useEffect, useMemo, useState } from 'react';
import type { UsBookView } from '@/lib/us-book/analytics';
import { lensRows, lensSummary, type LensRow, type LensSummary, type SlimFigures } from '@/lib/us-book/market-lens';
import { SortableTable, type Col } from './sortable-table';
import { C, pct, wt, tone, card, cardTitle, Tile } from './ui';

export interface MarketLens { rows: LensRow[]; sum: LensSummary; loading: boolean; spDay: number | null }

export function useMarketLens(view: UsBookView | null): MarketLens | null {
  const [slim, setSlim] = useState<Record<string, SlimFigures>>({});
  const [spDay, setSpDay] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const sig = view ? view.rows.filter((r) => r.listing === 'US').map((r) => r.ticker.toUpperCase()).sort().join(',') : '';
  useEffect(() => {
    if (!sig) return;
    let alive = true; setLoading(true);
    const t = sig.split(',');
    const chunks: string[][] = []; for (let i = 0; i < t.length; i += 60) chunks.push(t.slice(i, i + 60));
    Promise.all(chunks.map((c) => fetch(`/api/v1/stock-screener?market=US&tickers=${encodeURIComponent(c.join(','))}`, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)))
      .then((answers) => {
        if (!alive) return;
        const m: Record<string, SlimFigures> = {};
        for (const a of answers) for (const row of (a?.rows || a?.slim || []) as any[]) if (row?.t) m[String(row.t).toUpperCase()] = row;
        setSlim(m);
      }).finally(() => { if (alive) setLoading(false); });
    fetch('/api/v1/options-ideas?panel=1', { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { const us = Array.isArray(j?.panel) ? j.panel.find((p: any) => p?.market === 'US') : null; if (alive) setSpDay(typeof us?.index?.chg1d === 'number' ? us.index.chg1d : null); });
    return () => { alive = false; };
  }, [sig]);
  return useMemo(() => {
    if (!view) return null;
    const rows = lensRows(view.rows, slim);
    return { rows, sum: lensSummary(rows, spDay), loading, spDay };
  }, [view, slim, spDay, loading]);
}

const TREND: Record<LensRow['trend'], { label: string; color: string; help: string }> = {
  strong: { label: 'Strong', color: C.green, help: 'Weekly Stage 2 and above its 50-day and 200-day lines' },
  ok: { label: 'OK', color: C.cyan, help: 'Above its 200-day line, not a clean Stage 2' },
  weak: { label: 'Weak', color: C.amber, help: 'Under its 200-day line or weekly Stage 3' },
  broken: { label: 'Broken', color: C.red, help: 'Weekly Stage 4 or 10%+ under its 200-day line' },
  unknown: { label: 'No data', color: C.faint, help: 'Not in our US screener data' },
};

export function MarketLensSection({ lens, totalUsd }: { lens: MarketLens; totalUsd: number }) {
  const s = lens.sum;
  const valueSum = Object.values(s.trendValue).reduce((a, b) => a + b, 0);
  const cols: Col<LensRow>[] = [
    { key: 'ticker', label: 'Ticker', sort: (r) => r.ticker, render: (r) => <span><b>{r.ticker}</b><div style={{ fontSize: 11, color: C.faint, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name || ''}</div></span> },
    { key: 'w', label: 'Weight', align: 'right', sort: (r) => r.weightPct, render: (r) => wt(r.weightPct) },
    { key: 'day', label: 'Day %', align: 'right', sort: (r) => r.dayPct, render: (r) => <span style={{ color: tone(r.dayPct) }}>{pct(r.dayPct)}</span> },
    { key: 'pnl', label: 'Overall %', align: 'right', sort: (r) => r.pnlPct, title: 'Against your average cost', render: (r) => <span style={{ color: tone(r.pnlPct) }}>{pct(r.pnlPct, 1)}</span> },
    { key: 'p3', label: '3 months', align: 'right', sort: (r) => r.perf3M, render: (r) => <span style={{ color: tone(r.perf3M) }}>{pct(r.perf3M, 1)}</span> },
    { key: 'p12', label: '1 year', align: 'right', sort: (r) => r.perf1Y, render: (r) => <span style={{ color: tone(r.perf1Y) }}>{pct(r.perf1Y, 1)}</span> },
    { key: 'rs', label: 'RS rank', align: 'right', sort: (r) => r.rs, title: '1–99: share of US stocks this one has beaten over 3, 6 and 12 months', render: (r) => <span style={{ color: r.rs == null ? C.faint : r.rs >= 70 ? C.green : r.rs < 30 ? C.red : C.dim, fontWeight: 800 }}>{r.rs ?? '—'}</span> },
    { key: 'st', label: 'Stage', align: 'right', sort: (r) => r.stage, title: 'Weekly stage (1 base · 2 uptrend · 3 top · 4 downtrend)', render: (r) => <span style={{ color: r.stage === 2 ? C.green : r.stage === 4 ? C.red : r.stage === 3 ? C.amber : C.faint }}>{r.stage ?? '—'}</span> },
    { key: 'v50', label: 'vs 50-day', align: 'right', sort: (r) => r.vs50, render: (r) => <span style={{ color: tone(r.vs50) }}>{pct(r.vs50, 1)}</span> },
    { key: 'v200', label: 'vs 200-day', align: 'right', sort: (r) => r.vs200, render: (r) => <span style={{ color: tone(r.vs200) }}>{pct(r.vs200, 1)}</span> },
    { key: 'hi', label: 'From 52w high', align: 'right', sort: (r) => r.offHigh, render: (r) => <span style={{ color: r.offHigh == null ? C.faint : r.offHigh >= -10 ? C.green : r.offHigh <= -30 ? C.red : C.dim }}>{r.offHigh == null ? '—' : `${r.offHigh.toFixed(1)}%`}</span> },
    { key: 'tr', label: 'Trend', sort: (r) => ['broken', 'weak', 'unknown', 'ok', 'strong'].indexOf(r.trend), render: (r) => <span title={TREND[r.trend].help} style={{ fontSize: 11.5, fontWeight: 800, color: TREND[r.trend].color }}>{TREND[r.trend].label}</span> },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Tile label="TODAY VS S&P 500" value={s.vsSp == null ? '—' : `${s.vsSp > 0 ? '+' : ''}${s.vsSp.toFixed(2)} pts`} color={tone(s.vsSp)} sub={`book ${pct(s.wDay)} · S&P 500 ${pct(s.spDay)}`} />
        <Tile label="3-MONTH MOVE" value={pct(s.w3M, 1)} color={tone(s.w3M)} sub="value-weighted share price move" />
        <Tile label="1-YEAR MOVE" value={pct(s.w1Y, 1)} color={tone(s.w1Y)} sub="value-weighted share price move" />
        <Tile label="AVG RS RANK" value={s.wRs == null ? '—' : Math.round(s.wRs)} color={s.wRs == null ? undefined : s.wRs >= 70 ? C.green : s.wRs < 40 ? C.red : undefined} sub="value-weighted · 50 = middle of US stocks" />
        <Tile label="ABOVE 200-DAY" value={wt(s.above200Pct, 0)} color={s.above200Pct == null ? undefined : s.above200Pct >= 60 ? C.green : s.above200Pct < 40 ? C.red : C.amber} sub={`of share value · above 50-day ${wt(s.above50Pct, 0)}`} />
        <Tile label="IN STAGE 2" value={wt(s.stage2Pct, 0)} color={tone((s.stage2Pct ?? 0) - 50)} sub={`of share value · Stage 4 ${wt(s.stage4Pct, 0)}`} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
        <div style={card}>
          <div style={cardTitle}>Trend of the money</div>
          <div style={{ height: 14, display: 'flex', borderRadius: 5, overflow: 'hidden', border: `1px solid ${C.border}` }}>
            {(Object.keys(TREND) as LensRow['trend'][]).map((k) => s.trendValue[k] > 0 && <div key={k} title={`${TREND[k].label}: ${wt((s.trendValue[k] / valueSum) * 100)}`} style={{ width: `${(s.trendValue[k] / valueSum) * 100}%`, background: TREND[k].color }} />)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 8 }}>
            {(Object.keys(TREND) as LensRow['trend'][]).map((k) => (
              <span key={k} title={TREND[k].help} style={{ fontSize: 12, color: C.dim }}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: TREND[k].color, marginRight: 5 }} />{TREND[k].label} {valueSum ? wt((s.trendValue[k] / valueSum) * 100, 0) : '—'}</span>
            ))}
          </div>
          <div style={{ fontSize: 11.5, color: C.faint, marginTop: 8 }}>Share of your share value in each trend. Near the 52-week high (within 10%): {wt(s.nearHighPct, 0)} · 30%+ below it: {wt(s.deepOffHighPct, 0)}.</div>
        </div>
        <div style={card}>
          <div style={cardTitle}>Worth a look</div>
          {lens.loading && !s.covered ? <div style={{ fontSize: 12.5, color: C.faint }}>Reading market figures…</div>
            : s.notes.length ? s.notes.map((n) => <div key={n} style={{ fontSize: 12.5, color: C.dim, marginBottom: 6 }}>• {n}</div>)
            : <div style={{ fontSize: 12.5, color: C.faint }}>Every holding is in an uptrend with fair relative strength.</div>}
          <div style={{ fontSize: 11, color: C.faint, marginTop: 6 }}>{s.covered} of {s.total} holdings found in our US screener data.</div>
        </div>
      </div>
      <div style={card}>
        <div style={cardTitle}>Market check — every holding</div>
        <SortableTable testId="us-market-lens" rows={lens.rows} cols={cols} rowKey={(r) => r.key} defaultSort={{ key: 'w', dir: 'desc' }} compact />
      </div>
    </div>
  );
}
