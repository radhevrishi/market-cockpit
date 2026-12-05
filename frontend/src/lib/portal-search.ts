import { HUBS, SYSTEM_PAGES } from './nav-hubs';
import { parseListSymbol } from './instrument-id';

export const OPEN_PORTAL_SEARCH = 'mc:open-portal-search';

export interface CommandItem {
  label: string;
  hint?: string;
  url?: string;
  onSelect?: () => void;
  keywords?: string;
}

const LEGACY_PAGES: CommandItem[] = [
  { label: 'Home',                 url: '/' },
  { label: 'News',                 url: '/news' },
  { label: 'In-Play',              url: '/in-play' },
  { label: 'News Alerts',          url: '/news-alerts' },
  { label: 'Bottleneck Intel',     url: '/bottleneck-intel' },
  { label: 'Critical Themes',      url: '/critical-themes' },
  { label: 'Earnings Hub',         url: '/earnings-hub' },
  { label: 'Earnings Opportunities', url: '/earnings-opportunities' },
  { label: 'US Earnings Opportunities', url: '/us-earnings-opportunities', keywords: 'us usa america nyse nasdaq sec edgar' },
  { label: 'US Conviction Beats', url: '/us-conviction-beats', keywords: 'us usa america nyse nasdaq bench conviction' },
  { label: 'Earnings Calendar',    url: '/calendars' },
  { label: 'Earnings Analysis',    url: '/earnings-analysis' },
  { label: 'Earnings Trigger',     url: '/earnings-trigger' },
  { label: 'Guidance Extractor',   url: '/guidance-extractor' },
  { label: 'Concall Intel',        url: '/concall-intel' },
  { label: 'Company Intel',        url: '/company-intel' },
  { label: 'Capex Tracker',        url: '/capex-tracker' },
  { label: 'Multibagger',          url: '/multibagger' },
  { label: 'Playbook',             url: '/playbook' },
  { label: 'Special Situations',   url: '/special-situations' },
  { label: 'Movers',               url: '/movers' },
  { label: 'Heatmap',              url: '/heatmap' },
  { label: 'Breadth',              url: '/breadth' },
  { label: 'Portfolio',            url: '/portfolio' },
  { label: 'Watchlists',           url: '/watchlists' },
  { label: 'Decisions',            url: '/decisions' },
  { label: 'Alerts',               url: '/alerts' },
  { label: 'Buy Strategy',         url: '/buy-strategy' },
  { label: 'Investing OS',         url: '/investing-os' },
  { label: 'System Status',        url: '/system-status' },
  // PATCH zzz67 — System Health checkup page (no-code self-service ops view).
  { label: 'System Health',        url: '/system-health', keywords: 'health checkup workers cron freshness ops' },
  { label: 'Activity Log',         url: '/activity-log' },
  { label: 'IPOs',                 url: '/ipos' },
  { label: 'Smart Money',          url: '/smart-money' },
  { label: 'Market Snapshot',      url: '/market-snapshot' },
  { label: 'Stock Sheet',          url: '/stock-sheet' },
  { label: 'Auto Valuation',       url: '/auto-valuation' },
  { label: 'Valuations',           url: '/valuations' },
  { label: 'Themes',               url: '/themes' },
  { label: 'AI Desk',              url: '/ai-desk' },
];
const STOCK_INDEX = [
  // India - Large Cap
  { ticker: 'RELIANCE', exchange: 'NSE', name: 'Reliance Industries' },
  { ticker: 'TCS', exchange: 'NSE', name: 'Tata Consultancy Services' },
  { ticker: 'HDFCBANK', exchange: 'NSE', name: 'HDFC Bank' },
  { ticker: 'INFY', exchange: 'NSE', name: 'Infosys' },
  { ticker: 'ICICIBANK', exchange: 'NSE', name: 'ICICI Bank' },
  { ticker: 'WIPRO', exchange: 'NSE', name: 'Wipro' },
  { ticker: 'BAJFINANCE', exchange: 'NSE', name: 'Bajaj Finance' },
  { ticker: 'TATAMOTORS', exchange: 'NSE', name: 'Tata Motors' },
  { ticker: 'SUNPHARMA', exchange: 'NSE', name: 'Sun Pharmaceutical' },
  { ticker: 'ADANIENT', exchange: 'NSE', name: 'Adani Enterprises' },
  { ticker: 'SBIN', exchange: 'NSE', name: 'State Bank of India' },
  { ticker: 'AXISBANK', exchange: 'NSE', name: 'Axis Bank' },
  { ticker: 'KOTAKBANK', exchange: 'NSE', name: 'Kotak Mahindra Bank' },
  { ticker: 'HAL', exchange: 'NSE', name: 'Hindustan Aeronautics' },
  { ticker: 'BEL', exchange: 'NSE', name: 'Bharat Electronics' },
  { ticker: 'NTPC', exchange: 'NSE', name: 'NTPC' },
  { ticker: 'ONGC', exchange: 'NSE', name: 'Oil & Natural Gas Corp' },
  { ticker: 'MARUTI', exchange: 'NSE', name: 'Maruti Suzuki' },
  { ticker: 'HCLTECH', exchange: 'NSE', name: 'HCL Technologies' },
  { ticker: 'ITC', exchange: 'NSE', name: 'ITC Ltd' },
  { ticker: 'LT', exchange: 'NSE', name: 'Larsen & Toubro' },
  { ticker: 'POWERGRID', exchange: 'NSE', name: 'Power Grid Corp' },
  // US - Mega Cap
  { ticker: 'AAPL', exchange: 'NASDAQ', name: 'Apple Inc.' },
  { ticker: 'MSFT', exchange: 'NASDAQ', name: 'Microsoft' },
  { ticker: 'GOOGL', exchange: 'NASDAQ', name: 'Alphabet (Google)' },
  { ticker: 'AMZN', exchange: 'NASDAQ', name: 'Amazon' },
  { ticker: 'NVDA', exchange: 'NASDAQ', name: 'NVIDIA' },
  { ticker: 'META', exchange: 'NASDAQ', name: 'Meta Platforms' },
  { ticker: 'TSLA', exchange: 'NASDAQ', name: 'Tesla' },
  { ticker: 'AMD', exchange: 'NASDAQ', name: 'Advanced Micro Devices' },
  { ticker: 'NFLX', exchange: 'NASDAQ', name: 'Netflix' },
  { ticker: 'INTC', exchange: 'NASDAQ', name: 'Intel' },
  { ticker: 'JPM', exchange: 'NYSE', name: 'JPMorgan Chase' },
  { ticker: 'BAC', exchange: 'NYSE', name: 'Bank of America' },
  { ticker: 'V', exchange: 'NYSE', name: 'Visa Inc.' },
  { ticker: 'WMT', exchange: 'NYSE', name: 'Walmart' },
  { ticker: 'DIS', exchange: 'NYSE', name: 'Walt Disney' },
  { ticker: 'CRM', exchange: 'NYSE', name: 'Salesforce' },
  { ticker: 'ORCL', exchange: 'NYSE', name: 'Oracle' },
  { ticker: 'AVGO', exchange: 'NASDAQ', name: 'Broadcom' },
  { ticker: 'ASML', exchange: 'NASDAQ', name: 'ASML Holding' },
  { ticker: 'TSM', exchange: 'NYSE', name: 'TSMC' },
];

