// Initial rollout only. Existing snapshots have Strong Close figures but no
// low. Recover the exact session on the screener's adjusted price basis.
import { dbQuery } from './db';
import { toMid, yahooSymbol } from './alerts/types';
import { addDays } from './exchange-calendar';
import { reclaimFields, type ReclaimClose } from './screener/ema-reclaim';
import { adjustIndiaGapsDaily, barsFromYahoo, overlayNse, TECH_FIGURE_DAYS, type NseDay } from './screener/tech';
import type { ScreenMarket, ScreenRow } from './screener/types';
import { dailyClosingRange, passesStrongClose, strongStage } from './screener/strong-close';

/** A US listing and an Indian listing may have the same ticker. Never guess a venue. */
export function reclaimMid(market: ScreenMarket, row: Pick<ScreenRow, 't' | 'scanEx'>): string | null {
  const ex = row.scanEx?.trim().toUpperCase();
  if (!ex) return null;
  if (market === 'US') {
    if (!/^(NASDAQ(?:GS|CM|GM| GLOBAL SELECT| GLOBAL MARKET| CAPITAL MARKET)?|NYSE(?:ARCA| ARCA| AMERICAN|AMERICAN| MKT)?|AMEX|BATS|CBOE|NMS|NGM|NCM|NYQ|ASE|PCX|BTS)$/.test(ex)) return null;
    return toMid(market, row.t);
  }
  if (ex !== 'NSE' && ex !== 'BSE' && ex !== 'NSI' && ex !== 'BOM') return null;
  const bse = ex === 'BSE' || ex === 'BOM';
  if (bse && /(^NSE:|\.NS$)/i.test(row.t)) return null;
  const mid = toMid(market, row.t, bse ? 'BSE' : 'NSE');
  return mid && yahooSymbol(mid)?.endsWith(bse ? '.BO' : '.NS') ? mid : null;
}

type PriceFile = {date: string; px: Record<string, NseDay>};

/** Only extract requested tickers from the stored NSE files, no NSE downloads. */
async function dailyFiles(session: string, rows: ScreenRow[], onlyToday = false): Promise<PriceFile[]> {
  const keys = Array.from({length:onlyToday ? 1 : 110}, (_,i) => 'nse-bhav:' + addDays(session, -i));
  return dbQuery<PriceFile>(
    `SELECT substring(f.key from 10) AS date,
       (SELECT jsonb_object_agg(t, f.data->t) FROM unnest($2::text[]) t) AS px
     FROM sec_frame_cache f WHERE f.key = ANY($1::text[]) AND f.data <> '{}'::jsonb
     ORDER BY f.key DESC LIMIT 65`, [keys, rows.map(r => r.t)]);
}

export async function sessionFile(session: string, rows: ScreenRow[]) {
  const [file] = await dailyFiles(session, rows, true);
  return file;
}

/** Older India snapshots have the two 12-significant-digit closing EMAs but no
 * low. The day's official OHLCV and the identical dated close and range let us
 * invert a single EMA update. Near a rounding boundary require full history. */
export function officialNseClose(session: string, row: ScreenRow, file?: PriceFile): ReclaimClose | undefined {
  if (file?.date !== session || row.scanAt !== session || row.sesD !== Date.parse(session)/86_400_000 ||
      row.pxConflict || row.cc || !passesStrongClose(row, 'IN') || !row.sesC || !row.sesV ||
      !row.ema50 || !row.ema200 || !row['adv$']) return;
  const mid = reclaimMid('IN',row);
  const day = file.px[row.t];
  if (!mid || !yahooSymbol(mid)?.endsWith('.NS') || !day) return;
  const [px, prev, volume, open, high, low] = day;
  if (!open || !high || !low || ![px,prev,volume,open,high,low,row.ema50,row.ema200].every(x => Number.isFinite(x) && x > 0) ||
      low > Math.min(open,px) || high < Math.max(open,px)) return;
  const sig = (x: number) => Number(x.toPrecision(6));
  const value = sig(px * volume / 1e7), chg = sig((px / prev - 1) * 100);
  const dcr = dailyClosingRange(high,low,px,prev);
  if (Number(px.toPrecision(8)) !== row.sesC || value !== row.sesV ||
      Math.abs(chg - row.sesChg!) > 0.01 || dcr == null || sig(dcr) !== row.dcr) return;
  const {ema50,ema200} = row;
  const prior50 = (51 * ema50 - 2 * px) / 49, prior200 = (201 * ema200 - 2 * px) / 199;
  const near = (x:number,y:number) => Math.abs(x/y-1) <= 1e-10;
  if (prior50 <= 0 || prior200 <= 0 || near(low,prior50) || near(low,prior200) || near(px,ema50) || near(px,ema200)) return;
  const lines: (50|200)[] = [];
  if (px > ema200 && low <= prior50 && px > ema50) lines.push(50);
  if (px > ema200 && low <= prior200) lines.push(200);
  return lines.length ? {session,hit:{session,px,high,low,prior50,prior200,ema50,ema200,lines,
    stage:strongStage(row)!,adv:row['adv$'],value,chg,dcr:sig(dcr)}} : {session};
}

