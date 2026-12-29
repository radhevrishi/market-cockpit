// zzz1422 — the owner's US trades (IBKR statement) on file, and what they show: euro cost by buy day and the behaviour mirror.
// Free daily prices, no AI. Worked out in the background and kept; Home only reads it.
import { kvDel, kvGet, kvSetDurable, kvSetNX } from '../kv';
import { getDailySeries, type DailySeries } from '../chart-data';
import { yieldToServer } from '../screener/yield';
import { behaviour, BEHAVIOUR_VERSION, type Behaviour, type EuroLot } from '../tradebook/behaviour';
import { buildLedger, closedByYear, isoDay, windowReturn, type ClosedYear, type Split, type Trade, type WindowReturn } from '../tradebook/core';
import type { ExitBar } from '../exit-rule';
import { US_BOOK_OWNER } from '../us-book-store';
import { mergeUsTrades, parseUsTrades, tradesFitPrices } from './trades';

const KEY = `us-book:trades:v1:${US_BOOK_OWNER}`, RESULT = `us-book:trades-result:v1:${US_BOOK_OWNER}`, LOCK = `us-book:trades-lock:v1:${US_BOOK_OWNER}`;
interface Store { trades: Trade[]; updatedAt: string }
export interface UsTradesResult { of: string; at: string; v: number; behaviour: Behaviour; lots: EuroLot[]; left: string[] }

export async function usTradesInfo() {
  const s = await kvGet<Store>(KEY); if (!s?.trades?.length) return null;
  return { count: s.trades.length, from: s.trades[0].date, to: s.trades[s.trades.length - 1].date, updatedAt: s.updatedAt };
}
export async function saveUsTrades(text: string) {
  const read = parseUsTrades(text); if (!read.trades.length) return { ...read, trades: undefined, count: 0, added: 0, total: 0 };
  const old = await kvGet<Store>(KEY), m = mergeUsTrades(old?.trades ?? [], read.trades);
  if (m.added) { const s: Store = { trades: m.trades, updatedAt: new Date().toISOString() }; await kvSetDurable(KEY, s); if ((await kvGet<Store>(KEY))?.updatedAt !== s.updatedAt) throw new Error('the trades were not saved, try again'); void work(s).catch(warn); }
  return { ...read, trades: undefined, count: read.trades.length, added: m.added, total: m.trades.length };
}
export async function clearUsTrades() { await kvDel(KEY); await kvDel(RESULT); }
const warn = (e: any) => console.warn('[us-trades]', e?.message || e);

/** Trades on file as a ledger with their price histories (companies whose prices do not fit are left out by name). */
async function readLedger(s: Store) {
    const syms = [...new Set(s.trades.map((t) => t.symbol))], px = new Map<string, DailySeries>(); let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (i < syms.length) { const x = syms[i++], d = await getDailySeries('US', x, '5y').catch(() => null); if (d?.bars?.length) px.set(x, d); } }));
    if (px.size < syms.length / 2) throw new Error('most price histories could not be read');   // a source outage: try again on the next visit
    const bench = await getDailySeries('US', 'IWM', '5y').catch(() => null); if (!bench?.bars?.length) throw new Error('index prices could not be read');
    const closes = (b: readonly { t: number; c: number }[]) => { const m = new Map(b.map((x) => [isoDay(x.t), x.c])); return (d: string) => m.get(d) ?? null; };
    // a company whose trade prices do not fit the price history (split not known, ticker reused) is left out, never guessed
    const splits = new Map<string, Split[] | undefined>(), left: string[] = [];
    for (const x of syms) { const d = px.get(x); if (d && tradesFitPrices(s.trades.filter((t) => t.symbol === x), closes(d.bars), d.splits)) splits.set(x, d.splits); else left.push(x); }
    const trades = s.trades.filter((t) => splits.has(t.symbol));
    return { l: buildLedger(trades, (k) => splits.get(k), undefined, true), trades, px, left, at: closes(bench.bars), closes };
}
/** zzz1485 — one calendar year of the US trades: money-weighted return, the same money in the size index, closed positions. */
export async function usYear(year: string): Promise<{ w: WindowReturn; closed: ClosedYear | null; from: string; last: string; left: string[] } | null> {
  const s = await kvGet<Store>(KEY); if (!s?.trades?.length) return null;
  const { l, px, at, left, closes } = await readLedger(s), DAY = 86_400_000, first = Date.parse(`${s.trades[0].date}T00:00:00Z`), from = Math.max(first, Date.parse(`${year}-01-01T00:00:00Z`)), to = Math.min(Date.now(), Date.parse(`${year}-12-31T00:00:00Z`));
  const by = new Map([...px].map(([k, d]) => [k, closes(d.bars)])), back = (f: ((d: string) => number | null) | undefined, t: number) => { if (f) for (let i = 0; i < 8; i++) { const v = f(isoDay(t - i * DAY)); if (v) return v; } return null; };
  return { w: windowReturn(l, year, from, to, (k, t) => back(by.get(k), t), (t) => back(at, t)), closed: closedByYear(l.realized)[year] ?? null, from: isoDay(from), last: s.trades[s.trades.length - 1].date, left };
}

async function work(s: Store) {
  if (!(await kvSetNX(LOCK, s.updatedAt, 600).catch(() => false))) return;
  try {
    const { l, trades, px, at, left } = await readLedger(s);
    const b = await behaviour(l, trades, (k) => px.get(k)?.bars as ExitBar[] | undefined, (t) => at(isoDay(t)), (_k, sym) => sym, new Date().toISOString(), yieldToServer);
    const lots = l.positions.flatMap((p) => p.lots.filter((x) => x.qty > 0 && x.px > 0).map((x) => ({ symbol: p.symbol, date: x.date, qty: x.qty, px: x.px })));
    const now = await kvGet<Store>(KEY); if (!now) return;   // cleared meanwhile
    await kvSetDurable(RESULT, { of: s.updatedAt, at: b.at, v: BEHAVIOUR_VERSION, behaviour: b, lots, left } satisfies UsTradesResult);
  } finally { await kvDel(LOCK).catch(() => undefined); }
}
/** The stored result; refreshed in the background when trades were added or it is a week old. */
export async function usTradesResult(): Promise<{ result: UsTradesResult | null; pending: boolean; has: boolean }> {
  const s = await kvGet<Store>(KEY); if (!s?.trades?.length) return { result: null, pending: false, has: false };
  const r = await kvGet<UsTradesResult>(RESULT), old = !r || r.of !== s.updatedAt || r.v !== BEHAVIOUR_VERSION || Date.now() - Date.parse(r.at) > 7 * 86_400_000;
  if (old) void work(s).catch(warn);
  return { result: r?.of === s.updatedAt ? r : null, pending: old, has: true };
}
