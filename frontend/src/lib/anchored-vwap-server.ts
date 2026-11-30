// zzz1310d — where the Earnings VWAP's results date comes from, server side. Reads what the app already keeps; no new scraping,
// no AI:
//   • Earnings Opportunities — every graded results filing of the last ~100 days (lib/screener/latest-result-server.ts: India =
//     NSE / BSE results filings, USA = SEC 8-K item 2.02 results filings). The filing date; the time of day is not kept.
//   • India: the screener.in results announcement (stock-screener snapshot row `earnD`, combined in in-build.ts).
// A result whose date is blank (a Conviction Beats name without a filing on record) is skipped.
import type { ResultsDate } from './anchored-vwap';

/** Per-company lookup of the latest Earnings Opportunities results date. Never throws: on failure every lookup is null and a note
 *  says so (the Earnings VWAP then falls back to the estimate, labelled). */
export async function resultsDatesFor(market: 'US' | 'IN', universe: ReadonlyArray<{ t: string; n?: string | null }>, notes?: string[]): Promise<(t: string) => ResultsDate | null> {
  try {
    const [{ getResultPayload }, { resultKey }] = await Promise.all([import('./screener/latest-result-server'), import('./screener/latest-result')]);
    const p = await Promise.race([
      getResultPayload(market, async () => universe),
      new Promise<null>((r) => setTimeout(() => r(null), 40_000)),
    ]);
    if (!p?.results) { notes?.push('Earnings VWAP: the Earnings Opportunities results dates could not be read this run — companies without another results date use the estimate (marked)'); return () => null; }
    const idx = p.results;
    return (t: string) => {
      const r = idx[resultKey(t)];
      return r?.d && /^\d{4}-\d{2}-\d{2}/.test(r.d) ? { date: r.d.slice(0, 10), src: 'EO' } : null;
    };
  } catch {
    notes?.push('Earnings VWAP: the Earnings Opportunities results dates could not be read this run');
    return () => null;
  }
}

/** One company's latest results date (for the chart): the Earnings Opportunities filing, and for India also the screener.in
 *  announcement / what the stock-screener snapshot stored. Newest wins. */
export async function resultsDateOne(market: 'US' | 'IN', ticker: string): Promise<{ results: ResultsDate | null; sources: string[] }> {
  const { newestResultsDate } = await import('./anchored-vwap');
  const { getSnapshot } = await import('./screener/snapshot-cache');
  const t = ticker.toUpperCase();
  const snap = await getSnapshot(market).catch(() => null);
  const row: any = snap?.rows.find((r) => String(r.t).toUpperCase() === t) ?? null;
  const list: Array<ResultsDate | null> = [];
  const sources: string[] = [];
  if (row) {
    const iso = (d: unknown) => (typeof d === 'number' && Number.isFinite(d) ? new Date(d * 86_400_000).toISOString().slice(0, 10) : null);
    const r = iso(row.avwapErnR);
    if (r && row.avwapErnSrc && row.avwapErnSrc !== 'est') { list.push({ date: r, src: row.avwapErnSrc }); sources.push('stock-screener snapshot'); }
    const e = iso(row.earnD);
    if (market === 'IN' && e) { list.push({ date: e, src: 'screener.in' }); sources.push('screener.in'); }
  }
  const eo = await resultsDatesFor(market, snap?.rows.map((r) => ({ t: r.t, n: r.n })) ?? [{ t }]);
  const x = eo(t);
  if (x) { list.push(x); sources.push('Earnings Opportunities'); }
  return { results: newestResultsDate(list), sources };
}
