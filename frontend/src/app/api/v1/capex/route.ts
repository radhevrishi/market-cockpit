// zzz1310c — Capex Tracker news.
//   GET  ?market=IN|US&days=365          ranked capex projects (small / mid caps first), with every factor and source
//   GET  ?market=IN|US&ticker=PGEL       one company's capex journey (every project and sighting on file)
//   POST ?run=1[&days=N]                 collect now (owner / service key) — the scheduled job 'capex-news' does this 3× a day
import { NextRequest, NextResponse } from 'next/server';
import { siteAuthOk } from '@/lib/site-auth-request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const marketOf = (v: string | null) => ((v || '').toUpperCase() === 'US' ? 'US' : 'IN') as 'IN' | 'US';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const market = marketOf(sp.get('market'));
  try {
    // zzz1313 — every capex-worthy India company as a capex-engine row, from our stored screener.in pages (no upload)
    if (sp.get('rows') === '1') {
      const { autoCapexRows } = await import('@/lib/capex/auto-rows-server');
      return NextResponse.json(await autoCapexRows(sp.get('force') === '1'), { headers: { 'cache-control': 'no-store' } });
    }
    const s = await import('@/lib/capex/server');
    const ticker = (sp.get('ticker') || '').trim().toUpperCase();
    if (ticker) {
      if (!/^[A-Z0-9&.\-]{1,20}$/.test(ticker)) return NextResponse.json({ ok: false, error: 'bad ticker' }, { status: 400 });
      return NextResponse.json(await s.capexJourney(market, ticker), { headers: { 'cache-control': 'no-store' } });
    }
    const days = Math.max(30, Math.min(1825, Number(sp.get('days')) || 365));
    return NextResponse.json(await s.capexBoard(market, days), { headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await siteAuthOk(req))) return NextResponse.json({ ok: false, error: 'owner or service key required' }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  if (sp.get('run') !== '1') return NextResponse.json({ ok: false, error: 'add ?run=1' }, { status: 400 });
  try {
    const { collectCapex } = await import('@/lib/capex/server');
    const d = Number(sp.get('days'));
    return NextResponse.json(await collectCapex({ days: Number.isFinite(d) && d > 0 ? d : undefined, budgetMs: 4 * 60_000 }));
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}
