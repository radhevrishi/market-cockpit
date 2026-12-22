// zzz1416 — POST /api/v1/portfolio/home-decisions { holdings: { IN: [], US: [] } } → what Home needs to judge its own signals and the owner's
// habits: the signal scorecard, the sell-rule record, the behaviour mirror (own trades), euro cost at the buy-date rate, the calm / stormy
// test and links a document states. Stored records and free daily prices, no AI. Owner only (protected prefix).
import { NextRequest, NextResponse } from 'next/server';
import { kvGet, kvSetNX } from '@/lib/kv';
import { SELL_HISTORY_KV, type SxSummary } from '@/lib/screener/sell-history';
import { STRONG_HISTORY_KV, type ShSummary } from '@/lib/screener/strong-history';
import { readTrackRecord } from '@/lib/eo-track-record-server';
import { TRACK_KV, type BoardTrack } from '@/lib/transformational/track';
import { readScoreHistory } from '@/lib/command-center/score-history-server';
import { docLinks, scoreRows } from '@/lib/signal-scorecard';
import { tradebookAnalytics } from '@/lib/tradebook/server';
import { usTradesResult } from '@/lib/us-book/trades-server';
import { euroCosts } from '@/lib/tradebook/behaviour';
import { dailyHistory } from '@/lib/theme-cycle/server';
import { fxDates } from '@/lib/home-risk';
import { regimeTest, type RegimeTest } from '@/lib/regime-model';
import { readTextStore } from '@/lib/ai-screeners/text-store';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { yieldToServer } from '@/lib/screener/yield';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
type Mk = 'IN' | 'US';
const MK = ['IN', 'US'] as const;
const DAY = 86_400_000;

