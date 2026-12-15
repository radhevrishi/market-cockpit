// zzz1389 — TradingView-style feel for every KLineChart in the app (/charts, multi-chart, Command Center). Browser only.
//  • Momentum: a flicked drag keeps gliding and slows down (TradingView's kinetic scroll). Only after a real pan of the chart —
//    never after dragging a drawing, the price scale or a pane divider.
//  • Mouse-wheel zoom eased over ~140 ms around the cursor (a wheel "notch" was an instant 10 % jump). Trackpad pinch / two-
//    finger scroll keep the library's own fine-grained handling.
//  • Keys on the chart under the mouse (the last one hovered): ← / → move one bar (Shift: 10 bars), Ctrl/⌘ + ↑ / ↓ or + / − zoom
//    in / out, End = back to the latest bar. Never while typing in a box.
//  • "Back to latest" ≫ button in the bottom-right corner when the last bar is off screen (TradingView's "Scroll to the most
//    recent bar").
//  • zzz1392 — Shift + drag = quick measure box (change, %, bars, days), gone when the mouse is let go. Zoom / scroll pill
//    (− + ‹ › ↺) at the bottom of the price pane while the mouse is over the chart, as on TradingView.
import type { Chart } from 'klinecharts';
import { kineticStep, notchZoomFactor, isMouseNotch, quickMeasure } from '@/lib/chart-feel';

let active: Chart | null = null;   // the chart the mouse was last over (keys go to it)
/** true when this chart is the one keys go to (the last one the mouse was over) */
export const isActiveChart = (c: Chart | null) => !!c && active === c;

export interface TvFeelOpts {
  /** true while a drawing tool is armed — no momentum then */
  isDrawing?: () => boolean;
  /** zzz1391 — charts in the same group show each other's crosshair date (a vertical line), as TradingView's layout sync */
  syncGroup?: string;
  /** zzz1393 — faint symbol · timeframe watermark in the middle of the price pane (TradingView's) */
  watermark?: () => string;
}
const groups = new Map<string, Set<Chart>>();

