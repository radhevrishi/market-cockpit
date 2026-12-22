'use client';
// zzz1445 — the AI-screen results of every scored company (5-Bagger, 100-Bagger, Earnings Momentum), for lists on other pages.
// One small answer a market, kept 30 minutes in this tab. Only small and mid companies are scored; a company without a result
// is "not scored", never shown as a zero and never passing a filter.
import { useEffect, useState } from 'react';
import { rewardedKey } from './use-rewarded';

export interface AiCell { s: number | null; p: boolean; h: string }
export interface AiCols { eps: AiCell; hb: AiCell; em: AiCell }
export type AiColsIndex = Record<string, AiCols>;
type Mkt = 'IN' | 'US';
const KEEP_MS = 30 * 60_000;
const store: Record<Mkt, { at: number; p: Promise<AiColsIndex> } | null> = { IN: null, US: null };

export function loadAiColumns(m: Mkt): Promise<AiColsIndex> {
  const hit = store[m];
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.p;
  const p = fetch(`/api/v1/ai-screeners?market=${m}&view=columns`).then(async (r) => {
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !j.columns) throw new Error(j?.error || `HTTP ${r.status}`);
    return j.columns as AiColsIndex;
  });
  store[m] = { at: Date.now(), p };
  p.catch(() => { if (store[m]?.p === p) store[m] = null; });
  return p;
}

export interface AiColumns { state: 'off' | 'loading' | 'ready' | 'error'; of: (ticker: string | null | undefined) => AiCols | null }
/** `on` false = nothing is asked (a filter that is switched off costs nothing). */
export function useAiColumns(m: Mkt, on = true): AiColumns {
  const [got, setGot] = useState<{ m: Mkt; idx: AiColsIndex | null; err: boolean } | null>(null);
  useEffect(() => {
    if (!on) return;
    let off = false;
    loadAiColumns(m).then((idx) => { if (!off) setGot({ m, idx, err: false }); }).catch(() => { if (!off) setGot({ m, idx: null, err: true }); });
    return () => { off = true; };
  }, [m, on]);
  const mine = got && got.m === m ? got : null;
  return { state: !on ? 'off' : !mine ? 'loading' : mine.err ? 'error' : 'ready', of: (t) => mine?.idx?.[rewardedKey(t)] ?? null };
}

/** Does the company pass Earnings Momentum? Unknown never passes. */
export const passesMomentum = (c: AiCols | null): boolean => c?.em.p === true;
/** What a "why is it hidden" line says. */
export function momentumDetail(a: AiColumns, ticker: string): string {
  if (a.state === 'loading') return 'loading';
  if (a.state === 'error') return 'the AI screens could not be read';
  const c = a.of(ticker);
  return c ? `${c.em.s == null ? 'not scored' : `${c.em.s} of 100`} · ${c.em.h}` : 'not scored: only small and mid companies are';
}
