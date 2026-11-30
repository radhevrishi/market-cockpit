'use client';
// zzz1310f — /macro charts: own SVG (no chart library), theme colours via CSS variables. Hover shows exact figures.
import React, { useState } from 'react';
import { T, tint } from '@/components/dashboard/theme-rotation/tokens';

export const PHASE_COLOR: Record<string, string> = { early: T.info, mid: T.up, late: T.warn, contraction: T.down };

/** Tiny line chart for tiles. */
export function Spark({ v, color = T.accent, w = 120, h = 34, zero = false }: { v: number[]; color?: string; w?: number; h?: number; zero?: boolean }) {
  if (v.length < 2) return <div style={{ width: w, height: h, fontSize: 10, color: T.faint, display: 'flex', alignItems: 'center' }}>no history</div>;
  let lo = Math.min(...v), hi = Math.max(...v);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (lo === hi) { lo -= 1; hi += 1; }
  const x = (i: number) => (i / (v.length - 1)) * (w - 2) + 1, y = (q: number) => h - 2 - ((q - lo) / (hi - lo)) * (h - 4);
  const d = v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(q).toFixed(1)}`).join('');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {zero && lo < 0 && hi > 0 ? <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke={T.faint} strokeDasharray="2 2" strokeWidth={0.7} /> : null}
      <path d={`${d}L${x(v.length - 1)},${h}L${x(0)},${h}Z`} fill={tint(color, 12)} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.4} />
      <circle cx={x(v.length - 1)} cy={y(v[v.length - 1])} r={2.2} fill={color} />
    </svg>
  );
}

/** Cycle clock: four quadrants, hand at the weighted phase angle, expansion-age ring. */
export function CycleClock({ angle, scores, phase, size = 260 }: { angle: number | null; scores: Record<string, number>; phase: string | null; size?: number }) {
  const c = size / 2, r = size / 2 - 18;
  const quads: Array<[string, string, number]> = [['early', 'Early', 0], ['mid', 'Mid', 90], ['late', 'Late', 180], ['contraction', 'Contraction', 270]];
  const pol = (deg: number, rad: number) => { const a = ((deg - 90) * Math.PI) / 180; return [c + rad * Math.cos(a), c + rad * Math.sin(a)]; };
  const arc = (a0: number, a1: number, rad: number) => { const [x0, y0] = pol(a0, rad), [x1, y1] = pol(a1, rad); return `M${c},${c}L${x0},${y0}A${rad},${rad} 0 0 1 ${x1},${y1}Z`; };
  const tot = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Cycle clock pointing at ${phase ?? 'unknown'}`}>
      {quads.map(([k, label, a0]) => {
        const share = (scores[k] || 0) / tot, on = phase === k;
        const [lx, ly] = pol(a0 + 45, r * 0.62);
        return (
          <g key={k}>
            <path d={arc(a0, a0 + 90, r)} fill={tint(PHASE_COLOR[k], on ? 30 : 10)} stroke={T.border} strokeWidth={1} />
            <path d={arc(a0, a0 + 90, r * (0.25 + 0.75 * share))} fill={tint(PHASE_COLOR[k], on ? 45 : 22)} />
            <text x={lx} y={ly - 4} textAnchor="middle" fontSize={on ? 14 : 12} fontWeight={on ? 900 : 700} fill={on ? PHASE_COLOR[k] : T.dim}>{label}</text>
            <text x={lx} y={ly + 12} textAnchor="middle" fontSize={11} fill={T.faint} fontFamily={T.mono}>{Math.round(share * 100)}%</text>
          </g>
        );
      })}
      <circle cx={c} cy={c} r={r} fill="none" stroke={T.border2} strokeWidth={2} />
      {angle != null ? (() => { const [hx, hy] = pol(angle, r - 6); return (<g><line x1={c} y1={c} x2={hx} y2={hy} stroke={T.text} strokeWidth={3.5} strokeLinecap="round" /><circle cx={hx} cy={hy} r={5} fill={T.text} /></g>); })() : <text x={c} y={c + 30} textAnchor="middle" fontSize={11} fill={T.faint}>not known</text>}
      <circle cx={c} cy={c} r={7} fill={T.card} stroke={T.text} strokeWidth={2} />
    </svg>
  );
}

/** Semicircle gauge for the risk tilt score (−6 … +10). */
export function TiltGauge({ score, label, color, size = 220 }: { score: number; label: string; color: string; size?: number }) {
  const w = size, h = size * 0.62, c = w / 2, cy = h - 12, r = w / 2 - 14;
  const min = -6, max = 10, f = Math.max(0, Math.min(1, (score - min) / (max - min)));
  const bands: Array<[number, number, string]> = [[min, -2, T.up], [-2, 1.5, T.flat], [1.5, 4, T.warn], [4, max, T.down]];
  const pt = (q: number, rad: number) => { const a = Math.PI * (1 - (q - min) / (max - min)); return [c + rad * Math.cos(a), cy - rad * Math.sin(a)]; };
  const arc = (a: number, b: number) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0},${y0}A${r},${r} 0 0 1 ${x1},${y1}`; };
  const [nx, ny] = pt(min + f * (max - min), r - 18);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Risk tilt ${label}`}>
      {bands.map(([a, b, col]) => <path key={a} d={arc(a, b)} stroke={col} strokeWidth={14} fill="none" opacity={0.75} />)}
      <line x1={c} y1={cy} x2={nx} y2={ny} stroke={T.text} strokeWidth={3} strokeLinecap="round" />
      <circle cx={c} cy={cy} r={6} fill={T.text} />
      <text x={c} y={cy - r * 0.42} textAnchor="middle" fontSize={17} fontWeight={900} fill={color}>{label}</text>
      <text x={14} y={h - 2} fontSize={10} fill={T.faint}>supportive</text>
      <text x={w - 14} y={h - 2} fontSize={10} fill={T.faint} textAnchor="end">defensive</text>
    </svg>
  );
}

