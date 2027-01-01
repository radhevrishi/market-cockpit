// zzz1169 — the stored rows as the board shows them: each passes today's review (lib/transformational/core reviewItem) with the
// stock screener's figures and industry. Used by the board and by the AI read, so the AI sees the same clean facts. Server-only.
import { reviewItem, usQualityGate, type SnapFacts, type TgItem, type TgMarket } from './core';
import { loadItems } from './store';
import { yieldToServer } from '../screener/yield';

async function snapFacts(market: TgMarket, tickers: ReadonlySet<string>): Promise<Map<string, SnapFacts>> {
  const m = new Map<string, SnapFacts>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { getSnapshot } = await import('../screener/snapshot-cache');
    const snap: any = await Promise.race([getSnapshot(market), new Promise((r) => { timer = setTimeout(() => r(null), 4_000); })]);
    for (const r of (snap?.rows || [])) if (r?.t && tickers.has(String(r.t).toUpperCase())) m.set(String(r.t).toUpperCase(), { revQYoY: r.revQYoY ?? null, epsQYoY: r.epsQYoY ?? null, q: r.q ?? null, ind: r.ind ?? null, sec: r.sec ?? null, ps: r.ps ?? null, pe: r.pe ?? null, de: r.de ?? null, px: r.px ?? null, avgVol10: r.avgVol10 ?? null, avgVol30: r.avgVol30 ?? null, exch: r.exch ?? null, nmTTM: r.nmTTM ?? null, revAYoY: r.revAYoY ?? null });
  } catch { /* figures from the event only */ }
  finally { clearTimeout(timer); }
  return m;
}

export async function loadReviewed(days: number, market?: TgMarket, tickers?: ReadonlySet<string>): Promise<TgItem[]> {
  const raw = await loadItems(days, market, tickers);
  const mk = [...new Set(raw.map((x) => x.market))];
  const symbols = new Set(raw.map(x => x.ticker));
  const snaps = new Map<TgMarket, Map<string, SnapFacts>>(await Promise.all(mk.map(async (m) => [m, await snapFacts(m, symbols)] as const)));
  // A full board reviews up to 3,000 filings. Let other Home requests run
  // between slices without changing the order used to break ranking ties.
  const out: TgItem[] = [];
  let until = performance.now() + 8;
  for (const x of raw) {
    if (performance.now() >= until) {
      await yieldToServer();
      until = performance.now() + 8;
    }
    const sf = snaps.get(x.market)?.get(x.ticker) || null;
    const r = reviewItem(x, sf);
    if (r) out.push(r.market === 'US' ? { ...r, usGate: usQualityGate(r as any, sf) } : r);
  }
  return out;
}
