import { NextRequest, NextResponse } from 'next/server';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { yieldToServer } from '@/lib/screener/yield';
import { eligible, evaluate, rankCandidates, type Candidate, type Filing, type Research } from '@/lib/ai-screeners/research';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const problem = (message: string, status = 503) => NextResponse.json({ error: message }, { status, headers: { 'cache-control': 'no-store' } });

// Only an explicit visit to Execution Proof requires the India dossier scan. Use
// the same 90-day reader and cache as the existing Transformation Radar page.
async function radar() {
  const { GET: read } = await import('../../concall-intel/transformation-screener/route');
  const response = await read(new NextRequest('http://local/api/v1/concall-intel/transformation-screener?days=90&limit=1000'));
  if (!response.ok) throw new Error('Radar unavailable');
  const result = await response.json();
  if (result.building) return null;
  if (result.error || !Array.isArray(result.entries) || !result.analyzed) throw new Error('No scan');
  return result as { generated_at: string; entries: Filing[]; companies?: number };
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const market = params.get('market'), view = params.get('view');
  if (view === 'PAT') {
    if (market !== 'IN') return problem('The ₹1,000 Cr PAT screen uses Indian company accounts.', 400);
    try {
      const { getPatResearch } = await import('@/lib/ai-screeners/pat-runway-server');
      const result = await getPatResearch();
      return result
        ? NextResponse.json(result, { headers: { 'cache-control': 'private, max-age=60' } })
        : problem('Indian market data is not ready yet. Try again shortly.');
    } catch {
      return problem('Could not read the latest Indian company accounts. Please retry.');
    }
  }
  if ((market !== 'IN' && market !== 'US') || (view !== 'PROOF' && view !== 'CASH')) return problem('Unknown research screen or market.', 400);
  if (view === 'PROOF' && market !== 'IN') return problem('Execution Proof needs Indian filing coverage.', 400);
  try {
    const snap = await getSnapshot(market);
    if (!snap?.rows.length) return problem('Market data is not ready yet. Try again shortly.');
    const scan = view === 'PROOF' ? await radar() : null;
    if (view === 'PROOF' && !scan) return problem('Transformation Radar is still scanning. Retry in a minute.');
    const now = Date.now();
    const stale = (stamp: string) => !(Date.parse(stamp) <= now && now - Date.parse(stamp) <= 7 * 86400000);
    if (stale(snap.builtAt) || (scan && stale(scan.generated_at))) return problem('The latest data is undated or outside the seven-day freshness window.');
    const files = new Map(scan?.entries.filter(f => f.symbol).map(f => [f.symbol.toUpperCase(), f]));
    const results: Candidate[] = [];
    let universe = 0, i = 0;
    for (const r of snap.rows) {
      if (++i % 200 === 0) await yieldToServer();
      if (!r.t || !eligible(market, r)) continue;
      universe++;
      const candidate = evaluate(market, view, r, now, files.get(r.t.toUpperCase()));
      if (candidate) results.push(candidate);
    }
    const result: Research = { market, view, snapshot: snap.builtAt, radar: scan?.generated_at ?? null,
      eligible: universe, evaluated: results.length, ...rankCandidates(results) };
    return NextResponse.json(result, { headers: { 'cache-control': 'private, max-age=60' } });
  } catch {
    return problem('Could not read the latest market or filing data. Please retry.');
  }
}
