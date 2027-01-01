/** The bulk endpoint reports rupees. Individual NSE quotes report crores. */
type Quote = { ticker?: string; price?: number; marketCap?: number; staleEOD?: boolean };
type Price = { price: number; capCr: number | null };
type Card = { symbol: string; cmp: number | null; mcap: number | null };
type Update = ReadonlyMap<string, Price>;

export function applyPrices<T extends Card>(cards: T[], prices: Update): T[] {
  return cards.map((card) => {
    const next = prices.get(card.symbol);
    return next ? { ...card, cmp: next.price, mcap: next.capCr ?? card.mcap } : card;
  });
}

/** Price enrichment runs independently of the earnings scan. Publish bulk
 * prices immediately and stream small caps two batches at a time. */
export async function earningsPrices(
  symbols: string[],
  signal: AbortSignal,
  update: (prices: Update) => void,
) {
  const missing = new Set(symbols.filter(Boolean));
  if (!missing.size || signal.aborted) return;
  async function load(batch: string[] | null) {
    if (signal.aborted) return;
    const url = batch
      ? '/api/market/quote?symbols=' + batch.map(encodeURIComponent).join(',')
      : '/api/market/quotes?market=india&fields=ticker,price,marketCap,staleEOD';
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, batch ? 5000 : 12000);
    const prices = new Map<string, Price>();
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data?.stocks)) return;
      for (const q of data.stocks as Quote[]) {
        const ticker = q?.ticker;
        if (!ticker || !missing.has(ticker) || (batch && !batch.includes(ticker)) || q.staleEOD) continue;
        if (typeof q.price !== 'number' || !Number.isFinite(q.price) || q.price <= 0) continue;
        const cap =
          typeof q.marketCap === 'number' && Number.isFinite(q.marketCap) && q.marketCap > 0
            ? batch
              ? q.marketCap
              : Math.round(q.marketCap / 1e7)
            : null;
        prices.set(ticker, { price: q.price, capCr: cap || null });
        missing.delete(ticker);
      }
    } catch {
      return;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
    if (!signal.aborted && prices.size) update(prices);
  }
  await load(null);
  const rest = [...missing];
  for (let i = 0; i < rest.length && !signal.aborted; i += 40) {
    const jobs = [load(rest.slice(i, i + 20))];
    if (i + 20 < rest.length) jobs.push(load(rest.slice(i + 20, i + 40)));
    await Promise.all(jobs);
  }
}
