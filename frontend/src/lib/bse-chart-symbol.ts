// zzz1421 — server-only: the price-feed symbol of a company known only by its 6-digit BSE code (544150 → KPGEL.BO).
// Yahoo has no address for the number itself, so every BSE-only company opened from a results / gainers list showed an empty chart.
// The name comes from the exchange code's own screener.in page; the price feed's company search then gives the symbol. A hit is used
// only when it is an Indian listing AND its full name is the same company name — never "the first result" (another company's
// candles under this name would be worse than no chart). Kept 180 days; a real miss 1 day; a failed look-up is not kept.
import { kvGet, kvSet } from './kv';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const key = (code: string) => `bse-chart-symbol:v1:${code}`;
export const isBseCode = (t: string): boolean => /^\d{6}$/.test(String(t || '').trim());

/** Company name reduced for an exact comparison: "K.P. Green Engg. Ltd" = "KP Green Engineering Limited". Pure. */
export function plainCompanyName(name: string | null | undefined): string {
  return String(name || '').toLowerCase()
    .replace(/&amp;|&/g, ' and ').replace(/\(.*?\)/g, ' ').replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bengg\b/g, 'engineering').replace(/\btech\b/g, 'technologies').replace(/\btechnology\b/g, 'technologies')
    .replace(/\binds?\b/g, 'industries').replace(/\bintl\b/g, 'international').replace(/\bindustry\b/g, 'industries')
    .replace(/\b(the|ltd|limited|pvt|private|and)\b/g, ' ').replace(/\s+/g, '').trim();
}

/** The one Indian listing whose name is exactly this company's; null when none or when two different companies fit. Pure. */
export function pickIndianListing(name: string, quotes: any[] | null | undefined): string | null {
  const want = plainCompanyName(name);
  if (want.length < 3) return null;
  const hits = (Array.isArray(quotes) ? quotes : []).filter((q) => /\.(BO|NS)$/.test(String(q?.symbol || '')) && (q.quoteType ?? 'EQUITY') === 'EQUITY'
    && [q.longname, q.shortname].some((n) => plainCompanyName(n) === want)).map((q) => String(q.symbol).toUpperCase());
  const bases = new Set(hits.map((s) => s.replace(/\.(BO|NS)$/, '')));
  if (bases.size !== 1) return null;
  return hits.find((s) => s.endsWith('.BO')) || hits[0];   // the owner asked for the BSE code
}

/** What to type into the feed's search: the name without "Ltd", then with screener.in's short forms written out. Pure. */
export function searchTexts(name: string): string[] {
  const a = name.replace(/\b(ltd|limited)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  const b = a.replace(/\bEngg\b\.?/gi, 'Engineering').replace(/\bTech\b\.?/gi, 'Technologies').replace(/\bInds?\b\.?/gi, 'Industries').replace(/\bIntl\b\.?/gi, 'International');
  return a === b ? [a] : [b, a];
}

async function searchFeed(name: string): Promise<any[] | null> {
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(name)}&quotesCount=10&newsCount=0`, { headers: { 'User-Agent': UA }, cache: 'no-store', signal: AbortSignal.timeout(4_000) });
      if (r.ok) return ((await r.json())?.quotes || []) as any[];
    } catch { /* next host */ }
  }
  return null;
}
async function nameFor(code: string): Promise<{ name: string | null; nse: string | null } | null> {
  const [{ fetchScreenerHtml }, { companyNameFromPage }, { nseSymbolFromScreenerPage }] = await Promise.all([
    import('./earnings/screener-fetch'), import('./ai-gainers/news-context'), import('./thesis/bse-nse-lookup')]);
  const page: any = await fetchScreenerHtml(`https://www.screener.in/company/${code}/`, 8_000).catch(() => null);
  return page?.html ? { name: companyNameFromPage(page.html), nse: nseSymbolFromScreenerPage(page.html) } : null;
}

export interface BseLookupDeps { name: typeof nameFor; search: typeof searchFeed; get: (k: string) => Promise<any>; set: (k: string, v: any, ttl: number) => Promise<any> }
const LIVE: BseLookupDeps = { name: nameFor, search: searchFeed, get: (k) => kvGet(k), set: (k, v, ttl) => kvSet(k, v, ttl) };
const flying = new Map<string, Promise<string | null>>();

/** Price-feed symbol for a BSE code, or null (no such listing in the feed, or the look-up failed just now). Never throws. */
export function bseChartSymbol(code: string, deps: BseLookupDeps = LIVE): Promise<string | null> {
  const running = flying.get(code);
  if (running) return running;
  const p = (async () => {
    const kept = await deps.get(key(code)).catch(() => null);
    if (kept && typeof kept === 'object' && 'symbol' in kept) return (kept.symbol as string | null) || null;
    const co = await deps.name(code).catch(() => null);
    if (!co) return null;
    let symbol: string | null = co.nse ? `${co.nse}.NS` : null;
    if (!symbol) {
      if (!co.name) return null;
      for (const q of searchTexts(co.name)) {
        const quotes = await deps.search(q);
        if (!quotes) return null;
        symbol = pickIndianListing(co.name, quotes);
        if (symbol) break;
      }
    }
    await deps.set(key(code), { symbol, name: co.name }, symbol ? 180 * 86_400 : 86_400).catch(() => { /* asked again next time */ });
    return symbol;
  })().catch(() => null).finally(() => { flying.delete(code); });
  flying.set(code, p);
  return p;
}
