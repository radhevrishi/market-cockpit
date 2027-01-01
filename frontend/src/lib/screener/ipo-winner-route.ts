// The old India preset was a growth filter. Its old bookmarks and saved
// layouts must always open the dated reclaim scan, never the growth filter.
export const IPO_SCREEN = 'ipo-vwap-cross';
export const IPO_LABEL = 'IPO VWAP Winners · 30 days';
export const GROWTH_SCREEN = 'in-recent-listing-growth';
export const GROWTH_LABEL = 'Growth in recent listings · 5 years';

export function isIpoWinner(id: unknown): boolean {
  return typeof id === 'string' && /^(?:ss:)?(?:in-ipo-winners|ipo-vwap-cross)$/.test(id);
}

export function ipoWinnerHref(market: string | null, symbol?: string | null) {
  const q = new URLSearchParams({market: market === 'US' ? 'US' : 'IN', screen: IPO_SCREEN});
  if (symbol) q.set('symbol', symbol);
  return '/command-center?' + q;
}

// Retain the owner's modified growth rules under a distinct name and ID.
// Never put a saved filter in the picker under the official scanner's name.
export function savedScreenIdentity(id: string, name: string) {
  const reserved = isIpoWinner(id);
  const oldName = /^ipo\s+(?:vwap\s+)?(?:winners?|reclaims?)(?:\s*·\s*30 days)?$/i.test(name.trim());
  return {
    id: reserved ? GROWTH_SCREEN : id,
    name: oldName ? (reserved ? GROWTH_LABEL : 'Saved rules · ' + name) : name,
  };
}
