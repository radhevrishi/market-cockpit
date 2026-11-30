'use client';
// zzz1310d — where the chart's IPO VWAP and Earnings VWAP start, for the company on screen.
//   • IPO: the listing day (Yahoo's first-trade date) when the loaded bars start there; otherwise the first bar in the data, said so.
//   • Earnings: a bar the owner picked (right-click → "Anchor Earnings VWAP here", kept per company in this browser), else the latest
//     results date from /api/v1/vwap-anchor (Earnings Opportunities filing / screener.in announcement), placed on the session that
//     reacted (lib/anchored-vwap earningsAnchor — daily bars); else, on daily bars, an ESTIMATE from a gap on heavy volume.
// Only asked for when the indicator is on.
import { useEffect, useMemo, useState } from 'react';
import { earningsAnchor, ipoAnchor, ernSourceText, type ResultsDate, type ResultsSrc } from '@/lib/anchored-vwap';
import type { Bar } from '@/lib/chart-math';
import type { VwapAnchorTimes } from '@/lib/chart-layouts';

export const VWAP_MANUAL_KEY = 'mc:chart-vwap-anchor:v1';   // { 'US:NVDA': ms } — the owner's own Earnings VWAP anchors
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function readManualAnchors(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(VWAP_MANUAL_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function setManualAnchor(key: string, t: number | null): void {
  const all = readManualAnchors();
  if (t == null) delete all[key]; else all[key] = t;
  const keys = Object.keys(all);
  if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete all[k];   // keep the newest 300
  try { localStorage.setItem(VWAP_MANUAL_KEY, JSON.stringify(all)); } catch { /* this visit only */ }
  try { window.dispatchEvent(new CustomEvent('mc:vwap-anchor:updated')); } catch { /* no window */ }
}

export interface VwapAnchorInfo { times: VwapAnchorTimes; ipoText: string; ernText: string; manual: boolean }

export function useVwapAnchors(o: { market: string; ticker: string; bars: Bar[]; firstTradeT: number | null | undefined; daily: boolean; ipoOn: boolean; ernOn: boolean }): VwapAnchorInfo {
  const key = `${o.market}:${o.ticker.toUpperCase()}`;
  const [results, setResults] = useState<{ key: string; r: ResultsDate | null; err?: boolean } | null>(null);
  const [manualTick, setManualTick] = useState(0);
  useEffect(() => {
    const on = () => setManualTick((n) => n + 1);
    window.addEventListener('mc:vwap-anchor:updated', on);
    return () => window.removeEventListener('mc:vwap-anchor:updated', on);
  }, []);
  useEffect(() => {
    if (!o.ernOn || results?.key === key) return;
    let off = false;
    fetch(`/api/v1/vwap-anchor?market=${o.market === 'IN' ? 'IN' : 'US'}&ticker=${encodeURIComponent(o.ticker)}`, { signal: AbortSignal.timeout(45_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off) setResults({ key, r: j?.results ?? null, err: !j?.ok }); })
      .catch(() => { if (!off) setResults({ key, r: null, err: true }); });
    return () => { off = true; };
  }, [o.ernOn, key, o.market, o.ticker, results?.key]);

  return useMemo(() => {
    const out: VwapAnchorInfo = { times: { IVW: null, EVW: null }, ipoText: '', ernText: '', manual: false };
    const b = o.bars;
    if (!b.length) return out;
    // IPO
    const d = b.map((x) => iso(x.t));
    const ipo = ipoAnchor(d, o.firstTradeT != null ? iso(o.firstTradeT) : null);
    if (ipo?.kind === 'ipo') { out.times.IVW = b[0].t; out.ipoText = `from the listing day ${ipo.date}`; }
    else { out.times.IVW = b[0].t; out.ipoText = `from the first bar in the chart data (${d[0]}) — listed earlier${ipo?.kind === 'before' && ipo.listed ? ` (${ipo.listed})` : ''}, so this is not a true IPO VWAP`; }
    // Earnings
    const man = readManualAnchors()[key];
    if (Number.isFinite(man)) { out.times.EVW = man; out.manual = true; out.ernText = `from ${iso(man)} — set by you on the chart (right-click → back to the results date)`; return out; }
    const known = results?.key === key ? results.r : null;
    if (o.daily) {
      const a = earningsAnchor({ d, o: b.map((x) => x.o), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c), v: b.map((x) => x.v) }, known);
      if (a) { out.times.EVW = b[a.i].t; out.ernText = `from ${a.date}${a.results ? ` (results ${a.results})` : a.src === 'est' ? ' (results day estimated)' : ''} — ${ernSourceText(a.src as ResultsSrc | 'est', a.how)}`; }
      else out.ernText = results?.key !== key ? 'reading the results date…' : 'no results date known and no results-like gap in the last ~70 sessions';
    } else if (known) {
      out.times.EVW = Date.parse(`${known.date}T00:00:00Z`);
      out.ernText = `from the bar holding ${known.date} — ${ernSourceText(known.src)}`;
    } else out.ernText = results?.key !== key ? 'reading the results date…' : 'results date not known (the estimate needs daily bars)';
    void DAY; void manualTick;
    return out;
  }, [o.bars, o.firstTradeT, o.daily, key, results, manualTick]);
}
