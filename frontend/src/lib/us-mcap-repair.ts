// zzz1367 — MARKET VALUE FOR COMPANIES WITH TWO SHARE CLASSES.
//
// The US grade works out market value as shares × price, with shares from the filing's cover page. A company with two share
// classes tags its cover-page count per class, so the plain count is missing (Warner Music, Village Super Market, Ingles: shown
// as $0) or is one class only (Hovnanian: $46M against ~$380M). That puts them in the wrong size bucket and through or out of
// every small / mid filter. Our stock-screener snapshot carries the company's total market value from the exchange list, so
// when the two disagree by more than 2× (or the grade has none) the snapshot figure is used and the row says so.
import { usCapBucket } from '@/lib/us-earnings-core';

export function repairUsMarketCap(row: any, snapMc: number | null | undefined): boolean {
  if (!row || snapMc == null || !Number.isFinite(snapMc) || !(snapMc > 0)) return false;
  const cur = Number(row.market_cap_musd);
  const bad = !Number.isFinite(cur) || !(cur > 0) || cur / snapMc < 0.5 || cur / snapMc > 2;
  if (!bad) return false;
  row.market_cap_graded_musd = Number.isFinite(cur) ? cur : null;
  row.market_cap_musd = snapMc;
  row.market_cap_bucket = usCapBucket(snapMc);
  row.market_cap_source = 'exchange list (filing share count was one class or missing)';
  return true;
}

// zzz1445 — companies whose filing counts ORDINARY shares while the exchange trades a US certificate (ADS) that stands for several of
// them. BeOne (ONC) showed $665 billion instead of about $51 billion. Needed only when the exchange list has no value of its own.
export const SHARES_PER_ADS: Record<string, number> = { ONC: 13, BGNE: 13, ZLAB: 10, LEGN: 2 };
export function repairAdsMarketCap(row: any): boolean {
  const per = SHARES_PER_ADS[String(row?.ticker || '').toUpperCase()];
  const cur = Number(row?.market_cap_musd);
  if (!per || row.market_cap_source || !Number.isFinite(cur) || !(cur > 0)) return false;
  row.market_cap_graded_musd = cur;
  row.market_cap_musd = cur / per;
  row.market_cap_bucket = usCapBucket(row.market_cap_musd);
  row.market_cap_source = `filing share count ÷ ${per} (one traded certificate = ${per} shares)`;
  return true;
}
