import { NextRequest, NextResponse } from 'next/server';
import { chartFilingFigures, cleanLabTicker } from '@/lib/company-lab/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;

export async function GET(req: NextRequest) {
  const market = req.nextUrl.searchParams.get('market');
  const ticker = cleanLabTicker(req.nextUrl.searchParams.get('ticker') ?? '');
  if ((market !== 'US' && market !== 'IN') || !ticker) {
    return NextResponse.json({ ok: false, error: 'Invalid market or ticker' }, { status: 400 });
  }
  try {
    const figures = await chartFilingFigures(market, ticker, req.nextUrl.searchParams.get('cashLine')==='1');
    return NextResponse.json({ ok: true, market, ticker, figures }, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch {
    return NextResponse.json({ ok: false, error: 'Chart filings unavailable' }, { status: 503 });
  }
}
