/** All numbers in a row refer to one completed session. A missing line is
 * unavailable, never evidence that the listing is new. */
export type LevelRow = [ticker: string, close: number | null, ema200: number | null,
  ema50Fallback: number | null, ipoVwap: number | null];

export const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export function matchLevel([, close, long, short, vwap]: LevelRow) {
  const above = (line: number | null) => positive(close) && positive(line) && close > line;
  const ema200 = above(long);
  const ema50 = long == null && above(short);
  const ipo = above(vwap);
  return { ema200, ema50, ipo, pass: ema200 || ema50 || ipo };
}

type Input = Pick<ScreenRow, 't' | 'sesC' | 'sesD' | 'scan' | 'scanPx' | 'scanAt' | 'scanLive' | 'scanM' |
  'pxConflict' | 'ema200' | 'ema50' | 'cc' | 'ipoCross' | 'ipoD' | 'avwapIpo' | 'avwapIpoD' | 'avwapIpoSt'>;
