'use client';
// zzz1231 — Portfolio (India) → 📒 Tradebook: upload Zerodha tradebook files (any number, any order; a file or trade seen
// before is ignored), then returns (XIRR overall / this year / by fiscal year, against Nifty Smallcap 100), holdings
// inferred holdings with optional portfolio reconciliation, estimated dividends, and trades / P&L.
import { DROP_EVENT, takeDrop } from '@/lib/page-flow';
import { MAX_TRADEBOOK_FILE_ROWS, TRADEBOOK_UPLOAD_CHUNK_SIZE } from '@/lib/tradebook/import-validation';
import { TradebookRead } from './TradebookRead';
import { valuationDue } from '@/lib/tradebook/session-refresh';
import { pollWhenVisible } from '@/lib/client-fetch';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseCsv } from '@/lib/csv';
import { applyHoldingsDiff, growthPeriod, holdingsDiff, parseTradebookRows, reconcilePortfolio, type HoldingChange, type Trade } from '@/lib/tradebook/core';
import type { TradebookAnalytics } from '@/lib/tradebook/server';
import { confirmedTradebookBatch } from '@/lib/tradebook/upload-recovery';
import { C, inr, pct, tone, Card, Kpi, th, thL, td, tdL } from './tb-ui';
import {AnnualReturns} from './AnnualReturns';
import { StockAnalytics, SortTable } from './StockAnalytics';

type H = { symbol: string; entryPrice: number; quantity: number; weight: number; addedAt: string; notes?: string };
async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
}