export interface StockSearchHit {
  ticker: string;
  name: string;
  exchange: string;
  market: 'india' | 'us';
  sector?: string;
}

export const COMMON_STOCKS: StockSearchHit[] = STOCK_INDEX.map(stock => ({
  ...stock,
  market: stock.exchange === 'NSE' || stock.exchange === 'BSE' ? 'india' : 'us',
}));

const pageLinks: CommandItem[] = [
  { label: 'Home', url: '/' },
  { label: 'Command Center', url: '/command-center' },
  { label: 'Portfolio Book', url: '/portfolio' },
  { label: 'Watchlists', url: '/watchlists' },
  { label: 'Tradebook', url: '/portfolio?tab=tradebook' },
  { label: 'Settings', url: '/settings', keywords: 'appearance preferences theme' },
  ...HUBS.flatMap(hub => hub.tabs.filter(tab => tab.href.startsWith('/')).flatMap(tab => [
    { url: tab.href, label: tab.label, hint: hub.label },
    ...(tab.us ? [{ url: tab.us, label: `US ${tab.label}`, hint: hub.label }] : []),
    ...(tab.more ?? []).filter(item => item.href.startsWith('/')).map(item => ({ url: item.href, label: item.label, hint: hub.label })),
  ])),
  ...SYSTEM_PAGES.map(page => ({ label: page.label, url: page.href, hint: 'System' })),
  ...LEGACY_PAGES,
];

const navigation = new Map<string, CommandItem>();
for (const item of pageLinks) {
  if (!item.url) continue;
  const prior = navigation.get(item.url);
  navigation.set(item.url, prior
    ? { ...prior, keywords: [prior.keywords, item.label, item.keywords].filter(Boolean).join(' ') }
    : item);
}

function matchScore(query: string, label: string, details = ''): number {
  const name = label.toLowerCase();
  if (name === query) return 100;
  if (name.startsWith(query)) return 80;
  if (name.includes(query)) return 60;
  const searchable = `${name} ${details.toLowerCase()}`;
  if (query.split(/\s+/).every(word => searchable.includes(word))) return 40;
  return 0;
}

export function matchPortalPages(query: string, extraItems: readonly CommandItem[] = []): CommandItem[] {
  const items = [...extraItems, ...navigation.values()];
  const term = query.trim().toLowerCase();
  if (!term) return items.slice(0, 6);
  return items
    .map(item => ({ item, score: matchScore(term, item.label, `${item.hint ?? ''} ${item.keywords ?? ''} ${item.url ?? ''}`) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(x => x.item);
}

export function matchPortalStocks(query: string, entries: readonly StockSearchHit[]): StockSearchHit[] {
  const wanted = parseListSymbol(query);
  const term = wanted.t.toLowerCase();
  if (!term && query.trim()) return [];
  const seen = new Set<string>();
  return entries
    .filter(stock => (!wanted.m || (wanted.m === 'US' ? stock.market === 'us' : stock.market === 'india'))
      && (!wanted.x || wanted.x === stock.exchange))
    .map(item => ({ item, score: matchScore(term, item.ticker, `${item.name} ${item.exchange}`) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.item)
    .filter(stock => {
      // The US catalog sometimes reports "US" and the local index carries the exchange.
      const key = `${stock.market}:${stock.market === 'india' ? stock.exchange : ''}:${stock.ticker}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, term ? 8 : 6);
}

export function stockSheetHref(stock: StockSearchHit): string {
  const symbol = stock.market === 'india' && !/\.(NS|BO)$/.test(stock.ticker)
    ? `${stock.ticker}.${stock.exchange === 'BSE' ? 'BO' : 'NS'}` : stock.ticker;
  return `/stock-sheet?ticker=${encodeURIComponent(symbol)}&market=${stock.market}`;
}
