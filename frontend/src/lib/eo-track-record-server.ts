// zzz1364 — builds the India earnings track record (lib/eo-track-record.ts) from the graded sessions and NSE's daily files.
// Run by the app job `eo-track-record` after the India close; the page reads the stored result.
import { kvGet, kvSet } from './kv';
import { gradedIndex } from './graded-session-index';
import { bhavDayRatios } from './nse-bhavcopy';
import { trackRecord, type TrEvent, type TrSession, type TrSummary, TR_TIERS } from './eo-track-record';
import { yieldToServer } from './screener/yield';

export const TR_KEY = 'eo-track:v1:IN';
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
    const r = await bhavDayRatios(d);
    if (r == null) { daysMissing.push(d); continue; }
    if (Object.keys(r).length) sessions.push({ d, r });
    await yieldToServer();
  }
  const sum = trackRecord(events, sessions);
  const out: TrStored = { ...sum, at: new Date().toISOString(), unreadSessions: g.unread.length, daysMissing: daysMissing.slice(0, 20) };
  await kvSet(TR_KEY, out, 30 * 86400).catch(() => null);
  return out;
}

export async function readTrackRecordIn(): Promise<TrStored | null> {
  try { return await kvGet<TrStored>(TR_KEY); } catch { return null; }
}
