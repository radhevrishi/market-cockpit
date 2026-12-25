// GET /api/v1/portfolio/thesis-check[?also=IN:ABC,US:XYZ]  → every holding with its figures and its automatic reason (the page adds the owner's own)
// GET /api/v1/portfolio/thesis-check?alerts=1              → only holdings whose reason has a newly broken rule (Home, daily action list)
// Owner only (the /api/v1/portfolio prefix is protected). Stored data, no AI.
import { NextRequest, NextResponse } from 'next/server';
import { thesisAlerts, thesisBook } from '@/lib/thesis-check-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams, headers = { 'Cache-Control': 'private, no-store' };
  try {
    if (sp.get('alerts') === '1') { const { alerts, failed, checked, book } = await thesisAlerts(); return NextResponse.json({ ok: true, at: book.at, alerts, checked, holdings: book.rows.length, failed }, { headers }); }
    const also = String(sp.get('also') || '').toUpperCase().split(',').filter((x) => /^(IN|US):[A-Z0-9][A-Z0-9&._-]{0,23}$/.test(x)).slice(0, 100);
    return NextResponse.json(await thesisBook(also), { headers });
  } catch (e: any) {
    console.warn('[thesis-check]', String(e?.message || e).slice(0, 160));
    return NextResponse.json({ ok: false, error: 'The check could not be done just now.' }, { status: 503, headers });
  }
}
