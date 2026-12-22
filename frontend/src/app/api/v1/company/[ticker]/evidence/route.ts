// zzz1446 — GET /api/v1/company/<ticker>/evidence?market=IN|US — every stored score of one company, for the company page.
import { NextRequest, NextResponse } from 'next/server';
import { buildEvidence } from '@/lib/evidence-page-server';
import { cachedRoute } from '@/lib/server-memo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: Promise<{ ticker: string }> }) {
  const t = decodeURIComponent((await params).ticker || '').trim().toUpperCase(), market = new URL(req.url).searchParams.get('market') === 'US' ? 'US' as const : 'IN' as const;
  if (!/^[A-Z0-9][A-Z0-9&.\-]{0,19}$/.test(t)) return NextResponse.json({ ok: false, error: 'Not a ticker.' }, { status: 400 });
  return cachedRoute(req, { key: `evidence|${market}|${t}`, freshMs: 5 * 60_000, staleMs: 60 * 60_000, cacheControl: 'no-store',
    // an answer with a silent source, or with the Multibagger grades still being worked out, is shown but not kept
    cacheable: (a) => a.status === 200 && a.text.includes('"failed":[]') && !a.text.includes('"mb":{"at":null'), handler: async () => NextResponse.json(await buildEvidence(market, t)) });
}