export function attachTvFeel(chart: Chart, el: HTMLElement, opts: TvFeelOpts = {}): () => void {
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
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
    if (!scrolled || samples.length < 2) return;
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
    if (e.ctrlKey || !isMouseNotch(e) || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !inMain(e.clientX, e.clientY)) return;
    e.preventDefault(); e.stopPropagation();
    const b = mainBox(); const r = el.getBoundingClientRect();
    if (!b) return;
    try { chart.zoomAtCoordinate(notchZoomFactor(e.deltaY), { x: e.clientX - r.left - b.left, y: e.clientY - r.top - b.top }, 140); } catch { /* older engine */ }
  };

  // ── "back to latest" button ─────────────────────────────────────────────────
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mc-tv-latest';
  btn.title = 'Scroll to the latest bar (End)';
  btn.setAttribute('aria-label', 'Scroll to the latest bar');
  btn.textContent = '≫';
  btn.style.cssText = 'position:absolute;z-index:7;display:none;width:26px;height:26px;border-radius:6px;border:1px solid var(--mc-border-2,#C3C9D2);background:var(--mc-bg-0,#fff);color:var(--mc-text-1,#131722);font:700 14px/1 system-ui;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.18);padding:0';
  btn.onclick = (ev) => { ev.stopPropagation(); stopGlide(); try { chart.scrollToRealTime(260); } catch { chart.scrollToRealTime(); } };
  el.appendChild(btn);
  const placeBtn = () => {
    const b = mainBox(); const n = chart.getDataList().length; const vr = chart.getVisibleRange();
    if (!b || !n) { btn.style.display = 'none'; return; }
    const off = vr.realTo < n - 0.5;   // the last bar is beyond the right edge
    btn.style.display = off ? 'block' : 'none';
    if (off) { btn.style.left = `${b.left + b.width - 34}px`; btn.style.top = `${b.top + b.height - 64}px`; }
  };
  chart.subscribeAction('onVisibleRangeChange', placeBtn);

  // ── zzz1392: Shift + drag quick measure ────────────────────────────────────
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;z-index:6;display:none;pointer-events:none;border:1px solid;border-radius:2px';
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;z-index:8;display:none;pointer-events:none;padding:3px 7px;border-radius:4px;color:#fff;font:600 11.5px/1.3 system-ui;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25)';
  el.appendChild(box); el.appendChild(tag);
  let ms: { x: number; y: number; price: number; idx: number; ts?: number } | null = null;
  const ptAt = (cx: number, cy: number) => {
    const b = mainBox(); const r = el.getBoundingClientRect(); if (!b) return null;
    const x = cx - r.left - b.left, y = cy - r.top - b.top;
    try {
      const p = (chart.convertFromPixel([{ x, y }], { paneId: 'candle_pane' }) as any[])?.[0];
      if (!p || typeof p.value !== 'number' || typeof p.dataIndex !== 'number') return null;
      return { x: x + b.left, y: y + b.top, price: p.value as number, idx: p.dataIndex as number, ts: p.timestamp as number | undefined };
    } catch { return null; }
  };
  const msDown = (e: MouseEvent) => {
    if (!e.shiftKey || e.button !== 0 || opts.isDrawing?.() || !inMain(e.clientX, e.clientY)) return;
    const p = ptAt(e.clientX, e.clientY); if (!p) return;
    e.preventDefault(); e.stopPropagation(); stopGlide();
    ms = p;
  };
  const msMove = (e: MouseEvent) => {
    if (!ms) return;
    e.preventDefault(); e.stopPropagation();
    const p = ptAt(e.clientX, e.clientY); if (!p) return;
    let digits = 2;
    try { digits = (chart.getSymbol() as any)?.pricePrecision ?? 2; } catch { /* default */ }
    const m = quickMeasure(ms.price, p.price, ms.idx, p.idx, ms.ts, p.ts, digits);
    const col = m.up ? '#2962FF' : '#F23645';
    const L = Math.min(ms.x, p.x), T = Math.min(ms.y, p.y);
    box.style.display = 'block'; box.style.left = `${L}px`; box.style.top = `${T}px`;
    box.style.width = `${Math.abs(p.x - ms.x)}px`; box.style.height = `${Math.abs(p.y - ms.y)}px`;
    box.style.borderColor = col; box.style.background = m.up ? 'rgba(41,98,255,.12)' : 'rgba(242,54,69,.12)';
    tag.style.display = 'block'; tag.style.background = col; tag.textContent = m.text;
    tag.style.left = `${L + Math.abs(p.x - ms.x) / 2}px`; tag.style.transform = 'translateX(-50%)';
    tag.style.top = `${m.up ? T - 24 : T + Math.abs(p.y - ms.y) + 4}px`;
  };
  const msUp = (e: MouseEvent) => {
    if (!ms) return;
    e.preventDefault(); e.stopPropagation();
    ms = null; box.style.display = 'none'; tag.style.display = 'none';
  };

  // ── zzz1392: zoom / scroll pill at the bottom of the price pane ─────────────
  const pill = document.createElement('div');
  pill.className = 'mc-tv-pill';
  pill.style.cssText = 'position:absolute;z-index:7;display:flex;gap:2px;padding:2px;border-radius:8px;background:var(--mc-bg-0,#fff);border:1px solid var(--mc-border-2,#C3C9D2);box-shadow:0 1px 4px rgba(0,0,0,.15);opacity:0;transition:opacity .15s;pointer-events:none';
  const pillBtn = (label: string, title: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title);
    b.style.cssText = 'width:26px;height:24px;border:0;border-radius:6px;background:transparent;color:var(--mc-text-1,#131722);font:600 14px/1 system-ui;cursor:pointer;padding:0';
    b.onmouseenter = () => { b.style.background = 'var(--mc-bg-2,#F0F3FA)'; };
    b.onmouseleave = () => { b.style.background = 'transparent'; };
    b.onmousedown = (ev) => ev.stopPropagation();
    b.onclick = (ev) => { ev.stopPropagation(); stopGlide(); try { fn(); } catch { /* disposed */ } };
    pill.appendChild(b);
  };
  const barPx = () => Math.max(1, chart.getBarSpace().bar);
  pillBtn('−', 'Zoom out (Ctrl/⌘ + ↓)', () => chart.zoomAtCoordinate(1 / 1.25, undefined, 160));
  pillBtn('+', 'Zoom in (Ctrl/⌘ + ↑)', () => chart.zoomAtCoordinate(1.25, undefined, 160));
  pillBtn('‹', 'Scroll left (←)', () => chart.scrollByDistance(barPx() * 10, 160));
  pillBtn('›', 'Scroll right (→)', () => chart.scrollByDistance(-barPx() * 10, 160));
  pillBtn('↺', 'Reset the chart view (End)', () => chart.scrollToRealTime(260));
  el.appendChild(pill);
  const placePill = () => {
    const b = mainBox(); if (!b) return;
    pill.style.left = `${b.left + b.width / 2 - 70}px`; pill.style.top = `${b.top + b.height - 40}px`;
  };
  const showPill = () => { placePill(); pill.style.opacity = '1'; pill.style.pointerEvents = 'auto'; };
  const hidePill = () => { pill.style.opacity = '0'; pill.style.pointerEvents = 'none'; };

  // ── zzz1393: faint symbol · timeframe watermark ─────────────────────────────
  const wm = document.createElement('div');
  wm.style.cssText = 'position:absolute;z-index:1;pointer-events:none;display:flex;align-items:center;justify-content:center;color:var(--mc-text-1,#131722);opacity:.06;font-weight:700;line-height:1;font-family:system-ui;letter-spacing:.02em;white-space:nowrap;overflow:hidden;user-select:none';
  el.appendChild(wm);
  const placeWm = () => {
    const b = mainBox(); const txt = opts.watermark?.() || '';
    if (!b || !txt) { wm.style.display = 'none'; return; }
    wm.style.display = 'flex'; wm.style.left = `${b.left}px`; wm.style.top = `${b.top}px`; wm.style.width = `${b.width}px`; wm.style.height = `${b.height}px`;
    if (wm.textContent !== txt) wm.textContent = txt;
    wm.style.fontSize = `${Math.round(Math.max(18, Math.min(88, (b.width * 0.8) / Math.max(4, txt.length * 0.66), b.height * 0.22)))}px`;
  };
  chart.subscribeAction('onVisibleRangeChange', placeWm);
  const wmTimer = window.setInterval(placeWm, 1500);

  // ── keys ────────────────────────────────────────────────────────────────────
  const enter = () => { active = chart; };
  const key = (e: KeyboardEvent) => {
    if (active !== chart) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    const bs = Math.max(1, chart.getBarSpace().bar);
    if (!mod && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); stopGlide();
      chart.scrollByDistance((e.key === 'ArrowLeft' ? 1 : -1) * bs * (e.shiftKey ? 10 : 1), 80);
      return;
    }
    if ((mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) || (!mod && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-'))) {
      e.preventDefault(); stopGlide();
      const zin = e.key === 'ArrowUp' || e.key === '+' || e.key === '=';
      chart.zoomAtCoordinate(zin ? 1.15 : 1 / 1.15, undefined, 140);
      return;
    }
    if (e.key === 'End' && !mod && !e.altKey) { e.preventDefault(); stopGlide(); chart.scrollToRealTime(260); }
  };

  // ── crosshair sync (the date under the mouse, on the other charts of the group) ──
  let syncRaf = 0;
  const onCross = (d: any) => {
    if (!opts.syncGroup) return;
    // KLineChart hands listeners the raw {x, y, paneId}; the bar's time sits in the store's crosshair.
    const ts = (typeof d?.x === 'number')
      ? ((d?.kLineData?.timestamp as number | undefined) ?? ((chart as any).getChartStore?.()?.getCrosshair?.()?.timestamp as number | undefined))
      : undefined;
    cancelAnimationFrame(syncRaf);
    syncRaf = requestAnimationFrame(() => {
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

  el.addEventListener('mousedown', msDown, true);
  window.addEventListener('mousemove', msMove, true);
  window.addEventListener('mouseup', msUp, true);
  el.addEventListener('mouseenter', showPill);
  el.addEventListener('mouseleave', hidePill);
  el.addEventListener('mousedown', md, true);
  window.addEventListener('mousemove', mm, true);
  window.addEventListener('mouseup', mu, true);
  el.addEventListener('wheel', wheel, { capture: true, passive: false });
  el.addEventListener('mouseenter', enter);
  el.addEventListener('mousedown', enter);
  window.addEventListener('keydown', key);
  if (!active) active = chart;
  return () => {
    stopGlide();
    try { chart.unsubscribeAction('onScroll', onScroll); chart.unsubscribeAction('onVisibleRangeChange', placeBtn); if (opts.syncGroup) chart.unsubscribeAction('onCrosshairChange', onCross); } catch { /* disposed */ }
    cancelAnimationFrame(syncRaf);
    if (opts.syncGroup) groups.get(opts.syncGroup)?.delete(chart);
    el.removeEventListener('mousedown', msDown, true);
    window.removeEventListener('mousemove', msMove, true);
    window.removeEventListener('mouseup', msUp, true);
    el.removeEventListener('mouseenter', showPill);
    el.removeEventListener('mouseleave', hidePill);
    box.remove(); tag.remove(); pill.remove(); wm.remove(); window.clearInterval(wmTimer);
    try { chart.unsubscribeAction('onVisibleRangeChange', placeWm); } catch { /* disposed */ }
    el.removeEventListener('mousedown', md, true);
    window.removeEventListener('mousemove', mm, true);
    window.removeEventListener('mouseup', mu, true);
    el.removeEventListener('wheel', wheel, true);
    el.removeEventListener('mouseenter', enter);
    el.removeEventListener('mousedown', enter);
    window.removeEventListener('keydown', key);
    btn.remove();
    if (active === chart) active = null;
  };
}
