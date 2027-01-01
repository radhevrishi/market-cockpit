// A truncated, alphabetically ordered NSE CSV can still contain well over 500
// valid quotes. Check its tail and size before trusting a download or a cache hit.
export function completeNseFile(symbols: readonly string[], typical = 0): boolean {
  if (symbols.length < Math.max(501, typical * 0.95)) return false;
  let tail = 0;
  for (const ticker of symbols) if (ticker.startsWith('Z') && ++tail >= 3) return true;
  return false;
}
