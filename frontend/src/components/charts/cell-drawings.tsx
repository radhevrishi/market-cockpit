'use client';
// zzz1340 — drawings on the Command Center / multi-chart cells, like TradingView: trend line, ray, horizontal level (support /
// resistance), box, text; click to select, Delete key removes the selected one. Saved per stock in the SAME store as /charts
// (mc:chart-drawings:v1, the open drawing set), so a line drawn here shows on the full chart page and on every device.
// "A" = auto-fit the price axis to the candles on screen (also on a double-click of the price axis).
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Chart, OverlayCreate } from 'klinecharts';
import { drawingKey, type DrawingName, type SavedDrawing } from '@/lib/chart-math';
import { loadDrawingsWithLegacy, saveDrawings, CHART_DRAWINGS_KEY } from '@/lib/chart-storage';
import { activeSetOf, loadSets, withSet } from '@/lib/chart-drawing-sets';
import { drawingAutoColor, isAutoDrawingColor } from '@/lib/chart-drawing-color';
import { textOnColor } from '@/lib/readable-color';
import { drawingHotkey, readMagnet, writeMagnet } from '@/lib/chart-feel';
import { isActiveChart } from './tv-feel';
import { drawStyles, savedExtras } from './drawing-style';

const GROUP = 'mc-draw';
type Tool = 'cursor' | DrawingName;
const TOOLS: Array<{ id: DrawingName; label: string; tip: string }> = [
  { id: 'segment', label: '╱', tip: 'Trend line — click start, click end' },
  { id: 'rayLine', label: '↗', tip: 'Ray — a trend line that runs on to the right' },
  { id: 'mcHLine', label: '―', tip: 'Horizontal level (support / resistance) — one click' },
  { id: 'mcRect', label: '▭', tip: 'Box — click two corners (a base, a range)' },
  { id: 'horizontalRayLine', label: '⟶', tip: 'Horizontal ray — a level from a point to the right (Alt+J)' },
  { id: 'verticalStraightLine', label: '│', tip: 'Vertical line — mark a date (Alt+V)' },
  { id: 'mcPosition', label: '⇅', tip: 'Long / short position — click entry, stop, target: shows % and reward ÷ risk' },
  { id: 'mcPriceRange', label: '↕', tip: 'Price range — click two prices: change, % and ticks (Alt+P)' },
  { id: 'mcDateRange', label: '↔', tip: 'Date range — click two dates: bars and days (Alt+D)' },
  { id: 'mcDatePriceRange', label: '⊞', tip: 'Date and price range — two clicks: change, %, bars and days (Alt+Shift+D)' },
];