const pctTxt = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)}%`);

function TipRow({ color, label, value, sub, bold, dashed }: { color?: string; label: string; value: string; sub?: string; bold?: boolean; dashed?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '12px 1fr auto', alignItems: 'center', gap: 8, padding: '2px 0' }}>
      <span style={{ width: 10, height: dashed ? 0 : 10, borderRadius: 3, background: dashed ? 'transparent' : color, borderTop: dashed ? `2px dashed ${color}` : undefined }} />
      <span style={{ color: 'var(--mc-text-3)' }}>{label}</span>
      <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: bold ? 900 : 700, color: 'var(--mc-text-1)' }}>{value}{sub && <span style={{ display: 'block', fontSize: 10.5, fontWeight: 700 }}>{sub}</span>}</span>
    </div>
  );
}

const RANGES = [['3M', 91], ['6M', 182], ['YTD', -1], ['1Y', 365], ['3Y', 1095], ['5Y', 1826], ['Max', 0]] as const;
function GrowthChart({ pts }: { pts: TradebookAnalytics['growth'] }) {
  const [range, setRange] = useState<string>('1Y');
  const [mode, setMode] = useState<'value' | 'pct'>('value');
  const [hover, setHover] = useState<number | null>(null);
  const [showBench, setShowBench] = useState(true);
  const view = useMemo(() => {
    if (!pts.length) return pts;
    const last = Date.parse(pts[pts.length - 1].d);
    const r = RANGES.find((x) => x[0] === range)!;
    const from = r[1] === 0 ? -Infinity : r[1] === -1 ? Date.UTC(new Date(last).getUTCFullYear(), 0, 1) : last - r[1] * 86_400_000;
    return pts.filter((p) => Date.parse(p.d) >= from);
  }, [pts, range]);
  const measures = useMemo(() => view.map(point => growthPeriod(view[0], point)), [view]);
  if (pts.length < 2) return null;
  if (view.length < 2) return <div style={{ fontSize: 12, color: C.mute }}>Not enough days in this period.</div>;
  const pct = mode === 'pct';
  const W = 1000, H = 320, L = 74, R = 14, T = 14, B = 28;
  const series = {
    main: (i: number) => pct ? measures[i].priceReturn : view[i].estimated ? null : view[i].value,
    bench: (i: number) => !showBench ? null : pct ? measures[i].indexReturn : measures[i].indexValue,
    cost: (i: number) => pct ? null : view[i].cost,
  };
  const vals: number[] = [];
  view.forEach((_, i) => { for (const f of [series.main, series.bench, series.cost]) { const v = f(i); if (v != null && Number.isFinite(v)) vals.push(v); } });
  let max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.05 || 0.01; max += pad; min = pct || min < 0 ? min - pad : 0;
  const x = (i: number) => L + (i / (view.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const line = (get: (i: number) => number | null) => view.map((_, i) => { const v = get(i); return v == null ? '' : `${i && get(i - 1) != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; }).join(' ');
  const base = pct ? y(0) : H - B;
  const area = view.every((_, i) => series.main(i) !== null)
    ? `${line(series.main)} L${x(view.length - 1).toFixed(1)},${base.toFixed(1)} L${x(0).toFixed(1)},${base.toFixed(1)} Z` : null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => min + k * (max - min));
  const fmtY = (v: number) => (pct ? pctTxt(v, Math.abs(max - min) < 0.2 ? 1 : 0) : inr(v));
  const first = view[0], last = view[view.length - 1], n = view.length - 1;
  const { gain, priceReturn: bookP, indexReturn: idxP } = measures[n];
  const putIn = last.net - first.net;
  const lead = showBench && bookP !== null && idxP !== null ? bookP - idxP : null;
  const fmtD = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
  const labelIdx = [0, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4), n];
  const h = hover != null ? view[hover] : null;
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(n, Math.round(((px - L) / (W - L - R)) * n))));
  };
  const seg = (on: boolean) => ({ padding: '4px 12px', fontSize: 11.5, fontWeight: 800, border: 'none', cursor: 'pointer', background: on ? C.blue : 'transparent', color: on ? '#fff' : C.mute } as const);
  const tipLeft = hover != null ? (x(hover) / W) * 100 : 0;
  return (
    <div role="region" aria-label="Tradebook growth chart">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', border: `1px solid ${C.line}`, borderRadius: 8, overflow: 'hidden' }}>
            <button onClick={() => setMode('value')} style={seg(!pct)} aria-pressed={!pct}>₹ Value</button>
            <button onClick={() => setMode('pct')} style={seg(pct)} aria-pressed={pct}>% Return</button>
          </div>
          <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
            {RANGES.map(([k]) => <button key={k} aria-pressed={range === k} onClick={() => { setRange(k); setHover(null); }} style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 800, borderRadius: 6, cursor: 'pointer', border: `1px solid ${range === k ? C.blue : C.line}`, background: range === k ? `${C.blue}22` : 'transparent', color: range === k ? C.blue : C.mute }}>{k}</button>)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          {pct ? (
            <>
              <div style={{ fontSize: 22, fontWeight: 900, color: tone(bookP) }}>{pctTxt(bookP)}</div>
              <div style={{ fontSize: 11.5, color: C.mute }}>Price return from {fmtD(first.d)}{showBench && <> · <span style={{ color: C.violet }}>index {pctTxt(idxP)}</span></>}{lead !== null && <> · <b style={{ color: tone(lead) }}>{lead >= 0 ? 'ahead' : 'behind'} by {Math.abs(lead * 100).toFixed(1)} pts</b></>}</div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 22, fontWeight: 900, color: tone(gain) }}>{gain !== null && gain >= 0 ? '+' : ''}{inr(gain)}</div>
              <div style={{ fontSize: 11.5, color: C.mute }}>Price gain since {fmtD(first.d)} · {putIn >= 0 ? `${inr(putIn)} put in` : `${inr(-putIn)} taken out`} · return {pctTxt(bookP)}</div>
            </>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11.5, color: C.mute, alignItems: 'center', marginBottom: 4 }}>
        <span><span style={{ display: 'inline-block', width: 14, height: 3, background: C.blue, verticalAlign: 'middle', marginRight: 5, borderRadius: 2 }} />{pct ? 'Price return (Modified Dietz)' : 'Value'}</span>
        {!pct && <span><span style={{ display: 'inline-block', width: 14, borderTop: '2px dashed #94A3B8', verticalAlign: 'middle', marginRight: 5 }} />Invested (cost of the shares held)</span>}
        <label style={{ cursor: 'pointer' }}><input type="checkbox" checked={showBench} onChange={(e) => setShowBench(e.target.checked)} style={{ verticalAlign: 'middle' }} /> <span style={{ color: C.violet }}>Same money in Nifty Smallcap 100</span></label>
      </div>
      {gain === null && <p style={{ fontSize: 12, color: C.amber, margin: '6px 0' }}>The selected period has incomplete valuation coverage.</p>}
      {showBench && measures.some(m => m.indexValue != null && m.indexValue < -0.005) && <p style={{fontSize:12,color:C.mute}}>Hypothetical index comparison. Matching withdrawals required borrowing, with no financing costs included.</p>}
      {showBench && idxP === null && <p style={{ fontSize: 12, color: C.dim, margin: '6px 0' }}>A benchmark return requires matched index closes and a positive capital base.</p>}
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={pct ? 'Book return in % against the index' : 'Book value and invested amount over time'}>
          <defs>
            <linearGradient id="tbg" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={C.blue} stopOpacity={0.24} /><stop offset="100%" stopColor={C.blue} stopOpacity={0.02} /></linearGradient>
          </defs>
          {ticks.map((v, i) => (<g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--mc-border-2)" strokeWidth={0.6} /><text x={L - 8} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--mc-text-3)">{fmtY(v)}</text></g>))}
          {pct && <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--mc-text-4)" strokeWidth={1} />}
          {area && <path d={area} fill="url(#tbg)" stroke="none" />}
          {!pct && <path d={line(series.cost)} fill="none" stroke="#94A3B8" strokeWidth={1.4} strokeDasharray="5 4" />}
          {showBench && <path d={line(series.bench)} fill="none" stroke={C.violet} strokeWidth={1.6} />}
          <path d={line(series.main)} fill="none" stroke={C.blue} strokeWidth={2.2} strokeLinejoin="round" />
          {labelIdx.map((i, k) => <text key={k} x={x(i)} y={H - 8} fontSize={11} textAnchor={k === 0 ? 'start' : k === 4 ? 'end' : 'middle'} fill="var(--mc-text-3)">{fmtD(view[i].d)}</text>)}
          {hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--mc-text-4)" strokeDasharray="3 3" />
              {series.cost(hover) != null && <circle cx={x(hover)} cy={y(series.cost(hover)!)} r={3.5} fill="#94A3B8" stroke="var(--mc-bg-1)" strokeWidth={1.5} />}
              {series.bench(hover) != null && <circle cx={x(hover)} cy={y(series.bench(hover)!)} r={3.5} fill={C.violet} stroke="var(--mc-bg-1)" strokeWidth={1.5} />}
              {series.main(hover) !== null && <circle cx={x(hover)} cy={y(series.main(hover)!)} r={4.5} fill={C.blue} stroke="var(--mc-bg-1)" strokeWidth={2} />}
            </g>
          )}
        </svg>
        {h && hover != null && (() => {
          const { gain: chg, indexValue: bv, indexReturn: bp, priceReturn: mp } = measures[hover];
          const value = h.estimated ? null : h.value;
          const unreal = value === null ? null : value - h.cost;
          return (
            <div style={{ position: 'absolute', top: 10, ...(tipLeft > 55 ? { right: `${Math.max(1, 100 - tipLeft + 2)}%` } : { left: `${tipLeft + 2}%` }), background: 'var(--mc-bg-0)', border: `1px solid ${C.line}`, borderRadius: 10, padding: '9px 12px', fontSize: 12, pointerEvents: 'none', minWidth: 230, boxShadow: '0 8px 24px rgba(0,0,0,.28)' }}>
              <div style={{ color: C.txt, fontWeight: 800, fontSize: 12, marginBottom: 5 }}>{new Date(h.d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</div>
              {pct ? (
                <>
                  <TipRow color={C.blue} label="Your book" value={pctTxt(mp)} bold />
                  {showBench && <TipRow color={C.violet} label="Nifty Smallcap 100" value={pctTxt(bp)} />}
                  {showBench && bp != null && mp != null && <div style={{ borderTop: `1px solid ${C.line}`, marginTop: 5, paddingTop: 5 }}><TipRow label={mp - bp >= 0 ? 'Ahead of index' : 'Behind index'} value={`${Math.abs((mp - bp) * 100).toFixed(1)} pts`} /></div>}
                  <div style={{ fontSize: 10.5, color: C.dim, marginTop: 4 }}>From {fmtD(first.d)} · value {inr(value)}</div>
                </>
              ) : (
                <>
                  <TipRow color={C.blue} label="Value" value={inr(value)} bold />
                  <TipRow color="#94A3B8" dashed label="Invested" value={inr(h.cost)} />
                  <TipRow label="Unrealised" value={`${unreal !== null && unreal >= 0 ? '+' : ''}${inr(unreal)}`} sub={h.cost > 0 && unreal !== null ? pctTxt(unreal / h.cost) : undefined} />
                  {showBench && bv != null && <TipRow color={C.violet} label="Same money in index" value={inr(bv)} />}
                  <div style={{ borderTop: `1px solid ${C.line}`, marginTop: 5, paddingTop: 5 }}>
                    <TipRow label={`Gain since ${fmtD(first.d)}`} value={`${chg !== null && chg >= 0 ? '+' : ''}${inr(chg)}`} sub={pctTxt(mp)} />
                    {showBench && bv != null && value != null && <TipRow label={value - bv >= 0 ? 'Ahead of index' : 'Behind index'} value={inr(Math.abs(value - bv))} />}
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

function ReturnsTable({ rows, title }: { rows: TradebookAnalytics['byFy']; title: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={thL}>{title}</th><th style={th}>Value at start</th><th style={th}>Net buys by day</th><th style={th}>Net sales by day</th><th style={th}>Value at end</th><th style={th} title="Estimated cash dividends received in the period (in the gain and the XIRR)">Dividends</th><th style={th}>Gain</th><th style={th} title="Money-weighted return of the period (Modified Dietz) — not annualised">Period return</th><th style={th} title="Money-weighted rate (XIRR). A year or longer: per year. A part year (marked 'period'): the rate for that part only, not stretched to a year.">XIRR</th><th style={th} title="The same money in Nifty Smallcap 100 on the same days, on the same basis">Index XIRR</th><th style={th}>XIRR vs index</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const diff = r.xirr != null && r.bench?.xirr != null ? r.xirr - r.bench.xirr : null;
            const isOpen = open === r.label;
            return (
              <Fragment key={r.label}>
                <tr onClick={() => setOpen(isOpen ? null : r.label)} style={{ cursor: r.top?.length ? 'pointer' : 'default' }} title="Click: what the value at the end is made of">
                  <td style={tdL}><b>{r.top?.length ? (isOpen ? '▾ ' : '▸ ') : ''}{r.label}</b><div style={{ fontSize: 10.5, color: C.dim }}>{r.from} → {r.to}{r.estimated ? ` · incomplete price coverage for ${r.estimatedSymbols.join(', ')}` : ''}</div></td>
                  <td style={td}>{inr(r.estimated ? null : r.startValue)}</td><td style={td}>{inr(r.invested)}</td><td style={td}>{inr(r.withdrawn)}</td><td style={td}>{inr(r.estimated ? null : r.endValue)}</td>
                  <td style={{ ...td, color: C.mute }}>{r.dividends ? inr(r.dividends) : '—'}</td>
                  <td style={{ ...td, color: tone(r.gain), fontWeight: 700 }}>{inr(r.gain)}</td>
                  <td style={{ ...td, color: tone(r.simple) }}>{pct(r.simple)}</td>
                  <td style={{ ...td, color: tone(r.xirr), fontWeight: 800 }}>{pct(r.xirr)}{r.xirr != null && r.annualised === false ? <div style={{ fontSize: 9.5, color: C.dim, fontWeight: 600 }}>period</div> : null}</td>
                  <td style={{ ...td, color: C.violet }}>{pct(r.bench?.xirr)}{r.bench?.borrowed && <div style={{fontSize:11}}>Hypothetical · borrowing required</div>}</td>
                  <td style={{ ...td, color: tone(diff), fontWeight: 700 }}>{diff == null ? '—' : `${diff >= 0 ? '+' : ''}${(diff * 100).toFixed(1)} pts`}</td>
                </tr>
                {isOpen && r.top?.length ? (
                  <tr key={r.label + ':top'}><td colSpan={11} style={{ padding: '6px 10px 10px 22px', borderBottom: `1px solid ${C.line}` }}>
                    <div style={{ fontSize: 11, color: C.dim, fontWeight: 800, marginBottom: 4 }}>LARGEST HOLDINGS ON {r.to} — check these against your broker&apos;s holdings for that day</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {r.top.map((h) => <span key={h.symbol} style={{ fontSize: 11.5, padding: '3px 8px', borderRadius: 6, border: `1px solid ${h.estimated ? C.amber : C.line}`, color: C.txt }}><b>{h.symbol}</b> {h.qty} × {h.price != null ? `₹${h.price.toFixed(1)}` : '—'} = {inr(h.value)}{h.estimated ? <span style={{ color: C.amber }}> (estimate)</span> : null}</span>)}
                    </div>
                  </td></tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function TradebookTab({ holdings, portfolioVersion, onApply, portfolioAnalytics, onPortfolioAnalyticsActive }: {
  holdings: H[];
  portfolioVersion: number | null;
  onApply: (next: H[], expectedVersion: number) => Promise<number | null>;
  portfolioAnalytics?: React.ReactNode;
  onPortfolioAnalyticsActive?: (active: boolean) => void;
}) {
  const [data, setData] = useState<(TradebookAnalytics & { stale?: boolean; outdated?: boolean }) | null>(null);
  const [files, setFiles] = useState<TradebookAnalytics['files']>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [uploadSaved, setUploadSaved] = useState(false);
  const [sub, setSub] = useState<'performance' | 'stocks' | 'holdings' | 'pnl' | 'dividends' | 'portfolio' | 'files'>('performance');
  useEffect(() => {
    if (sub !== 'portfolio' || !onPortfolioAnalyticsActive) return;
    onPortfolioAnalyticsActive(true);
    return () => onPortfolioAnalyticsActive(false);
  }, [sub, onPortfolioAnalyticsActive]);
  const [applied, setApplied] = useState<{ changes: HoldingChange[]; before: H[]; version: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const requestId = useRef(0);
  const [needsRefresh,setNeedsRefresh]=useState(false);
  const [checkIssue,setCheckIssue]=useState(false);
  const checkedAt=useRef(0);

  const load = useCallback(async (force = false) => {
    const id=++requestId.current;
    checkedAt.current=Date.now();
    setCheckIssue(false);
    setBusy(force ? 'Recomputing with fresh prices… (about a minute)' : 'Loading your last result…'); setErr(null);
    try {
      const read=async (force:boolean)=>{
      const r = await fetch(`/api/v1/tradebook?analytics=1${force ? '&force=1' : ''}`, { signal: AbortSignal.timeout(280_000) });
      const j = await r.json();
      if (!r.ok||!j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      return j;
      };
      let j=await read(force);
      if(id!==requestId.current)return null;
      if(!force&&!j.stale&&!j.outdated&&valuationDue(j)){
        // Keep a dated, same-ledger snapshot visible during a price refresh.
        setData(j);setFiles(j.files||[]);
        setBusy('Reading the latest completed session…');
        j=await read(true);
        if(id!==requestId.current)return null;
      }else if(!force&&(j.stale||j.outdated)){
        // An explicit stale response invalidates any screen already shown.
        // Keep it hidden if the forced read fails, including on duplicate imports.
        setData(old=>old?{...old,stale:true}:null);
        setBusy('Saved trades found. Updating prices and yearly returns…');
        setNeedsRefresh(true);
        j=await read(true);
        if(id!==requestId.current)return null;
      }
      setNeedsRefresh(!!(j.stale||j.outdated));
      setData(j); setFiles(j.files || []);
      return j as TradebookAnalytics & { stale?: boolean; outdated?: boolean };
    } catch (e: any) {
      if(id===requestId.current){
        setNeedsRefresh(true);
        setErr('Valuation unavailable. Retry the calculation without uploading the file again. '+String(e?.message||e).slice(0,120));
      }
      return null;
    } finally { if(id===requestId.current)setBusy(null); }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const r = await fetch('/api/v1/tradebook', { signal: AbortSignal.timeout(30_000) }).then((x) => x.json()).catch(() => null);
      if (!active || uploading.current||requestId.current>0) return;
      if(!r?.ok){setErr('Could not load saved tradebooks. Retry to check your history.');setNeedsRefresh(true);return;}
      if (r?.files) setFiles(r.files);
      if (r?.files?.length) {
        await load();
      }
    })();
    return () => { active = false; };
  }, [load]);

  const autoApply = useCallback(async (a: TradebookAnalytics) => {
    const diff = holdingsDiff({ positions: a.ledgerPositions, unmatchedIsins: a.unmatchedIsins, tradedSymbols: a.tradedSymbols }, holdings);
    const changes = diff.filter((d) => d.action !== 'keep');
    if (!changes.length) { setLog((l) => [...l, 'Portfolio already matches the tradebook — nothing to change.']); return; }
    if (!window.confirm('Tradebook history may be incomplete. This replaces current holdings with inferred tradebook balances and may pause automatic Zerodha synchronization. Continue?')) return;
    const today = new Date().toISOString();
    const next = applyHoldingsDiff(holdings, diff, (c) => ({ symbol: c.symbol, entryPrice: c.entryPrice, quantity: c.quantity, weight: 0, addedAt: today, notes: 'from tradebook' }));
    if (portfolioVersion === null) return;
    const before = holdings;
    setErr(null);
    setBusy('Saving portfolio…');
    try {
      const version = await onApply(next, portfolioVersion);
      if (version === null) {
        setErr('Portfolio update could not be confirmed. Review the current portfolio before retrying.');
        return;
      }
      setApplied({ changes, before, version });
      setLog((l) => [...l, `Portfolio updated from the tradebook: ${changes.filter((c) => c.action === 'add').length} added, ${changes.filter((c) => c.action === 'update').length} quantity / price changed, ${changes.filter((c) => c.action === 'remove').length} sold out and removed.`]);
    } finally { setBusy(null); }
  }, [holdings, onApply, portfolioVersion]);

  const onFiles = useCallback(async (list: File[]) => {
    if (!list.length || uploading.current) return;
    uploading.current = true;
    requestId.current++;
    setErr(null); setLog([]); setUploadSaved(false);
    setBusy('Reading tradebook files…');
    let total = 0;
    let confirmedFile = false;
    try {
      for (const file of list) {
        setBusy(`Reading ${file.name}…`);
        try {
          const buf = await file.arrayBuffer();
          const hash = await sha256(buf);
          const csv = /\.csv$/i.test(file.name) ? new TextDecoder().decode(buf) : null;
          // Keep long execution IDs as text. Use SheetJS for Excel and alternate CSV delimiters.
          let p = csv === null ? null : parseTradebookRows(parseCsv(csv));
          if (p === null || (p.trades.length === 0 && p.skipped === 0)) {
            const xlsx = await import('xlsx');
            const workbook = csv === null ? xlsx.read(buf, { type: 'array' }) : xlsx.read(csv, { type: 'string', raw: true });
            const rows = xlsx.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: true });
            p = parseTradebookRows(rows);
          }
          if (p.skipped > 0) throw new Error(`${p.skipped} invalid trade ${p.skipped === 1 ? 'row' : 'rows'}. Correct the file before importing.`);
          if (!p.trades.length) throw new Error('No trades found. Select a Zerodha equity tradebook.');
          if (p.trades.length > MAX_TRADEBOOK_FILE_ROWS) throw new Error(`File exceeds ${MAX_TRADEBOOK_FILE_ROWS.toLocaleString()} trade rows. Export a shorter date range.`);
          const uploadId = crypto.randomUUID();
          const metadata = { hash, name: file.name, from: p.from, to: p.to, rows: p.trades.length };
          let added = 0;
          let duplicate = false;
          for (let i = 0; i < p.trades.length; i += TRADEBOOK_UPLOAD_CHUNK_SIZE) {
            const chunk: Trade[] = p.trades.slice(i, i + TRADEBOOK_UPLOAD_CHUNK_SIZE);
            const last = i + chunk.length === p.trades.length;
            setBusy(last ? `Committing ${file.name}…` : `Preparing ${file.name} · ${i + chunk.length} of ${p.trades.length} trades…`);
            const r = await fetch('/api/v1/tradebook/upload', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              signal: AbortSignal.timeout(last ? 290_000 : 60_000),
              body: JSON.stringify({ file: metadata, trades: chunk, last, uploadId, offset: i }),
            });
            const j = await r.json().catch(() => null);
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            const ack = confirmedTradebookBatch(j, chunk.length, last ? p.trades.length : 0);
            if (ack.duplicateFile) { duplicate = true; break; }
            added += ack.added;
          }
          confirmedFile = true;
          total += added;
          const tradeCount = `${p.trades.length} ${p.trades.length === 1 ? 'trade' : 'trades'}`;
          const priorCount = p.trades.length - added;
          setLog((l) => [...l, duplicate ?`${file.name} · Already uploaded. 0 new trades.` : `${file.name} · ${tradeCount}, ${added} new${priorCount ? ` (${priorCount} already stored)` : ''}.`]);
        } catch (e: unknown) {
          const message = e instanceof Error ? e.message : String(e);
          setLog((l) => [...l, `${file.name} · ${message.slice(0, 180)}`]);
        }
      }
      if (confirmedFile) {
        setUploadSaved(true);
        if(total>0)setData(old=>old?{...old,stale:true}:null);
        await load(total>0||!!data?.priceCoverage?.incompleteSymbols?.length);
      }
    } finally {
      uploading.current = false;
      setBusy(null);
    }
  }, [load,data?.priceCoverage?.incompleteSymbols?.length]);
  // zzz1485 — a tradebook dropped on any page is read here
  useEffect(() => { const on = () => { const f = takeDrop('zerodha'); if (f) void onFiles(f); }; on(); window.addEventListener(DROP_EVENT, on); return () => window.removeEventListener(DROP_EVENT, on); }, [onFiles]);

  const undo = useCallback(async () => {
    if (!applied) return;
    setErr(null);
    setBusy('Restoring portfolio…');
    try {
      const version = await onApply(applied.before, applied.version);
      if (version === null) {
        setErr('Undo could not be confirmed. Review the current portfolio before restoring earlier holdings.');
        return;
      }
      setLog((l) => [...l, 'Portfolio restored to its state before the tradebook update.']);
      setApplied(null);
    } finally { setBusy(null); }
  }, [applied, onApply]);

  // Check lightweight file metadata, never replay a broker write, trade
  // upload or holdings change. Only the valuation can refresh automatically.
  useEffect(()=>{
    if(busy||uploading.current)return;
    const ctrl=new AbortController();
    const id=requestId.current;
    const check=async()=>{
      if(uploading.current||ctrl.signal.aborted||id!==requestId.current)return;
      const elapsed=Date.now()-checkedAt.current;
      try{
        const r=await fetch('/api/v1/tradebook',{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(15000)])});
        const j=r.ok?await r.json():null;
        if(!j?.ok||!Array.isArray(j.files))throw Error();
        if(ctrl.signal.aborted||uploading.current||id!==requestId.current)return;
        setCheckIssue(false);
        if(!j.files.length){
          if(files.length){setFiles([]);setData(null);setNeedsRefresh(false);}
          return;
        }
        const changed=j.files.length!==files.length||files.some((f,i)=>f.hash!==j.files[i]?.hash||f.at!==j.files[i]?.at);
        // Another tab replaced the ledger. Hide returns and disable applying
        // old positions even if the analytics request times out or fails.
        if(changed)setData(old=>old?{...old,stale:true}:null);
        if(changed||!data||needsRefresh||(elapsed>=20*60000&&valuationDue(data)))await load();
      }catch{if(!ctrl.signal.aborted&&id===requestId.current)setCheckIssue(true);}
    };
    const stop=pollWhenVisible(()=>void check(),10*60000);
    return ()=>{stop();ctrl.abort();};
  },[files,busy,data,needsRefresh,load]);

  const calculationsReady = !!data && !data.stale && !data.outdated;
  const s = data && calculationsReady ? data.summary : null;
  // zzz1240 — why the portfolio's invested value is not the tradebook's cost
  const recon = useMemo(() => (data && calculationsReady ? reconcilePortfolio({ positions: data.ledgerPositions, unmatchedIsins: data.unmatchedIsins, tradedSymbols: data.tradedSymbols }, holdings) : null), [data, holdings, calculationsReady]);
  const pending = useMemo(() => (data && calculationsReady ? holdingsDiff({ positions: data.ledgerPositions, unmatchedIsins: data.unmatchedIsins, tradedSymbols: data.tradedSymbols }, holdings).filter((d) => d.action !== 'keep') : []), [data, holdings, calculationsReady]);

  return (
    <div data-testid="tradebook-tab">
      {checkIssue&&<div role="status">Saved file check unavailable. Retrying while open.</div>}
      <Card title="📒 Tradebook — upload your Zerodha equity tradebooks" right={(data||needsRefresh) && <button onClick={() => load(true)} disabled={!!busy} style={{ fontSize: 11.5, padding: '5px 10px', borderRadius: 6, border: `1px solid ${C.line}`, background: 'transparent', color: C.mute, cursor: 'pointer' }}>{needsRefresh?'Retry valuation':'↻ Recompute with latest prices'}</button>}>
        {data && (
          <div style={{ fontSize: 11.5, color: data.stale || data.outdated ? C.amber : C.dim, marginBottom: 8 }}>
            {calculationsReady
              ? `Valuation through ${data.priceDate} · computed ${new Date(data.builtAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST`
              : 'Recompute to see returns and holdings using the current calculation and trade history.'}
          </div>
        )}
        <div style={{ border: `1.5px dashed ${C.line}`, borderRadius: 10, padding: 18, textAlign: 'center', color: C.mute, fontSize: 13 }}>
          <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" multiple disabled={!!busy} hidden onChange={(e) => { const picked = Array.from(e.target.files || []); e.currentTarget.value = ''; void onFiles(picked); }} />
          <button type="button" disabled={!!busy} onClick={() => fileInput.current?.click()} style={{ padding: '6px 12px', borderRadius: 6, border: `1px solid ${C.line}`, background: 'transparent', color: C.txt, fontWeight: 700, cursor: busy ? 'wait' : 'pointer' }}>Choose tradebook files</button>
          <p>Console → Reports → Tradebook → Equity. One file per year is fine.</p>
          <details><summary style={{cursor:'pointer'}}>How repeat uploads work</summary>Upload all years once. After that, re-download and upload just this year's file whenever you trade — trades already stored are recognised (by exchange, date, trade and order number) and only the new ones are added; earlier years stay as they are. Historical uploads update trade history only, not current holdings. Use the Zerodha connection for holdings.</details>
        </div>
        {data?.refreshWarning && <p role="status" style={{color:C.amber}}>{data.refreshWarning}</p>}
        {uploadSaved && <p role="status" style={{ color: C.mute, fontSize: 12.5 }}>Tradebook file confirmed. {busy?'Updating returns…':needsRefresh?'Valuation still needs a refresh.':'Historical trades only. Live holdings are unchanged.'}</p>}
        {calculationsReady && data?.priceCoverage && (data.priceCoverage.incompleteSymbols.length > 0 || data.priceCoverage.missingIndexDates > 0) && (
          <div style={{ color: C.amber, marginTop: 10, fontSize: 12.5 }}>
            <b>Historical valuation coverage</b>
            {data.priceCoverage.incompleteSymbols.length > 0 && <div>Some period returns are unavailable for missing stock closes. {data.priceCoverage.incompleteSymbols.join(', ')}.</div>}
            {data.priceCoverage.missingIndexDates > 0 && <div>Benchmark closes are missing on {data.priceCoverage.missingIndexDates} trade dates.</div>}
          </div>
        )}
        {calculationsReady&&!!data.priceCoverage?.repairedSymbols?.length&&<details style={{fontSize:12,marginTop:8}}>
          <summary style={{cursor:'pointer'}}>Recovered historical prices · {data.priceCoverage.repairedSymbols.length} instruments</summary>
          {data.priceCoverage.repairedSymbols.join(', ')}
        </details>}
        {busy && <div role="status" style={{ marginTop: 10, color: C.blue, fontSize: 12.5 }}>{busy}</div>}
        {err && <div role="alert" style={{ marginTop: 10, color: C.red, fontSize: 12.5 }}>{err}</div>}
        <div aria-live="polite">{log.length > 0 && <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 12.5, color: C.mute }}>{log.map((x, i) => <li key={i}>{x}</li>)}</ul>}</div>
        {applied && (
          <div style={{ marginTop: 10, padding: 10, border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>Changes made to your portfolio</b><button onClick={undo} disabled={!!busy || portfolioVersion === null} style={{ fontSize: 11.5, padding: '3px 10px', borderRadius: 6, border: `1px solid ${C.amber}`, color: C.amber, background: 'transparent', cursor: 'pointer' }}>↶ Undo</button></div>
            <div style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6, color: C.mute }}>
              {applied.changes.map((c) => <div key={c.symbol}>{c.action === 'add' ? '＋' : c.action === 'remove' ? '－' : '✎'} {c.symbol}: {c.before ? `${c.before.quantity} @ ₹${c.before.entryPrice}` : 'new'} → {c.action === 'remove' ? 'sold out' : `${c.quantity} @ ₹${c.entryPrice}`}</div>)}
            </div>
          </div>
        )}
        {!applied && data && pending.length > 0 && (
          <div style={{ marginTop: 10, fontSize: 12.5, color: C.amber }}>
            {pending.length} holding{pending.length === 1 ? '' : 's'} differ from the tradebook.
            {/* zzz1239 — what the button will change, before it is pressed (Undo stays available after) */}
            <details><summary style={{cursor:'pointer'}}>Review differences before applying</summary>
            <div data-testid="tradebook-pending" style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6, color: C.mute }}>
              {pending.map((c) => <div key={c.symbol}>{c.action === 'add' ? '＋ add' : c.action === 'remove' ? '－ remove (sold out)' : '✎ change'} <b>{c.symbol}</b>: {c.before ? `${c.before.quantity} @ ₹${c.before.entryPrice}` : 'not in portfolio'} → {c.action === 'remove' ? '0' : `${c.quantity} @ ₹${c.entryPrice}`}</div>)}
            </div>
            <button onClick={() => data && autoApply(data)} disabled={!!busy || portfolioVersion === null} style={{ fontSize: 11.5, padding: '3px 10px', borderRadius: 6, border: `1px solid ${C.amber}`, color: C.amber, background: 'transparent', cursor: 'pointer' }}>Update portfolio from tradebook</button>
            </details>
          </div>
        )}
      </Card>

      {data && s && (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <Kpi label="PRICED EQUITY VALUE" value={inr(s.value)} sub={`${s.pricedCount} of ${data.holdings.length} holdings priced · ${data.priceDate}`} />
            <Kpi label="UNREALISED" value={inr(s.unrealized)} color={tone(s.unrealized)} sub={s.pricedCost > 0 && s.unrealized !== null ? `${pct(s.unrealized / s.pricedCost)} on priced cost` : undefined} />
            <Kpi label="REALISED (all years)" value={inr(s.realized)} color={tone(s.realized)} sub="before charges and tax" />
            <Kpi label="XIRR — OVERALL" value={pct(s.xirrAll)} color={tone(s.xirrAll)} sub={`${s.xirrAllAnnualised ? 'Annualised' : 'Period rate'} · Nifty Smallcap 100 ${pct(s.benchXirrAll)}${data.trailing.find(row => row.label === 'Since start')?.bench?.borrowed ? ' · Hypothetical, borrowing required' : ''}`} />
            <Kpi label={`${data.priceDate?.slice(0, 4) ?? 'YEAR'} · XIRR (PERIOD)`} value={pct(s.xirrYtd)} color={tone(s.xirrYtd)} sub={`Fiscal year ${pct(s.xirrFytd)} · money-weighted`} />
            <Kpi label="DIVIDENDS (estimated)" value={inr(s.dividends)} sub={`${data.tradeCount.toLocaleString('en-IN')} trades · ${data.firstDate} → ${data.lastDate}`} />
          </div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 12, flexWrap: 'wrap' }}>
            {([['performance', 'Performance'], ['stocks', 'Stock analytics'], ['holdings', 'Holdings'], ['pnl', 'Trades & P&L'], ['dividends', 'Dividends'], ...(portfolioAnalytics ? [['portfolio', 'Portfolio analytics'] as const] : []), ['files', 'Files & notes']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setSub(k)} style={{ padding: '6px 14px', borderRadius: 7, border: `1px solid ${sub === k ? C.blue : C.line}`, background: sub === k ? `${C.blue}22` : 'transparent', color: sub === k ? C.blue : C.mute, fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>{l}</button>
            ))}
          </div>

          <TradebookRead data={data} sub={sub}/>
          {sub === 'performance' && (
            <>
              <AnnualReturns fy={data.byFy} cy={data.byYear}/>
              <Card title="Portfolio value and price returns" right={<span style={{ fontSize: 11, color: C.dim }}>Cash flows matched to the index. Period tables include estimated dividends.</span>}>
                <GrowthChart pts={data.growth} />
              </Card>
              <Card title="Trailing returns"><ReturnsTable rows={data.trailing} title="Period" /></Card>
              <details><summary style={{cursor:'pointer',paddingBlock:10}}>Yearly cash flows, holdings and benchmark detail</summary>
              <Card title="Returns by fiscal year (April – March)"><ReturnsTable rows={data.byFy} title="Fiscal year" /></Card>
              <Card title="Returns by calendar year"><ReturnsTable rows={data.byYear} title="Year" /></Card></details>
            </>
          )}

          {sub === 'holdings' && (
            <>
              {recon && (
                <Card title={`Your portfolio vs the tradebook — invested ${inr(recon.portfolioCost)} vs cost ${inr(recon.tradebookCost)} (difference ${inr(recon.portfolioCost - recon.tradebookCost)})`}>
                  <div style={{ fontSize: 12, color: C.mute, marginBottom: 8 }}>The portfolio's invested value is quantity × entry price of what you hold there. The tradebook's cost is what you paid for the shares still held (oldest bought, oldest sold). Rows that differ:</div>
                  {recon.rows.filter((x) => x.kind !== 'same').length === 0 ? <div style={{ fontSize: 12.5, color: C.green }}>They match, holding by holding.</div> : (
                    <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead><tr><th style={thL}>Stock</th><th style={th}>Portfolio qty</th><th style={th}>Portfolio invested</th><th style={th}>Tradebook qty</th><th style={th}>Tradebook cost</th><th style={th}>Difference</th><th style={thL}>Why</th></tr></thead>
                      <tbody>{recon.rows.filter((x) => x.kind !== 'same').map((x) => (
                        <tr key={x.symbol + x.kind}><td style={tdL}><b>{x.symbol}</b></td><td style={td}>{x.portfolioQty || '—'}</td><td style={td}>{inr(x.portfolioCost)}</td><td style={td}>{x.tradebookQty || '—'}</td><td style={td}>{inr(x.tradebookCost)}</td>
                          <td style={{ ...td, fontWeight: 700, color: tone(x.portfolioCost - x.tradebookCost) }}>{inr(x.portfolioCost - x.tradebookCost)}</td><td style={{ ...tdL, whiteSpace: 'normal', color: C.mute, fontSize: 11.5 }}>{x.note}</td></tr>
                      ))}</tbody></table></div>
                  )}
                </Card>
              )}
              <Card title={`Holdings rebuilt from the trades — ${data.holdings.length}`}>
                {/* zzz1249 — every column sorts */}
                <SortTable rows={data.holdings} rowKey={(h) => h.isin} initial="value" cols={[
                  { key: 'sym', label: 'Stock', left: true, sort: (h) => h.symbol, cell: (h) => <b>{h.symbol}</b> },
                  { key: 'qty', label: 'Qty', sort: (h) => h.qty, cell: (h) => h.qty.toLocaleString('en-IN') },
                  { key: 'avg', label: 'Avg cost', sort: (h) => h.avgCost, cell: (h) => h.avgCost.toFixed(2) },
                  { key: 'px', label: 'Price', sort: (h) => h.price, cell: (h) => h.price?.toFixed(2) ?? '—' },
                  { key: 'cost', label: 'Cost', sort: (h) => h.cost, cell: (h) => inr(h.cost) },
                  { key: 'value', label: 'Value', sort: (h) => h.value, cell: (h) => inr(h.value) },
                  { key: 'pnl', label: 'P&L', sort: (h) => h.pnl, cell: (h) => <span style={{ color: tone(h.pnl) }}>{inr(h.pnl)}</span> },
                  { key: 'pct', label: 'P&L %', sort: (h) => h.pnlPct, cell: (h) => <span style={{ color: tone(h.pnlPct), fontWeight: 700 }}>{pct(h.pnlPct)}</span> },
                  { key: 'w', label: 'Weight', sort: (h) => h.weight, cell: (h) => (h.weight != null ? `${(h.weight * 100).toFixed(1)}%` : '—') },
                  { key: 'since', label: 'Held since', sort: (h) => h.daysHeld, cell: (h) => <>{h.firstBuy ?? '—'}{h.daysHeld != null ? <span style={{ color: C.dim }}> · {h.daysHeld}d</span> : null}</> },
                  { key: 'lt', label: 'Long-term', title: 'Share of the position held more than 12 months (long-term) — click to sort', sort: (h) => h.ltcgPct, cell: (h) => `${Math.round(h.ltcgPct * 100)}%` },
                ]} />
              </Card>
              {data.turningLongTerm.length > 0 && (
                <Card title="Lots turning long-term in the next 60 days — selling after the date is taxed as LTCG">
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>Stock</th><th style={th}>Qty</th><th style={th}>Bought</th><th style={th}>Long-term from</th><th style={th}>Days left</th><th style={th}>Cost</th></tr></thead>
                    <tbody>{data.turningLongTerm.map((x, i) => <tr key={i}><td style={tdL}>{x.symbol}</td><td style={td}>{x.qty}</td><td style={td}>{x.boughtOn}</td><td style={td}>{x.longTermOn}</td><td style={{ ...td, color: C.amber, fontWeight: 700 }}>{x.daysLeft}</td><td style={td}>{inr(x.cost)}</td></tr>)}</tbody></table>
                </Card>
              )}
            </>
          )}

          {sub === 'stocks' && <StockAnalytics data={data} />}
          {sub === 'portfolio' && portfolioAnalytics}

          {sub === 'pnl' && (
            <>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
                <Kpi label="STCG" value={inr(data.pnl.stcg)} color={tone(data.pnl.stcg)} />
                <Kpi label="LTCG" value={inr(data.pnl.ltcg)} color={tone(data.pnl.ltcg)} />
                <Kpi label="INTRADAY" value={inr(data.pnl.intraday)} color={tone(data.pnl.intraday)} />
                <Kpi label="WIN RATE" value={data.pnl.winRate != null ? `${(data.pnl.winRate * 100).toFixed(0)}%` : '—'} sub={`${data.pnl.wins} won · ${data.pnl.losses} lost of ${data.pnl.trades}`} />
                <Kpi label="PROFIT FACTOR" value={data.pnl.profitFactor != null ? data.pnl.profitFactor.toFixed(2) : '—'} sub="gross wins ÷ gross losses" />
                <Kpi label="MEDIAN HOLD" value={data.pnl.medianHoldDays != null ? `${Math.round(data.pnl.medianHoldDays)} days` : '—'} sub={`avg win ${inr(data.pnl.avgWin)} · avg loss ${inr(data.pnl.avgLoss)}`} />
              </div>
              <Card title="Realised P&L by fiscal year">
                <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={thL}>Fiscal year</th><th style={th}>STCG</th><th style={th}>LTCG</th><th style={th}>Intraday</th><th style={th}>Total</th><th style={th}>Trades</th><th style={th}>Win rate</th><th style={th}>Profit factor</th><th style={th}>Median hold</th></tr></thead>
                  <tbody>{data.pnlByFy.map((f) => <tr key={f.fy}><td style={tdL}><b>{f.fy}</b></td><td style={{ ...td, color: tone(f.stcg) }}>{inr(f.stcg)}</td><td style={{ ...td, color: tone(f.ltcg) }}>{inr(f.ltcg)}</td><td style={{ ...td, color: tone(f.intraday) }}>{inr(f.intraday)}</td><td style={{ ...td, color: tone(f.total), fontWeight: 800 }}>{inr(f.total)}</td><td style={td}>{f.trades}</td><td style={td}>{f.winRate != null ? `${(f.winRate * 100).toFixed(0)}%` : '—'}</td><td style={td}>{f.profitFactor?.toFixed(2) ?? '—'}</td><td style={td}>{f.medianHoldDays != null ? `${Math.round(f.medianHoldDays)}d` : '—'}</td></tr>)}</tbody>
                </table></div>
              </Card>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 14 }}>
                {([['Best trades', data.pnl.best], ['Worst trades', data.pnl.worst]] as const).map(([t, list]) => (
                  <Card key={t} title={t}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>Stock</th><th style={th}>Sold</th><th style={th}>Type</th><th style={th}>P&amp;L</th><th style={th}>%</th></tr></thead>
                    <tbody>{list.map((x, i) => <tr key={i}><td style={tdL}>{x.symbol}</td><td style={td}>{x.date}</td><td style={td}>{x.kind}</td><td style={{ ...td, color: tone(x.pnl), fontWeight: 700 }}>{inr(x.pnl)}</td><td style={{ ...td, color: tone(x.pct) }}>{pct(x.pct)}</td></tr>)}</tbody></table></Card>
                ))}
              </div>
              <Card title="Realised P&L by stock (all years)">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 14 }}>
                  {[data.bySymbol.slice(0, 15), data.bySymbol.slice(-15).reverse()].map((list, k) => (
                    <table key={k} style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>{k ? 'Biggest losses' : 'Biggest gains'}</th><th style={th}>Realised</th><th style={th}>Sells</th></tr></thead>
                      <tbody>{list.filter((x) => (k ? x.realized < 0 : x.realized > 0)).map((x) => <tr key={x.symbol}><td style={tdL}>{x.symbol}</td><td style={{ ...td, color: tone(x.realized), fontWeight: 700 }}>{inr(x.realized)}</td><td style={td}>{x.trades}</td></tr>)}</tbody></table>
                  ))}
                </div>
              </Card>
            </>
          )}

          {sub === 'dividends' && (
            <>
              <Card title="Dividends by fiscal year (estimated)" right={<span style={{ fontSize: 11, color: C.dim }}>shares held before each ex-date × dividend per share</span>}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>Fiscal year</th><th style={th}>Dividends</th><th style={th}>Payments</th></tr></thead>
                  <tbody>{data.dividends.byFy.map((d) => <tr key={d.fy}><td style={tdL}><b>{d.fy}</b></td><td style={{ ...td, color: C.green, fontWeight: 700 }}>{inr(d.amount)}</td><td style={td}>{d.payments}</td></tr>)}</tbody></table>
              </Card>
              <Card title="Every dividend">
                <div style={{ maxHeight: 420, overflowY: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>Stock</th><th style={th}>Ex-date</th><th style={th}>Shares</th><th style={th}>Per share</th><th style={th}>Amount</th></tr></thead>
                  <tbody>{data.dividends.items.map((d, i) => <tr key={i}><td style={tdL}>{d.symbol}</td><td style={td}>{d.exDate}</td><td style={td}>{d.qty}</td><td style={td}>₹{d.perShare.toFixed(2)}</td><td style={td}>{inr(d.amount)}</td></tr>)}</tbody></table></div>
              </Card>
            </>
          )}

          {sub === 'files' && (
            <>
              <Card title="Notes on these numbers"><ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: C.mute }}>{data.notes.map((n, i) => <li key={i} style={{ marginBottom: 4 }}>{n}</li>)}</ul>
                {data.unmatched.symbols.length > 0 && <div style={{ fontSize: 12, color: C.dim, marginTop: 6 }}>Sold without an earlier buy in the files: {data.unmatched.symbols.join(', ')}</div>}
              </Card>

            </>
          )}
        </>
      )}
      {!busy && files.length > 0 && (!s || sub === 'files') && (
              <Card title={`Uploaded files — ${files.length}`} right={<button onClick={async () => { if (!window.confirm('Permanently remove every uploaded trade and its file history?')) return; try { const response=await fetch('/api/v1/tradebook?confirm=1', { method: 'DELETE' }); const result=await response.json().catch(()=>null); if(!response.ok||result?.ok!==true)throw Error('Tradebook deletion not confirmed; existing view retained.'); setData(null); setFiles([]); } catch(e) { setErr(e instanceof Error?e.message:'Tradebook deletion not confirmed.'); } }} style={{ fontSize: 11, padding: '3px 10px', borderRadius: 6, border: `1px solid ${C.red}`, color: C.red, background: 'transparent', cursor: 'pointer' }}>Forget all trades</button>}>
                <div style={{overflowX:"auto"}}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={thL}>File</th><th style={th}>From</th><th style={th}>To</th><th style={th}>Trades</th><th style={th}>New</th><th style={th}>Uploaded</th></tr></thead>
                  <tbody>{files.map((f) => <tr key={f.hash}><td style={tdL}>{f.name}</td><td style={td}>{f.from}</td><td style={td}>{f.to}</td><td style={td}>{f.rows}</td><td style={td}>{f.added}</td><td style={td}>{f.at.slice(0, 10)}</td></tr>)}</tbody></table></div>
              </Card>
      )}
    </div>
  );
}
