// zzz937 — the custom pieces registered with KLineChart for /charts: the moving-average indicator (computed with
// lib/chart-math so it is unit-tested), a horizontal line with its price label on the right edge, a rectangle, a text
// note and the measure tool. Browser-only: this module is imported from inside a useEffect.
import * as kc from 'klinecharts';
import { atr, barsBetween, ema, fitPriceRange, fmtPrice, macd, measureLabel, priceRangeLabel, dateRangeLabel, rsi, type Bar } from '@/lib/chart-math';
import { seriesValues, type PriceSeries } from '@/lib/chart-layouts';
import { textOnColor } from '@/lib/readable-color';
import { obvValues } from './acc-view';
import { stackAxisLabels } from '@/lib/chart-axis-labels';
import { logBounds, logFwd, logInv } from '@/lib/log-scale';

const toBars = (list: kc.KLineData[]): Bar[] => list.map((d) => ({ t: d.timestamp, o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume ?? 0 }));
const rows = <T extends Record<string, number>>(n: number, cols: Record<string, (number | null)[]>): T[] => {
  const out: T[] = [];
  for (let i = 0; i < n; i++) { const r: Record<string, number> = {}; for (const [k, arr] of Object.entries(cols)) { const v = arr[i]; if (v != null && Number.isFinite(v)) r[k] = v; } out.push(r as T); }
  return out;
};

let registered = false;

