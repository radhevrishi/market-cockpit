'use client';
// zzz1390 — drawing style shared by /charts and the multi-chart / Command Center cells: the overlay styles for a colour + width +
// dashed, what is saved from an overlay, and the TradingView-like edit bar shown over a selected drawing (colour, thickness,
// solid / dashed, lock, clone, delete).
import type { Chart, Overlay, OverlayCreate } from 'klinecharts';
import { textOnColor } from '@/lib/readable-color';

export const EDIT_COLORS = ['#2962FF', '#F23645', '#089981', '#FF9800', '#9C27B0', '#787B86', '#131722', '#FFFFFF'];

export function drawStyles(color: string, w = 1.5, dash = false): OverlayCreate['styles'] {
  return {
    line: { color, size: w, style: dash ? 'dashed' : 'solid', dashedValue: [6, 4] },
    text: { color: textOnColor(color), backgroundColor: color, borderColor: color },
    polygon: { color: alphaOf(color, 0.1), borderColor: color, borderSize: w, borderStyle: dash ? 'dashed' : 'solid' },
  } as any;
}
export function alphaOf(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : `rgba(41,98,255,${a})`;
}
/** width / dashed / locked of an overlay, as saved (only when not the default) */
export function savedExtras(o: Overlay): { w?: number; dash?: boolean; lock?: boolean } {
  const ln = (o.styles as any)?.line || {};
  const out: { w?: number; dash?: boolean; lock?: boolean } = {};
  const w = Math.round(Number(ln.size));
  if (w >= 2 && w <= 4) out.w = w;
  if (ln.style === 'dashed') out.dash = true;
  if (o.lock) out.lock = true;
  return out;
}

export function DrawingEditBar({ chart, id, onChange, onDelete, onClone }: { chart: Chart | null; id: string | null; onChange: () => void; onDelete: () => void; onClone?: () => void }) {
  if (!chart || !id) return null;
  const o = chart.getOverlays({ id })[0];
  if (!o) return null;
  const ln = (o.styles as any)?.line || {};
  const color = String(ln.color || '#2962FF');
  const w = Math.round(Number(ln.size) || 1);
  const dash = ln.style === 'dashed';
  const set = (c: string, nw: number, nd: boolean) => { try { chart.overrideOverlay({ id, styles: drawStyles(c, nw, nd) }); } catch { /* removed */ } onChange(); };
  const btn: React.CSSProperties = { height: 26, minWidth: 26, padding: '0 6px', border: '1px solid transparent', borderRadius: 5, background: 'transparent', color: 'var(--mc-text-1,#131722)', cursor: 'pointer', fontSize: 12, fontWeight: 700 };
  const on: React.CSSProperties = { ...btn, borderColor: 'var(--mc-border-2,#C3C9D2)', background: 'var(--mc-bg-2,#F0F3FA)' };
  return (
    <div role="toolbar" aria-label="Edit drawing" className="mc-draw-edit" onMouseDown={(e) => e.stopPropagation()}
      style={{ position: 'absolute', top: 46, left: '50%', transform: 'translateX(-50%)', zIndex: 8, display: 'flex', alignItems: 'center', gap: 2, padding: 4, borderRadius: 8, background: 'var(--mc-bg-0,#fff)', border: '1px solid var(--mc-border-2,#C3C9D2)', boxShadow: '0 2px 10px rgba(0,0,0,.18)' }}>
      {EDIT_COLORS.map((c) => (
        <button key={c} type="button" aria-label={`Colour ${c}`} title="Colour" onClick={() => set(c, w, dash)}
          style={{ width: 18, height: 18, margin: '0 1px', borderRadius: 4, cursor: 'pointer', background: c, border: c.toLowerCase() === color.toLowerCase() ? '2px solid var(--mc-text-1,#131722)' : '1px solid var(--mc-border-2,#C3C9D2)' }} />
      ))}
      <span style={{ width: 1, height: 18, background: 'var(--mc-border-2,#C3C9D2)', margin: '0 4px' }} />
      {[1, 2, 3, 4].map((n) => (
        <button key={n} type="button" title={`Line ${n}px`} aria-pressed={w === n} style={w === n ? on : btn} onClick={() => set(color, n, dash)}>
          <span style={{ display: 'inline-block', width: 14, height: n, background: 'currentColor', verticalAlign: 'middle' }} />
        </button>
      ))}
      <button type="button" title={dash ? 'Solid line' : 'Dashed line'} aria-pressed={dash} style={dash ? on : btn} onClick={() => set(color, w, !dash)}>┄</button>
      <span style={{ width: 1, height: 18, background: 'var(--mc-border-2,#C3C9D2)', margin: '0 4px' }} />
      <button type="button" title={o.lock ? 'Unlock (can be moved again)' : 'Lock in place'} aria-pressed={!!o.lock} style={o.lock ? on : btn}
        onClick={() => { try { chart.overrideOverlay({ id, lock: !o.lock }); } catch { /* */ } onChange(); }}>{o.lock ? '🔒' : '🔓'}</button>
      {onClone && <button type="button" title="Clone" style={btn} onClick={onClone}>⧉</button>}
      <button type="button" title="Delete (Delete key)" style={{ ...btn, color: '#F23645' }} onClick={onDelete}>🗑</button>
    </div>
  );
}
