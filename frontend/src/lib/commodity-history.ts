import { commodityQuotesInCents, commoditySpec } from './commodities';
import type { Bar } from './chart-math';
import type { DailySeries, DataRange } from './chart-data';
import { readPublicTvDaily } from './public-tv-daily';

const TV_SYMBOLS: Record<string, string> = {
  'GC=F': 'COMEX:GC1!', 'SI=F': 'COMEX:SI1!', 'HG=F': 'COMEX:HG1!', 'PL=F': 'NYMEX:PL1!', 'PA=F': 'NYMEX:PA1!',
  'CL=F': 'NYMEX:CL1!', 'BZ=F': 'NYMEX:BZ1!', 'NG=F': 'NYMEX:NG1!', 'RB=F': 'NYMEX:RB1!', 'HO=F': 'NYMEX:HO1!',
  'ZC=F': 'CBOT:ZC1!', 'ZW=F': 'CBOT:ZW1!', 'ZS=F': 'CBOT:ZS1!', 'KC=F': 'ICEUS:KC1!', 'CC=F': 'ICEUS:CC1!',
  'SB=F': 'ICEUS:SB1!', 'CT=F': 'ICEUS:CT1!',
};
const COUNTS: Record<DataRange, number> = { '2y': 510, '5y': 1285, '10y': 2570, max: 5000 };

export function parseCommodityBars(value: unknown): Bar[] {
  if (!Array.isArray(value)) return [];
  const bars = new Map<number, Bar>();
  for (const row of value) {
    if (!Array.isArray(row?.v)) continue;
    const [ts, o, h, l, c, volume] = row.v;
    if (!Number.isFinite(ts) || ts <= 0 || ts >= 1e11 || ![o, h, l, c].every(Number.isFinite) || h < Math.max(o, c) || l > Math.min(o, c)) continue;
    const date = new Date(ts * 1000);
    const t = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    bars.set(t, { t, o, h, l, c, v: Number.isFinite(volume) && volume > 0 ? volume : 0 });
  }
  return [...bars.values()].sort((a, b) => a.t - b.t);
}

export async function readCommodityHistory(ticker: string, range: DataRange): Promise<DailySeries | null> {
  const spec = commoditySpec(ticker);
  const symbol = TV_SYMBOLS[ticker];
  if (!symbol || !spec) return null;
  const read = await readPublicTvDaily([symbol], COUNTS[range], parseCommodityBars,
    (requested, resolved) => typeof resolved === 'string' && resolved.replace(/_DLY:/, ':') === requested).catch(() => null);
  const bars = read?.get(symbol);
  return bars?.length ? { symbol: ticker, name: spec.name + ' Futures', exchange: symbol.split(':')[0], currency: commodityQuotesInCents(ticker) ? 'USX' : 'USD',
    bars, divs: [], granularity: '1d', source: 'TradingView front-month continuous futures' } : null;
}
