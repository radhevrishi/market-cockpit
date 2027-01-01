'use client';
import { ChartDecision } from './ChartDecision';
// zzz1088 — /charts/grid: 1, 2 or 4 charts on one screen. Each chart has its own symbol, market and timeframe — daily / weekly /
// monthly from the same data as /charts, or intraday 5 / 15 / 60-minute bars with a session VWAP (resets at each exchange session).
// "Same timeframe" applies one timeframe to every chart. The full study set, drawings and patterns stay on /charts (one click from
// each chart's title). Intraday bars refresh every minute while the page is visible.
import { useCellDrawings } from './cell-drawings';
import { attachTvFeel } from './tv-feel';
import { DrawingEditBar } from './drawing-style';
import SymbolSearch from './SymbolSearch';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Chart, DeepPartial, KLineData, Styles } from 'klinecharts';
import NavLink from '@/components/NavLink';
import { pollWhenVisible } from '@/lib/client-fetch';
import { chartFetch, isTransientStatus, sharedChartCache } from '@/lib/chart-load-cache';
import { freshChart } from '@/lib/chart-refresh';
import { cellUrl, cellLabel, pollPlan, fullChartHref, cleanGrid, gridFromParams, EXCHANGE_TZ, GRID_TFS, GRID_TF_LABEL, MULTICHART_KEY, validFor, type GridCell, type GridCount, type GridState, type GridTf } from '@/lib/multichart';
import { INTRADAY_META, isIntraday, sessionVwap, intradayStatus, type IntradayTf } from '@/lib/intraday';
import { useWorkspaceLight, workspaceThemeClass } from '@/lib/workspace-theme';
import WorkspaceThemeToggle from '@/components/WorkspaceThemeToggle';
// zzz1326 — the Command Center chart (`pro`) carries the /charts analysis overlays: auto trendlines + support / resistance levels,
// trader setups and volume / accumulation marks (same hooks and rules as /charts)
import { cleanTicker, type Bar } from '@/lib/chart-math';
import { useAutoLines } from './AutoLinesIndicator';
import { useSetupIndicator } from './SetupIndicator';
import { useAccIndicator } from './AccIndicator';
import VolumeQualityStrip from '@/components/command-center/VolumeQualityStrip';
import { commodityQuotesInCents, commoditySpec, commoditySymbol, fmtDollarVolume } from '@/lib/commodities';
import { OverlaySummary, useChartDisplay } from './OverlaySummary';
import CreateAlertDialog from '@/components/alerts/CreateAlertDialog';
import type {AlertCondition} from '@/lib/alerts/types';
import {useEventFeed,useEventRows,eventMarks,EventsPanel,EVENTS_CSS} from '@/components/command-center/EventsPanel';
import type {EvKind} from '@/lib/command-center/event-feed';
import {sharedFetchJson} from '@/lib/tab-shared-fetch';
import { useCcVwaps } from '@/components/command-center/useCcVwaps';
import { CC_VWAP_KEYS, CC_VWAP_META, vwapVerdict, type CcVwapKey } from '@/lib/cc-anchored-vwaps';
import { stackAxisLabels } from '@/lib/chart-axis-labels';

/** which overlays the Command Center charts show (kept per browser, synced) */
export const CC_OVERLAYS_KEY = 'mc:command-center:overlays:v1';
// zzz1369 — + the anchored VWAPs (vRes / vCat / vHi / vIpo, ON unless switched off) and EMA 10 / EMA 21 (OFF unless switched on)
export interface CcOverlays { lines: boolean; setups: boolean; acc: boolean; vRes: boolean; vCat: boolean; vHi: boolean; vIpo: boolean; e10: boolean; e21: boolean }
const DEFAULT_OVERLAYS: CcOverlays = { lines: true, setups: false, acc: true, vRes: true, vCat: true, vHi: true, vIpo: true, e10: false, e21: false };
function readOverlays(): CcOverlays {
  try {
    const x = JSON.parse(localStorage.getItem(CC_OVERLAYS_KEY) || 'null');
    return x && typeof x === 'object'
      ? { lines: x.lines !== false, setups: x.setups === true, acc: x.acc !== false, vRes: x.vRes !== false, vCat: x.vCat !== false, vHi: x.vHi !== false, vIpo: x.vIpo !== false, e10: x.e10 === true, e21: x.e21 === true }
      : DEFAULT_OVERLAYS;
  } catch { return DEFAULT_OVERLAYS; }
}
function useCcOverlays(): [CcOverlays, (k: keyof CcOverlays) => void] {
  const [o, setO] = useState<CcOverlays>(() => (typeof window === 'undefined' ? DEFAULT_OVERLAYS : readOverlays()));
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === CC_OVERLAYS_KEY) setO(readOverlays()); };
    const onLocal = () => setO(readOverlays());
    window.addEventListener('storage', on); window.addEventListener('mc:cc-overlays', onLocal);
    return () => { window.removeEventListener('storage', on); window.removeEventListener('mc:cc-overlays', onLocal); };
  }, []);
  const toggle = (k: keyof CcOverlays) => {
    const next = { ...readOverlays(), [k]: !o[k] };
    try { localStorage.setItem(CC_OVERLAYS_KEY, JSON.stringify(next)); } catch { /* this visit only */ }
    setO(next); try { window.dispatchEvent(new Event('mc:cc-overlays')); } catch { /* ignore */ }
  };
  return [o, toggle];
}

const UP = '#089981', DOWN = '#F23645', VWAP_COLOR = '#7E57C2';
// zzz1369 — EMA 10 / EMA 21 colours on the Command Center chart (EMA 50 blue, EMA 200 ink)
const EMA10_COLOR = '#00ACC1', EMA21_COLOR = '#F9A825';
const VWAP_FLAG: Record<CcVwapKey, keyof CcOverlays> = { res: 'vRes', cat: 'vCat', hi: 'vHi', ipo: 'vIpo' };
function cssVar(el: Element | null, name: string, fallback: string): string {
  if (typeof window === 'undefined' || !el) return fallback;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}
