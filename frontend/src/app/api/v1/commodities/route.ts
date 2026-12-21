import { NextResponse } from 'next/server';
import { getDailySeries } from '@/lib/chart-data';
import { COMMODITIES } from '@/lib/commodities';
import { dollarVolumeAverage, dollarVolumeBars } from '@/lib/dollar-volume';
import { swrGet, privateCache, swrHeaders } from '@/lib/swr-cache';

export const dynamic = 'force-dynamic';

async function readContract(contract: (typeof COMMODITIES)[number]) {
  const data = await getDailySeries('US', contract.symbol, '2y').catch(() => null);
  const series = data?.symbol === contract.symbol && data.currency === 'USD' ? data.bars : [];
  const values = dollarVolumeBars(series, contract.symbol, 'USD', 'D');
  const bar = series.at(-1);
  const previous = series.at(-2);
  return { symbol: contract.symbol, price: bar?.c ?? null,
    change: bar && previous?.c ? 100 * (bar.c / previous.c - 1) : null,
    asOf: bar ? new Date(bar.t).toISOString().slice(0, 10) : null,
    dollarVolume: values.at(-1) ?? null, average20: dollarVolumeAverage(values, 20) };
}

async function build() {
  const rows: Awaited<ReturnType<typeof readContract>>[] = [];
  for (let i = 0; i < COMMODITIES.length; i += 4) {
    rows.push(...await Promise.all(COMMODITIES.slice(i, i + 4).map(readContract)));
  }
  return rows;
}

export async function GET() {
  try {
    const r = await swrGet({ key: 'commodities-dollar-volume-v1', freshMs: 5 * 60_000, maxStaleMs: 60 * 60_000,
      waitMs: 20_000, readWaitMs: 1400, failureRetryMs: 180_000, build, isUsable: rows => rows.some(row => row.price !== null) });
    return NextResponse.json({ ok: true, rows: r.value, stale: r.state === 'stale' }, { headers: swrHeaders(r, privateCache(120, 600)) });
  } catch {
    return NextResponse.json({ ok: false, error: 'Commodity quotes are temporarily unavailable.' }, { status: 503 });
  }
}
