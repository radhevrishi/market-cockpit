'use client';
// zzz1068 — debt ÷ equity for the Conviction Beats cards, from the stock-screener snapshot
// (`/api/v1/stock-screener?market=…&tickers=…`, the slim answer: a few KB). The figure is put on
// each entry as `de_ratio` (+ `de_basis`) so the card, the D/E MAX filter, the Table view and the
// Excel export all read the same value. A name the snapshot does not have keeps no value ("—").
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { deIndex } from '@/lib/cb-metric-view';
import { stageIndex } from '@/lib/cb-stage2';   // zzz1207
import { entryStatus, type EntryStatus } from '@/lib/entry-status';   // zzz1414b
import { extrasIndex, type CbExtras } from '@/lib/cb-extras';   // zzz1231
import { readForensic, type ForensicRead } from '@/lib/forensic-risk';   // zzz1419

const tick = (t: unknown) => String(t || '').toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '');

export function withDebtEquity<T extends { ticker?: string }>(entries: T[], idx: Record<string, { de: number; basis: string }>, st: StageIdx = {}, xs: Record<string, CbExtras> = {}, pl: Record<string, number> = {}): T[] {
  if (!entries.length || (!Object.keys(idx).length && !Object.keys(st).length && !Object.keys(xs).length && !Object.keys(pl).length)) return entries;
  return entries.map((e) => {
    const k = tick(e.ticker);
    const v = idx[k], s = st[k], x = xs[k], p = pl[k];   // zzz1207 — the weekly stage rides along with D/E (same slim screener answer); zzz1231 — and the extras
    if (!v && !s && !x && p == null) return e;
    return { ...e, ...(v ? { de_ratio: v.de, de_basis: v.basis } : {}), ...(s ? s : {}), ...(x ? { cbx: x } : {}), ...(p != null ? { pledged_pct: p } : {}) } as T;
  });
}
const _xCache: Record<string, Record<string, CbExtras>> = { IN: {}, US: {} };
export type StageIdx = Record<string, { wst: number | null; wst_h: number | null; wst_wk: number | null; st30: number | null }>;
const _stCache: Record<string, StageIdx> = { IN: {}, US: {} };
// zzz1414b — where the price is against its averages, from the same answer
const _enCache: Record<string, Record<string, EntryStatus>> = { IN: {}, US: {} };
// zzz1414d — India: promoter shares pledged, only companies where screener.in flags a pledge
const _plCache: Record<string, number> = {};
// zzz1419 — the forensic score, from the same answer
const _frCache: Record<string, Record<string, ForensicRead>> = { IN: {}, US: {} };
const keepRows = (rows: any[], market: 'IN' | 'US') => { Object.assign(_enCache[market], entryIndex(rows)); for (const r of rows) if (r?.t) _frCache[market][String(r.t).toUpperCase()] = readForensic(r, market); if (market === 'IN') for (const r of rows) if (r?.t && typeof r.plg === 'number') _plCache[String(r.t).toUpperCase()] = r.plg; };
/** zzz1449 — companies outside the screener list for which only the forensic score is known */
const keepForensicOnly = (rows: any, market: 'IN' | 'US') => { if (Array.isArray(rows)) for (const r of rows) if (r?.t) _frCache[market][String(r.t).toUpperCase()] = readForensic(r, market); };
const entryIndex = (rows: any[]) => Object.fromEntries(rows.filter((r) => r?.t).map((r) => [String(r.t).toUpperCase(), entryStatus(r)]));
let _ver = 0;   // bumps on every answer, so a stage-only answer still refreshes the cards

export type DeIndex = Record<string, { de: number; basis: string }>;
const CHUNK = 300;   // the slim stock-screener answer takes a few hundred tickers per call

/** zzz1077 — ticker → D/E for a list of tickers (any length: asked in chunks of 300). Unknown tickers stay absent ("—").
 *  zzz1091 — answers are kept for the page's lifetime (module cache) and a request is never cancelled when the list grows
 *  (the window loads a day at a time); `answered` says which tickers the snapshot has been asked about, so a caller can tell
 *  "no D/E for this company" from "not asked yet". */