function styles(el: Element | null): DeepPartial<Styles> {
  const text = cssVar(el, '--mc-text-3', '#475569'), axis = cssVar(el, '--mc-border-1', '#CBD5E1'), ink = cssVar(el, '--mc-text-0', '#121722'), paper = cssVar(el, '--mc-bg-0', '#ffffff');
  const crossText = { show: true, color: paper, backgroundColor: ink, borderColor: ink, borderRadius: 4, size: 11, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2 };
  return {
    grid: { show: false },
    candle: {
      bar: { compareRule: 'previous_close', upColor: UP, downColor: DOWN, noChangeColor: '#787B86', upBorderColor: UP, downBorderColor: DOWN, noChangeBorderColor: '#787B86', upWickColor: UP, downWickColor: DOWN, noChangeWickColor: '#787B86' },
      priceMark: { high: { show: false }, low: { show: false } },
      tooltip: { showRule: 'none', title: { show: false } },
    },
    indicator: { tooltip: { title: { color: text }, legend: { color: text, size: 11 } }, lastValueMark: { show: false } },
    xAxis: { axisLine: { show: false }, tickLine: { show: false }, tickText: { color: text, size: 11 } },
    yAxis: { axisLine: { show: false }, tickLine: { show: false }, tickText: { color: text, size: 11 } },
    crosshair: { horizontal: { text: crossText }, vertical: { text: crossText } } as DeepPartial<Styles['crosshair']>,
    separator: { color: axis },
  } as DeepPartial<Styles>;
}

let vwapRegistered = false;
async function chartLib() {
  const mod = await import('./kline-setup');
  const kc = mod.registerChartExtras();
  if (!vwapRegistered) {
    vwapRegistered = true;
    // Session VWAP: each bar carries its exchange session date in `s` (set when the bars are loaded)
    kc.registerIndicator<{ vwap?: number }>({
      name: 'MC_VWAP', shortName: 'VWAP', series: 'price', precision: 2, calcParams: [], figures: [{ key: 'vwap', title: 'VWAP: ', type: 'line' }],
      calc: (list: KLineData[]) => sessionVwap(list.map((d) => ({ h: d.high, l: d.low, c: d.close, v: d.volume ?? 0, s: String(d.s ?? '') }))).map((v) => (v == null ? {} : { vwap: v })),
    });
    // zzz1369 — anchored VWAPs (computed in components/command-center/useCcVwaps); calcParams = index into CC_VWAP_KEYS, the values
    // come in extendData by bar time
    kc.registerIndicator<Record<string, number>, number, { keys: CcVwapKey[]; byT: Array<Record<number, number>> }>({
      name: 'MC_AVWAP', shortName: 'AVWAP', series: 'price', precision: 2, calcParams: [], shouldOhlc: false, figures: [],
      regenerateFigures: (params) => params.map((p, i) => ({ key: `w${i}`, title: `${CC_VWAP_META[CC_VWAP_KEYS[Number(p)] ?? 'res'].label}: `, type: 'line' })),
      // the legend reads "Anchored VWAP" + each line's name and value (not "AVWAP(0,1,2,3)")
      createTooltipDataSource: ({ indicator, crosshair }: any) => {
        const row = (indicator.result || [])[crosshair?.dataIndex ?? -1] || {};
        const lines = ((indicator.styles as any)?.lines || []) as Array<{ color: string }>;
        const legends = (indicator.figures || []).map((f: any, i: number) => {
          const v = row[f.key];
          return { title: { text: f.title, color: lines[i]?.color }, value: { text: typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : 'n/a', color: lines[i]?.color } };
        });
        return { name: 'Anchored VWAP', calcParamsText: '', features: [], legends } as any;
      },
      calc: (list: KLineData[], ind) => {
        const ex = ind.extendData;
        return list.map((d) => { const r: Record<string, number> = {}; ex?.byT.forEach((m, k) => { const v = m[d.timestamp]; if (typeof v === 'number' && Number.isFinite(v)) r[`w${k}`] = v; }); return r; });
      },
    });
    // zzz1369 — a name tag at the right end of each anchored-VWAP line ("Results VWAP 1,234.50"), stacked so tags never overlap
    kc.registerOverlay<Array<{ text: string; color: string }>>({
      name: 'mcVwapTags', totalStep: 2, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
      createPointFigures: ({ chart, overlay, bounding, yAxis }) => {
        const tags = overlay.extendData || [];
        const ind = chart.getIndicators({ name: 'MC_AVWAP' })[0];
        const res = (ind?.result || []) as Array<Record<string, number>>;
        if (!yAxis || !ind?.visible || !res.length) return [];
        const last = res[res.length - 1] || {};
        const items: { y: number; text: string; color: string }[] = [];
        tags.forEach((t, k) => { const v = last[`w${k}`]; if (typeof v === 'number' && Number.isFinite(v)) items.push({ y: yAxis.convertToPixel(v), text: `${t.text} ${v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`, color: t.color }); });
        const ys = stackAxisLabels(items.map((x) => x.y), 18, 9, Math.max(9, bounding.height - 9));
        return items.map((x, k) => ({
          type: 'text', ignoreEvent: true,
          attrs: { x: bounding.width - 4, y: ys[k], text: x.text, align: 'right', baseline: 'middle' },
          styles: { style: 'fill', color: '#FFFFFF', backgroundColor: x.color, borderColor: 'transparent', borderSize: 0, borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, size: 11, weight: 600 },
        }));
      },
    });
  }
  return kc;
}

/** zzz1098 (retest R5) — every loaded answer carries the request it answers (`url` = instrument + listing + timeframe). The header,
 *  VWAP and candles are shown ONLY when that equals the current selection; while a new selection loads, nothing from the old one
 *  is shown under the new name. */
interface Loaded { priceBasis?:string; syntheticLast?:boolean; url: string; label: string; bars: KLineData[]; name: string | null; last: number | null; chg: number | null; asOf: string; firstTradeT: number | null; dollarVolume?: { latest: number | null; average20: number | null } }

/** zzz1321/1323 — `pro`: the Command Center chart = the owner's TradingView setup: EMA 50 + EMA 200 on price, volume pane with its
 *  20-session average, wide candles. Without it the cell keeps the multi-chart page's EMA 21 / 50 + volume. */