const alpha = (hex: string, a: number) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return `rgba(41,98,255,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
};
const pricePrecision = (chart: kc.Chart) => chart.getSymbol()?.pricePrecision ?? 2;
const lineColor = (o: kc.Overlay<any>) => String((o.styles as any)?.line?.color || '#2962FF');

export function registerChartExtras(): typeof kc {
  if (registered) return kc;
  registered = true;

  kc.registerIndicator<{ volume?: number; mean?: number; direction: number }, number>({
    name: 'MC_DOLLAR_VOL', shortName: 'Dollar volume', series: 'volume', precision: 0,
    calcParams: [20], minValue: 0, shouldFormatBigNumber: true,
    figures: [
      { key: 'volume', title: '$ Volume: ', type: 'bar', baseValue: 0,
        styles: ({ data }) => ({ color: (data.current?.direction ?? 0) >= 0 ? '#089981' : '#F23645' }) },
      { key: 'mean', title: ' Avg $: ', type: 'line' },
    ],
    calc: (bars, indicator) => {
      const window = Math.max(1, Number(indicator.calcParams[0]) || 20);
      let sum = 0, known = 0;
      const volumes = bars.map(b => typeof b.dollarVolume === 'number' && Number.isFinite(b.dollarVolume) ? b.dollarVolume : null);
      return bars.map((bar, i) => {
        const volume = volumes[i];
        if (volume !== null) { sum += volume; known++; }
        const removed = i >= window ? volumes[i - window] : null;
        if (removed !== null) { sum -= removed; known--; }
        return { ...(volume === null ? {} : { volume }), ...(known === window ? { mean: sum / window } : {}), direction: bar.close - bar.open };
      });
    },
  });
  // Moving averages (EMA), one line per period; colours come from the indicator's styles.lines.
  kc.registerIndicator<Record<string, number>, number>({
    name: 'MC_EMA',
    shortName: 'EMA',
    series: 'price',
    precision: 2,
    calcParams: [21, 50, 89],
    shouldOhlc: false,
    figures: [],
    regenerateFigures: (params) => params.map((p, i) => ({ key: `e${i}`, title: `EMA ${p}: `, type: 'line' })),
    calc: (dataList, indicator) => {
      const closes = dataList.map((d) => d.close);
      const lines = indicator.calcParams.map((p) => ema(closes, Number(p)));
      return dataList.map((_, i) => {
        const row: Record<string, number> = {};
        lines.forEach((l, k) => { const v = l[i]; if (v != null) row[`e${k}`] = v; });
        return row;
      });
    },
  });

  // zzz944 — every price-pane line of a layout (EMA / SMA lines, Bollinger Bands, Supertrend) in one indicator; the series are
  // in extendData, colours in styles.lines. Its own legend is drawn by the page (with an eye toggle), so the library's is off.
  kc.registerIndicator<Record<string, number>, number, PriceSeries[]>({
    name: 'MC_LINES',
    shortName: 'Lines',
    series: 'price',
    precision: 2,
    calcParams: [],
    shouldOhlc: false,
    figures: [],
    regenerateFigures: (params) => params.map((_, i) => ({ key: `s${i}`, title: '', type: 'line' })),
    // the page draws this legend itself (values in the line colours + an eye toggle), so the library's row stays empty
    createTooltipDataSource: () => ({ name: '', calcParamsText: '', features: [], legends: [] }),
    calc: (dataList, indicator) => {
      const bars = toBars(dataList);
      const specs = indicator.extendData || [];
      const cols: Record<string, (number | null)[]> = {};
      specs.forEach((sp, i) => { cols[`s${i}`] = seriesValues(sp, bars); });
      return rows(dataList.length, cols);
    },
  });
  kc.registerIndicator<Record<string, number>, number>({
    name: 'MC_RSI', shortName: 'RSI', series: 'normal', precision: 2, calcParams: [14], minValue: 0, maxValue: 100,
    figures: [
      { key: 'rsi', title: 'RSI: ', type: 'line' },
      { key: 'r70', title: '', type: 'line' }, { key: 'r50', title: '', type: 'line' }, { key: 'r30', title: '', type: 'line' },
    ],
    // only the RSI value in the pane's top line (not the 70 / 50 / 30 guide lines)
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const list = indicator.result as Array<Record<string, number>>;
      const i = typeof crosshair.dataIndex === 'number' ? crosshair.dataIndex : list.length - 1;
      const v = list[i]?.rsi;
      const color = String((indicator.styles as any)?.lines?.[0]?.color || '#7E57C2');
      return { name: `RSI ${indicator.calcParams[0]}`, calcParamsText: '', features: [], legends: [{ title: '', value: { text: v != null ? v.toFixed(2) : '—', color } }] };
    },
    calc: (dataList, indicator) => {
      const r = rsi(dataList.map((d) => d.close), Number(indicator.calcParams[0]) || 14);
      return rows(dataList.length, { rsi: r, r70: dataList.map(() => 70), r50: dataList.map(() => 50), r30: dataList.map(() => 30) });
    },
  });
  kc.registerIndicator<Record<string, number>, number>({
    name: 'MC_MACD', shortName: 'MACD', series: 'price', precision: 2, calcParams: [12, 26, 9],
    figures: [
      { key: 'hist', title: 'Hist: ', type: 'bar', baseValue: 0,
        styles: ({ data }) => { const v = (data.current as any)?.hist; return { color: v == null || v >= 0 ? 'rgba(8,153,129,0.6)' : 'rgba(242,54,69,0.6)' }; } },
      { key: 'macd', title: 'MACD: ', type: 'line' },
      { key: 'signal', title: 'Signal: ', type: 'line' },
    ],
    calc: (dataList, indicator) => {
      const [f, sl, sg] = indicator.calcParams.map(Number);
      const m = macd(dataList.map((d) => d.close), f || 12, sl || 26, sg || 9);
      return rows(dataList.length, { hist: m.hist, macd: m.macd, signal: m.signal });
    },
  });
  kc.registerIndicator<Record<string, number>, number>({
    name: 'MC_ATR', shortName: 'ATR', series: 'price', precision: 2,   // zzz1101 (N03) — price units: precision follows the symbol (4 under $1)
    calcParams: [14],
    figures: [{ key: 'atr', title: 'ATR: ', type: 'line' }],
    calc: (dataList, indicator) => rows(dataList.length, { atr: atr(toBars(dataList), Number(indicator.calcParams[0]) || 14) }),
  });
  // zzz1046b — On-Balance Volume (running total: + volume on an up close, − on a down close; the same running total as
  // lib/accumulation, via acc-view obvValues), its own pane
  kc.registerIndicator<Record<string, number>, number>({
    name: 'MC_OBV', shortName: 'OBV', series: 'volume', precision: 0, calcParams: [],
    figures: [{ key: 'obv', title: 'OBV: ', type: 'line' }],
    calc: (dataList) => rows(dataList.length, { obv: obvValues(toBars(dataList)) }),
  });

  // zzz946 — price axes that fit the candles on screen only (TradingView "A"), in normal and log scale. When the candles
  // cannot be read the library's own range (candles + indicators) is used.
  const fitRange = (chart: kc.Chart, fallback: kc.AxisRange): { min: number; max: number } => {
    const list = chart.getDataList();
    const vr = chart.getVisibleRange();
    const r = fitPriceRange(list.map((d) => d.low), list.map((d) => d.high), vr.from, vr.to);
    return r ?? { min: fallback.from, max: fallback.to };
  };
  kc.registerYAxis({
    name: 'mcFit',
    createRange: ({ chart, defaultRange }) => {
      const { min, max } = fitRange(chart, defaultRange);
      return { from: min, to: max, range: max - min, realFrom: min, realTo: max, realRange: max - min, displayFrom: min, displayTo: max, displayRange: max - min };
    },
  });
  // zzz1101 (N01) — one exact forward / inverse pair for positive prices (lib/log-scale); non-positive bottoms are clamped
  const lg = logFwd;
  const ix = logInv;
  const logTemplate = {
    minSpan: (precision: number) => 0.05 * 10 ** -precision,
    valueToRealValue: (v: number) => lg(v),
    realValueToDisplayValue: (v: number) => ix(v),
    displayValueToRealValue: (v: number) => lg(v),
    realValueToValue: (v: number) => ix(v),
  };
  const positiveLow = (chart: kc.Chart): number | null => {
    let m = Infinity;
    for (const d of chart.getDataList()) if (d.low > 0 && d.low < m) m = d.low;
    return Number.isFinite(m) ? m : null;
  };
  const logRange = (min0: number, max0: number, pmin: number | null = null) => {
    const { min, max } = logBounds(min0, max0, pmin);
    return { from: min, to: max, range: max - min, realFrom: lg(min), realTo: lg(max), realRange: lg(max) - lg(min), displayFrom: min, displayTo: max, displayRange: max - min };
  };
  kc.registerYAxis({ name: 'mcFitLog', ...logTemplate, createRange: ({ chart, defaultRange }) => { const { min, max } = fitRange(chart, defaultRange); return logRange(min, max, positiveLow(chart)); } });
  kc.registerYAxis({ name: 'mcLog', ...logTemplate, createRange: ({ chart, defaultRange }) => logRange(defaultRange.from, defaultRange.to, positiveLow(chart)) });

  // N-06 — last-value tags on the price axis for every indicator line / bar in a pane. KLineChart's own indicator
  // lastValueMark uses ONE text colour for all lines (white), so a yellow EMA tag read at 1.41:1. This overlay draws the same
  // tags with black or white text chosen per tag from its background (lib/readable-color textOnColor); the line colours are
  // untouched. One instance per pane (extendData = the page background, for semi-transparent bar colours).
  kc.registerOverlay<string>({
    name: 'mcLastValues',
    totalStep: 2,
    lock: true,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: () => [],
    createYAxisFigures: ({ chart, overlay, bounding, yAxis }) => {
      if (!yAxis) return [];
      const page = typeof overlay.extendData === 'string' ? overlay.extendData : '#FFFFFF';
      const defaults = chart.getStyles().indicator as any;
      const fromZero = yAxis.isFromZero();
      const out: kc.OverlayFigure[] = [];
      for (const ind of chart.getIndicators({ paneId: overlay.paneId })) {
        if (!ind.visible) continue;
        const res = (ind.result || []) as Array<Record<string, number>>;
        const i = res.length - 1;
        const data = res[i];
        if (!data) continue;
        const st = (ind.styles || {}) as any;
        const lines = (st.lines?.length ? st.lines : defaults.lines) as any[];
        const barsSt = (st.bars?.length ? st.bars : defaults.bars) as any[];
        let li = 0, bi = 0;
        for (const fig of ind.figures as any[]) {
          let color: string | undefined;
          if (fig.type === 'line') { color = lines[li % lines.length]?.color; li++; }
          else if (fig.type === 'bar') { color = barsSt[bi % barsSt.length]?.noChangeColor; bi++; }
          else continue;
          try {
            const dyn = fig.styles?.({ data: { prev: res[i - 1], current: data, next: undefined }, indicator: ind, barSpace: chart.getBarSpace(), defaultStyles: defaults });
            if (dyn?.color) color = String(dyn.color);
          } catch { /* keep the default colour */ }
          const v = data[fig.key];
          if (typeof v !== 'number' || !Number.isFinite(v) || !color) continue;
          const text = (ind.name === 'MC_DOLLAR_VOL' ? '$' : '') + (ind.shouldFormatBigNumber ? kc.utils.formatBigNumber(String(Math.round(v))) : fmtPrice(v, ind.precision ?? 2));
          out.push({
            type: 'text', ignoreEvent: true,
            attrs: { x: fromZero ? 0 : bounding.width, y: yAxis.convertToNicePixel(v), text, align: fromZero ? 'left' : 'right', baseline: 'middle' },
            styles: { style: 'fill', color: textOnColor(color, page), backgroundColor: color, borderColor: 'transparent', borderSize: 0, borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 4, paddingBottom: 4, size: 12 },
          });
        }
      }
      // zzz1000 — stack tags that would overlap (12px text + 4px padding top and bottom = 20px), order kept, values exact
      const ys = stackAxisLabels(out.map((f) => (f.attrs as any).y as number), 21, 10, Math.max(10, bounding.height - 10));
      out.forEach((f, k) => { (f.attrs as any).y = ys[k]; });
      return out;
    },
  });

  // zzz982 — one line of a detected chart pattern (components/charts/pattern-view overlayLinesOf). Locked and ignores the
  // mouse, so it cannot be selected, dragged or deleted like a drawing; it lives in its own overlay group and is never saved.
  kc.registerOverlay<{ color: string; dashed: boolean; size: number; label?: string }>({
    name: 'mcPatternLine',
    totalStep: 3,
    lock: true,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const d = overlay.extendData || { color: '#2962FF', dashed: false, size: 1 };
      const [a, b] = coordinates;
      const figs: kc.OverlayFigure[] = [{
        type: 'line', ignoreEvent: true, attrs: { coordinates: [a, b] },
        styles: { style: d.dashed ? 'dashed' : 'solid', dashedValue: [6, 4], color: d.color, size: d.size },
      }];
      if (d.label) {
        figs.push({
          type: 'text', ignoreEvent: true,
          attrs: { x: Math.max(a.x, b.x), y: (a.x >= b.x ? a.y : b.y) - 3, text: d.label, align: 'right', baseline: 'bottom' },
          styles: { color: textOnColor(d.color), backgroundColor: d.color, borderColor: d.color, borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11, weight: 600 },
        });
      }
      return figs;
    },
  });

  // zzz1009 — one turning point of a detected chart pattern (pattern-view pointMarks): a small ring with its role code
  // (L1 / P / L2, LS / HD / RS …). Locked, ignores the mouse, same overlay group as the pattern lines, never saved.
  // zzz1029 — hideLabel (Clean view): the ring only; the code shows while the pattern is picked / hovered
  kc.registerOverlay<{ color: string; role: string; below: boolean; hideLabel?: boolean }>({
    name: 'mcPatternPoint',
    totalStep: 2,
    lock: true,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (!coordinates.length) return [];
      const d = overlay.extendData || { color: '#2962FF', role: '', below: false };
      const c = coordinates[0];
      const ring: kc.OverlayFigure = { type: 'circle', ignoreEvent: true, attrs: { x: c.x, y: c.y, r: 3.5 }, styles: { style: 'stroke_fill', color: '#FFFFFF', borderColor: d.color, borderSize: 1.5 } };
      if (d.hideLabel || !d.role) return [ring];
      return [
        ring,
        {
          type: 'text', ignoreEvent: true,
          attrs: { x: c.x, y: c.y + (d.below ? 7 : -7), text: d.role, align: 'center', baseline: d.below ? 'top' : 'bottom' },
          styles: { color: textOnColor(d.color), backgroundColor: d.color, borderColor: d.color, borderRadius: 2, paddingLeft: 3, paddingRight: 3, paddingTop: 1, paddingBottom: 1, size: 10, weight: 600 },
        },
      ];
    },
  });

  // Horizontal support / resistance line, price label always shown on the right edge.
  kc.registerOverlay({
    name: 'mcHLine',
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding }) => [
      { type: 'line', attrs: { coordinates: [{ x: 0, y: coordinates[0].y }, { x: bounding.width, y: coordinates[0].y }] } },
    ],
    createYAxisFigures: ({ chart, overlay, coordinates, bounding, yAxis }) => {
      const v = overlay.points[0]?.value;
      if (typeof v !== 'number') return [];
      const fromZero = yAxis?.isFromZero() ?? false;
      const c = lineColor(overlay);
      return [{
        type: 'text',
        ignoreEvent: true,
        attrs: { x: fromZero ? 0 : bounding.width, y: coordinates[0].y, text: fmtPrice(v, pricePrecision(chart)), align: fromZero ? 'left' : 'right', baseline: 'middle' },
        styles: { color: textOnColor(c), backgroundColor: c, borderColor: c, borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11 },   // N-06
      }];
    },
  });

  // Rectangle (two corners).
  kc.registerOverlay({
    name: 'mcRect',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [a, b] = coordinates;
      const c = lineColor(overlay);
      return [{
        type: 'rect',
        attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) },
        styles: { style: 'stroke_fill', color: alpha(c, 0.12), borderColor: c, borderSize: Number((overlay.styles as any)?.line?.size) || 1, borderStyle: (overlay.styles as any)?.line?.style === 'dashed' ? 'dashed' : 'solid', borderDashedValue: [6, 4] } as any,
      }];
    },
  });

  // Text note at one point; the text lives in extendData.
  kc.registerOverlay<string>({
    name: 'mcText',
    totalStep: 2,
    needDefaultPointFigure: false,
    createPointFigures: ({ coordinates, overlay }) => [{
      type: 'text',
      attrs: { x: coordinates[0].x, y: coordinates[0].y, text: String(overlay.extendData || 'Note'), align: 'left', baseline: 'bottom' },
      styles: { color: lineColor(overlay), backgroundColor: 'rgba(0,0,0,0)', size: 13, weight: 600 },
    }],
  });

  // zzz1390 — Long / Short position (TradingView's position tool): click entry, then stop, then target. Shaded reward (green)
  // and risk (red) zones with the target / stop moves in % and the reward ÷ risk ratio. Long when the target is above entry.
  kc.registerOverlay({
    name: 'mcPosition',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const v = overlay.points.map((p) => p.value as number);
      const e = coordinates[0], s = coordinates[1], t = coordinates[2] ?? coordinates[1];
      const pe = v[0], ps = v[1], pt = v[2] ?? v[1];
      if (![pe, ps].every((x) => typeof x === 'number')) return [];
      const left = e.x, right = Math.max(e.x + 80, s.x, t.x);
      const w = right - left;
      const prec = pricePrecision(chart);
      const pct = (a: number) => `${a >= pe ? '+' : '−'}${Math.abs((a / pe - 1) * 100).toFixed(2)}%`;
      const risk = Math.abs(pe - ps), reward = typeof pt === 'number' ? Math.abs(pt - pe) : 0;
      const long = typeof pt === 'number' ? pt >= pe : ps < pe;
      const out: kc.OverlayFigure[] = [
        { type: 'rect', attrs: { x: left, y: Math.min(e.y, s.y), width: w, height: Math.abs(s.y - e.y) }, styles: { style: 'fill', color: 'rgba(242,54,69,0.16)' } },
        { type: 'line', attrs: { coordinates: [{ x: left, y: e.y }, { x: right, y: e.y }] }, styles: { color: '#787B86', size: 1 } },
        { type: 'text', ignoreEvent: true, attrs: { x: right, y: s.y, text: `Stop ${fmtPrice(ps, prec)} (${pct(ps)})`, align: 'right', baseline: long ? 'top' : 'bottom' },
          styles: { color: '#fff', backgroundColor: '#F23645', borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11, weight: 600 } },
      ];
      if (coordinates.length >= 3 && typeof pt === 'number') {
        out.unshift({ type: 'rect', attrs: { x: left, y: Math.min(e.y, t.y), width: w, height: Math.abs(t.y - e.y) }, styles: { style: 'fill', color: 'rgba(8,153,129,0.16)' } });
        out.push(
          { type: 'text', ignoreEvent: true, attrs: { x: right, y: t.y, text: `Target ${fmtPrice(pt, prec)} (${pct(pt)})`, align: 'right', baseline: long ? 'bottom' : 'top' },
            styles: { color: '#fff', backgroundColor: '#089981', borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11, weight: 600 } },
          { type: 'text', ignoreEvent: true, attrs: { x: left + 4, y: e.y, text: `${long ? 'Long' : 'Short'} ${fmtPrice(pe, prec)} · reward ÷ risk ${risk > 0 ? (reward / risk).toFixed(2) : '—'}`, align: 'left', baseline: 'middle' },
            styles: { color: '#fff', backgroundColor: '#787B86', borderRadius: 2, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11, weight: 600 } },
        );
      }
      return out;
    },
  });

  // zzz1406 — TradingView's three range tools (saved like any drawing). Price range: two clicks, shaded band across the two
  // anchors with an arrow from the first price to the second and "+12.30 (+4.56%) · 1,230 ticks". Date range: the bars and
  // calendar span between two dates. Date and price range: both labels in one box.
  const rangeFigures = (kind: 'price' | 'date' | 'both') => ({ chart, coordinates, overlay }: any): kc.OverlayFigure[] => {
    if (coordinates.length < 2) return [];
    const [a, b] = coordinates;
    const p0 = overlay.points[0]?.value, p1 = overlay.points[1]?.value;
    const t0 = overlay.points[0]?.timestamp, t1 = overlay.points[1]?.timestamp;
    if (typeof p0 !== 'number' || typeof p1 !== 'number') return [];
    const times = chart.getDataList().map((d: any) => d.timestamp);
    const bars = typeof t0 === 'number' && typeof t1 === 'number' ? barsBetween(times, t0, t1) : 0;
    const up = kind === 'date' ? b.x >= a.x : p1 >= p0;
    const c = up ? '#2962FF' : '#F23645';
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.max(2, Math.abs(b.x - a.x)), h = Math.max(2, Math.abs(b.y - a.y));
    const prec = pricePrecision(chart);
    const lines: string[] = [];
    if (kind !== 'date') lines.push(priceRangeLabel(p0, p1, prec));
    if (kind !== 'price' && typeof t0 === 'number' && typeof t1 === 'number') lines.push(dateRangeLabel(t0, t1, bars));
    const midX = x + w / 2, midY = y + h / 2;
    const out: kc.OverlayFigure[] = [{ type: 'rect', ignoreEvent: true, attrs: { x, y, width: w, height: h }, styles: { style: 'fill', color: alpha(c, 0.13) } }];
    if (kind !== 'date') {
      out.push({ type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x, y: a.y }, { x: x + w, y: a.y }] }, styles: { color: c, size: 1 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x, y: b.y }, { x: x + w, y: b.y }] }, styles: { color: c, size: 1 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: midX, y: a.y }, { x: midX, y: b.y }] }, styles: { color: c, size: 1.5 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: midX - 5, y: b.y + (up ? 6 : -6) }, { x: midX, y: b.y }, { x: midX + 5, y: b.y + (up ? 6 : -6) }] }, styles: { color: c, size: 1.5 } });
    }
    if (kind !== 'price') {
      const ax = b.x >= a.x ? 1 : -1;
      out.push({ type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: a.x, y }, { x: a.x, y: y + h }] }, styles: { color: c, size: 1 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: b.x, y }, { x: b.x, y: y + h }] }, styles: { color: c, size: 1 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: a.x, y: midY }, { x: b.x, y: midY }] }, styles: { color: c, size: 1.5 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: b.x - 6 * ax, y: midY - 5 }, { x: b.x, y: midY }, { x: b.x - 6 * ax, y: midY + 5 }] }, styles: { color: c, size: 1.5 } });
    }
    const below = kind === 'date' ? true : !up;
    out.push({ type: 'text', ignoreEvent: true, attrs: { x: midX, y: below ? y + h + 6 : y - 6, text: lines.join('  ·  '), align: 'center', baseline: below ? 'top' : 'bottom' },
      styles: { color: '#fff', backgroundColor: c, borderRadius: 3, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, size: 12, weight: 600 } });
    return out;
  };
  for (const [name, kind] of [['mcPriceRange', 'price'], ['mcDateRange', 'date'], ['mcDatePriceRange', 'both']] as const) {
    kc.registerOverlay({ name, totalStep: 3, needDefaultPointFigure: true, needDefaultXAxisFigure: kind !== 'price', needDefaultYAxisFigure: kind !== 'date', createPointFigures: rangeFigures(kind) });
  }

  // Measure: drag A → B; shaded box plus "+112.63 (+17.76%) · 34 bars".
  kc.registerOverlay({
    name: 'mcMeasure',
    totalStep: 3,
    needDefaultPointFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [a, b] = coordinates;
      const p0 = overlay.points[0]?.value, p1 = overlay.points[1]?.value;
      const t0 = overlay.points[0]?.timestamp, t1 = overlay.points[1]?.timestamp;
      if (typeof p0 !== 'number' || typeof p1 !== 'number') return [];
      const times = chart.getDataList().map((d) => d.timestamp);
      const bars = typeof t0 === 'number' && typeof t1 === 'number' ? barsBetween(times, t0, t1) : 0;
      const up = p1 >= p0;
      const c = up ? '#1E88E5' : '#E53935';
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      const label = measureLabel(p0, p1, bars, pricePrecision(chart));
      return [
        { type: 'rect', ignoreEvent: true, attrs: { x, y, width: w, height: h }, styles: { style: 'fill', color: alpha(c, 0.14) } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 }] }, styles: { color: c, size: 1 } },
        { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }] }, styles: { color: c, size: 1 } },
        {
          type: 'text', ignoreEvent: true,
          attrs: { x: x + w / 2, y: up ? y - 6 : y + h + 6, text: label, align: 'center', baseline: up ? 'bottom' : 'top' },
          styles: { color: textOnColor(c), backgroundColor: c, borderRadius: 3, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, size: 12, weight: 600 },
        },
      ];
    },
  });

  return kc;
}
