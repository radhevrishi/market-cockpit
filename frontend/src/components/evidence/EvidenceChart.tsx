'use client';
// zzz1446 — one year of closing prices with the 50 and 200-day average, and the company's weighty events on the days they happened.
import { useEffect, useMemo, useRef, useState } from 'react';
import { KIND_META, type EvKind } from '@/lib/command-center/event-feed';
import { evDay, type EvEvent, type Mkt } from '@/lib/evidence-page';

interface Bar { d: string; c: number; a: number | null; b: number | null }
const avg = (c: number[], i: number, n: number) => (i + 1 < n ? null : c.slice(i + 1 - n, i + 1).reduce((x, y) => x + y, 0) / n);
export const markTone = (t: string | null | undefined) => (t === 'pos' ? 'var(--mc-bullish)' : t === 'neg' ? 'var(--mc-bearish)' : 'var(--mc-text-3)');

export function EvidenceChart({ ticker, market, events }: { ticker: string; market: Mkt; events: readonly EvEvent[] }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [bars, setBars] = useState<Bar[] | null | undefined>(undefined), [at, setAt] = useState<number | null>(null);
  useEffect(() => { const el = box.current; if (!el) return undefined; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(el); return () => ro.disconnect(); }, []);
  useEffect(() => {
    let off = false;
    fetch(`/api/v1/chart/${encodeURIComponent(ticker)}?market=${market}&interval=1d&range=2y`, { signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { if (off) return; const t: number[] = j?.bars?.t || [], c: number[] = j?.bars?.c || []; setBars(c.length < 5 ? null : c.map((v, i) => ({ d: new Date(t[i]).toISOString().slice(0, 10), c: v, a: avg(c, i, 50), b: avg(c, i, 200) })).slice(-250)); })
      .catch(() => { if (!off) setBars(null); });
    return () => { off = true; };
  }, [ticker, market]);

  const H = w && w < 600 ? 230 : 300, L = 4, R = 58, TOP = 10, FOOT = 42;
  const v = useMemo(() => {
    if (!bars || !w) return null;
    const all = bars.flatMap((b) => [b.c, b.a, b.b].filter((x): x is number => x != null)), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo || hi * 0.02) * 0.05;
    const x = (i: number) => L + (i / Math.max(1, bars.length - 1)) * (w - L - R), y = (p: number) => TOP + (1 - (p - lo + pad) / (hi - lo + 2 * pad)) * (H - TOP - FOOT);
    const line = (k: 'c' | 'a' | 'b') => bars.map((b, i) => (b[k] == null ? '' : `${i && bars[i - 1][k] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(b[k] as number).toFixed(1)}`)).join('');
    const months = bars.flatMap((b, i) => (i && b.d.slice(0, 7) !== bars[i - 1].d.slice(0, 7) ? [{ i, m: new Date(`${b.d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) }] : []));
    const every = Math.ceil(months.length / Math.max(3, Math.floor(w / 90)));
    // an event of a day without trading sits on the next session
    const marks = new Map<number, EvEvent[]>();
    for (const e of events) { if (e.date < bars[0].d) continue; let i = bars.findIndex((b) => b.d >= e.date); if (i < 0) i = bars.length - 1; marks.set(i, [...(marks.get(i) || []), e]); }
    return { x, y, line, lo, hi, months: months.filter((_, i) => i % every === 0), marks: [...marks.entries()] };
  }, [bars, w, H, events]);

  const px = (p: number) => p.toLocaleString(market === 'IN' ? 'en-IN' : 'en-US', { maximumFractionDigits: p < 100 ? 2 : 0 });
  const move = (cx: number) => { if (!bars || !w) return; setAt(Math.max(0, Math.min(bars.length - 1, Math.round(((cx - L) / (w - L - R)) * (bars.length - 1))))); };
  const cur = at != null && bars ? bars[at] : null, near = v && at != null ? v.marks.filter(([i]) => Math.abs(i - at) <= 2).flatMap(([, e]) => e).slice(0, 3) : [];
  return (
    <div ref={box} style={{ position: 'relative', width: '100%', minHeight: H }}>
      {bars === undefined && <div style={{ padding: 20, color: 'var(--mc-text-3)' }}>Loading prices…</div>}
      {bars === null && <div style={{ padding: 20, color: 'var(--mc-text-3)' }}>The price history could not be read. The full chart may still work.</div>}
      {bars && v && <svg width={w} height={H} role="img" aria-label={`Closing price of ${ticker}, last ${bars.length} sessions, from ${px(bars[0].c)} to ${px(bars[bars.length - 1].c)}`} style={{ display: 'block', touchAction: 'pan-y' }}
        onPointerMove={(e) => move(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerDown={(e) => move(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null); }}>
        {[0.1, 0.5, 0.9].map((f) => { const p = v.lo + (v.hi - v.lo) * f; return <g key={f}><line x1={L} x2={w - R} y1={v.y(p)} y2={v.y(p)} stroke="var(--mc-border-1)" /><text x={w - R + 6} y={v.y(p) + 4} fontSize={12} fill="var(--mc-text-3)">{px(p)}</text></g>; })}
        {v.months.map(({ i, m }) => <text key={i} x={v.x(i)} y={H - 4} fontSize={12} fill="var(--mc-text-3)">{m}</text>)}
        <path d={v.line('b')} fill="none" stroke="var(--ev-200)" strokeWidth={2} /><path d={v.line('a')} fill="none" stroke="var(--ev-50)" strokeWidth={2} /><path d={v.line('c')} fill="none" stroke="var(--mc-text-0)" strokeWidth={2} strokeLinejoin="round" />
        {v.marks.map(([i, es]) => { const n = es.some((e) => e.tone === 'neg') ? 'neg' : es.some((e) => e.tone === 'pos') ? 'pos' : null; return <g key={i}><line x1={v.x(i)} x2={v.x(i)} y1={v.y(bars[i].c)} y2={H - 30} stroke={markTone(n)} strokeDasharray="2 3" opacity={0.6} /><circle cx={v.x(i)} cy={H - 28} r={8} fill={markTone(n)} stroke="var(--mc-bg-1)" strokeWidth={2} /><text x={v.x(i)} y={H - 24} fontSize={10} fontWeight={800} textAnchor="middle" fill="var(--mc-bg-1)">{es.length > 1 ? es.length : KIND_META[es[0].kind as EvKind]?.label ?? '·'}</text></g>; })}
        {cur && at != null && <g pointerEvents="none"><line x1={v.x(at)} x2={v.x(at)} y1={TOP} y2={H - FOOT} stroke="var(--mc-text-3)" /><circle cx={v.x(at)} cy={v.y(cur.c)} r={4} fill="var(--mc-text-0)" stroke="var(--mc-bg-1)" strokeWidth={2} /></g>}
      </svg>}
      {cur && v && at != null && <div data-testid="ev-tip" style={{ position: 'absolute', top: 6, pointerEvents: 'none', maxWidth: 250, padding: '8px 10px', borderRadius: 8, fontSize: 12.5, lineHeight: 1.45, background: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-2)', color: 'var(--mc-text-1)', ...(v.x(at) > w / 2 ? { left: 6 } : { right: R }) }}>
        <b>{evDay(cur.d)}</b><br />Close {px(cur.c)}{cur.a != null && <> · 50-day {px(cur.a)}</>}{cur.b != null && <> · 200-day {px(cur.b)}</>}
        {near.map((e) => <div key={e.id} style={{ marginTop: 3 }}>{KIND_META[e.kind as EvKind]?.name ?? 'Event'}: {e.title}</div>)}
      </div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 12.5, color: 'var(--mc-text-2)', marginTop: 4 }}>
        {([['var(--mc-text-0)', 'Closing price'], ['var(--ev-50)', '50-day average'], ['var(--ev-200)', '200-day average']] as const).map(([c, n]) => <span key={n}><i style={{ display: 'inline-block', width: 16, height: 3, background: c, verticalAlign: 'middle', marginRight: 6 }} />{n}</span>)}
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 9, background: 'var(--mc-bullish)', marginRight: 6 }} />good event</span><span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 9, background: 'var(--mc-bearish)', marginRight: 6 }} />bad event</span>
        {v && v.marks.length > 0 && <span>{[...new Set(v.marks.flatMap(([, e]) => e.map((x) => x.kind)))].map((k) => KIND_META[k as EvKind]).filter(Boolean).map((k) => `${k.label} = ${k.name.toLowerCase()}`).join(' · ')}. Tap the chart for the day.</span>}
      </div>
    </div>
  );
}