export function verifiedHistory(market: ScreenMarket, session: string, row: ScreenRow, body: unknown, files: PriceFile[] = []) {
  const mid = reclaimMid(market, row);
  const meta = (body as any)?.chart?.result?.[0]?.meta;
  if (!mid || meta?.symbol?.toUpperCase() !== yahooSymbol(mid) || meta.dataGranularity !== '1d') return;
  const got = barsFromYahoo(body);
  if (!got || got.partial || got.exchange?.toUpperCase() !== row.scanEx?.toUpperCase()) return;
  let bars = got.bars;
  if (market === 'IN') {
    if (yahooSymbol(mid)?.endsWith('.NS')) {
      bars = overlayNse(bars, files.map(({date, px}) => ({date, day:px[row.t]})));
    }
    bars = adjustIndiaGapsDaily(bars).bars;
  }
  const i = bars.d.length - 1;
  if (bars.d[i] !== session || row.sesD !== Date.parse(session) / 86_400_000 ||
      !row.sesC || Math.abs(bars.c[i] / row.sesC - 1) > 0.000001 ||
      !row.sesChg || Math.abs((bars.c[i] / bars.c[i-1] - 1) * 100 - row.sesChg) > 0.01) return;
  const fields = reclaimFields(bars, market, row.twSt);
  // A truncated feed or a split can yield plausible-looking recent prices but
  // a different long moving average. Reject either kind of basis discrepancy.
  if (!fields.reclaimSeed || !row.ema50 || !row.ema200 ||
      Math.abs(fields.reclaimSeed.ema50 / row.ema50 - 1) > 0.0001 ||
      Math.abs(fields.reclaimSeed.ema200 / row.ema200 - 1) > 0.0001) return;
  return fields.reclaimClose;
}

export async function recoverClosingBars(m: ScreenMarket, session: string, missing: ScreenRow[], now: Date) {
  const batchSize = 16;
  const slot = Math.floor(now.getTime() / 300_000);
  const start = (slot * batchSize) % missing.length;
  const batch = missing.slice(start).concat(missing.slice(0, start)).slice(0, batchSize);
  const results: [ScreenRow, ReclaimClose][] = [];
  const file = m === 'IN' ? await sessionFile(session, batch) : undefined;
  const remaining = batch.filter(r => {
    const close = officialNseClose(session, r, file);
    if (!close) return true;
    results.push([r,close]);
    return false;
  });
  const files = m === 'IN' && remaining.length ? await dailyFiles(session, remaining) : [];
  const until = Date.parse(session) / 1000 + 86_400;
  const from = until - (TECH_FIGURE_DAYS + 10) * 86_400;
  for (let i=0; i<remaining.length; i+=4) {
    await Promise.all(remaining.slice(i, i+4).map(async r => {
      const mid = reclaimMid(m, r);
      const symbol = mid && yahooSymbol(mid);
      if (!symbol) return;
      const host = slot % 2 ? 'query1' : 'query2';
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${from}&period2=${until}&interval=1d`;
      try {
        const res = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(6000),
          headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'}});
        if (!res.ok) return;
        const close = verifiedHistory(m, session, r, await res.json(), files);
        if (close) results.push([r, close]);
      } catch { /* Retry on a subsequent scheduled pass. No synthetic price. */ }
    }));
  }
  return results;
}
