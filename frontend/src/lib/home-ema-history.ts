// Initial rollout only. Existing snapshots have Strong Close figures but no
// low. Recover the exact session on the screener's adjusted price basis.
import { dbQuery } from './db';
import { toMid, yahooSymbol } from './alerts/types';
import { addDays, prevTradingDay, sessionCloseUtc } from './exchange-calendar';
import { unpackSeries, getDailySeries, seriesAgeMs, type DailySeries } from './chart-data';
import { reclaimFields, type ReclaimClose } from './screener/ema-reclaim';
import { adjustIndiaGapsDaily, barsFromYahoo, overlayNse, TECH_FIGURE_DAYS, emaOf, type NseDay } from './screener/tech';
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
  if (Number(px.toPrecision(8)) !== row.sesC || Math.abs(value / row.sesV - 1) > 0.00001 ||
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

// The chart endpoint keeps raw daily bars under chart-series:v1. Compare price,
// DCR and EMA on the same session and currency. A quote bar cannot confirm the
// close if it was captured during trading. The screener supplies the strict
// Strong Close and turnover, so last-trade volume need not equal NSE turnover.
export function chartReclaim(m: ScreenMarket, session: string, r: ScreenRow, series: DailySeries, fetchedAt: number): ReclaimClose | undefined {
  const closeAt = sessionCloseUtc(m, session);
  const mid = reclaimMid(m, r);
  const end = Date.parse(session);
  if (!mid || !closeAt || !(fetchedAt >= closeAt) || r.pxConflict || r.cc ||
      r.scanAt !== session || r.sesD !== end / 86400000 || !passesStrongClose(r, m) ||
      !r.sesC || !r.sesV || !r.ema50 || !r.ema200 || !r['adv$'] ||
      series.granularity !== '1d' || series.symbol.toUpperCase() !== yahooSymbol(mid) ||
      series.exchange?.toUpperCase() !== r.scanEx?.toUpperCase() ||
      series.currency !== (m === 'IN' ? 'INR' : 'USD')) return;
  const from = end - TECH_FIGURE_DAYS * 86400000;
  const bars = series.bars.filter(b => b.t >= from && b.t <= end);
  const L = bars.length - 1;
  if (L < 200 || bars[L].t !== end || bars[L-1].t !== Date.parse(prevTradingDay(m, session))) return;
  if (series.bars[series.bars.length-1]?.t === end && series.lastBarSynthetic &&
      (!(Date.parse(series.quoteAt ?? '') >= closeAt - 60_000) || series.lastBarOpenInferred)) return;
  if (bars.some((b,i) => !(b.c > 0) || !Number.isFinite(b.c) || (i > 0 && b.t <= bars[i-1].t))) return;
  const {c, o, h:high, l:low, v} = bars[L];
  const px = r.sesC;
  if (![o,high,low,v].every(x => Number.isFinite(x) && x > 0) ||
      low > Math.min(o,c,px) || high < Math.max(o,c,px) || high === low ||
      Math.abs(c/px-1) > 0.001) return;
  const prev = bars[L-1].c;
  const dcr = dailyClosingRange(high,low,px,prev);
  if (dcr == null || dcr <= 80 || Math.abs(dcr - r.dcr!) > 1 ||
      Math.abs((px/prev-1)*100 - r.sesChg!) > 0.3) return;
  const history = bars.slice(0,L).map(b => b.c);
  const prior50 = emaOf(history,50), prior200 = emaOf(history,200);
  if (!prior50 || !prior200) return;
  const ema50 = prior50 + 2*(px-prior50)/51, ema200 = prior200 + 2*(px-prior200)/201;
  if (Math.abs(ema50/r.ema50-1) > 0.0025 || Math.abs(ema200/r.ema200-1) > 0.0025) return;
  // Do not infer a touch if the chart and screener disagree on its side.
  const prior50Screen = (51*r.ema50-2*px)/49, prior200Screen = (201*r.ema200-2*px)/199;
  const crosses = (level:number) => low <= level && px > level;
  if ((px > ema200) !== (px > r.ema200) || crosses(prior50) !== crosses(prior50Screen) ||
      crosses(prior200) !== crosses(prior200Screen)) return;
  const lines: (50|200)[] = [];
  if (px > ema200 && crosses(prior50)) lines.push(50);
  if (px > ema200 && crosses(prior200)) lines.push(200);
  return lines.length ? {session,hit:{session,px,high,low,prior50,prior200,ema50,ema200,lines,
    stage:strongStage(r)!,adv:r['adv$'],value:r.sesV,chg:r.sesChg!,dcr:r.dcr!}} : {session};
}

/** Bounded, read-only path for Home. The cache stores raw bars, so apply the
 * same corporate-action adjustment and recent gap fill used on the chart. */
export async function storedReclaims(m: ScreenMarket, session: string, missing: ScreenRow[]) {
  const byKey = new Map(missing.slice(0,16).map(r => ['chart-series:v1:'+m+':'+r.t+':10y:auto', r]));
  const found = new Map<string,ReclaimClose>();
  if (!byKey.size) return found;
  const items = await dbQuery<{key:string; data:unknown; fetched_at:Date|string}>(
    'SELECT key,data,fetched_at FROM sec_frame_cache WHERE key = ANY($1::text[]) AND fetched_at >= $2',
    [[...byKey.keys()],new Date(sessionCloseUtc(m,session)!).toISOString()]);
  for (const item of items) {
    const row = byKey.get(item.key);
    if (!row) continue;
    try {
      const series = unpackSeries(item.data);
      if (!series) continue;
      if (m === 'IN') {
        const {adjustIndiaGaps} = await import('./exit-rule');
        const {fillIndiaFromBhav} = await import('./india-bhav-fill');
        const adjusted = adjustIndiaGaps(series.bars);
        series.bars = (await fillIndiaFromBhav(adjusted.bars,row.t)).bars;
      }
      const close = chartReclaim(m,session,row,series,new Date(item.fetched_at).getTime());
      if (close) found.set(row.t,close);
    } catch { /* a malformed saved chart must not suppress the other candidates */ }
  }
  return found;
}

export async function recoverClosingBars(m: ScreenMarket, session: string, missing: ScreenRow[], now: Date) {
  const batchSize = 16;
  const slot = Math.floor(now.getTime() / 300_000);
  const start = (slot * batchSize) % missing.length;
  const batch = missing.slice(start).concat(missing.slice(0, start)).slice(0, batchSize);
  const results: [ScreenRow, ReclaimClose][] = [];
  const file = m === 'IN' ? await sessionFile(session, batch).catch(() => undefined) : undefined;
  const remaining = batch.filter(r => {
    const close = officialNseClose(session, r, file);
    if (!close) return true;
    results.push([r,close]);
    return false;
  });
  const files = m === 'IN' && remaining.length ? await dailyFiles(session, remaining).catch(() => []) : [];
  const until = Date.parse(session) / 1000 + 86_400;
  const from = until - (TECH_FIGURE_DAYS + 10) * 86_400;
  for (let i=0; i<remaining.length; i+=4) {
    await Promise.all(remaining.slice(i, i+4).map(async r => {
      const mid = reclaimMid(m, r);
      const symbol = mid && yahooSymbol(mid);
      if (!symbol) return;
      const series = await getDailySeries(m,r.t,'10y').catch(() => null);
      if (series) {
        const recovered = chartReclaim(m,session,r,series,Date.now()-seriesAgeMs(m,r.t,'10y'));
        if (recovered) { results.push([r,recovered]); return; }
      }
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
