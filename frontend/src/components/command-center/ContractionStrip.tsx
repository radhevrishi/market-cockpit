'use client';
// zzz1337 — Contraction (VCP) Score for the selected stock: same engine as the screener column (lib/contraction-score),
// read from the completed daily bars of the chart (India: corporate-action jumps adjusted, as in the screener build).
import { useEffect, useMemo, useRef, useState } from 'react';
import { lastCompletedSession, isTradingDay } from '@/lib/exchange-calendar';
import { chartFetch, sharedChartCache, chartApiUrl } from '@/lib/chart-load-cache';
import { freshChart } from '@/lib/chart-refresh';
import { contractionScore, CONTRACTION_VERSION, type CBar } from '@/lib/contraction-score';
import { adjustIndiaGaps } from '@/lib/exit-rule';

type Sym = { t: string; m: 'US' | 'IN'; x?: string };
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export default function ContractionStrip({ symbol }: { symbol: Sym }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [bars, setBars] = useState<CBar[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const ctl = new AbortController();
    const url = chartApiUrl(symbol.t, symbol.m, symbol.x, 'D', '2y', 'price');   // zzz1359 — the main chart's exact URL: one request, not two
    (async () => {
      try {
        let raw: any = freshChart(sharedChartCache(), url, 60_000);
        if (!raw) { const r = await chartFetch(url, { signal: ctl.signal }); if (!r.ok) throw Error('HTTP ' + r.status); raw = await r.json(); }
        const B = raw?.bars; if (!B?.t) throw Error('No daily prices');
        const cut = lastCompletedSession(symbol.m, new Date());
        let list = B.t.map((t: number, i: number) => ({ t, o: B.o[i], h: B.h[i], l: B.l[i], c: B.c[i], v: B.v?.[i] ?? 0 }))
          .filter((x: any) => [x.o, x.h, x.l, x.c].every((v: unknown) => fin(v) && (v as number) > 0));
        if (symbol.m === 'IN') list = adjustIndiaGaps(list).bars;
        const out: CBar[] = list.map((x: any) => ({ date: new Date(x.t).toISOString().slice(0, 10), open: x.o, high: x.h, low: x.l, close: x.c, volume: fin(x.v) ? x.v : 0 }))
          .filter((x: CBar) => x.date <= cut && isTradingDay(symbol.m, x.date));
        if (!ctl.signal.aborted) { setBars(out); setErr(''); }
      } catch (e: any) { if (!ctl.signal.aborted) { setBars(null); setErr(String(e?.message || e)); } }
    })();
    return () => ctl.abort();
  }, [symbol.t, symbol.m, symbol.x]);
  const r = useMemo(() => (bars ? contractionScore(bars) : null), [bars]);
  const s = r?.score ?? null;
  const color = s === null ? 'inherit' : s >= 80 ? '#15803d' : s >= 65 ? '#16a34a' : s >= 50 ? '#b45309' : '#dc2626';
  return (
    <span style={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', verticalAlign: 'middle' }}>
      <button type="button" aria-haspopup="dialog" aria-label="Contraction (VCP) Score details" title={r ? `${r.verdict}${r.footprint ? ' · ' + r.footprint : ''}` : err || 'Reading daily bars…'} onClick={() => ref.current?.showModal()}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', fontSize: 12, lineHeight: 1.3, padding: '4px 8px', border: '1px solid var(--mc-border-2,#94a3b8)', borderRadius: 5, background: 'var(--mc-bg-0,#fff)', color: 'var(--mc-text-0,#111827)', cursor: 'pointer' }}>
        <b>VCP score</b><strong style={{ color, fontVariantNumeric: 'tabular-nums' }}>{s ?? '—'}/100</strong>{r && r.count >= 2 && r.score != null && r.score >= 50 && <small>{r.count} contractions</small>}{r && r.score != null && r.score < 50 && <small>not a VCP</small>}{s === null && <small>{err ? 'N/A' : r ? 'no base' : 'Loading'}</small>}
      </button>
      <dialog ref={ref} aria-label="Contraction Score evidence" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        style={{ boxSizing: 'border-box', width: 'min(580px,calc(100vw - 32px))', maxHeight: 'min(80vh,760px)', overflow: 'auto', margin: 'auto', padding: 18, border: '1px solid var(--mc-border-2,#94a3b8)', borderRadius: 10, background: 'var(--mc-bg-0,#fff)', color: 'var(--mc-text-0,#111827)', fontSize: 13, lineHeight: 1.5, boxShadow: '0 16px 60px #0005' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><h2 style={{ fontSize: 18, margin: 0 }}>{symbol.t} · Contraction (VCP) Score</h2><button type="button" autoFocus onClick={() => ref.current?.close()}>Close ✕</button></div>
        <p style={{ margin: '8px 0' }}><strong style={{ fontSize: 25, color }}>{s ?? '—'}/100</strong>{r?.grade ? ` · ${r.grade}` : ''} · {r?.verdict ?? (err || 'Reading daily bars…')}</p>
        {r && r.footprint && <p style={{ margin: '4px 0' }}><b>{r.footprint}</b> <small>(Minervini's shorthand: W = weeks, first/last pullback %, T = number of contractions)</small> — base of {r.weeks} weeks, deepest pullback {r.firstDepth}%, last {r.lastDepth}%, {r.count} contractions. Pivot {r.pivot} ({r.toPivot != null && r.toPivot > 0 ? `${r.toPivot}% above` : `${Math.abs(r.toPivot ?? 0)}% below`}).</p>}
        {r && r.all.length > 0 && <div style={{ margin: '8px 0', overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
            <thead><tr>{['#', 'Swing high', 'Low', 'Depth', 'In sequence'].map((h) => <th key={h} style={{ textAlign: 'left', padding: '2px 8px', borderBottom: '1px solid var(--mc-border-2,#cbd5e1)' }}>{h}</th>)}</tr></thead>
            <tbody>{r.all.map((c, k) => {
              const inSeq = k >= r.all.length - r.depths.length && r.count >= 2;
              return <tr key={c.hiDate + k}><td style={{ padding: '2px 8px' }}>{k + 1}</td><td style={{ padding: '2px 8px' }}>{c.hi.toFixed(2)} · {c.hiDate}</td><td style={{ padding: '2px 8px' }}>{c.lo.toFixed(2)} · {c.loDate}{c.open ? ' (still forming)' : ''}</td><td style={{ padding: '2px 8px', fontWeight: 700 }}>{c.depth}%</td><td style={{ padding: '2px 8px', color: inSeq ? '#15803d' : 'var(--mc-text-3,#64748b)' }}>{inSeq ? `T${k - (r.all.length - r.depths.length) + 1}` : '—'}</td></tr>;
            })}</tbody>
          </table>
        </div>}
        {r && r.parts.length > 0 && <div style={{ display: 'grid', gap: 9, marginTop: 10 }}>{r.parts.map((p) => <div key={p.name}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{p.name}</b><span>{p.points} / {p.max}</span></div>
          <div style={{ height: 5, background: 'var(--mc-bg-2,#e2e8f0)', borderRadius: 3 }}><div style={{ width: `${(p.points / p.max) * 100}%`, height: '100%', background: p.points / p.max >= 0.65 ? '#15803d' : p.points / p.max < 0.4 ? '#dc2626' : '#b45309', borderRadius: 3 }} /></div>
          <span>{p.evidence}</span></div>)}</div>}
        {r && r.caps.map((c) => <p key={c} style={{ color: '#b45309', margin: '6px 0' }}>Capped: {c}</p>)}
        <p style={{ marginTop: 10 }}>Rules (Minervini VCP): 2–4+ contractions, each about half the one before; deepest 10–35%; last under 10% (5% or less best); higher lows; volume drying up; 30%+ rise before the base; buy near the pivot (the last contraction's high). A = 80+, B = 65+, C = 50+.</p>
        <small>V{CONTRACTION_VERSION} · completed daily sessions only · rule-based score, not a back-tested forecast.</small>
      </dialog>
    </span>
  );
}
