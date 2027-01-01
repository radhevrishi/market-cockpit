'use client';
// zzz1463 — asks the check before a buy (lib/buy-check) for the owner's real book. Home and Command Center hand over the positions they
// already read; a page that has none (Company page) reads them here once in ten minutes, with Home's own code.
import { eurPositions, readIndia, readQuotes, readUs, usDroppedNow, type EurHolding, type Mk, type Px } from '@/app/(dashboard)/_home/book-read';
import type { BuyCheck } from './buy-check';

export type BookPos = Pick<EurHolding, 'sym' | 'market' | 'valueLocal' | 'valueEur'>;
export async function readChecks(positions: readonly BookPos[], keys: readonly string[], amount: number): Promise<BuyCheck[]> {
  const r = await fetch('/api/v1/portfolio/home-risk', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(65_000),
    body: JSON.stringify({ holdings: positions.map((x) => ({ market: x.market, ticker: x.sym, valueLocal: x.valueLocal })), check: keys, amount }) });
  const j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  return (j.buy || []) as BuyCheck[];
}

export interface BookRead { positions: BookPos[]; /** what is not counted, in words */ gaps: string[] }
let memo: { at: number; sig: string; p: Promise<BookRead> } | null = null;
const signature = () => { try { return localStorage.getItem('mc_portfolio_holdings') || ''; } catch { return ''; } };
export function readBookEur(): Promise<BookRead> {
  const sig = signature(); if (memo && memo.sig === sig && Date.now() - memo.at < 600_000) return memo.p;
  const p = load(); memo = { at: Date.now(), sig, p };
  p.then((b) => { if (b.gaps.length && memo?.p === p) memo = null; }, () => { if (memo?.p === p) memo = null; });   // an incomplete read is not kept
  return p;
}
async function load(): Promise<BookRead> {
  const [india, us, fx] = await Promise.all([readIndia(), readUs(), fetch('/api/v1/fx', { signal: AbortSignal.timeout(12_000) }).then((r) => r.json()).catch(() => null)]);
  if (typeof fx?.eurUsd !== 'number' || typeof fx?.usdInr !== 'number') throw new Error('the euro exchange rate is missing');
  const held = [...(india ?? []), ...(us ?? [])], px = new Map<string, Px>();
  await Promise.all((['IN', 'US'] as Mk[]).map(async (m) => { const s = held.filter((h) => h.market === m).map((h) => h.sym); if (s.length) for (const [k, v] of await readQuotes(m, s)) px.set(`${m}:${k}`, v); }));
  const positions = eurPositions(held, px, fx), left = held.filter((h) => !px.has(`${h.market}:${h.sym}`)).map((h) => h.sym), other = usDroppedNow();
  return { positions, gaps: [india === null ? 'the India book could not be read' : '', us === null ? 'the US book could not be read' : '', left.length ? `no price for ${left.join(', ')}` : '', other.length ? `on another exchange: ${other.join(', ')}` : ''].filter(Boolean) };
}
/** The middle holding, rounded: the first amount the check is asked for. */
export function middleSize(positions: readonly BookPos[]): number {
  const s = positions.map((x) => x.valueEur).filter((v) => v > 0).sort((a, b) => a - b); return s.length ? Math.max(100, Math.round(s[s.length >> 1] / 50) * 50) : 1000;
}
