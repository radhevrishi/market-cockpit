// zzz1389 — the pure maths behind the TradingView-style chart feel (components/charts/tv-feel). Tested without a browser.

/** One frame of momentum scrolling: velocity v (px per ms) decays by FRICTION per 16 ms. null = stop. */
export const FRICTION = 0.93;
export function kineticStep(v: number, dtMs: number): { dx: number; v: number } | null {
  const dt = Math.max(1, Math.min(50, dtMs));
  const nv = v * Math.pow(FRICTION, dt / 16);
  if (Math.abs(nv) < 0.02) return null;
  return { dx: nv * dt, v: nv };
}

/** Total distance a flick at v (px/ms) glides before it stops (for tests / sanity). */
export function glideDistance(v: number): number {
  let d = 0, cur = v;
  for (let i = 0; i < 1000; i++) { const r = kineticStep(cur, 16); if (!r) break; d += r.dx; cur = r.v; }
  return d;
}

/** A mouse wheel "notch" (legacy wheelDelta in steps of 120, or line / page mode) — not a trackpad. */
export function isMouseNotch(e: { deltaMode: number; deltaY: number } & { wheelDeltaY?: number }): boolean {
  if (e.deltaMode === 1 || e.deltaMode === 2) return true;
  const w = (e as { wheelDeltaY?: number }).wheelDeltaY;
  return typeof w === 'number' && w !== 0 && Math.abs(w) % 120 === 0;
}

/** Zoom factor for a wheel notch: 15 % per notch, wheel up = zoom in; several notches at once are compounded (max 3). */
export function notchZoomFactor(deltaY: number): number {
  const notches = Math.max(1, Math.min(3, Math.round(Math.abs(deltaY) / 100) || 1));
  const f = Math.pow(1.15, notches);
  return deltaY < 0 ? f : 1 / f;
}

/** TradingView drawing shortcuts (key codes, so ⌥ on a Mac works): Alt+H horizontal line, Alt+T trend line, Alt+F Fibonacci,
 *  Alt+Shift+R rectangle. Alt+R alone stays "reset chart". */
export type DrawKey = 'mcHLine' | 'segment' | 'fibonacciLine' | 'mcRect' | 'horizontalRayLine' | 'verticalStraightLine' | 'mcPriceRange' | 'mcDateRange' | 'mcDatePriceRange';
export function drawingHotkey(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; code: string }): DrawKey | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.code === 'KeyH' && !e.shiftKey) return 'mcHLine';
  if (e.code === 'KeyT' && !e.shiftKey) return 'segment';
  if (e.code === 'KeyF' && !e.shiftKey) return 'fibonacciLine';
  if (e.code === 'KeyR' && e.shiftKey) return 'mcRect';
  if (e.code === 'KeyJ' && !e.shiftKey) return 'horizontalRayLine';
  if (e.code === 'KeyV' && !e.shiftKey) return 'verticalStraightLine';
  if (e.code === 'KeyP' && !e.shiftKey) return 'mcPriceRange';        // zzz1406 price range
  if (e.code === 'KeyD' && !e.shiftKey) return 'mcDateRange';
  if (e.code === 'KeyD' && e.shiftKey) return 'mcDatePriceRange';
  return null;
}

/** Magnet (snap drawing points to the candle's open / high / low / close) — one setting for every chart, this browser. */
export const MAGNET_KEY = 'mc:chart-magnet:v1';
export function readMagnet(): boolean { try { return localStorage.getItem(MAGNET_KEY) !== '0'; } catch { return true; } }
export function writeMagnet(on: boolean): void { try { localStorage.setItem(MAGNET_KEY, on ? '1' : '0'); window.dispatchEvent(new CustomEvent('mc:chart-magnet', { detail: on })); } catch { /* this visit only */ } }

/** A plain letter / digit typed on the chart page (no modifier) opens the symbol search with it, as on TradingView. */
export function typeToSearchChar(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): string | null {
  if (e.altKey || e.ctrlKey || e.metaKey || e.key.length !== 1) return null;
  return /^[a-z0-9]$/i.test(e.key) ? e.key.toUpperCase() : null;
}

/** zzz1392 — TradingView's Shift+drag quick measure: change, %, bars and days between two chart points. */
export interface QuickMeasure { change: number; pct: number | null; bars: number; days: number | null; up: boolean; text: string }
export function quickMeasure(p0: number, p1: number, i0: number, i1: number, t0?: number, t1?: number, digits = 2): QuickMeasure {
  const change = p1 - p0;
  const pct = p0 !== 0 && Number.isFinite(p0) ? (change / Math.abs(p0)) * 100 : null;
  const bars = Math.round(i1 - i0);
  const days = (typeof t0 === 'number' && typeof t1 === 'number') ? Math.round((t1 - t0) / 86_400_000) : null;
  const sign = change >= 0 ? '+' : '−';
  const abs = Math.abs(change).toFixed(digits);
  const pctTxt = pct == null ? '' : ` (${sign}${Math.abs(pct).toFixed(2)}%)`;
  const dayTxt = days == null ? '' : `, ${Math.abs(days)}d`;
  return { change, pct, bars, days, up: change >= 0, text: `${sign}${abs}${pctTxt} · ${Math.abs(bars)} bars${dayTxt}` };
}