const _deCache: Record<string, Record<string, { de: number; basis: string }>> = { IN: {}, US: {} };
const _deAsked: Record<string, Set<string>> = { IN: new Set(), US: new Set() };
const _deListeners = new Set<() => void>();
const _deInflight: Record<string, Set<string>> = { IN: new Set(), US: new Set() };
const _deRetried = new Set<string>();
function askDe(market: 'IN' | 'US', list: string[]): void {
  const todo = list.filter((t) => !_deAsked[market].has(t) && !_deInflight[market].has(t));
  if (!todo.length) return;
  for (const t of todo) _deInflight[market].add(t);
  const chunks: string[][] = [];
  for (let i = 0; i < todo.length; i += CHUNK) chunks.push(todo.slice(i, i + CHUNK));
  for (const c of chunks) {
    const pending = new Set(c);
    fetch(`/api/v1/stock-screener?market=${market}&tickers=${encodeURIComponent(c.join(','))}&view=conviction`, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && Array.isArray(j.rows) ? { de: deIndex(j.rows), st: stageIndex(j.rows), x: extrasIndex(j.rows, market), rows: j.rows as any[], only: j.forensicOnly } : null)).catch(() => null)
      .then((part) => {
        if (part) { Object.assign(_deCache[market], part.de); Object.assign(_stCache[market], part.st); Object.assign(_xCache[market], part.x); keepRows(part.rows, market); keepForensicOnly(part.only, market); for (const t of pending) _deAsked[market].add(t); _ver++; }
        for (const t of pending) _deInflight[market].delete(t);
        // zzz1414b — a failed answer is asked once more, so a chip does not wait for ever
        if (!part) { const k = `${market}:${c.join(',')}`; if (!_deRetried.has(k)) { _deRetried.add(k); setTimeout(() => askDe(market, c), 8_000); } }
        for (const f of _deListeners) f();
      });
  }
}
/**
 * zzz1253 — the same figures, awaited (no React): Portfolio Catalysts applied the Conviction Beats criteria to bare
 * list entries, so debt ÷ equity, Rule of 40, liquidity and the weekly stage were all "missing" — and a missing figure
 * passes. 150 names met the criteria there against ~34 on the Conviction Beats tab. Ask the snapshot first, then judge.
 */
