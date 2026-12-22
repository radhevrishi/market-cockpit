// zzz1416 — BEHAVIOUR MIRROR: what the owner's own trades say about his habits. Pure. India only (the US account sends positions, not
// trades). Every question uses only prices known on that day. Quantities and prices are in today's share units.
import { exitRule, type ExitBar } from '../exit-rule';
import { dayMs, isCashFund, isoDay, qtyAt, type Ledger, type Trade } from './core';
import { medianOf } from '../signal-stats';

export const BEHAVIOUR_VERSION = 1;
export const RUN_PCT = 20, RUN_SESSIONS = 5, GRACE_SESSIONS = 3, LOOK = 20;
export interface SignalCase { symbol: string; date: string; price: number; qty: number; kept: boolean; /** % move over the next 20 sessions */ after: number | null; /** ₹ won (+) or lost (−) on the shares kept through those 20 sessions */ amount: number | null }
export interface Group { n: number; mid: number | null; beat: number | null }
export interface Behaviour {
  v: number; at: string; from: string | null; to: string | null;
  signals: { kept: { n: number; done: number; mid: number | null; amount: number; worse: number | null }; sold: { n: number; done: number; mid: number | null }; worst: SignalCase[]; best: SignalCase[] };
  chase: { after: Group; other: Group };          // buys after a 20% run against all other buys, points against the index after 20 sessions
  hold: { winners: { n: number; days: number | null; pct: number | null }; losers: { n: number; days: number | null; pct: number | null }; winShare: number | null };
  unread: number;
}
const r1 = (v: number) => Math.round(v * 10) / 10;