export function useCellDrawings(o: { chartRef: MutableRefObject<Chart | null>; ready: boolean; market: 'IN' | 'US'; ticker: string; exchange?: string; shownUrl: string | null; light: boolean; on: boolean }) {
  const { chartRef, ready, market, ticker, exchange, shownUrl, light, on } = o;
  const [tool, setTool] = useState<Tool>('cursor');
  const [selected, setSelected] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const keyRef = useRef('');
  const quietRef = useRef(false);
  const autoIds = useRef(new Set<string>());
  const color = drawingAutoColor(light);
  const colorRef = useRef(color); colorRef.current = color;
  const storeKey = (base: string) => withSet(base, activeSetOf(loadSets(), base));
  // zzz1389 — magnet (shared with /charts) and undo of lines added here
  const [magnet, setMagnet] = useState(true);
  useEffect(() => { setMagnet(readMagnet()); const f = (e: Event) => setMagnet(!!(e as CustomEvent).detail); window.addEventListener('mc:chart-magnet', f); return () => window.removeEventListener('mc:chart-magnet', f); }, []);
  const added = useRef<string[]>([]);

  const persist = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || quietRef.current || !keyRef.current) return;
    const list: SavedDrawing[] = chart.getOverlays({ groupId: GROUP }).filter((x) => x.currentStep === -1).map((x) => ({
      name: x.name as DrawingName,
      points: x.points.filter((p) => typeof p.timestamp === 'number' && typeof p.value === 'number').map((p) => ({ t: p.timestamp as number, p: p.value as number })),
      ...(typeof x.extendData === 'string' ? { text: x.extendData } : {}),
      ...(!autoIds.current.has(x.id) && (x.styles as any)?.line?.color ? { color: String((x.styles as any).line.color) } : {}),
      ...savedExtras(x),
    })).filter((d) => d.name === 'mcHLine' || d.name === 'mcText' || d.name === 'verticalStraightLine' || new Set(d.points.map((p) => `${p.t}:${p.p}`)).size > 1);   // a line with both ends on one point is a mis-click
    setCount(list.length);
    const at = saveDrawings(storeKey(keyRef.current), list);
    setNote(at == null && list.length && JSON.stringify(loadDrawingsWithLegacy(storeKey(keyRef.current))) !== JSON.stringify(list) ? 'not saved — browser storage full or blocked' : null);
  }, [chartRef]);
  const persistSoon = useCallback(() => { setTimeout(persist, 0); }, [persist]);

  const spec = useCallback((name: DrawingName, c: string, extra: Partial<OverlayCreate> = {}): OverlayCreate => ({
    name, groupId: GROUP,
    styles: drawStyles(c, 1.5),   // zzz1390
    mode: magnet ? 'weak_magnet' : 'normal',
    onDrawEnd: (e) => { added.current.push(e.overlay.id); persistSoon(); setTool('cursor'); },
    onPressedMoveEnd: () => persistSoon(),
    onRemoved: () => persistSoon(),
    onSelected: (e) => setSelected(e.overlay.id),
    onDeselected: () => setSelected(null),
    ...extra,
  }), [persistSoon, magnet]);

  // show this stock's saved lines whenever a new symbol / timeframe is on the chart
  const restore = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    quietRef.current = true;
    try { chart.removeOverlay({ groupId: GROUP }); } catch { /* none */ }
    autoIds.current = new Set();
    keyRef.current = on ? drawingKey(market, ticker, exchange) : '';
    let n = 0;
    if (on) for (const d of loadDrawingsWithLegacy(storeKey(keyRef.current))) {
      const auto = isAutoDrawingColor(d.color);
      const id = chart.createOverlay(spec(d.name, auto ? colorRef.current : d.color!, { points: d.points.map((p) => ({ timestamp: p.t, value: p.p })), ...(d.text ? { extendData: d.text } : {}),
        ...(d.w || d.dash ? { styles: drawStyles(auto ? colorRef.current : d.color!, d.w ?? 1.5, !!d.dash) } : {}), ...(d.lock ? { lock: true } : {}) }));
      if (typeof id === 'string') { n++; if (auto) autoIds.current.add(id); }
    }
    setCount(n); setSelected(null); setTool('cursor');
    setTimeout(() => { quietRef.current = false; }, 0);
  }, [chartRef, market, ticker, exchange, on, spec]);
  useEffect(() => { if (ready && shownUrl) restore(); }, [ready, shownUrl, restore]);

  // drawings changed on the full chart page / another tab / another device
  useEffect(() => {
    const f = (e: StorageEvent) => { if (e.key === CHART_DRAWINGS_KEY && tool === 'cursor') restore(); };
    window.addEventListener('storage', f);
    return () => window.removeEventListener('storage', f);
  }, [restore, tool]);

  // theme switch: lines in the default colour follow it
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const id of autoIds.current) { try { chart.overrideOverlay({ id, styles: { line: { color }, text: { color: textOnColor(color), backgroundColor: color, borderColor: color } } as any }); } catch { /* gone */ } }
  }, [color, chartRef]);

  const pick = (t: DrawingName) => {
    const chart = chartRef.current;
    if (!chart) return;
    if (tool !== 'cursor') { try { chart.removeOverlay({ groupId: GROUP }); } catch { /* */ } restore(); }
    if (tool === t) { setTool('cursor'); return; }
    setTool(t);
    const id = chart.createOverlay(spec(t, colorRef.current));
    if (typeof id === 'string') autoIds.current.add(id);
  };
  const pickRef = useRef(pick); pickRef.current = pick;
  const removeSelected = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || !selected) return;
    chart.removeOverlay({ id: selected }); setSelected(null); persistSoon();
  }, [chartRef, selected, persistSoon]);
  const clearAll = () => {
    const chart = chartRef.current;
    if (!chart || !count) return;
    if (!window.confirm(`Remove all ${count} drawing${count === 1 ? '' : 's'} on ${ticker}? (also removes them from the full chart page)`)) return;
    chart.removeOverlay({ groupId: GROUP }); persistSoon();
  };
  // Delete / Backspace removes the selected line, Esc stops drawing (as in TradingView)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (!isActiveChart(chartRef.current)) return;   // only the chart under the mouse
      const dk = on ? drawingHotkey(e) : null;
      if (dk && dk !== 'fibonacciLine') { e.preventDefault(); e.stopPropagation(); pickRef.current(dk); return; }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) { const id = added.current.pop(); const chart = chartRef.current; if (id && chart) { e.preventDefault(); chart.removeOverlay({ id }); setSelected(null); persistSoon(); } return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); e.stopPropagation(); removeSelected(); }
      if (e.key === 'Escape' && tool !== 'cursor') { setTool('cursor'); restore(); }
    };
    window.addEventListener('keydown', f, true);
    return () => window.removeEventListener('keydown', f, true);
  }, [selected, tool, removeSelected, restore, on, chartRef, persistSoon]);

  // auto-fit the price axis (A): the candles on screen fill the height with 10% margins; dragging the axis turns it off
  // zzz1394 — L = log price scale (TradingView's L), remembered in this browser for every cell
  const [log, setLog] = useState<boolean>(() => { try { return localStorage.getItem('mc:cell-log:v1') === '1'; } catch { return false; } });
  const fit = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try { chart.overrideYAxis({ paneId: 'candle_pane', name: log ? 'mcFitLog' : 'mcFit', gap: { top: 0.1, bottom: 0.1 } } as any); } catch { /* older engine */ }
  }, [chartRef, log]);
  const toggleLog = () => setLog((v) => { const n = !v; try { localStorage.setItem('mc:cell-log:v1', n ? '1' : '0'); } catch { /* private mode */ } return n; });
  useEffect(() => { if (ready) fit(); }, [ready, fit]);

  const bar = !on ? null : (
    <span className="mc-mseg" role="group" aria-label="Drawing tools">
      {TOOLS.map((t) => <button key={t.id} type="button" aria-pressed={tool === t.id} onClick={() => pick(t.id)} title={`${t.tip}. Saved for ${ticker} — also shows on the full chart page.`}>{t.label}</button>)}
      <button type="button" disabled={!selected} onClick={removeSelected} title="Delete the selected drawing (or press Delete)">✕</button>
      <button type="button" disabled={!count} onClick={clearAll} title="Remove every drawing on this stock">Clear{count ? ` ${count}` : ''}</button>
      <button type="button" onClick={fit} title="Auto-fit the price scale to the candles on screen (as TradingView's A)">A</button>
      <button type="button" onClick={toggleLog} aria-pressed={log} title="Log price scale (as TradingView's L) — equal % moves look the same size">L</button>
      <button type="button" aria-pressed={magnet} onClick={() => writeMagnet(!magnet)} title={magnet ? 'Magnet on: drawing points snap to the candle’s open / high / low / close' : 'Magnet off'}>🧲</button>
      {note && <span style={{ color: '#dc2626', fontSize: 11, marginLeft: 4 }}>{note}</span>}
    </span>
  );
  const styled = useCallback(() => { if (selected) autoIds.current.delete(selected); persistSoon(); }, [selected, persistSoon]);
  return { bar, fit, drawing: tool !== 'cursor', selected: tool === 'cursor' ? selected : null, styled, removeSelected };
}