interface LineSet { name: string; color: string; v: Array<number | null>; dash?: string }
/** Multi-line chart over shared x labels; zero line; hover read-out. */
export function LineChart({ x, sets, h = 220, unit = '', zero = false, shadeBelowZero, fmtX = (s: string) => s, fmtY = (n: number) => n.toFixed(2) }: { x: string[]; sets: LineSet[]; h?: number; unit?: string; zero?: boolean; shadeBelowZero?: number; fmtX?: (s: string) => string; fmtY?: (n: number) => string }) {
  const [hov, setHov] = useState<number | null>(null);
  const W = 760, PL = 46, PR = 12, PT = 10, PB = 24;
  const all = sets.flatMap((s) => s.v.filter((q): q is number => q != null));
  if (!all.length || x.length < 2) return <div style={{ fontSize: 12, color: T.faint, padding: 20 }}>No data — not known.</div>;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const pad = (hi - lo || 1) * 0.08; lo -= pad; hi += pad;
  const X = (i: number) => PL + ((W - PL - PR) * i) / (x.length - 1), Y = (q: number) => PT + (h - PT - PB) * (1 - (q - lo) / (hi - lo));
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const path = (v: Array<number | null>) => { let d = '', pen = false; v.forEach((q, i) => { if (q == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(q).toFixed(1)}`; pen = true; }); return d; };
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const sx = ((e.clientX - r.left) / r.width) * W; setHov(Math.max(0, Math.min(x.length - 1, Math.round(((sx - PL) / (W - PL - PR)) * (x.length - 1))))); };
  const shade = shadeBelowZero != null ? sets[shadeBelowZero] : null;
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${h}`} width="100%" onMouseMove={onMove} onMouseLeave={() => setHov(null)} role="img">
        {ticks.map((t) => <g key={t}><line x1={PL} x2={W - PR} y1={Y(t)} y2={Y(t)} stroke={T.border} strokeWidth={0.6} /><text x={PL - 6} y={Y(t) + 3} fontSize={10} textAnchor="end" fill={T.faint} fontFamily={T.mono}>{fmtY(t)}</text></g>)}
        {zero && lo < 0 && hi > 0 ? <line x1={PL} x2={W - PR} y1={Y(0)} y2={Y(0)} stroke={T.dim} strokeWidth={1} /> : null}
        {shade ? shade.v.map((q, i) => (q != null && q < 0 && i < x.length - 1 ? <rect key={i} x={X(i)} width={Math.max(1, X(i + 1) - X(i))} y={PT} height={h - PT - PB} fill={tint(T.down, 9)} /> : null)) : null}
        {sets.map((s) => <path key={s.name} d={path(s.v)} fill="none" stroke={s.color} strokeWidth={1.8} strokeDasharray={s.dash} />)}
        {[0, Math.floor((x.length - 1) / 2), x.length - 1].map((i) => <text key={i} x={X(i)} y={h - 6} fontSize={10} textAnchor={i === 0 ? 'start' : i === x.length - 1 ? 'end' : 'middle'} fill={T.faint}>{fmtX(x[i])}</text>)}
        {hov != null ? <line x1={X(hov)} x2={X(hov)} y1={PT} y2={h - PB} stroke={T.dim} strokeDasharray="3 3" /> : null}
      </svg>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11.5, color: T.dim, marginTop: 2 }}>
        {sets.map((s) => <span key={s.name}><span style={{ display: 'inline-block', width: 12, height: 3, background: s.color, marginRight: 5, verticalAlign: 'middle' }} />{s.name}{hov != null && s.v[hov] != null ? <b style={{ color: T.text, marginLeft: 4, fontFamily: T.mono }}>{fmtY(s.v[hov]!)}{unit}</b> : null}</span>)}
        {hov != null ? <span style={{ marginLeft: 'auto', fontFamily: T.mono }}>{fmtX(x[hov])}</span> : null}
      </div>
    </div>
  );
}

/** Proportional bar of the four phase scores. */
export function ScoreBar({ shares, phase }: { shares: Record<string, number>; phase: string | null }) {
  const keys = ['early', 'mid', 'late', 'contraction'];
  const names: Record<string, string> = { early: 'Early', mid: 'Mid', late: 'Late', contraction: 'Contraction' };
  return (
    <div>
      <div style={{ display: 'flex', height: 22, borderRadius: 6, overflow: 'hidden', border: `1px solid ${T.border}` }}>
        {keys.map((k) => (shares[k] > 0 ? <div key={k} title={`${names[k]} ${shares[k]}%`} style={{ width: `${shares[k]}%`, background: PHASE_COLOR[k], opacity: phase === k ? 1 : 0.45, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 900, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden' }}>{shares[k] >= 9 ? `${names[k]} ${Math.round(shares[k])}%` : ''}</div> : null))}
      </div>
      <div style={{ display: 'flex', gap: 12, marginTop: 5, fontSize: 11, color: T.faint, flexWrap: 'wrap' }}>
        {keys.map((k) => <span key={k}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: PHASE_COLOR[k], marginRight: 4 }} />{names[k]} {shares[k] ?? 0}%</span>)}
      </div>
    </div>
  );
}
