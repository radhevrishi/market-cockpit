import { addDays, isTradingDay } from '../exchange-calendar';
import { previousIpoSession } from './ipo-cross';
import type { DailyBars } from './tech';

type Candle = [date: string, open: number, high: number, low: number, close: number, volume: number];
export type Opening = [ticker: string, issuer: string, cik: number, yahooStart: string, candles: Candle[], deal?: string];

// Nasdaq quote chart, daily observations from the first session through three
// overlapping trades. The opening sessions were missing turnover in Yahoo.
// https://api.nasdaq.com/api/quote/{ticker}/chart?assetclass=stocks&fromdate=YYYY-MM-DD&todate=YYYY-MM-DD&limit=5000
// AX and SCOR additionally have an explicit Stock Analysis IPO date and SEC
// issuer ID. Never derive an earlier listing from the start of a chart.
export const REVIEWED_OPENINGS: Opening[] = [
  ['SCOR', 'comScore, Inc. Common Stock', 1158172, '2007-06-27', [
    ['2007-06-27', 440.0, 487.8, 394.0, 469.4, 306879],
    ['2007-06-28', 477.8, 525.4, 450.0, 511.8, 40213],
    ['2007-06-29', 524.0, 524.0, 445.2, 463.0, 30196],
    ['2007-07-02', 469.8, 469.8, 440.0, 448.2, 16204],
  ], 'cik-1158172'],
  ['ADMA', 'ADMA Biologics Inc Common Stock', 1368514, '2013-10-17', [
    ['2013-10-17', 7.0, 8.91, 7.0, 8.55, 145708],
    ['2013-10-18', 8.54, 8.55, 8.5, 8.53, 28445],
    ['2013-10-21', 8.5, 8.5, 8.05, 8.4, 24475],
    ['2013-10-22', 8.4, 8.5, 8.4, 8.45, 5135],
  ]],
  ['CPIX', 'Cumberland Pharmaceuticals Inc. Common Stock', 1087294, '2009-08-11', [
    ['2009-08-11', 17.0, 17.75, 16.35, 16.83, 1743273],
    ['2009-08-12', 17.22, 17.22, 16.75, 17.0, 318883],
    ['2009-08-13', 17.47, 17.47, 16.9, 17.045, 77988],
    ['2009-08-14', 17.0, 17.05, 16.9, 17.01, 58111],
    ['2009-08-17', 17.0, 17.04, 16.64, 16.8, 118926],
    ['2009-08-18', 17.13, 17.13, 16.6, 16.75, 66129],
    ['2009-08-19', 16.68, 16.83, 16.3, 16.75, 137643],
    ['2009-08-20', 16.95, 17.04, 16.37, 16.62, 106427],
    ['2009-08-21', 16.881, 17.02, 16.63, 16.75, 166772],
    ['2009-08-24', 16.7, 16.868, 16.61, 16.85, 46228],
    ['2009-08-25', 16.85, 16.9499, 16.71, 16.86, 21220],
    ['2009-08-26', 16.93, 17.0, 16.75, 16.78, 25123],
    ['2009-08-27', 16.95, 16.95, 16.65, 16.75, 26029],
    ['2009-08-28', 16.8, 16.9, 16.749, 16.75, 22400],
  ]],
  ['EOT', 'Eaton Vance Municipal Income Trust EATON VANCE NATIONAL MUNICIPAL OPPORTUNITIES TRUST', 1454741, '2009-05-27', [
    ['2009-05-27', 20.0, 20.25, 20.0, 20.0, 526200],
    ['2009-05-28', 20.25, 20.25, 20.0, 20.03, 91456],
    ['2009-05-29', 20.04, 20.1908, 20.0, 20.14, 66847],
    ['2009-06-01', 20.09, 20.09, 20.0, 20.0, 92267],
    ['2009-06-02', 20.02, 20.1695, 20.0, 20.01, 30400],
    ['2009-06-03', 20.04, 20.15, 20.0, 20.15, 22591],
    ['2009-06-04', 20.05, 20.23, 20.0022, 20.05, 26707],
    ['2009-06-05', 20.1, 20.1, 20.04, 20.0999, 19200],
  ]],
  ['TDC', 'Teradata Corporation Common Stock', 816761, '2007-10-01', [
    ['2007-10-01', 26.45, 28.4, 26.1, 27.98, 3712099],
    ['2007-10-02', 28.3, 29.5, 27.05, 27.55, 3453447],
    ['2007-10-03', 26.0, 27.55, 26.0, 26.55, 1458709],
    ['2007-10-04', 26.81, 27.0, 26.1, 27.0, 2807383],
  ]],
  ['VG', 'Venture Global, Inc. Class A common stock', 2007855, '2025-01-24', [
    ['2025-01-24', 24.05, 25.5, 23.76, 24.0, 36849650],
    ['2025-01-27', 23.28, 23.59, 18.9, 19.93, 27703240],
    ['2025-01-28', 20.13, 20.3, 18.0, 20.0, 11469180],
    ['2025-01-29', 20.15, 20.35, 19.62, 19.95, 4268543],
    ['2025-01-30', 20.19, 22.14, 20.02, 20.38, 13507490],
    ['2025-01-31', 20.66, 20.9499, 20.09, 20.45, 2877831],
    ['2025-02-03', 20.28, 21.71, 20.2, 21.44, 6271734],
  ]],
  ['AX', 'Axos Financial, Inc. Common Stock', 1299709, '2005-03-16', [
    ['2005-03-15', 2.9125, 3.0, 2.8125, 2.875, 4036268],
    ['2005-03-16', 2.8875, 2.8875, 2.815, 2.875, 299492],
    ['2005-03-17', 2.865, 2.88, 2.85, 2.88, 103492],
    ['2005-03-18', 2.875, 2.8825, 2.85, 2.875, 117904],
  ], 'cik-1299709'],
];

