// zzz1364 — builds the India earnings track record (lib/eo-track-record.ts) from the graded sessions and NSE's daily files.
// zzz1410: the days come from the screener's stored NSE files. The old reader's address refused this server, stored every older day as
// "exchange closed", and so measured October results from 8 December. An unreadable day is now reported, never taken as a holiday.
// Run by the app job `eo-track-record` after the India close; the page reads the stored result.
import { kvGet, kvSet } from './kv';
import { gradedIndex } from './graded-session-index';
import { nseDayRatios } from './screener/in-build';
import { trackRecord, firstPerQuarter, ratiosFromBars, TR_RULES, type TrEvent, type TrSession, type TrSummary, TR_TIERS } from './eo-track-record';
import { yieldToServer } from './screener/yield';

export const TR_KEY = 'eo-track:v2:IN';
export interface TrStored extends TrSummary { at: string; unreadSessions: number; daysMissing: string[] }

function weekdaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from + 'T12:00:00Z'); t <= Date.parse(to + 'T12:00:00Z'); t += 86_400_000) {
    const d = new Date(t); const w = d.getUTCDay();
    if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export async function buildTrackRecordIn(opts: { budgetMs?: number } = {}): Promise<TrStored> {
  const t0 = Date.now(); const budget = opts.budgetMs ?? 8 * 60_000;
  const g = await gradedIndex();
  const events: TrEvent[] = [];
  for (const r of g.index) {
    if (r.fig === false || !TR_TIERS.includes(r.tier as any) || !r.fd) continue;
    if (/^\d+$/.test(r.t)) continue;   // a BSE code: not on NSE's file
    events.push({ t: r.t, c: r.c, tier: r.tier as any, fd: r.fd.slice(0, 10), mc: r.mc, q: r.q });
  }
  const minFd = events.reduce((m, e) => (e.fd < m ? e.fd : m), new Date().toISOString().slice(0, 10));
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const sessions: TrSession[] = []; const daysMissing: string[] = [];
  for (const d of weekdaysBetween(minFd, today)) {
    if (Date.now() - t0 > budget) { daysMissing.push(d); continue; }
    const r = await nseDayRatios(d);
    if (r == null) { daysMissing.push(d); continue; }
    if (Object.keys(r).length) sessions.push({ d, r });
    await yieldToServer();
  }
  const sum = trackRecord(firstPerQuarter(events), sessions);
  const out: TrStored = { ...sum, at: new Date().toISOString(), unreadSessions: g.unread.length, daysMissing: daysMissing.slice(0, 20) };
  await kvSet(TR_KEY, out, 30 * 86400).catch(() => null);
  return out;
}

export async function readTrackRecord(market: 'IN' | 'US'): Promise<TrStored | null> {
  try { return await kvGet<TrStored>(market === 'US' ? TR_KEY_US : TR_KEY); } catch { return null; }
}

export const TR_KEY_US = 'eo-track:v2:US';
/** zzz1410 — the same record for the USA: every graded result of a company worth $300M or more in the last ~70 sessions, priced from
 *  the free daily bars the charts use. `readDay` returns one session's graded-us answer (saved copies only, nothing is graded). */
export async function buildTrackRecordUs(readDay: (date: string) => Promise<any | null>, opts: { budgetMs?: number } = {}): Promise<TrStored> {
  const t0 = Date.now(), budget = opts.budgetMs ?? 15 * 60_000;
  const today = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - 100 * 86_400_000).toISOString().slice(0, 10);
  const all: TrEvent[] = []; const daysMissing: string[] = [];
  for (const d of weekdaysBetween(from, today)) {
    const p = await readDay(d).catch(() => null);
    if (!p?.by_tier) { daysMissing.push(d); continue; }
    for (const tier of TR_TIERS) for (const r of (p.by_tier[tier] || [])) {
      const mc = Number(r?.market_cap_musd);
      if (r?.ticker && mc >= TR_RULES.US.investable) all.push({ t: String(r.ticker).toUpperCase(), c: r.company, tier, fd: d, mc, q: r.quarter ?? r.period_end ?? null });
    }
  }
  const events = firstPerQuarter(all);
  const { getDailySeries } = await import('./chart-data');
  const byDay = new Map<string, Record<string, number>>();
  const todo = [...new Set([TR_RULES.US.small, TR_RULES.US.big, ...events.map((e) => e.t)])];
  let i = 0, unread = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < todo.length) {
      const t = todo[i++];
      if (Date.now() - t0 > budget) { unread++; continue; }
      const s = await getDailySeries('US', t, '2y').catch(() => null);
      if (!s?.bars?.length) { unread++; continue; }
      for (const [d, r] of ratiosFromBars(s.bars, from)) { let m = byDay.get(d); if (!m) byDay.set(d, m = {}); m[t] = r; }
      await yieldToServer();
    }
  }));
  // a day the index ETF did not trade is not a session
  const sessions: TrSession[] = [...byDay].filter(([, r]) => r[TR_RULES.US.big] != null).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, r]) => ({ d, r }));
  const sum = trackRecord(events, sessions, TR_RULES.US);
  const out: TrStored = { ...sum, at: new Date().toISOString(), unreadSessions: unread, daysMissing: daysMissing.slice(0, 20) };
  if (sum.priced > 0) await kvSet(TR_KEY_US, out, 60 * 86400).catch(() => null);
  return out;
}
