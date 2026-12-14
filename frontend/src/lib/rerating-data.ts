export function niftySymbols(rows: { symbol?: string }[]) {
  if (!Array.isArray(rows)) throw new Error('Missing constituents');
  const symbols = new Set(rows.map(row => row?.symbol?.trim().toUpperCase())
    .filter((name): name is string => !!name && !/\s/.test(name)));
  if (!symbols.size) throw new Error('No constituents');
  return Array.from(symbols);
}

// Regular scan cards run oldest to newest. Enrichment cards put the latest period first.
type Quarter = { period?: string; opm?: number | null };
type Card = {
  symbol: string; period?: string; dataQuality?: string; dataAge?: string;
  revenueYoY?: number | null; epsYoY?: number | null; quarters?: Quarter[];
};
export function scanRows(payload: { cards?: Card[] }) {
  if (!Array.isArray(payload?.cards)) throw new Error('Unrecognized scan response');
  const rows = payload.cards.flatMap(card => {
    if (!card.symbol || card.dataQuality === 'PRICE_ONLY' || card.dataAge === 'missing' || !card.quarters?.length) return [];
    const periods = card.period && card.period === card.quarters[0].period
      ? [...card.quarters].reverse() : card.quarters;
    return [{
      symbol: card.symbol.toUpperCase().replace(/\.(NS|BO)$/, ''),
      stale: card.dataAge === 'stale',
      quarters: periods.map((q, index) => ({
        period: q.period,
        operating_margin: q.opm ?? undefined,
        revenue_yoy: index === periods.length - 1 ? card.revenueYoY ?? undefined : undefined,
        eps_yoy: index === periods.length - 1 ? card.epsYoY ?? undefined : undefined,
      })),
    }];
  });
  if (!rows.length) throw new Error('No usable earnings data');
  return rows;
}

export function peQuotes(payload: { stocks?: { ticker: string; peRatio?: number | null }[] }) {
  if (!Array.isArray(payload?.stocks) || !payload.stocks.length) throw new Error('No quote data');
  const quotes: Record<string, {symbol: string; pe_ratio: number}> = {};
  for (const stock of payload.stocks) {
    const symbol = stock.ticker?.toUpperCase().replace(/\.(NS|BO)$/, '');
    const pe = Number(stock.peRatio);
    if (symbol && Number.isFinite(pe) && pe > 0) quotes[symbol] = { symbol, pe_ratio: pe };
  }
  if (!Object.keys(quotes).length) throw new Error('No usable P/E ratios');
  return quotes;
}
