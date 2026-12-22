// zzz1439 — GET /api/v1/company-library?market=IN|US            one short entry per company (guidance + documents we hold)
//           GET /api/v1/company-library?market=IN|US&ticker=X   everything for one company: every figure with its sentence and source, every document
// Reads stored public company data only: no AI call, no fetch from another site, nothing about the owner's holdings.
import { NextRequest, NextResponse } from 'next/server';
import { getUniverseBundle, buildUniverseResponse } from '@/lib/guidance-universe-service';
import { listDocs } from '@/lib/guidance-docs-store';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { buildLibrary, listEntry, type LibMarket } from '@/lib/company-library';
import { cachedRoute } from '@/lib/server-memo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 45;

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const market: LibMarket = String(sp.get('market') || 'IN').toUpperCase() === 'US' ? 'US' : 'IN';
  const ticker = String(sp.get('ticker') || '').trim().toUpperCase();
  if (ticker && !/^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(ticker)) return NextResponse.json({ ok: false, error: 'Not a ticker.' }, { status: 400 });
  return cachedRoute(req, { key: `company-library|${market}|${ticker}`, freshMs: 5 * 60_000, staleMs: 60 * 60_000, cacheControl: 'no-store',
    // an answer where a source failed is shown (it says so) but not kept
    cacheable: (a) => a.status === 200 && a.text.includes('"missing":[]'), handler: () => build(market, ticker) });
}

async function build(market: LibMarket, ticker: string): Promise<Response> {
  const missing: string[] = [];
  const [records, docs, snap] = await Promise.all([
    getUniverseBundle(Date.now()).then((b) => buildUniverseResponse(b, { market }).records).catch(() => { missing.push('guidance'); return [] as any[]; }),
    listDocs({ market }).catch(() => { missing.push('documents'); return []; }),
    getSnapshot(market).catch(() => null),
  ]);
  if (!snap) missing.push('stock data');
  const all = buildLibrary(records as any[], docs, snap?.rows || [], market);
  const meta = { ok: true, market, builtAt: new Date().toISOString(), stockDataAt: snap?.builtAt ?? null, missing };
  if (ticker) {
    const e = all.find((x) => x.t === ticker) || null;
    return NextResponse.json({ ...meta, entry: e, documents: docs.filter((d) => String(d.ticker || '').toUpperCase() === ticker).map((d) => ({ id: d.docId, kind: d.kind, date: String(d.filedAt).slice(0, 10), url: d.url })) });
  }
  return NextResponse.json({ ...meta, documents: docs.length, rows: all.map(listEntry) });
}