export async function behaviour(l: Ledger, trades: readonly Trade[], barsOf: (key: string) => readonly ExitBar[] | undefined, benchAt: (t: number) => number | null, nameOf: (key: string, sym: string) => string, at: string, pause: () => Promise<unknown> = async () => {}): Promise<Behaviour> {
  const cases: SignalCase[] = [], chase: number[] = [], other: number[] = []; let unread = 0;
  const buys = new Map<string, Set<string>>();
  for (const t of trades) if (t.side === 'buy') { const s = buys.get(t.isin) ?? new Set<string>(); s.add(t.date); buys.set(t.isin, s); }
  for (const [key, sym] of l.symbolOf) {
    await pause();
    const symbol = nameOf(key, sym); if (isCashFund(symbol)) continue;
    const bars = barsOf(key); if (!bars || bars.length < 60) { unread++; continue; }
    const idx = new Map(bars.map((b, i) => [isoDay(b.t), i]));
    for (const e of exitRule([...bars]).history) {
      const i = idx.get(e.date); if (i == null) continue;
      const had = qtyAt(l, key, dayMs(e.date)); if (!(had > 0)) continue;
      const g = bars[i + GRACE_SESSIONS]; if (!g) continue;   // too fresh to say if it was followed
      const left = Math.min(had, qtyAt(l, key, dayMs(isoDay(g.t)))), z = bars[i + LOOK], after = z ? (z.c / bars[i].c - 1) * 100 : null;
      // the shares kept are followed to the day they were sold, or 20 sessions, whichever is first
      let amount: number | null = null;
      if (z) { amount = 0; let q = left, px = bars[i].c; for (let k = i + 1; k <= i + LOOK && q > 0; k++) { amount += q * (bars[k].c - px); px = bars[k].c; if (k > i + GRACE_SESSIONS) q = Math.min(q, qtyAt(l, key, dayMs(isoDay(bars[k].t)))); } }
      cases.push({ symbol, date: e.date, price: bars[i].c, qty: left, kept: left >= had / 2, after: after == null ? null : r1(after), amount: amount == null ? null : Math.round(amount) });
    }
    for (const d of buys.get(key) ?? []) {
      const i = idx.get(d); if (i == null || i < RUN_SESSIONS + 1) continue;
      const z = bars[i + LOOK], a = benchAt(bars[i].t), b = z ? benchAt(z.t) : null; if (!z || !a || !b) continue;
      (bars[i - 1].c / bars[i - 1 - RUN_SESSIONS].c - 1 >= RUN_PCT / 100 ? chase : other).push((z.c / bars[i].c - b / a) * 100);
    }
  }
  const grp = (a: number[]): Group => ({ n: a.length, mid: a.length ? r1(medianOf(a)!) : null, beat: a.length ? Math.round((100 * a.filter((x) => x > 0).length) / a.length) : null });
  const kept = cases.filter((c) => c.kept), sold = cases.filter((c) => !c.kept), kd = kept.filter((c) => c.after != null), sd = sold.filter((c) => c.after != null);
  const byAmt = [...kd].sort((a, b) => a.amount! - b.amount!);
  // one closed position per company and sell day; same-day round trips are not holding decisions
  const closed = new Map<string, { pnl: number; cost: number; dq: number; q: number }>();
  for (const r of l.realized) { if (r.kind === 'INTRADAY' || r.demerged || isCashFund(nameOf(r.isin, r.symbol))) continue; const k = `${r.isin}|${r.sellDate}`, x = closed.get(k) ?? { pnl: 0, cost: 0, dq: 0, q: 0 }; x.pnl += r.pnl; x.cost += r.qty * r.buyPx; x.dq += r.days * r.qty; x.q += r.qty; closed.set(k, x); }
  const side = (f: (p: number) => boolean) => { const a = [...closed.values()].filter((x) => x.cost > 0 && f(x.pnl)); return { n: a.length, days: a.length ? Math.round(medianOf(a.map((x) => x.dq / x.q))!) : null, pct: a.length ? r1(medianOf(a.map((x) => (x.pnl / x.cost) * 100))!) : null }; };
  const winners = side((p) => p > 0), losers = side((p) => p < 0);
  return { v: BEHAVIOUR_VERSION, at, from: l.firstDate, to: l.lastDate, unread,
    signals: { kept: { n: kept.length, done: kd.length, mid: kd.length ? r1(medianOf(kd.map((c) => c.after!))!) : null, amount: kd.reduce((a, c) => a + c.amount!, 0), worse: kd.length ? Math.round((100 * kd.filter((c) => c.after! < 0).length) / kd.length) : null },
      sold: { n: sold.length, done: sd.length, mid: sd.length ? r1(medianOf(sd.map((c) => c.after!))!) : null }, worst: byAmt.filter((c) => c.amount! < 0).slice(0, 5), best: byAmt.filter((c) => c.amount! > 0).slice(-3).reverse() },
    chase: { after: grp(chase), other: grp(other) }, hold: { winners, losers, winShare: winners.n + losers.n ? Math.round((100 * winners.n) / (winners.n + losers.n)) : null } };
}

// ── euro cost at the rate of each buy date ──
export interface EuroLot { symbol: string; date: string; qty: number; px: number }
export interface EuroGain { symbol: string; costEur: number; costEurToday: number; lots: number }
/** Cost of the shares still held (oldest sold first) in euros at the rate of each buy day; `costEurToday` = the same rupees at today's rate. */
export function euroCosts(lots: readonly EuroLot[], fxAt: (day: string) => number | null, fxNow: number): { by: Record<string, EuroGain>; missing: string[] } {
  const by: Record<string, EuroGain> = {}, bad = new Set<string>();
  for (const x of lots) { const f = fxAt(x.date); if (!f) { bad.add(x.symbol); continue; } const g = (by[x.symbol] ??= { symbol: x.symbol, costEur: 0, costEurToday: 0, lots: 0 }); g.costEur += (x.qty * x.px) / f; g.costEurToday += (x.qty * x.px) / fxNow; g.lots++; }
  for (const s of bad) delete by[s];   // a holding with one unread day has no cost at all, never half of it
  return { by, missing: [...bad] };
}
