// zzz1341 — the whole-market "Next Cupid" scan (owner, 8 Dec 2026: "add one batch job to see any next Cupid is there").
// Not only the Transformational Gainers board: every small / mid company in our stock screener (India ₹200–15,000 Cr, USA
// $100M–4B, traded ≥ ₹1 Cr / $2M a day, still growing) is read with the same Next Cupid rules, using its stored screener.in page
// (India), guidance points, capex news, official headlines and any board events. The best are stored for the page, and new
// strong names (score ≥ 75, 65+ with demand and capacity converging, or up 15+ after a new quarter) are sent to the owner once. No AI. Server-only.
import type { TgMarket } from './core';
import { nextCupidOf, type NextCupid } from './next-cupid';

export const CUPID_SCAN_KEY = (m: TgMarket) => `next-cupid:v1:scan:${m}`;
export const CUPID_ALERT_MIN = 75;
/** zzz1341d — with the evidence our data holds, the strongest real names read in the 60s: 65+ with demand AND capacity converging also alerts */
export const CUPID_ALERT_CONVERGING = 65;
const KEEP = 80;

export interface CupidScanRow {
  t: string; n: string; mc: number | null; ind: string | null; score: number; verdict: string; proof: NextCupid['proof']['state']; proofWhy: string;
  engines: number; converging: boolean; quarter: string | null; demand: string[]; supply: string[]; reasons: string[]; caps: string[];
  traits: Array<{ id: string; state: string; points: number; weight: number; why: string }>;
  prev: { q: string | null; s: number } | null;   // the read stored by the previous scan (a new quarter → a new point)
  onBoard: boolean;
}
export interface CupidScan { v: number; market: TgMarket; at: string; scanned: number; universe: number; rows: CupidScanRow[]; notes: string[] }

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export async function runNextCupidScan(m: TgMarket, log: (s: string) => void = () => {}): Promise<CupidScan> {
  const notes: string[] = [];
  const { getSnapshot } = await import('../screener/snapshot-cache');
  const snap: any = await getSnapshot(m);
  const rows: any[] = snap?.rows || [];
  const lo = m === 'IN' ? 200 : 100, hi = m === 'IN' ? 15_000 : 4_000, liq = m === 'IN' ? 1 : 2;
  const uni = rows.filter((r) => r?.t && fin(r.mc) && r.mc >= lo && r.mc <= hi && (!fin(r['adv$']) || r['adv$'] >= liq)
    && ((fin(r.revQYoY) && r.revQYoY >= 10) || (fin(r.revTTMYoY) && r.revTTMYoY >= 10)));
  const tickers = uni.map((r) => String(r.t).toUpperCase());
  notes.push(`${tickers.length} of ${rows.length} companies: ${m === 'IN' ? '₹200–15,000 Cr' : '$100M–4B'}, traded ≥ ${m === 'IN' ? '₹1 Cr' : '$2M'} a day, sales growing 10%+`);
  const { loadReviewed } = await import('./reviewed');
  const board = await loadReviewed(67, m).catch(() => []);
  const onBoard = new Set(board.map((x) => x.ticker));
  const { scanInputs } = await import('./next-pgel-server');
  const { kvGet, kvSet } = await import('../kv');
  const prior = await kvGet<CupidScan>(CUPID_SCAN_KEY(m)).catch(() => null);
  const priorBy = new Map((prior?.rows || []).map((r) => [r.t, r]));
  const out: CupidScanRow[] = [];
  for (let i = 0; i < tickers.length; i += 400) {
    const chunk = tickers.slice(i, i + 400);
    const ins = await scanInputs(m, chunk, board);
    for (const { input, snap: s } of ins) {
      try {
        const r = nextCupidOf(input);
        if (r.na || r.score < 45) continue;
        const t = input.base.ticker, p = priorBy.get(t);
        out.push({
          t, n: s?.n || input.base.company, mc: input.base.marketCap, ind: s?.ind ?? input.base.industry, score: r.score, verdict: r.verdict, proof: r.proof.state, proofWhy: r.proof.why,
          engines: r.engines, converging: r.converging, quarter: r.quarter, demand: r.demand, supply: r.supply, reasons: r.reasons.slice(0, 6), caps: r.caps,
          traits: r.traits.map((x) => ({ id: x.id, state: x.state, points: x.points, weight: x.weight, why: x.why.slice(0, 200) })),
          prev: p ? (p.quarter !== r.quarter ? { q: p.quarter, s: p.score } : p.prev) : null, onBoard: onBoard.has(t),
        });
      } catch { /* that company is skipped */ }
    }
    log(`next cupid ${m}: ${Math.min(i + 400, tickers.length)}/${tickers.length} read`);
  }
  out.sort((a, b) => b.score - a.score || b.engines - a.engines);
  const kept = out.slice(0, KEEP);
  const res: CupidScan = { v: 1, market: m, at: new Date().toISOString(), scanned: tickers.length, universe: rows.length, rows: kept, notes };
  await kvSet(CUPID_SCAN_KEY(m), res, 30 * 86_400).catch(() => null);
  // alert: strong names the owner has not been sent for this quarter
  try {
    const strong = kept.filter((r) => r.score >= CUPID_ALERT_MIN || (r.converging && r.score >= CUPID_ALERT_CONVERGING) || (r.prev && r.score - r.prev.s >= 15 && r.score >= 60));
    if (strong.length) {
      const { notifyOwnerOnceMany } = await import('../owner-notify');
      const byKey = new Map(strong.map((r) => [`next-cupid:${m}:${r.t}:${r.quarter || 'na'}`, r]));
      await notifyOwnerOnceMany([...byKey.keys()], (fresh) => {
        const list = fresh.map((k) => byKey.get(k)!).filter(Boolean);
        if (!list.length) return null;
        const lines = list.slice(0, 10).map((r) => `• ${r.t} (${r.n}) — Next Cupid ${r.score}${r.prev ? ` (was ${r.prev.s} after ${r.prev.q})` : ''} · ${r.engines} engines${r.converging ? ' converging' : ''} · ${r.proofWhy}`);
        return { topic: 'ALERTS', kind: 'cupid', subject: `Next Cupid scan (${m === 'IN' ? 'India' : 'USA'}): ${list.length} new strong read${list.length === 1 ? '' : 's'}`, text: `${lines.join('\n')}\n\nOpen: /transformational-gainers?cupid=1\nRules only — research before acting.` } as any;
      });
    }
  } catch (e: any) { notes.push(`alert not sent: ${String(e?.message || e).slice(0, 80)}`); }
  return res;
}

export async function nextCupidScanJob(ctx: { log: (m: string) => void }, m: TgMarket): Promise<{ ok: boolean; status: number; error?: string | null }> {
  try {
    const r = await runNextCupidScan(m, ctx.log);
    ctx.log(`next cupid ${m}: ${r.scanned} read, ${r.rows.length} kept, top ${r.rows.slice(0, 5).map((x) => `${x.t} ${x.score}`).join(', ')}`);
    return { ok: true, status: 200 };
  } catch (e: any) { return { ok: false, status: 500, error: String(e?.message || e).slice(0, 200) }; }
}
