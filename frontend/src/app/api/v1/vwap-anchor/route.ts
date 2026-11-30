// zzz1310d — GET /api/v1/vwap-anchor?market=US|IN&ticker=NVDA → the latest results date the chart's Earnings VWAP starts from.
// Read from data the app already keeps (Earnings Opportunities graded filings; India also the screener.in announcement via the
// stock-screener snapshot). No scraping, no AI. Kept in memory 30 minutes per company.
import { NextRequest, NextResponse } from 'next/server';
import { resultsDateOne } from '@/lib/anchored-vwap-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const memo = new Map<string, { at: number; body: unknown }>();
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const market = sp.get('market') === 'IN' ? 'IN' : 'US';
  const ticker = (sp.get('ticker') || '').trim().toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE|AMEX):/, '').replace(/\.(NS|BO)$/, '');
  if (!/^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(ticker)) return NextResponse.json({ ok: false, error: 'not a ticker' }, { status: 400 });
  const k = `${market}:${ticker}`;
  const hit = memo.get(k);
  if (hit && Date.now() - hit.at < 30 * 60_000) return NextResponse.json(hit.body);
  try {
    const r = await resultsDateOne(market, ticker);
    const body = { ok: true, market, ticker, results: r.results, sources: r.sources };
    if (memo.size > 2000) memo.clear();
    memo.set(k, { at: Date.now(), body });
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ ok: false, market, ticker, results: null, error: 'results date could not be read' });
  }
}
