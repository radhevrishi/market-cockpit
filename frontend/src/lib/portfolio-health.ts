// zzz1437 — what each holding needs, from the figures the other pages already use (screener stage and market value, the owner's
// sell rule). Pure. Before this the India book called ₹16,000 Cr companies "Micro" (the label was an index list, not a size) and
// its TREND column fell back to "today's move" or "price against your entry", which says nothing about a trend.
import { capBucketFor } from './position-sizing';
import { normalizeTicker } from './tickers';
import { isCashFund } from './tradebook/core';

export interface HoldingRead { mc: number | null; stage: number | null; health: number | null; weeks: number | null; rs: number | null; exit: ExitBit | null }
export interface ExitBit { status: string; ref: string; line: number | null; vsLinePct: number | null; exitDate: string | null; at: string | null; count: number }
export interface HealthRow { symbol: string; cmp: number; currentValue: number; weight: number }
/** The key a holding is looked up under: series suffix off (MTARTECH-BE), known name changes applied. */
export const holdingKey = (symbol: string) => normalizeTicker(symbol).toUpperCase().replace(/-(BE|BZ|SM|ST)$/, '');
export const readOf = (reads: ReadonlyMap<string, HoldingRead>, symbol: string) => reads.get(symbol.toUpperCase()) ?? reads.get(holdingKey(symbol));
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Size from the market value in ₹ Cr: Large ≥ 20,000 · Mid ≥ 5,000 · Small ≥ 1,000 · Micro below (the site's own bands). '' = not known. */
export const sizeOf = (mcCr: number | null | undefined): string => capBucketFor(mcCr)?.label ?? '';
/** The US bands in $ million: Large ≥ 10,000 · Mid ≥ 2,000 · Small ≥ 300 · Micro below. */
export const sizeOfUs = (mc: number | null | undefined): string => !fin(mc) || mc <= 0 ? '' : mc >= 10_000 ? 'Large' : mc >= 2_000 ? 'Mid' : mc >= 300 ? 'Small' : 'Micro';

export function stageText(r: Pick<HoldingRead, 'stage' | 'health' | 'weeks'> | null | undefined): { text: string; tone: 'good' | 'warn' | 'bad' | 'none' } {
  if (!r || !fin(r.stage)) return { text: '—', tone: 'none' };
  const w = fin(r.weeks) ? ` · ${r.weeks} wk` : '';
  if (r.stage === 2) return r.health === 0 ? { text: `Stage 2 weakening${w}`, tone: 'warn' } : { text: `Stage 2${w}`, tone: 'good' };
  if (r.stage === 4) return { text: `Stage 4${w}`, tone: 'bad' };
  if (r.stage === 3) return { text: `Stage 3${w}`, tone: 'warn' };
  return { text: `Stage 1${w}`, tone: 'none' };
}

/** The sell rule in a few words, and how far the last completed close is from the line it watches. */
export function lineText(x: ExitBit | null | undefined): { text: string; tone: 'good' | 'warn' | 'bad' | 'none' } {
  if (!x) return { text: '—', tone: 'none' };
  const d = fin(x.vsLinePct) ? `${x.vsLinePct > 0 ? '+' : ''}${x.vsLinePct.toFixed(1)}% vs ${x.ref === 'EMA50' ? '50' : '200'}-day` : '';
  if (x.status === 'EXIT') return { text: `Sell signal${d ? ` · ${d}` : ''}`, tone: 'bad' };
  if (fin(x.vsLinePct) && x.vsLinePct < 0) return { text: `Under its line${d ? ` · ${d}` : ''}`, tone: 'warn' };
  if (fin(x.vsLinePct) && x.vsLinePct <= 3) return { text: `Near its line · ${d}`, tone: 'warn' };
  return { text: d || '—', tone: d ? 'good' : 'none' };
}

export interface Need { symbol: string; why: string; value: number; rank: number }
/** One line per holding that needs a look, worst first, biggest money first inside a group. */
export function needs(rows: readonly HealthRow[], reads: ReadonlyMap<string, HoldingRead>, bigPct = 20): Need[] {
  const out: Need[] = [], loaded = rows.some((r) => r.cmp > 0); // no price at all = prices have not arrived, not a fault of each name
  for (const r of rows) {
    if (isCashFund(r.symbol)) continue; // a liquid fund is parked cash: no sell line, no stage
    const h = readOf(reads, r.symbol), x = h?.exit;
    if (!(r.cmp > 0) && x?.status !== 'EXIT') { if (loaded) out.push({ symbol: r.symbol, why: 'No price found, so it is missing from the totals', value: r.currentValue, rank: 1 }); continue; }
    const push = (rank: number, why: string) => out.push({ symbol: r.symbol, why, value: r.currentValue, rank });
    if (x?.status === 'EXIT') push(0, `Your sell rule gave a signal${x.exitDate ? ` on ${x.exitDate}` : ''}${h?.stage === 4 ? '; also in Stage 4' : ''}`);
    else if (h?.stage === 4) push(2, x ? 'In Stage 4 (long decline), no sell signal from your rule' : 'In Stage 4 (long decline), sell rule unavailable');
    else if (x && fin(x.vsLinePct) && x.vsLinePct < 0) push(2, `Closed ${Math.abs(x.vsLinePct).toFixed(1)}% under its ${x.ref === 'EMA50' ? '50' : '200'}-day line${x.count ? ` (${x.count} of 3 closes)` : ''}`);
    else if (h?.stage === 2 && h.health === 0) push(3, 'Stage 2 is weakening');
    else if (r.weight >= bigPct) push(4, `${r.weight.toFixed(0)}% of the book in one name`);
  }
  return out.sort((a, b) => a.rank - b.rank || b.value - a.value);
}

/** What the book would lose if every holding fell to the line its sell rule watches (names already under it count as 0; unknown lines are named). */
export function openRisk(rows: readonly HealthRow[], reads: ReadonlyMap<string, HoldingRead>): { amount: number; pct: number; known: number; unknown: string[] } | null {
  let amount = 0, value = 0, known = 0; const unknown: string[] = [];
  for (const r of rows) {
    if (!(r.cmp > 0)) continue;
    if (isCashFund(r.symbol)) { value += r.currentValue; continue; }
    const line = readOf(reads, r.symbol)?.exit?.line;
    if (!fin(line) || line <= 0) { unknown.push(r.symbol); continue; }
    known++; value += r.currentValue; amount += r.currentValue * Math.max(0, 1 - line / r.cmp);
  }
  return known && value > 0 ? { amount, pct: (amount / value) * 100, known, unknown } : null;
}

export type DriverRow = HealthRow & {
  sector?:string; dayPnl?:number|null; dayKnown?:boolean; quantity?:number; stale?:boolean; staleEOD?:boolean; quoteTime?:string|null;
};
const priced = (r: DriverRow) => fin(r.cmp) && r.cmp > 0 && fin(r.currentValue);
export function bookDrivers(rows: readonly DriverRow[]) {
  const values = rows.filter(priced);
  const drivers = values.filter((r):r is DriverRow & {dayPnl:number} => fin(r.dayPnl) && r.dayKnown !== false)
    .sort((a,b)=>Math.abs(b.dayPnl)-Math.abs(a.dayPnl));
  const dates=new Set(drivers.map(r=>r.quoteTime&&Number.isFinite(Date.parse(r.quoteTime))?
    new Date(Date.parse(r.quoteTime)+19800000).toISOString().slice(0,10):null));
  // Older closes can coexist with live quotes. Never call that a single day.
  const mixed=dates.size>1;
  return {drivers, mixed, priced:values.length, net:!mixed&&drivers.length ? drivers.reduce((sum,r)=>sum+r.dayPnl,0) : null};
}

/** Apply the shock once per position, even for an overlapping sector and symbol. */
export function priceScenario(rows: readonly DriverRow[], pct: number, sectors:readonly string[], symbols:readonly string[]) {
  if (!fin(pct) || pct < -100 || pct > 100) return null;
  const affected = rows.filter(r=>priced(r) && !isCashFund(r.symbol) &&
    ((!sectors.length && !symbols.length) || symbols.includes(r.symbol) || (r.sector && sectors.includes(r.sector))));
  if (!affected.length) return null;
  const base = affected.reduce((sum,r)=>sum+r.currentValue,0);
  return {base,delta:base*pct/100,names:affected.map(r=>r.symbol)};
}
