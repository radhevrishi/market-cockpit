// zzz1380 — GET /api/v1/ops/storage → what uses the database: table sizes, and the key-value store grouped by key family
// (bytes, keys, expired keys, keys without an expiry, oldest/newest write unknown). Owner login or service key only; read-only.
import { NextRequest, NextResponse } from 'next/server';
import { siteAuthOk } from '@/lib/site-auth-request';
import { dbAvailable, dbQuery } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

export async function GET(req: NextRequest) {
  if (!(await siteAuthOk(req))) return NextResponse.json({ ok: false, error: 'owner only' }, { status: 401 });
  if (!dbAvailable()) return NextResponse.json({ ok: false, error: 'no database' });
  const top = Math.min(200, Number(req.nextUrl.searchParams.get('top')) || 80);
  const tables = await dbQuery(`SELECT relname AS t, pg_total_relation_size(c.oid) AS bytes, n_live_tup AS rows, n_dead_tup AS dead
    FROM pg_class c JOIN pg_stat_user_tables s ON s.relid = c.oid ORDER BY 2 DESC LIMIT 40`);
  // family = key up to its 2nd ':' (e.g. "graded:v8"), with digits / dates folded so per-day keys group together
  const fam = await dbQuery(`SELECT regexp_replace(split_part(k, ':', 1) || ':' || split_part(k, ':', 2), '[0-9]{4}-[0-9]{2}-[0-9]{2}', 'DATE') AS f,
      count(*)::int AS keys, sum(octet_length(v))::bigint AS bytes,
      count(*) FILTER (WHERE exp IS NOT NULL AND exp <= now())::int AS expired,
      count(*) FILTER (WHERE exp IS NULL)::int AS no_exp,
      max(octet_length(v))::int AS biggest
    FROM kv_store GROUP BY 1 ORDER BY 3 DESC LIMIT $1`, [top]);
  const sets = await dbQuery(`SELECT split_part(k, ':', 1) || ':' || split_part(k, ':', 2) AS f, count(*)::int AS members FROM kv_set GROUP BY 1 ORDER BY 2 DESC LIMIT 20`);
  const mb = (b: any) => Math.round(Number(b) / 1048576 * 10) / 10;
  return NextResponse.json({
    ok: true,
    tables: tables.map((r: any) => ({ table: r.t, mb: mb(r.bytes), rows: Number(r.rows), dead: Number(r.dead) })),
    kvFamilies: fam.map((r: any) => ({ family: r.f, keys: r.keys, mb: mb(r.bytes), expired: r.expired, noExpiry: r.no_exp, biggestKb: Math.round(r.biggest / 1024) })),
    kvSets: sets,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
