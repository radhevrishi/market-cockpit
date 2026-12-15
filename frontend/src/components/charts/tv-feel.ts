// zzz1389 — TradingView-style feel for every KLineChart in the app (/charts, multi-chart, Command Center). Browser only.
//  • Momentum: a flicked drag keeps gliding and slows down (TradingView's kinetic scroll). Only after a real pan of the chart —
//    never after dragging a drawing, the price scale or a pane divider.
//  • Mouse-wheel zoom eased over 90 ms around the cursor (a wheel "notch" was an instant 10 % jump). Trackpad pinch / two-
//    finger scroll keep the library's own fine-grained handling.
//  • Keys on the chart under the mouse (the last one hovered): ← / → move one bar (Shift: 10 bars), Ctrl/⌘ + ↑ / ↓ or + / − zoom
//    in / out, End = back to the latest bar. Never while typing in a box.
//  • "Back to latest" ≫ button in the bottom-right corner when the last bar is off screen (TradingView's "Scroll to the most
//    recent bar").
import type { Chart } from 'klinecharts';
import { chartZoom } from '@/lib/chart-zoom';
import { kineticStep, notchZoomFactor, isMouseNotch } from '@/lib/chart-feel';

let active: Chart | null = null;   // the chart the mouse was last over (keys go to it)
/** true when this chart is the one keys go to (the last one the mouse was over) */
export const isActiveChart = (c: Chart | null) => !!c && active === c;

export interface TvFeelOpts {
  /** true while a drawing tool is armed — no momentum then */
  isDrawing?: () => boolean;
  /** zzz1391 — charts in the same group show each other's crosshair date (a vertical line), as TradingView's layout sync */
  syncGroup?: string;
}
const groups = new Map<string, Set<Chart>>();