export async function withCbFigures<T extends { ticker?: string }>(entries: T[], market: 'IN' | 'US', timeoutMs = 25_000): Promise<T[]> {
  const list = Array.from(new Set(entries.map((e) => tick(e.ticker)).filter(Boolean)));
  const todo = list.filter((t) => !_deAsked[market].has(t));
  const chunks: string[][] = [];
  for (let i = 0; i < todo.length; i += CHUNK) chunks.push(todo.slice(i, i + CHUNK));
  await Promise.all(chunks.map((c) => fetch(`/api/v1/stock-screener?market=${market}&tickers=${encodeURIComponent(c.join(','))}&view=conviction`, { signal: AbortSignal.timeout(timeoutMs) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((j) => {
      if (!j || !Array.isArray(j.rows)) return;
      Object.assign(_deCache[market], deIndex(j.rows)); Object.assign(_stCache[market], stageIndex(j.rows)); Object.assign(_xCache[market], extrasIndex(j.rows, market)); keepRows(j.rows, market); keepForensicOnly(j.forensicOnly, market);
      for (const t of c) _deAsked[market].add(t);
      _ver++;
      for (const f of _deListeners) f();
    })));
  return withDebtEquity(entries, _deCache[market], _stCache[market], _xCache[market], market === 'IN' ? _plCache : {});
}

export function useDebtEquityState(tickers: ReadonlyArray<string | undefined | null>, market: 'IN' | 'US'): { idx: DeIndex; answered: ReadonlySet<string> } {
  const [, setTick] = useState(0);
  const key = useMemo(() => Array.from(new Set(tickers.map((t) => tick(t)).filter(Boolean))).sort().join(','), [tickers]);
  useEffect(() => { const f = () => setTick((x) => x + 1); _deListeners.add(f); return () => { _deListeners.delete(f); }; }, []);
  useEffect(() => { if (key) askDe(market, key.split(',')); }, [key, market]);
  return { idx: _deCache[market], answered: _deAsked[market] };
}
/** zzz1414b — entry status per ticker (lib/entry-status). `answered` = asked and answered, so "no data" is told apart from "loading". */
export function useEntryStatus(tickers: ReadonlyArray<string | undefined | null>, market: 'IN' | 'US'): { of: (t: string | null | undefined) => EntryStatus | null; ver: number } {
  const { answered } = useDebtEquityState(tickers, market);
  const ver = _ver;
  return useMemo(() => ({ ver, of: (t: string | null | undefined) => { const k = tick(t); return _enCache[market][k] ?? (answered.has(k) ? entryStatus(null) : null); } }), [market, answered, ver]);
}
/** zzz1419 — forensic score per ticker. undefined = still loading; without a score the read says why (zzz1423). */
export function useForensic(tickers: ReadonlyArray<string | undefined | null>, market: 'IN' | 'US'): (t: string | null | undefined) => ForensicRead | undefined {
  const { answered } = useDebtEquityState(tickers, market);
  const ver = _ver;
  return useMemo(() => (t: string | null | undefined) => { const k = tick(t); return _frCache[market][k] ?? (answered.has(k) ? readForensic(null, market) : undefined); }, [market, answered, ver]);   // eslint-disable-line react-hooks/exhaustive-deps
}
export function useDebtEquityIndex(tickers: ReadonlyArray<string | undefined | null>, market: 'IN' | 'US'): DeIndex {
  const { idx } = useDebtEquityState(tickers, market);
  const version = _ver;
  // Cache objects are mutated in place; a version change also covers updates to existing keys.
  return useMemo(() => ({ ...idx }), [idx, version]);
}

export function useDebtEquityEntries<T extends { ticker?: string }>(entries: T[], market: 'IN' | 'US'): T[] {
  const tickers = useMemo(() => entries.map((e) => e.ticker), [entries]);
  const idx = useDebtEquityIndex(tickers as string[], market);
  // zzz1207 — and the weekly stage (Stage Analysis) from the same answer
  const ver = _ver;
  return useMemo(() => withDebtEquity(entries, idx, { ..._stCache[market] }, { ..._xCache[market] }, market === 'IN' ? { ..._plCache } : {}), [entries, idx, market, ver]);   // eslint-disable-line react-hooks/exhaustive-deps
}

/** zzz1077 — the Earnings Opportunities cards (India + USA) read D/E from here; the page provides the index. */
export const DebtEquityContext = createContext<DeIndex>({});
export function useDebtEquityOf(ticker: string | undefined | null): { de: number; basis: string } | null {
  const idx = useContext(DebtEquityContext);
  return idx[tick(ticker)] || null;
}

// ── zzz1089 — figures from the company's own screener.in page for the cards that have none ────────────────────────────────
// (D/E missing from the stock-screener snapshot, or no cash figures for a non-bank). /api/v1/fin-fallback, 20 tickers a call.
export interface FinFallbackEntry { de: number | null; deBasis: string | null; cfo: number | null; pat: number | null; fy: string | null; pending?: boolean; error?: string | null }
export type FinFallbackIndex = Record<string, FinFallbackEntry>;
export const FinFallbackContext = createContext<FinFallbackIndex>({});
export function useFinFallbackOf(ticker: string | undefined | null): FinFallbackEntry | null {
  const idx = useContext(FinFallbackContext);
  return idx[tick(ticker)] || null;
}
const FB_CHUNK = 6;   // zzz1091 — small batches, two at a time, never cancelled
const _fbCache = new Map<string, FinFallbackEntry & { at: number }>();
const _fbInflight = new Set<string>();
const _fbListeners = new Set<() => void>();
function askFallback(list: string[], names?: Readonly<Record<string, string>>): void {
  const now = Date.now();
  const todo = list.filter((t) => !_fbInflight.has(t) && !(_fbCache.has(t) && (!_fbCache.get(t)!.error || now - _fbCache.get(t)!.at < 10 * 60_000)));
  if (!todo.length) return;
  for (const t of todo) _fbInflight.add(t);
  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += FB_CHUNK) batches.push(todo.slice(i, i + FB_CHUNK));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const c = batches[next++];
      const nm = c.map((t) => String(names?.[t] || '').replace(/[|,]/g, ' ')).join('|');
      const j = await fetch(`/api/v1/fin-fallback?tickers=${encodeURIComponent(c.join(','))}${nm.replace(/\|/g, '') ? `&names=${encodeURIComponent(nm)}` : ''}`, { signal: AbortSignal.timeout(55_000) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      for (const t of c) {
        const v = j?.results?.[t];
        _fbCache.set(t, v && !v.error ? { de: v.de ?? null, deBasis: v.deBasis ?? null, cfo: v.cfo ?? null, pat: v.pat ?? null, fy: v.fy ?? null, at: Date.now() }
          : { de: null, deBasis: null, cfo: null, pat: null, fy: null, error: v?.error || (j ? 'not found' : 'could not be read'), at: Date.now() });
        _fbInflight.delete(t);
      }
      for (const f of _fbListeners) f();
    }
  };
  void Promise.all([worker(), worker()]);
}
/** `tickers` = the India cards that need a fallback (worked out by the page). In-flight entries are marked pending. */
export function useFinFallbackIndex(tickers: ReadonlyArray<string | undefined | null>, names?: Readonly<Record<string, string>>): FinFallbackIndex {
  const [tickN, setTick] = useState(0);
  const key = useMemo(() => Array.from(new Set(tickers.map((t) => tick(t)).filter(Boolean))).sort().join(','), [tickers]);
  useEffect(() => { const f = () => setTick((x) => x + 1); _fbListeners.add(f); return () => { _fbListeners.delete(f); }; }, []);
  useEffect(() => { if (key) askFallback(key.split(','), names); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const out: FinFallbackIndex = {};
    for (const t of key ? key.split(',') : []) {
      const c = _fbCache.get(t);
      if (c) { const { at: _at, ...rest } = c; void _at; out[t] = rest; }
      else if (_fbInflight.has(t)) out[t] = { de: null, deBasis: null, cfo: null, pat: null, fy: null, pending: true };
    }
    return out;
  }, [key, tickN]);
}