const positive = (v: number) => Number.isFinite(v) && v > 0;
const closeEnough = (n: number, y: number) => positive(y) && Math.abs(n / y - 1) <= 0.0005;

/** Use actual, contiguous Nasdaq executions only before the first reported
 * Yahoo turnover. Require three consecutive positive-volume overlap sessions
 * on the same split basis. The bands cover rounded quotes and consolidated
 * tape corrections. Never rescale prices, fabricate volume, or overwrite trades. */
export function restoreUsOpening(b: DailyBars, opening: Opening): DailyBars {
  const [, , cik, start, candles, deal] = opening;
  if (b.d[0] !== start || candles.length < 4 || candles.length > 32) return b;
  const anchor = candles[0][0];
  const shift = anchor === start ? 0 : 1;
  if (shift && (deal !== 'cik-' + cik || previousIpoSession('US', start) !== anchor)) return b;
  const join = b.v.findIndex(v => v !== 0);
  const count = join + shift;
  if (join < 0 || count < 1 || count + 3 > candles.length) return b;
  for (let k = 0; k < count + 3; k++) {
    const [day, o, h, l, c, volume] = candles[k];
    if (![o,h,l,c,volume].every(positive) || !Number.isSafeInteger(volume) || h < Math.max(o,c) || l > Math.min(o,c) ||
        !isTradingDay('US', day) || (k && previousIpoSession('US', day) !== candles[k-1][0])) return b;
    const i = k - shift;
    if (i < 0) continue;
    if (day !== b.d[i] || !closeEnough(c, b.c[i])) return b;
    // Some empty candles are flat placeholders at the reported close.
    const flat = !b.v[i] && b.h[i] === b.c[i] && b.l[i] === b.c[i] && b.o[i] === b.c[i];
    if (!flat && (!closeEnough(h, b.h[i]) || !closeEnough(l, b.l[i]))) return b;
    if (i >= join && (!positive(b.v[i]) || Math.abs(volume / b.v[i] - 1) > 0.01)) return b;
  }
  const prefix = candles.slice(0, count);
  return {
    d: prefix.map(r => r[0]).concat(b.d.slice(join)), o: prefix.map(r => r[1]).concat(b.o.slice(join)),
    h: prefix.map(r => r[2]).concat(b.h.slice(join)), l: prefix.map(r => r[3]).concat(b.l.slice(join)),
    c: prefix.map(r => r[4]).concat(b.c.slice(join)), v: prefix.map(r => r[5]).concat(b.v.slice(join)),
  };
}

export async function fetchUsOpening(t: string, cik: number, start: string): Promise<Opening | undefined> {
  const to = addDays(start, 42);
  const res = await fetch(`https://api.nasdaq.com/api/quote/${encodeURIComponent(t)}/chart?assetclass=stocks&fromdate=${start}&todate=${to}&limit=5000`, {
    cache: 'no-store', signal: AbortSignal.timeout(4500),
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
  });
  if (!res.ok) return;
  const data = (await res.json())?.data;
  if (data?.symbol !== t || typeof data?.company !== 'string' || !Array.isArray(data.chart) || data.chart.length > 32) return;
  const candles: Candle[] = [];
  const number = (v: unknown) => typeof v === 'string' && /^[\d,.]+$/.test(v) ? Number(v.replace(/,/g, '')) : NaN;
  for (const { x, z } of data.chart) {
    if (!Number.isSafeInteger(x) || !z || x % 86400000 !== 0) return;
    const day = new Date(x).toISOString().slice(0, 10);
    if (day < start || day > to) return;
    candles.push([day, number(z.open), number(z.high), number(z.low), number(z.close), number(z.volume)]);
  }
  if (candles[0]?.[0] !== start || !positive(candles[0][5])) return;
  return [t, data.company, cik, start, candles];
}