export function attachTvFeel(chart: Chart, el: HTMLElement, opts: TvFeelOpts = {}): () => void {
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const duration = (ms: number) => motion?.matches ? 0 : ms;
  const zoom = chartZoom((factor, point) => chart.zoomAtCoordinate(factor, point, 0), () => !!motion?.matches);
  const mainBox = () => chart.getSize('candle_pane', 'main');
  const inMain = (cx: number, cy: number) => {
    const b = mainBox(); if (!b) return false;
    const r = el.getBoundingClientRect(); const x = cx - r.left, y = cy - r.top;
    return x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height;
  };

  // ── momentum ────────────────────────────────────────────────────────────────
  let samples: Array<{ x: number; t: number }> = [];
  let downX: number | null = null;
  let scrolled = false;
  let glide = 0;
  const stopGlide = () => { if (glide) { cancelAnimationFrame(glide); glide = 0; } };
  const onScroll = () => { if (downX != null) scrolled = true; };
  chart.subscribeAction('onScroll', onScroll);
  const md = (e: MouseEvent) => {
    zoom.cancel();
    stopGlide();
    if (e.button !== 0 || opts.isDrawing?.() || !inMain(e.clientX, e.clientY)) { downX = null; return; }
    downX = e.clientX; scrolled = false; samples = [{ x: e.clientX, t: performance.now() }];
  };
  const mm = (e: MouseEvent) => {
    if (downX == null) return;
    const t = performance.now();
    samples.push({ x: e.clientX, t });
    while (samples.length > 2 && t - samples[0].t > 100) samples.shift();
  };
  const mu = () => {
    if (downX == null) return;
    downX = null;
    if (motion?.matches || !scrolled || samples.length < 2) return;
    const a = samples[0], b = samples[samples.length - 1];
    if (performance.now() - b.t > 60) return;            // the mouse stopped before it was let go: no flick
    let v = (b.x - a.x) / Math.max(1, b.t - a.t);        // px per ms
    if (Math.abs(v) < 0.25) return;
    v = Math.max(-6, Math.min(6, v));
    let last = performance.now();
    const step = (now: number) => {
      const r = kineticStep(v, now - last); last = now;
      if (!r) { glide = 0; return; }
      v = r.v;
      try { chart.scrollByDistance(r.dx); } catch { glide = 0; return; }
      glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  };

  // ── eased wheel zoom (mouse notches only) ───────────────────────────────────
  const wheel = (e: WheelEvent) => {
    stopGlide();
    if (e.defaultPrevented || !e.deltaY || e.ctrlKey || !isMouseNotch(e) || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      zoom.cancel();
      return;
    }
    const b = mainBox();
    if (!b) return;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left - b.left, y = e.clientY - r.top - b.top;
    if (x < 0 || x > b.width || y < 0 || y > b.height) { zoom.cancel(); return; }
    e.preventDefault(); e.stopPropagation();
    zoom.push(notchZoomFactor(e.deltaY), { x, y });
  };

  // ── "back to latest" button ─────────────────────────────────────────────────
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mc-tv-latest';
  btn.title = 'Scroll to the latest bar (End)';
  btn.setAttribute('aria-label', 'Scroll to the latest bar');
  btn.textContent = '≫';
  btn.style.cssText = 'position:absolute;z-index:7;display:none;width:26px;height:26px;border-radius:6px;border:1px solid var(--mc-border-2,#C3C9D2);background:var(--mc-bg-0,#fff);color:var(--mc-text-1,#131722);font:700 14px/1 system-ui;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.18);padding:0';
  btn.onclick = (ev) => { ev.stopPropagation(); zoom.cancel(); stopGlide(); try { chart.scrollToRealTime(duration(260)); } catch { chart.scrollToRealTime(); } };
  el.appendChild(btn);
  const placeBtn = () => {
    const b = mainBox(); const n = chart.getDataList().length; const vr = chart.getVisibleRange();
    if (!b || !n) { btn.style.display = 'none'; return; }
    const off = vr.realTo < n - 0.5;   // the last bar is beyond the right edge
    btn.style.display = off ? 'block' : 'none';
    if (off) { btn.style.left = `${b.left + b.width - 34}px`; btn.style.top = `${b.top + b.height - 64}px`; }
  };
  chart.subscribeAction('onVisibleRangeChange', placeBtn);

  // ── keys ────────────────────────────────────────────────────────────────────
  const enter = () => { active = chart; };
  const cancelDrag = () => { downX = null; samples = []; zoom.cancel(); stopGlide(); };
  const key = (e: KeyboardEvent) => {
    if (active !== chart || e.defaultPrevented || e.isComposing) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (t?.closest('button, a, [role="textbox"], [role="listbox"], [role="menu"], [role="dialog"], [role="slider"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const bs = Math.max(1, chart.getBarSpace().bar);
    if (!mod && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); stopGlide();
      zoom.cancel();
      chart.scrollByDistance((e.key === 'ArrowLeft' ? 1 : -1) * bs * (e.shiftKey ? 10 : 1), 0);
      return;
    }
    if ((mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) || (!mod && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-'))) {
      e.preventDefault(); stopGlide();
      const zin = e.key === 'ArrowUp' || e.key === '+' || e.key === '=';
      zoom.push(zin ? 1.15 : 1 / 1.15);
      return;
    }
    if (e.key === 'End' && !mod && !e.altKey) { e.preventDefault(); zoom.cancel(); stopGlide(); if (!e.repeat) chart.scrollToRealTime(duration(260)); }
  };

  // ── crosshair sync (the date under the mouse, on the other charts of the group) ──
  let syncRaf = 0;
  const onCross = (d: any) => {
    if (!opts.syncGroup) return;
    // KLineChart hands listeners the raw {x, y, paneId}; the bar's time sits in the store's crosshair.
    const ts = (typeof d?.x === 'number')
      ? ((d?.kLineData?.timestamp as number | undefined) ?? ((chart as any).getChartStore?.()?.getCrosshair?.()?.timestamp as number | undefined))
      : undefined;
    if (syncRaf) cancelAnimationFrame(syncRaf);
    syncRaf = requestAnimationFrame(() => {
      syncRaf = 0;
      for (const other of groups.get(opts.syncGroup!) || []) {
        if (other === chart) continue;
        try {
          if (typeof ts !== 'number') { other.executeAction('onCrosshairChange', null as any); continue; }
          const px = other.convertToPixel({ timestamp: ts }, { paneId: 'candle_pane' }) as { x?: number };
          if (typeof px?.x === 'number' && Number.isFinite(px.x)) other.executeAction('onCrosshairChange', { x: px.x, y: -1000, paneId: 'candle_pane' } as any);
          else other.executeAction('onCrosshairChange', null as any);
        } catch { /* disposed */ }
      }
    });
  };
  if (opts.syncGroup) {
    if (!groups.has(opts.syncGroup)) groups.set(opts.syncGroup, new Set());
    groups.get(opts.syncGroup)!.add(chart);
    chart.subscribeAction('onCrosshairChange', onCross);
  }

  el.addEventListener('mousedown', md, true);
  window.addEventListener('mousemove', mm, true);
  window.addEventListener('mouseup', mu, true);
  el.addEventListener('wheel', wheel, { capture: true, passive: false });
  el.addEventListener('touchstart', cancelDrag, { capture: true, passive: true });
  el.addEventListener('focusin', enter);
  el.addEventListener('mouseenter', enter);
  el.addEventListener('mousedown', enter);
  window.addEventListener('blur', cancelDrag);
  window.addEventListener('keydown', key);
  if (!active) active = chart;
  return () => {
    zoom.cancel();
    stopGlide();
    try { chart.unsubscribeAction('onScroll', onScroll); chart.unsubscribeAction('onVisibleRangeChange', placeBtn); if (opts.syncGroup) chart.unsubscribeAction('onCrosshairChange', onCross); } catch { /* disposed */ }
    if (syncRaf) cancelAnimationFrame(syncRaf);
    if (opts.syncGroup) {
      const group = groups.get(opts.syncGroup);
      group?.delete(chart);
      if (!group?.size) groups.delete(opts.syncGroup);
    }
    el.removeEventListener('mousedown', md, true);
    window.removeEventListener('mousemove', mm, true);
    window.removeEventListener('mouseup', mu, true);
    el.removeEventListener('wheel', wheel, true);
    el.removeEventListener('touchstart', cancelDrag, true);
    el.removeEventListener('focusin', enter);
    el.removeEventListener('mouseenter', enter);
    el.removeEventListener('mousedown', enter);
    window.removeEventListener('blur', cancelDrag);
    window.removeEventListener('keydown', key);
    btn.remove();
    if (active === chart) active = null;
  };
}
