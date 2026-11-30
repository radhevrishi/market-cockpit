// zzz1310f — RADHEV MACRO port: the data series the macro page reads, where each one comes from, and how to show it.
// FRED = Federal Reserve Bank of St. Louis (JSON API when FRED_API_KEY is set, else the public CSV download — no key needed).
// Yahoo = Yahoo Finance daily bars (same route + Cloudflare relay fallback as lib/theme-cycle/server.ts).

export type Freq = 'D' | 'W' | 'M' | 'Q';
export type Group = 'curve' | 'credit' | 'liquidity' | 'labour' | 'growth' | 'inflation' | 'cycle' | 'vol' | 'cross';

export interface FredDef { id: string; label: string; unit: string; freq: Freq; group: Group; from: number; note: string }

/** `from` = first year fetched. Monthly / quarterly series go back further for z-scores and cycle dating. */
export const FRED_SERIES: FredDef[] = [
  { id: 'T10Y2Y', label: '10Y − 2Y spread', unit: 'pp', freq: 'D', group: 'curve', from: 2014, note: 'Gap between 10-year and 2-year Treasury yields. Below zero = inverted.' },
  { id: 'T10Y3M', label: '10Y − 3M spread', unit: 'pp', freq: 'D', group: 'curve', from: 2014, note: 'Gap between 10-year and 3-month yields. The Fed’s own favourite recession signal.' },
  { id: 'DGS3MO', label: '3-month yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: 'Short-term Treasury yield. Moves with the Fed rate.' },
  { id: 'DGS1', label: '1-year yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: '' },
  { id: 'DGS2', label: 'US 2-year yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: 'Tracks where the market thinks the Fed rate is heading.' },
  { id: 'DGS5', label: '5-year yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: '' },
  { id: 'DGS10', label: 'US 10-year yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: 'The world’s benchmark long rate. Drives mortgage rates and stock valuations.' },
  { id: 'DGS30', label: '30-year yield', unit: '%', freq: 'D', group: 'curve', from: 2014, note: '' },
  { id: 'DFII10', label: '10Y real yield (TIPS)', unit: '%', freq: 'D', group: 'curve', from: 2014, note: 'The 10-year yield after inflation. Rising real yields hurt high-valuation stocks.' },
  { id: 'T10YIE', label: '10Y breakeven inflation', unit: '%', freq: 'D', group: 'inflation', from: 2014, note: 'Inflation the bond market expects over 10 years.' },
  { id: 'DFF', label: 'Fed funds rate', unit: '%', freq: 'D', group: 'curve', from: 2014, note: 'The Fed’s policy rate.' },
  { id: 'NFCI', label: 'Financial conditions (NFCI)', unit: 'idx', freq: 'W', group: 'credit', from: 2014, note: 'Chicago Fed index. Below 0 = easier than average; above 0 = tighter.' },
  { id: 'STLFSI4', label: 'Financial stress (St. Louis)', unit: 'idx', freq: 'W', group: 'credit', from: 2014, note: 'Above 0 = more stress than normal.' },
  { id: 'BAMLH0A0HYM2', label: 'High-yield spread', unit: '%', freq: 'D', group: 'credit', from: 2014, note: 'Extra yield junk bonds pay over Treasuries. Widening = credit stress.' },
  { id: 'BAMLC0A0CM', label: 'Investment-grade spread', unit: '%', freq: 'D', group: 'credit', from: 2014, note: 'Extra yield on good-quality company bonds.' },
  { id: 'WALCL', label: 'Fed balance sheet', unit: '$M', freq: 'W', group: 'liquidity', from: 2016, note: '' },
  { id: 'RRPONTSYD', label: 'Reverse repo', unit: '$B', freq: 'D', group: 'liquidity', from: 2016, note: '' },
  { id: 'WTREGEN', label: 'Treasury cash account', unit: '$M', freq: 'W', group: 'liquidity', from: 2016, note: '' },
  { id: 'UNRATE', label: 'Unemployment rate', unit: '%', freq: 'M', group: 'labour', from: 2000, note: 'Share of the workforce without a job.' },
  { id: 'ICSA', label: 'Initial jobless claims', unit: 'k', freq: 'W', group: 'labour', from: 2014, note: 'New unemployment claims each week. The fastest labour signal.' },
  { id: 'CCSA', label: 'Continuing claims', unit: 'k', freq: 'W', group: 'labour', from: 2014, note: 'People still claiming. Rising = harder to find a new job.' },
  { id: 'SAHMREALTIME', label: 'Sahm rule', unit: 'pp', freq: 'M', group: 'labour', from: 2000, note: 'Rise in the 3-month average jobless rate above its 12-month low. 0.50 or more has marked every US recession since 1970.' },
  { id: 'PAYEMS', label: 'Payrolls', unit: 'k', freq: 'M', group: 'labour', from: 2010, note: '' },
  { id: 'A191RL1Q225SBEA', label: 'Real GDP growth', unit: '%', freq: 'Q', group: 'growth', from: 2000, note: 'Quarter-on-quarter, annualised.' },
  { id: 'CFNAIMA3', label: 'Chicago Fed activity (3-mo)', unit: 'idx', freq: 'M', group: 'growth', from: 2000, note: '85 activity indicators in one number. 0 = trend growth; below −0.70 = recession likely began.' },
  { id: 'USPHCI', label: 'Coincident index (Philly Fed)', unit: 'idx', freq: 'M', group: 'growth', from: 2000, note: 'What the economy is doing right now.' },
  { id: 'INDPRO', label: 'Industrial production', unit: 'idx', freq: 'M', group: 'growth', from: 2010, note: '' },
  { id: 'PERMIT', label: 'Building permits', unit: 'k', freq: 'M', group: 'growth', from: 2010, note: 'Housing leads the cycle. Falling permits often lead slowdowns.' },
  { id: 'NEWORDER', label: 'Core capital goods orders', unit: '$M', freq: 'M', group: 'growth', from: 2010, note: 'Business spending plans. A proxy for order books.' },
  { id: 'UMCSENT', label: 'Consumer sentiment', unit: 'idx', freq: 'M', group: 'growth', from: 2010, note: '' },
  { id: 'CPILFESL', label: 'Core CPI', unit: 'idx', freq: 'M', group: 'inflation', from: 2010, note: '' },
  { id: 'PCEPILFE', label: 'Core PCE', unit: 'idx', freq: 'M', group: 'inflation', from: 2010, note: 'The Fed’s preferred inflation measure. Target 2%.' },
  { id: 'MORTGAGE30US', label: '30-year mortgage rate', unit: '%', freq: 'W', group: 'curve', from: 2014, note: '' },
  { id: 'USREC', label: 'NBER recession flag', unit: '0/1', freq: 'M', group: 'cycle', from: 1945, note: '1 in months the NBER later dated as recession. Published with a long delay.' },
];

export interface YahooDef { sym: string; key: string; label: string; unit: string; group: Group; note: string }

export const YAHOO_SERIES: YahooDef[] = [
  { sym: '^VIX', key: 'VIX', label: 'VIX (30-day)', unit: 'idx', group: 'vol', note: 'Expected S&P 500 swings over 30 days. Above 20 = nervous, above 30 = fear.' },
  { sym: '^VIX9D', key: 'VIX9D', label: 'VIX 9-day', unit: 'idx', group: 'vol', note: '' },
  { sym: '^VIX3M', key: 'VIX3M', label: 'VIX 3-month', unit: 'idx', group: 'vol', note: '' },
  { sym: '^VIX6M', key: 'VIX6M', label: 'VIX 6-month', unit: 'idx', group: 'vol', note: '' },
  { sym: '^VVIX', key: 'VVIX', label: 'VVIX', unit: 'idx', group: 'vol', note: 'Volatility of the VIX itself.' },
  { sym: '^SKEW', key: 'SKEW', label: 'SKEW', unit: 'idx', group: 'vol', note: 'Price of crash protection. Above 145 = investors pay up for tail hedges.' },
  { sym: '^TNX', key: 'TNX', label: '10Y yield (live)', unit: '%', group: 'curve', note: '' },
  { sym: 'DX-Y.NYB', key: 'DXY', label: 'US dollar index', unit: 'idx', group: 'cross', note: 'A strong dollar tightens money for the world and for emerging markets.' },
  { sym: 'HG=F', key: 'COPPER', label: 'Copper', unit: '$/lb', group: 'cross', note: 'Copper follows industrial demand.' },
  { sym: 'GC=F', key: 'GOLD', label: 'Gold', unit: '$/oz', group: 'cross', note: '' },
  { sym: 'CL=F', key: 'OIL', label: 'WTI crude', unit: '$/bbl', group: 'cross', note: '' },
  { sym: 'SPY', key: 'SPY', label: 'S&P 500 (SPY)', unit: '$', group: 'cross', note: '' },
  { sym: 'IWM', key: 'IWM', label: 'Small caps (IWM)', unit: '$', group: 'cross', note: '' },
  { sym: 'XLU', key: 'XLU', label: 'Utilities (XLU)', unit: '$', group: 'cross', note: '' },
  { sym: 'XLP', key: 'XLP', label: 'Staples (XLP)', unit: '$', group: 'cross', note: '' },
];