export function ChartCell({ cell, index, onChange, light, pro = false }: { cell: GridCell; index: number; onChange: (c: GridCell) => void; light: boolean; pro?: boolean }) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const kcRef = useRef<any>(null);
  const barsRef = useRef<KLineData[]>([]);
  const proRef = useRef(pro); proRef.current = pro;
  const wmRef = useRef(''); wmRef.current = `${cell.t}, ${GRID_TF_LABEL[cell.tf] ?? cell.tf}`;
  const barUpdateRef = useRef<((b: KLineData) => void) | null>(null);
  const shownUrlRef = useRef('');          // the request whose candles are on the chart now
  const wantUrlRef = useRef('');           // the request the cell wants now (answers for older requests are ignored)
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ url: string; text: string; again?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(cell.t);
  const contract = commoditySpec(cell.t);
  const [volumePreference, setVolumePreference] = useState<{ ticker: string; usd: boolean } | null>(null);
  const dollarMode = volumePreference?.ticker === cell.t ? volumePreference.usd : !!contract;
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { setInput(cell.t); }, [cell.t]);
  const intraday = isIntraday(cell.tf);
  const url = cellUrl(cell);
  wantUrlRef.current = url;
  const current = data && data.url === url ? data : null;   // only the answer for THIS selection is ever displayed
  // zzz1326 — analysis overlays (Command Center only, daily / weekly / monthly candles)
  const [ov, toggleOv] = useCcOverlays();
  const [display, setDisplay] = useChartDisplay();
  const atf = !intraday ? (cell.tf as 'D' | 'W' | 'M') : 'D';
  const aBars: Bar[] = useMemo(() => (current ? current.bars.map((d) => ({ t: d.timestamp, o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume ?? 0 })) : []), [current]);
  const anaOn = pro && !contract && !intraday && aBars.length > 0;
  const [lineAlert,setLineAlert]=useState<{url:string;condition:AlertCondition}|null>(null);
  const [eventOn,setEventOn]=useState(false);
  // zzz1329 — full official event history + market reaction (components/command-center/EventsPanel)
  const eventKey=cell.m+':'+cell.t+':'+(cell.x??'auto');
  const eventAllowed=pro&&cell.tf==='D'&&cell.x!=='BSE';
  const eventFeed=useEventFeed(eventOn&&eventAllowed,cell.m,cell.t);
  const eventView=useEventRows(eventOn&&eventAllowed?eventFeed:null,current?.bars,cell.m,current?.syntheticLast);
  const [evKinds,setEvKinds]=useState<Set<EvKind>|null>(null);
  const [evRoutine,setEvRoutine]=useState(false);
  useEffect(()=>{setEvKinds(null);},[eventKey]);
  useEffect(()=>{
    const chart=chartRef.current;if(!chart||!ready)return;
    const groupId='mc-cc-events';
    try{chart.removeOverlay({groupId});}catch{}
    if(!eventOn||!eventAllowed||!eventView)return;
    for(const mark of eventMarks(eventView.rows,eventView.bars,evRoutine,evKinds)){
      try{chart.createOverlay({name:'mcPatternPoint',groupId,lock:true,points:[{timestamp:mark.timestamp,value:mark.value}],extendData:{color:mark.color,role:mark.label,below:true}})}catch{}
    }
    return()=>{try{chart.removeOverlay({groupId})}catch{}};
  },[eventOn,eventAllowed,eventView,evRoutine,evKinds,ready]);
  // zzz1340 — drawings (trend line / ray / level / box) saved per stock, shared with /charts; A = auto-fit
  const drawingRef = useRef(false);
  const [, setEditTick] = useState(0);
  const draw = useCellDrawings({ chartRef, ready, market: cell.m, ticker: cell.t, exchange: cell.x, shownUrl: current?.url ?? null, light, on: !intraday });
  drawingRef.current = draw.drawing;
  const alines = useAutoLines({ on: anaOn && ov.lines, ready, market: cell.m, bars: aBars, tf: atf, log: false, chartRef, light, display });
  const setupsInd = useSetupIndicator({ on: anaOn && ov.setups, ready, market: cell.m, bars: aBars, tf: atf, chartRef, light, display });
  // zzz1369 — anchored VWAPs: Results / Catalyst / 52W high / IPO (daily / weekly / monthly candles)
  const vwapOnMap = useMemo(() => ({ res: ov.vRes, cat: ov.vCat, hi: ov.vHi, ipo: ov.vIpo }), [ov.vRes, ov.vCat, ov.vHi, ov.vIpo]);
  const avw = useCcVwaps({ on: vwapOnMap, enabled: anaOn, market: cell.m, ticker: cell.t, exchange: cell.x, tf: atf, bars: aBars, firstTradeT: current?.firstTradeT ?? null });
  const accInd = useAccIndicator({ on: anaOn && ov.acc, ready, market: cell.m, bars: aBars, tf: atf, chartRef, light, display, volumeOn: !dollarMode, volPane: 'mc_vol' });

  // the chart: made once per cell
  useEffect(() => {
    const el = elRef.current;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    let detachFeel: (() => void) | null = null;
    (async () => {
      const kc = await chartLib();
      if (disposed || !el) return;
      kcRef.current = kc;
      const chart = kc.init(el, { locale: 'en-US', timezone: EXCHANGE_TZ[cell.m], styles: styles(el.closest('.mc-mchart') || document.documentElement), layout: { barSpaceLimit: { min: 0.3, max: 40 } } });
      if (!chart) { setError({ url: '', text: 'The chart could not start in this browser.' }); return; }
      chartRef.current = chart;
      chart.setDataLoader({
        getBars: ({ type, callback }) => { callback(type === 'init' ? barsRef.current : [], false); },
        subscribeBar: ({ callback }) => { barUpdateRef.current = callback; },
        unsubscribeBar: () => { barUpdateRef.current = null; },
      });
      if (pro) {
        // zzz1323 — the owner's TradingView look: EMA 50 (blue) + EMA 200 (ink), volume pane ~quarter of the height with its
        // 20-session average, solid up / down volume bars, no lower studies (price gets the room), ~75 candles in view
        // EMAs: the effect below (EMA 10 / 21 follow the owner's toggles)
      } else {
        chart.createIndicator({ name: 'MC_EMA', paneId: 'candle_pane', calcParams: [21, 50], styles: { lines: [{ color: '#2962FF', size: 1.2 }, { color: '#F59E0B', size: 1.2 }] } as any });
      }
      ro = new ResizeObserver(() => { if (pro) { try { chart.setPaneOptions({ id: 'mc_vol', height: Math.max(80, Math.min(220, Math.round(el.clientHeight * 0.24))) }); } catch { /* older engine */ } } chart.resize(); });
      ro.observe(el);
      detachFeel = attachTvFeel(chart, el, { isDrawing: () => drawingRef.current, syncGroup: 'mchart', watermark: () => wmRef.current });   // zzz1389
      setReady(true);
    })().catch(() => setError({ url: '', text: 'The chart library failed to load.' }));
    return () => { disposed = true; ro?.disconnect(); detachFeel?.(); if (el && kcRef.current) kcRef.current.dispose(el); chartRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // white / dark: restyle
  useEffect(() => {
    const el = elRef.current; const chart = chartRef.current;
    if (!ready || !chart || !el) return;
    chart.setStyles(styles(el.closest('.mc-mchart') || document.documentElement));
  }, [light, ready, pro]);

  // zzz1369 — Command Center EMAs: 50 + 200 always; 10 and 21 only when the owner switches them on (kept in this browser)
  const emaParams = useMemo(() => [...(ov.e10 ? [10] : []), ...(ov.e21 ? [21] : []), 50, 200], [ov.e10, ov.e21]);
  useEffect(() => {
    const el = elRef.current; const chart = chartRef.current;
    if (!pro || !ready || !chart || !el) return;
    const ink = cssVar(el.closest('.mc-mchart') || document.documentElement, '--mc-text-0', '#121722');
    const color: Record<number, string> = { 10: EMA10_COLOR, 21: EMA21_COLOR, 50: '#2962FF', 200: ink };
    try { chart.removeIndicator({ name: 'MC_EMA' }); } catch { /* none yet */ }
    chart.createIndicator({ name: 'MC_EMA', paneId: 'candle_pane', calcParams: emaParams, styles: { lines: emaParams.map((p) => ({ color: color[p], size: p <= 21 ? 1 : 1.2 })) } as any }, true);
  }, [pro, ready, light, emaParams]);

  useEffect(() => {
    const chart = chartRef.current;
    const el = elRef.current;
    if (!ready || !chart || !el) return;
    chart.removeIndicator({ name: 'VOL' });
    chart.removeIndicator({ name: 'MC_DOLLAR_VOL' });
    chart.createIndicator({ name: dollarMode ? 'MC_DOLLAR_VOL' : 'VOL', paneId: 'mc_vol', calcParams: [20], styles: {
      bars: [{ upColor: UP, downColor: DOWN, noChangeColor: '#787B86' }],
      lines: [{ color: pro ? '#2962FF' : '#F59E0B', size: 1 }],
    } });
    chart.setPaneOptions({ id: 'mc_vol', height: pro ? Math.max(80, Math.min(220, Math.round(el.clientHeight * 0.24))) : 70 });
  }, [ready, dollarMode, pro]);

  // zzz1394 — EMA / volume last-value tags on the price axis (TradingView's coloured axis labels; /charts' mcLastValues overlay)
  useEffect(() => {
    const el = elRef.current; const chart = chartRef.current;
    if (!ready || !chart || !el) return;
    const page = cssVar(el.closest('.mc-mchart') || document.documentElement, '--mc-bg-0', '#ffffff');
    try { chart.removeOverlay({ groupId: 'mc-cell-lastvalues' }); } catch { /* none yet */ }
    for (const paneId of ['candle_pane', 'mc_vol']) {
      try { chart.createOverlay({ name: 'mcLastValues', groupId: 'mc-cell-lastvalues', paneId, lock: true, extendData: page, points: [{ timestamp: 0, value: 0 }] } as any); } catch { /* tags only */ }
    }
  }, [ready, light, pro]);

  // a new selection: the old candles leave the chart at once (never drawn under the new name)
  useEffect(() => {
    const chart = chartRef.current;
    if (!ready || !chart || shownUrlRef.current === url) return;
    barsRef.current = []; shownUrlRef.current = '';
    chart.resetData();
  }, [ready, url]);

  // zzz1369 — draw the anchored VWAPs (dashed, so they never read as an EMA) + a name tag at the right end of each
  useEffect(() => {
    const chart = chartRef.current;
    if (!ready || !chart) return;
    try { chart.removeIndicator({ name: 'MC_AVWAP' }); } catch { /* none */ }
    try { chart.removeOverlay({ groupId: 'mc-cc-vwap-tags' }); } catch { /* none */ }
    if (!avw.lines.length || !current) return;
    const byT = avw.lines.map((l) => { const m: Record<number, number> = {}; aBars.forEach((b, i) => { const v = l.values[i]; if (v != null) m[b.t] = v; }); return m; });
    chart.createIndicator({
      name: 'MC_AVWAP', paneId: 'candle_pane', calcParams: avw.lines.map((l) => CC_VWAP_KEYS.indexOf(l.key)),
      extendData: { keys: avw.lines.map((l) => l.key), byT },
      styles: { lines: avw.lines.map((l) => ({ color: l.color, size: 1.6, style: 'dashed', dashedValue: [6, 3], smooth: false })) } as any,
    } as any, true);
    try { chart.createOverlay({ name: 'mcVwapTags', groupId: 'mc-cc-vwap-tags', paneId: 'candle_pane', lock: true, extendData: avw.lines.map((l) => ({ text: CC_VWAP_META[l.key].short + ' VWAP', color: l.color })), points: [{ timestamp: aBars[aBars.length - 1]?.t ?? 0, value: 0 }] }); } catch { /* tags only */ }
  }, [ready, avw, current, aBars]);

  // VWAP on intraday only
  useEffect(() => {
    const chart = chartRef.current;
    if (!ready || !chart) return;
    chart.removeIndicator({ name: 'MC_VWAP' });
    if (intraday && cell.vwap) chart.createIndicator({ name: 'MC_VWAP', paneId: 'candle_pane', styles: { lines: [{ color: VWAP_COLOR, size: 1.6 }] } as any }, true);
  }, [ready, intraday, cell.vwap, current?.url]);

  /** Load `forUrl`. A poll of the SAME request appends / updates the last candles in place (zoom and scroll stay); a new request
   *  sets symbol + period and redraws. Answers for a request that is no longer wanted are dropped. */
  const load = useCallback(async (forUrl: string, c: GridCell, signal?: AbortSignal) => {
    setLoading(true);
    try {
      // zzz1395 — one shared, cached answer per URL (two cells on the same symbol ask once; a row opened before, or prefetched as
      // the next row of the list, shows from memory at once). A poll of the shown request always goes to the network.
      const poll = shownUrlRef.current === forUrl;
      const hit = !poll && !isIntraday(c.tf) ? freshChart(sharedChartCache(), forUrl, 120_000) as any : null;
      const r = hit ? { ok: true, status: 200 } : await chartFetch(forUrl, { signal });
      const j = hit ?? await (r as any).json().catch(() => null);
      if (wantUrlRef.current !== forUrl) return;
      if (signal?.aborted) return;
      if (!r.ok || !j?.ok || !j.bars) throw Object.assign(new Error(r.ok || isTransientStatus(r.status) ? 'The chart could not be loaded just now.' : j?.error || `Could not load ${cellLabel(c)} (HTTP ${r.status})`), { final: !r.ok && !isTransientStatus(r.status) });
      if (commoditySpec(c.t) && (j.ticker !== c.t || j.symbol !== c.t)) throw new Error(`The price feed returned a different contract for ${c.t}.`);
      if (pro && !isIntraday(c.tf) && (j.market!==c.m || j.ticker!==cleanTicker(c.t) ||
        (j.requestedExchange??null)!==(c.m==='IN'?c.x??null:null))) {
        throw Object.assign(new Error('The chart response belongs to a different listing.'),{final:true});
      }
      const b = j.bars;
      const bars: KLineData[] = b.t.map((t: number, i: number) => ({ timestamp: t, open: b.o[i], high: b.h[i], low: b.l[i], close: b.c[i], volume: b.v[i], dollarVolume: b.dv?.[i] ?? null, ...(b.s ? { s: b.s[i] } : {}) }));
      const n = bars.length;
      const last = n ? bars[n - 1].close : null;
      let prev: number | null = null;
      const isIntra = isIntraday(c.tf);
      if (isIntra && b.s) { const sess = b.s[n - 1]; for (let i = n - 2; i >= 0; i--) if (b.s[i] !== sess) { prev = b.c[i]; break; } }
      else if (n > 1) prev = bars[n - 2].close;
      const chart = chartRef.current;
      if (chart) {
        const prior = barsRef.current;
        if (shownUrlRef.current === forUrl && prior.length && barUpdateRef.current) {
          // same request (a poll): only the changed tail is pushed — the view keeps its zoom / scroll
          // zzz1110 (N10) — a corrected EARLIER candle (not only the tail) redraws the set, keeping the zoom / scroll position
          const plan = pollPlan(prior, bars);
          barsRef.current = bars;
          if (plan.kind === 'tail') { for (const x of bars.slice(plan.from)) barUpdateRef.current(x); }
          else {
            let space: number | null = null, offset: number | null = null, anchorT: number | null = null;
            try {
              space = chart.getBarSpace().bar; offset = chart.getOffsetRightDistance();
              const vr = chart.getVisibleRange();
              if (vr.to < prior.length) anchorT = prior[Math.max(0, vr.to - 1)]?.timestamp ?? null;   // scrolled back from the newest candle
            } catch { /* older engine */ }
            chart.resetData();
            try {
              if (space != null) chart.setBarSpace(space);
              if (anchorT != null) chart.scrollToTimestamp(anchorT, 0);
              else if (offset != null) chart.setOffsetRightDistance(offset);
            } catch { /* keep the default view */ }
          }
        } else {
          barsRef.current = bars;
          const per = isIntra ? { type: c.tf === '60m' ? 'hour' : 'minute', span: c.tf === '60m' ? 1 : INTRADAY_META[c.tf as '5m'].minutes } : { type: c.tf === 'D' ? 'day' : c.tf === 'W' ? 'week' : 'month', span: 1 };
          try { chart.setTimezone(EXCHANGE_TZ[c.m]); } catch { /* older engine */ }
          chart.setPeriod(per as any);
          chart.setSymbol({ ticker: `${cellLabel(c)}:${c.tf}`, pricePrecision: last != null && Math.abs(last) < 1 ? 4 : 2, volumePrecision: 0 });
          chart.resetData();
          // zzz1369 — pro: room on the right for the anchored-VWAP name tags, so they do not sit on the newest candles
          if (proRef.current && elRef.current) { try { chart.setBarSpace(Math.max(5, Math.min(26, elRef.current.clientWidth / 78))); if (!isIntra) chart.setOffsetRightDistance(Math.min(150, Math.round(elRef.current.clientWidth * 0.2))); } catch { /* older engine */ } }
          shownUrlRef.current = forUrl;
        }
      }
      setData({ url: forUrl, priceBasis: typeof j.provenance?.priceBasis==='string' ? j.provenance.priceBasis : undefined,
        syntheticLast:j.provenance?.lastBarFromQuote===true, label: cellLabel(c), bars, name: j.name || null, last, chg: last != null && prev ? ((last - prev) / prev) * 100 : null, asOf: j.asOf || new Date().toISOString(), firstTradeT: typeof j.firstTradeT === 'number' ? j.firstTradeT : null, dollarVolume: j.dollarVolume });
      setError(null);
    } catch (e: any) {
      if (signal?.aborted || wantUrlRef.current !== forUrl) return;
      // zzz1421 — a time-out, dropped connection or busy server is tried again by itself (below); "no price history" is final
      const again = !e?.final;
      setError({ url: forUrl, text: again ? 'The chart could not be loaded just now — trying again by itself.' : String(e?.message || e), again });
    } finally { if (!signal?.aborted && wantUrlRef.current === forUrl) setLoading(false); }
  }, []);

  useEffect(() => {
    if (!ready) return;
    let ctrl = new AbortController();
    const c = cell;
    void load(url, c, ctrl.signal);
    if (!isIntraday(c.tf)) return () => ctrl.abort();
    const stop = pollWhenVisible(() => { ctrl.abort(); ctrl = new AbortController(); setNowTick(Date.now()); void load(url, c, ctrl.signal); }, 60_000, { runImmediately: false });
    return () => { stop(); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, url]);

  // zzz1421 — a chart that failed for a passing reason is asked for again: after 5 s, 10 s, then every 20 s while the tab is in view,
  // and at once when the tab comes back or the connection returns
  const retryRef = useRef({ url: '', n: 0 });
  useEffect(() => {
    if (!ready || !error?.again || error.url !== url) return;
    if (retryRef.current.url !== url) retryRef.current = { url, n: 0 };
    let used = false;
    const go = () => { if (used || document.visibilityState === 'hidden') return; used = true; retryRef.current.n++; void load(url, cell); };
    const t = setInterval(go, [5_000, 10_000][retryRef.current.n] ?? 20_000);
    document.addEventListener('visibilitychange', go); window.addEventListener('online', go);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', go); window.removeEventListener('online', go); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, error, url]);
  // zzz1421 — say so when a chart takes longer than usual (the request is being repeated behind it)
  const [slowUrl, setSlowUrl] = useState('');
  useEffect(() => { if (!loading) return; const t = setTimeout(() => setSlowUrl(url), 6_000); return () => { clearTimeout(t); setSlowUrl(''); }; }, [loading, url]);

  const submit = () => {
    const raw = input.trim().toUpperCase();
    const future = commoditySymbol(raw);
    if (future) { setInput(future); setError(null); onChange({ ...cell, t: future, m: 'US', x: undefined, tf: intraday ? 'D' : cell.tf }); return; }
    const p = raw.match(/^(NSE|BSE|US|NYSE|NASDAQ|AMEX):(.+)$/);
    const m = p ? (p[1] === 'NSE' || p[1] === 'BSE' ? 'IN' : 'US') : cell.m;
    const t = p ? p[2] : raw;
    if (!t || !validFor(m, t)) { setError({ url, text: `“${raw}” does not look like a ${m === 'IN' ? 'NSE / BSE' : 'US'} symbol.` }); return; }
    const x = p && (p[1] === 'NSE' || p[1] === 'BSE') ? p[1] : m === 'IN' ? cell.x : undefined;
    const { x: _drop, ...rest } = cell; void _drop;
    onChange({ ...rest, t, m, ...(m === 'IN' && x ? { x } : {}) });
  };
  const vwapNow = intraday && cell.vwap && current ? (() => { const v = sessionVwap(current.bars.map((d) => ({ h: d.high, l: d.low, c: d.close, v: d.volume ?? 0, s: String(d.s ?? '') }))); return v[v.length - 1] ?? null; })() : null;
  const lastBar = current && current.bars.length ? current.bars[current.bars.length - 1] : null;
  const status = intraday && lastBar ? intradayStatus(cell.m, nowTick, { t: lastBar.timestamp, s: String(lastBar.s ?? '') }, cell.tf as IntradayTf) : null;
  const fmt = (x: number) => (Math.abs(x) < 1 ? x.toFixed(4) : x.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }));
  const err = error && (error.url === url || !error.url) ? error.text : null;
  return (
    <section className="mc-mcell" aria-label={`Chart ${index + 1}: ${cellLabel(cell)}`}>
      <header className="mc-mcell-hd">
        {!pro&&!contract&&<VolumeQualityStrip key={cell.m+":"+cell.t+":"+(cell.x||"")} symbol={cell}/>}
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={{ display: 'inline-flex', gap: 4 }}>
          <select aria-label="Market and listing" value={cell.m === 'US' ? 'US' : cell.x === 'BSE' ? 'BSE' : 'NSE'} className="mc-min"
            onChange={(e) => { const v = e.target.value; const { x: _d, ...rest } = cell; void _d; onChange(v === 'US' ? { ...rest, m: 'US' } : { ...rest, m: 'IN', ...(v === 'BSE' ? { x: 'BSE' as const } : {}) }); }}>
            <option value="NSE">NSE</option><option value="BSE">BSE</option><option value="US">US</option>
          </select>
          {/* zzz1400 — suggestions with the company name (same list as /charts): type HPL → HPL Electric & Power */}
          <SymbolSearch value={input} onChange={setInput} market={cell.m === 'US' ? 'US' : 'IN'} idPrefix={`mc-cell${index}`} floating
            placeholder="Ticker or company" inputClassName="mc-min" inputStyle={{ width: 150, fontWeight: 650 }}
            onPick={(s) => { setInput(s.t); setError(null); const { x: _d, ...rest } = cell; void _d; onChange({ ...rest, t: s.t, m: s.m, tf: commoditySpec(s.t) && intraday ? 'D' : cell.tf, ...(s.m === 'IN' && s.x === 'BSE' ? { x: 'BSE' as const } : {}) }); }}
            onSubmitTyped={submit} isTypedTicker={(v) => { const t = v.trim().toUpperCase().replace(/^(NSE|BSE|US|NYSE|NASDAQ|AMEX):/, ''); return !!t && (!!commoditySymbol(v) || validFor(cell.m, t)); }} />
        </form>
        <span className="mc-mseg" role="group" aria-label="Timeframe">
          {GRID_TFS.filter(tf => !contract || !isIntraday(tf)).map((tf) => <button key={tf} type="button" aria-pressed={cell.tf === tf} onClick={() => onChange({ ...cell, tf })} title={isIntraday(tf) ? `${INTRADAY_META[tf].label} bars, ${INTRADAY_META[tf].days} (regular session)` : tf === 'D' ? 'Daily' : tf === 'W' ? 'Weekly' : 'Monthly'}>{GRID_TF_LABEL[tf]}</button>)}
        </span>
        {pro && !intraday && !contract ? <span className="mc-mseg" role="group" aria-label="Analysis overlays">
          <button type="button" aria-pressed={ov.lines} onClick={() => toggleOv('lines')} title="Auto trendlines + support / resistance levels (3+ touches)">Lines</button>
          <button type="button" aria-pressed={ov.acc} onClick={() => toggleOv('acc')} title="Volume & accumulation: accumulation / distribution days marked on the volume bars">Vol marks</button>
          {eventAllowed&&<button type="button" aria-pressed={eventOn} onClick={()=>setEventOn(v=>!v)} title="Every official filing for 2 years (results, orders, ratings, deals, insiders …) with how the stock reacted">Events</button>}
          <button type="button" aria-pressed={ov.setups} onClick={() => toggleOv('setups')} title="Trader setups: 3 weeks tight, pocket pivots, squeezes, Darvas, NR7 …">Setups</button>
        </span> : null}
        {pro && !intraday && !contract ? <span className="mc-mseg mc-mvw" role="group" aria-label="Anchored VWAPs">
          {CC_VWAP_KEYS.map((k) => <button key={k} type="button" aria-pressed={ov[VWAP_FLAG[k]] as boolean} onClick={() => toggleOv(VWAP_FLAG[k])} title={`${CC_VWAP_META[k].label} — ${CC_VWAP_META[k].hint}`}><i style={{ background: CC_VWAP_META[k].color }} />{CC_VWAP_META[k].short}</button>)}
        </span> : null}
        {pro ? <span className="mc-mseg mc-mvw" role="group" aria-label="Short EMAs">
          <button type="button" aria-pressed={ov.e10} onClick={() => toggleOv('e10')} title="10-day EMA: the fastest trend line — strong names pull back to it"><i style={{ background: EMA10_COLOR }} />EMA 10</button>
          <button type="button" aria-pressed={ov.e21} onClick={() => toggleOv('e21')} title="21-day EMA: early warning before the 50 / 200 rule — a close below it in a strong name is the first sign of a pullback"><i style={{ background: EMA21_COLOR }} />EMA 21</button>
        </span> : null}
        <button type="button" className="mc-mchk" aria-pressed={dollarMode} onClick={() => setVolumePreference({ ticker: cell.t, usd: !dollarMode })}>Dollar volume</button>
        {draw.bar}
        {intraday ? <label className="mc-mchk" title="Session VWAP: average price weighted by volume since the session opened; resets every session (exchange time)"><input type="checkbox" checked={cell.vwap} onChange={(e) => onChange({ ...cell, vwap: e.target.checked })} /> VWAP</label> : null}
        <span style={{ flex: 1 }} />
        <NavLink href={fullChartHref(cell)} className="mc-mlink" title="Open on the full chart page (drawings, studies, patterns) — same listing">Full chart ↗</NavLink>
      </header>
      <div className="mc-mcell-info" data-identity={url}>
        <b>{cellLabel(cell)}</b>
        {current ? <>
          {current.name ? <span className="dim"> {current.name}</span> : null}
          {current.last != null ? <span> · {commodityQuotesInCents(cell.t) ? '¢' : ''}{fmt(current.last)}</span> : null}
          {current.chg != null ? <span style={{ color: current.chg >= 0 ? UP : DOWN }}> {current.chg >= 0 ? '+' : ''}{current.chg.toFixed(2)}%</span> : null}
          <ChartDecision bars={aBars} tf={cell.tf} brief old={!!err}/>
          {vwapNow != null && current.last != null ? <span style={{ color: VWAP_COLOR }} title="Price vs the session VWAP"> · VWAP {fmt(vwapNow)} ({current.last >= vwapNow ? 'above' : 'below'})</span> : null}
          {dollarMode && <span className="dim"> · $ Volume {fmtDollarVolume(lastBar?.dollarVolume as number | null)}{current.dollarVolume ? ` · Avg $ Vol 20D ${fmtDollarVolume(current.dollarVolume.average20)}` : ''}</span>}
          <span className="dim"> · {pro ? `EMA ${emaParams.join(' / ')} · Vol 20` : 'EMA 21 / 50'}{intraday ? ` · times in ${cell.m === 'IN' ? 'IST' : 'New York time'}` : ''}</span>
          {status ? <span className="dim" data-status={status.tone} title={`Loaded ${new Date(current.asOf).toLocaleTimeString()}`}> · {status.text}{loading ? ' · updating…' : ''}</span> : loading ? <span className="dim"> · updating…</span> : null}
        </> : <span className="dim"> · {err ? (loading ? 'trying again…' : 'not loaded') : slowUrl === url ? 'taking longer than usual, trying again…' : 'loading…'}</span>}
      </div>
      {anaOn && (avw.lines.length || avw.missing.length) ? <div className="mc-mcell-vw" aria-label="Anchored VWAPs">
        {avw.lines.map((l) => <span key={l.key} title={`${l.label} from ${l.from} (${l.note}). ${CC_VWAP_META[l.key].hint}.${atf !== 'D' ? ' On weekly / monthly candles the line starts at the bar holding the anchor day.' : ''}`}>
          <i style={{ background: l.color }} /><b style={{ color: l.color }}>{CC_VWAP_META[l.key].short}</b> {fmt(l.last as number)}
          {l.pct != null ? <span style={{ color: l.pct >= 0 ? UP : DOWN }}> {l.pct >= 0 ? '+' : ''}{l.pct.toFixed(1)}%</span> : null}
          <span className="dim"> · from {l.from} · {vwapVerdict(l.pct)}</span>
        </span>)}
        {avw.missing.map((x) => <span key={x.key} className="dim" title={CC_VWAP_META[x.key].hint}><i style={{ background: CC_VWAP_META[x.key].color, opacity: 0.4 }} />{CC_VWAP_META[x.key].short}: {x.why}</span>)}
      </div> : null}
      <div className="mc-mcell-chart">
        <div ref={elRef} style={{ position: 'absolute', inset: 0 }} />
        {draw.selected && <DrawingEditBar key={draw.selected} chart={chartRef.current} id={draw.selected} onChange={() => { draw.styled(); setEditTick((n) => n + 1); }} onDelete={draw.removeSelected} />}
        {eventAllowed&&eventOn&&<EventsPanel priceBasis={current?.priceBasis} feed={eventFeed} view={eventView} ticker={cell.t} kinds={evKinds} setKinds={setEvKinds} showRoutine={evRoutine} setShowRoutine={setEvRoutine} onPick={(t)=>{try{chartRef.current?.scrollToTimestamp(t,200)}catch{}}}/>}
        {anaOn ? <OverlaySummary setups={setupsInd} alines={alines} acc={accInd} cur={cell.m === 'IN' ? '₹' : '$'} tf={atf} light={light} display={display} onDisplay={setDisplay} onLineAlert={current && cell.tf==='D' ? condition=>setLineAlert({url,condition}) : undefined}
          onTurnOff={(id: string) => { if (id === 'alines' && ov.lines) toggleOv('lines'); else if (id === 'setups' && ov.setups) toggleOv('setups'); else if (id === 'acc' && ov.acc) toggleOv('acc'); }} /> : null}
        {lineAlert?.url===url&&<CreateAlertDialog key={url} currentTicker={{m:cell.m,t:cell.t,x:cell.x}} initialConditions={[lineAlert.condition]} onClose={()=>setLineAlert(null)} onSaved={()=>setLineAlert(null)} />}
        {err ? <div role="alert" className="mc-merr">{cellLabel(cell)}: {err} <button type="button" onClick={() => void load(url, cell)}>Retry</button></div> : null}
      </div>
    </section>
  );
}

export const MULTICHART_CSS = EVENTS_CSS + `
.mc-mchart { padding: 14px clamp(12px, 1.6vw, 24px) 18px; display: grid; gap: 10px; min-height: calc(100vh - 64px); grid-template-rows: auto 1fr; background: var(--mc-bg-0); color: var(--mc-text-1); }
.mc-mtop { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mc-mtop h1 { font-size: 18px; margin: 0; color: var(--mc-text-0); font-weight: 750; }
.mc-mseg { display: inline-flex; border: 1px solid var(--mc-border-2); border-radius: 7px; overflow: hidden; }
.mc-mseg > button { border: 0; background: transparent; color: var(--mc-text-2); font-size: 12px; font-weight: 650; padding: 4px 8px; cursor: pointer; min-height: 26px; }
.mc-mseg > button + button { border-left: 1px solid var(--mc-border-3); }
.mc-mseg > button[aria-pressed="true"] { background: var(--mc-accent); color: #fff; }
.mc-mgrid { display: grid; gap: 10px; min-height: 0; }
.mc-mgrid[data-n="1"] { grid-template-columns: 1fr; }
.mc-mgrid[data-n="2"] { grid-template-columns: 1fr 1fr; }
.mc-mgrid[data-n="4"] { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.mc-mcell { border: 1px solid var(--mc-border-2); border-radius: 10px; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto 1fr; min-height: 340px; background: var(--mc-bg-0); overflow: hidden; }
.mc-mcell-hd { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--mc-border-3); flex-wrap: wrap; }
.mc-mcell-info { padding: 4px 10px; font-size: 12.5px; color: var(--mc-text-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-mcell-info .dim, .mc-mtop .dim { color: var(--mc-text-3); }
.mc-mcell-chart { position: relative; min-height: 260px; grid-row: 4; }
/* zzz1369 — anchored-VWAP row (one chip per line: value, price vs it, the anchor day) and the colour keys on the toggles */
.mc-mcell-vw { padding: 0 10px 3px; font-size: 11.5px; color: var(--mc-text-1); display: flex; flex-wrap: wrap; gap: 2px 12px; }
.mc-mcell-vw > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.mc-mcell-vw .dim { color: var(--mc-text-3); }
.mc-mcell-vw i, .mc-mvw i { display: inline-block; width: 10px; height: 3px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }
/* zzz1343 — the page fits the window below the menus (it assumed a 64 px header; with the hub tabs the volume pane sat below the fold) */
.mc-mchart[data-fit] { min-height: 0; }
.mc-mchart[data-fit] .mc-mgrid { grid-template-rows: minmax(0, 1fr); }
.mc-mchart[data-fit] .mc-mgrid[data-n="4"] { grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); }
.mc-mchart[data-fit] .mc-mcell { min-height: 0; }
.mc-mchart[data-fit] .mc-mcell-chart { min-height: 160px; }
.mc-min { height: 26px; border: 1px solid var(--mc-border-2); border-radius: 6px; background: var(--mc-bg-0); color: var(--mc-text-0); font-size: 12.5px; padding: 0 6px; }
.mc-mchk { font-size: 12px; display: inline-flex; gap: 4px; align-items: center; color: var(--mc-text-2); }
.mc-mlink { font-size: 12px; color: var(--mc-accent); text-decoration: none; white-space: nowrap; }
.mc-merr { position: absolute; inset: 12px; display: flex; align-items: center; justify-content: center; gap: 8px; text-align: center; font-size: 13px; color: var(--mc-text-1); background: color-mix(in srgb, var(--mc-bg-0) 92%, transparent); }
.mc-merr button { border: 1px solid var(--mc-border-2); background: var(--mc-bg-0); color: var(--mc-text-0); border-radius: 6px; padding: 3px 10px; cursor: pointer; }
@media (max-width: 900px) { .mc-mgrid[data-n="2"], .mc-mgrid[data-n="4"] { grid-template-columns: 1fr; grid-template-rows: none; } .mc-mcell { min-height: 380px; } }
/* zzz1434 — phone: the toolbar was wider than the screen (the price scale was cut off) and the chips lay over the candles: one swipeable line each */
@media (max-width: 700px) {
  .mc-mcell-hd { flex-wrap: nowrap; overflow-x: auto; }
  .mc-mcell-hd > * { flex: none; }
  .mc-mcell-vw { flex-wrap: nowrap; overflow-x: auto; }
  .mc-mcell-vw > span { overflow: visible; max-width: none; flex: none; }
  /* no overflow here: the details panel of a chip hangs from this row */
  .mc-mcell .mc-overlay-row[data-testid][data-testid] { flex-wrap: nowrap !important; }
  .mc-mcell .mc-overlay-row > div { flex: 1 1 0 !important; min-width: 0 !important; }
  .mc-mcell .mc-overlay-row > div > div[data-testid$="-banner"][data-testid] { flex-wrap: nowrap !important; }
  .mc-mcell .mc-overlay-row > div > div > button { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .mc-mcell .mc-overlay-row > div > div > button:nth-of-type(2) { display: none; }
}
`;

export default function MultiChart() {
  const [light, toggleLight] = useWorkspaceLight();
  const [grid, setGrid] = useState<GridState>(() => {
    let g: GridState;
    try { g = cleanGrid(JSON.parse(localStorage.getItem(MULTICHART_KEY) || 'null')); } catch { g = cleanGrid(null); }
    if (typeof window !== 'undefined') { const sp = new URLSearchParams(window.location.search); g = gridFromParams(g, sp.get('t'), sp.get('m')); }
    return g;
  });
  useEffect(() => { try { localStorage.setItem(MULTICHART_KEY, JSON.stringify(grid)); } catch { /* this visit only */ } }, [grid]);
  const setCell = (i: number, c: GridCell) => setGrid((g) => {
    const tfChanged = c.tf !== g.cells[i].tf;
    return { ...g, cells: g.cells.map((x, k) => (k === i ? c : g.sync && tfChanged ? { ...x, tf: c.tf } : x)) };
  });
  const setN = (n: GridCount) => setGrid((g) => ({ ...g, n }));
  const setSync = (sync: boolean) => setGrid((g) => ({ ...g, sync, cells: sync ? g.cells.map((x) => ({ ...x, tf: g.cells[0].tf })) : g.cells }));
  const shown = useMemo(() => grid.cells.slice(0, grid.n), [grid]);
  // zzz1343 — height = the window below the page's own top (menus differ in height); phones keep the scrolling layout
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [fitH, setFitH] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      const el = rootRef.current; if (!el) return;
      if (window.innerWidth < 900) { setFitH(null); return; }
      const top = el.getBoundingClientRect().top + window.scrollY;
      setFitH(Math.max(520, Math.floor(window.innerHeight - top)));
    };
    measure(); const t = window.setTimeout(measure, 400);
    window.addEventListener('resize', measure);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', measure); };
  }, []);
  return (
    <div ref={rootRef} data-fit={fitH ? '' : undefined} style={fitH ? { height: fitH } : undefined} className={`mc-mchart ${workspaceThemeClass(light, true)}`}>
      <style>{MULTICHART_CSS}</style>
      <div className="mc-mtop">
        <h1>Multi-chart</h1>
        <span className="mc-mseg" role="group" aria-label="How many charts">
          {([1, 2, 4] as GridCount[]).map((n) => <button key={n} type="button" aria-pressed={grid.n === n} onClick={() => setN(n)}>{n === 1 ? '1 chart' : `${n} charts`}</button>)}
        </span>
        <label className="mc-mchk" title="One timeframe for every chart: changing it on one chart changes all"><input type="checkbox" checked={grid.sync} onChange={(e) => setSync(e.target.checked)} /> Same timeframe</label>
        <span className="dim" style={{ fontSize: 12 }}>Intraday: 5m · 15m · 1h bars from Yahoo (regular session), session VWAP · D / W / M as on Charts</span>
        <span style={{ flex: 1 }} />
        <NavLink href="/charts" className="mc-mlink">← Charts</NavLink>
        <WorkspaceThemeToggle light={light} onToggle={toggleLight} />
      </div>
      <div className="mc-mgrid" data-n={grid.n}>
        {shown.map((c, i) => <ChartCell key={i} index={i} cell={c} light={light} onChange={(nc) => setCell(i, nc)} />)}
      </div>
    </div>
  );
}

export type { GridTf };
