import { hasSiteSession } from '@/lib/site-session';
import { indexCloses } from '@/lib/index-history';
import { savedLotSnapshot } from '@/lib/tradebook/server';
import { BOOK_INDICES, comparisonData } from '@/lib/portfolio-performance';

export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  if (!(await hasSiteSession(req))) return Response.json({ error: 'Sign in again.' }, { status: 403 });
  const [snapshot, indices] = await Promise.all([
    savedLotSnapshot().catch(() => null),
    Promise.all(BOOK_INDICES.map((name) => indexCloses(name).catch(() => []))),
  ]);
  return Response.json(comparisonData(snapshot, indices, new Date().toISOString()), {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