let regime: { at: number; v: Record<Mk, RegimeTest | null> } | null = null;
async function regimes() {
  if (regime && Date.now() - regime.at < DAY && regime.v.IN && regime.v.US) return regime.v;
  const v = { IN: null, US: null } as Record<Mk, RegimeTest | null>;
  for (const m of MK) { const h = await dailyHistory(m === 'IN' ? '^NSEI' : '^GSPC', Date.UTC(m === 'IN' ? 2007 : 2000, 8, 17) / 1000).catch(() => null); if (h) { await yieldToServer(); v[m] = regimeTest(h); } }
  regime = { at: Date.now(), v };
  return v;
}
let score: { at: number; v: any } | null = null;
async function scorecard() {
  if (score && Date.now() - score.at < 30 * 60_000) return score.v;
  const per = async <T,>(f: (m: Mk) => Promise<T | null>) => Object.fromEntries(await Promise.all(MK.map(async (m) => [m, await f(m).catch(() => null)]))) as Record<Mk, T | null>;
  const [sell, strong, grades, board, buy] = await Promise.all([
    per((m) => kvGet<SxSummary>(SELL_HISTORY_KV(m))), per((m) => kvGet<ShSummary>(STRONG_HISTORY_KV(m))), per((m) => readTrackRecord(m)), kvGet<BoardTrack>(TRACK_KV).catch(() => null),
    per(async (m) => { const h: any = await readScoreHistory(m), o = (g: string) => h?.outcomes?.find((x: any) => x.grade === g && x.horizon === 5) ?? null, a = o('A'), d = o('D'); return a?.known ? { days: a.days ?? h.capturedDays, from: h.from, to: h.to, a: { n: a.known, excess: a.excess ?? null, beat: a.beat ?? null }, d: d ? { excess: d.excess ?? null } : null } : null; }),
  ]);
  const v = { rows: scoreRows({ sell, strong, grades, board, buy }), sell };
  if (v.rows.length) score = { at: Date.now(), v };
  return v;
}
/** The stored tradebook result; worked out again in the background when it is from before zzz1416 or a week old. */
async function mirror() {
  const t = await tradebookAnalytics(false);
  if (!t.ok) return { behaviour: null, lots: null, pending: false };
  const old = !t.behaviour || !t.openLots || t.stale || Date.now() - Date.parse(t.behaviour.at) > 7 * DAY;
  if (old && await kvSetNX('home-decisions:tradebook:v1', 1, 3 * 3600).catch(() => false)) void tradebookAnalytics(true).catch((e) => console.warn('[home-decisions] tradebook', e?.message || e));
  return { behaviour: t.behaviour ?? null, lots: t.openLots ?? null, pending: old };
}
async function euroCost(lots: Awaited<ReturnType<typeof mirror>>['lots'], pair = 'EURINR=X') {
  if (!lots?.length) return null;
  // at least 500 days: the reader refuses a series under 200 sessions, so a book bought this year got no rates at all
  const from = Math.floor(Math.min(Date.parse(lots.reduce((a, x) => (x.date < a ? x.date : a), '9999')) - 10 * DAY, Date.now() - 500 * DAY) / 1000);
  const h = fxDates(await dailyHistory(pair, from).catch(() => null)); if (!h?.c.length) return null;
  const at = (d: string) => { let lo = 0, hi = h.d.length; while (lo < hi) { const k = (lo + hi) >> 1; if (h.d[k] <= d) lo = k + 1; else hi = k; } const i = lo - 1; return i >= 0 && Date.parse(d) - Date.parse(h.d[i]) <= 7 * DAY ? h.c[i] : null; };
  const qty: Record<string, number> = {}; for (const x of lots) qty[x.symbol] = (qty[x.symbol] ?? 0) + x.qty;
  return { ...euroCosts(lots, at, h.c[h.c.length - 1]), qty, rate: h.c[h.c.length - 1] };
}
async function links(held: Record<Mk, string[]>) {
  const out: any[] = [];
  for (const m of MK) {
    if (!held[m].length) continue;
    const [store, snap] = await Promise.all([readTextStore(m), getSnapshot(m).catch(() => null)]);
    if (!store || !snap?.rows?.length) continue;
    const names = new Map(snap.rows.map((r: any) => [String(r.t).toUpperCase(), String(r.n || '')]));
    const all = Object.entries(store.by);
    for (let i = 0; i < all.length; i += 150) { out.push(...docLinks(Object.fromEntries(all.slice(i, i + 150)), names, new Set(held[m])).map((x) => ({ ...x, market: m }))); await yieldToServer(); }
  }
  return out;
}
const linkMemo = new Map<string, { at: number; v: any[] }>();

export async function POST(req: NextRequest) {
  const b: any = await req.json().catch(() => null);
  const held = Object.fromEntries(MK.map((m) => [m, (Array.isArray(b?.holdings?.[m]) ? b.holdings[m] : []).slice(0, 200).map((x: any) => String(x).toUpperCase().slice(0, 24)).sort()])) as Record<Mk, string[]>;
  const k = MK.map((m) => held[m].join(',')).join('|'), was = linkMemo.get(k);
  const safe = <T,>(p: Promise<T>) => p.catch((e) => { console.warn('[home-decisions]', e?.message || e); return null; });
  const [card, mir, us, reg, lk] = await Promise.all([safe(scorecard()), safe(mirror()), safe(usTradesResult()), safe(regimes()), was && Date.now() - was.at < 6 * 3_600_000 ? was.v : safe(links(held))]);
  if (lk) { if (linkMemo.size > 4) linkMemo.clear(); linkMemo.set(k, was?.v === lk ? was : { at: Date.now(), v: lk }); }
  const [euro, usEuro] = await Promise.all([mir ? safe(euroCost(mir.lots)) : null, us?.result ? safe(euroCost(us.result.lots, 'EURUSD=X')) : null]);
  return NextResponse.json({ ok: true, scorecard: card?.rows ?? null, sell: card?.sell ?? null, behaviour: mir?.behaviour ?? null, pending: mir?.pending ?? false, euro, us: us ? { behaviour: us.result?.behaviour ?? null, left: us.result?.left ?? [], pending: us.pending, has: us.has, euro: usEuro } : null, regime: reg, links: lk }, { headers: { 'Cache-Control': 'private, no-store' } });
}
