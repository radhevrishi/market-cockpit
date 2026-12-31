// zzz1439 — GET /api/v1/company-library?market=IN|US            one short entry per company (guidance + documents we hold)
//           GET /api/v1/company-library?market=IN|US&ticker=X   everything for one company: every figure with its sentence and source, every document
// Reads stored public company data only: no AI call, no fetch from another site, nothing about the owner's holdings.
import { NextRequest, NextResponse } from 'next/server';
import { getUniverseBundle, buildUniverseResponse } from '@/lib/guidance-universe-service';
import { commitmentHistory, passageContext } from '@/lib/library-history';
import { kvMGet } from '@/lib/kv';
import { extractKey } from '@/lib/guidance-extract-reader';
import { getDoc, readIndexStrict, realDocsKv } from '@/lib/guidance-docs-store';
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
  if (ticker) return build(market, ticker, sp);
  return cachedRoute(req, { key: `company-library|${market}|${ticker}`, freshMs: 5 * 60_000, staleMs: 60 * 60_000, cacheControl: 'no-store',
    // an answer where a source failed is shown (it says so) but not kept
    cacheable: (a) => a.status === 200 && a.text.includes('"missing":[]'), handler: () => build(market, ticker) });
}

async function build(market: LibMarket, ticker: string, sp?: URLSearchParams): Promise<Response> {
  const missing: string[] = [];
  const [records, docs, snap] = await Promise.all([
    getUniverseBundle(Date.now()).then((b) => buildUniverseResponse(b, { market }).records).catch(() => { missing.push('guidance'); return [] as any[]; }),
    readIndexStrict(realDocsKv()).then(idx => (idx?.rows || []).filter(d => d.market === market)).catch(() => { missing.push('documents'); return []; }),
    getSnapshot(market).catch(() => null),
  ]);
  if (!snap) missing.push('stock data');
  const all = buildLibrary(records as any[], docs, snap?.rows || [], market);
  const meta = { ok: true, market, builtAt: new Date().toISOString(), stockDataAt: snap?.builtAt ?? null, missing };
  if (ticker) {
    const e = all.find((x) => x.t === ticker) || null;
    const issuer = docs.filter(d => d.ticker?.toUpperCase() === ticker);
    const raw = await kvMGet(issuer.map(d => extractKey(d.docId))).catch(() => []);
    const history = commitmentHistory(issuer,raw);
    const row = history.rows.find(r => r.doc === sp?.get('doc') && r.version === sp.get('version') &&
      r.period === sp.get('period') && String(r.index) === sp.get('passage'));
    const doc = row ? await getDoc(row.doc).catch(() => null) : null;
    const context = row && doc && doc.market === market && doc.ticker === ticker && doc.url === row.url && doc.filedAt === row.date
      ? passageContext(doc.text,row.quote) : null;
    return NextResponse.json({ ...meta, history, context, entry: e, documents: issuer.map((d) => ({ id: d.docId, kind: d.kind, date: String(d.filedAt).slice(0, 10), url: d.url })) }, {headers:{'Cache-Control':'private, no-store'}});
  }
  return NextResponse.json({ ...meta, documents: docs.length, rows: all.map(listEntry) });
}
