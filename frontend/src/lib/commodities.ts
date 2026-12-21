/** Front-month USD futures. Multiplier is USD per quoted point per contract.
 * Grains/softs that trade in cents include the cents-to-dollars conversion. */
export const COMMODITIES = [
  { symbol: 'GC=F', name: 'Gold', group: 'Metals', multiplier: 100, unit: '100 troy oz' },
  { symbol: 'SI=F', name: 'Silver', group: 'Metals', multiplier: 5000, unit: '5,000 troy oz' },
  { symbol: 'HG=F', name: 'Copper', group: 'Metals', multiplier: 25000, unit: '25,000 lb' },
  { symbol: 'PL=F', name: 'Platinum', group: 'Metals', multiplier: 50, unit: '50 troy oz' },
  { symbol: 'PA=F', name: 'Palladium', group: 'Metals', multiplier: 100, unit: '100 troy oz' },
  { symbol: 'CL=F', name: 'WTI Crude Oil', group: 'Energy', multiplier: 1000, unit: '1,000 bbl' },
  { symbol: 'BZ=F', name: 'Brent Crude Oil', group: 'Energy', multiplier: 1000, unit: '1,000 bbl' },
  { symbol: 'NG=F', name: 'Natural Gas', group: 'Energy', multiplier: 10000, unit: '10,000 MMBtu' },
  { symbol: 'RB=F', name: 'RBOB Gasoline', group: 'Energy', multiplier: 42000, unit: '42,000 gal' },
  { symbol: 'HO=F', name: 'Heating Oil', group: 'Energy', multiplier: 42000, unit: '42,000 gal' },
  { symbol: 'ZC=F', name: 'Corn', cents: true, group: 'Agriculture', multiplier: 50, unit: '5,000 bu · ¢/bu' },
  { symbol: 'ZW=F', name: 'Wheat', cents: true, group: 'Agriculture', multiplier: 50, unit: '5,000 bu · ¢/bu' },
  { symbol: 'ZS=F', name: 'Soybeans', cents: true, group: 'Agriculture', multiplier: 50, unit: '5,000 bu · ¢/bu' },
  { symbol: 'KC=F', name: 'Coffee', cents: true, group: 'Agriculture', multiplier: 375, unit: '37,500 lb · ¢/lb' },
  { symbol: 'CC=F', name: 'Cocoa', group: 'Agriculture', multiplier: 10, unit: '10 metric tons' },
  { symbol: 'SB=F', name: 'Sugar', cents: true, group: 'Agriculture', multiplier: 1120, unit: '112,000 lb · ¢/lb' },
  { symbol: 'CT=F', name: 'Cotton', cents: true, group: 'Agriculture', multiplier: 500, unit: '50,000 lb · ¢/lb' },
] as const;

const bySymbol = new Map<string, (typeof COMMODITIES)[number]>(COMMODITIES.map(row => [row.symbol, row]));
export const commoditySpec = (symbol: string) => bySymbol.get(String(symbol).trim().toUpperCase());
export function commodityQuotesInCents(symbol: string): boolean {
  const spec = commoditySpec(symbol);
  return !!spec && 'cents' in spec;
}

const tradingView: Record<string, string> = { GC:'GC', SI:'SI', HG:'HG', PL:'PL', PA:'PA', CL:'CL', BZ:'BZ', NG:'NG', RB:'RB', HO:'HO', ZC:'ZC', ZW:'ZW', ZS:'ZS', KC:'KC', CC:'CC', SB:'SB', CT:'CT', BRN:'BZ' };
export function commoditySymbol(raw: string): string | null {
  const clean = String(raw).trim().toUpperCase();
  if (commoditySpec(clean)) return clean;
  const root = /^(?:(?:COMEX|NYMEX|CBOT|ICEUS|ICEEUR|NYBOT):)?([A-Z]+)1!$/.exec(clean)?.[1];
  return root && tradingView[root] ? tradingView[root] + '=F' : null;
}

export const fmtDollarVolume = (x: number | null | undefined): string => {
  if (x == null || !Number.isFinite(x)) return '—';
  if (x >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
  if (x >= 1e6) return '$' + (x / 1e6).toFixed(2) + 'M';
  if (x >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'K';
  return '$' + x.toFixed(0);
};
