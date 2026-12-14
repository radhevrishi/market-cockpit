import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { Pool } from 'pg';
import { hasSiteSession } from '@/lib/site-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
let pool: Pool | undefined;

function respond(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
function origin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = ['127.0.0.1','localhost'].includes(url.hostname) && process.env.MC_LOCAL_PORTAL === '1';
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin;
  } catch { return null; }
}

const fields = `id,handle,watchlist,valuation,invite_until,
  CASE WHEN suspended THEN 'Suspended' WHEN password_hash IS NOT NULL THEN 'Active'
       WHEN invite_until <= now() THEN 'Expired' ELSE 'Invited' END AS status`;

async function manage(req: Request) {
  // A personal owner session is mandatory, including for service integrations.
  if (!await hasSiteSession(req)) return respond({ error: 'Owner sign-in required.' }, 401);
  const admin = origin(process.env.CUSTOMER_ADMIN_ORIGIN);
  const portal = origin(process.env.CUSTOMER_ORIGIN);
  const db = process.env.CUSTOMER_DATABASE_URL;
  if (!admin || !portal || admin === portal || !db || db === process.env.DATABASE_URL)
    return respond({ configured: false }, 503);
  if (req.method === 'POST' && (req.headers.get('origin') !== admin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json'))
    return respond({ error: 'Use the owner dashboard.' }, 403);
  try {
    if (!pool) {
      pool = new Pool({ connectionString: db, max: 3, connectionTimeoutMillis: 5000, statement_timeout: 8000 });
      pool.on('error', () => console.error('Customer admin database connection unavailable'));
    }
    if (req.method === 'GET') {
      const rows = await pool.query(`SELECT ${fields} FROM portal_accounts ORDER BY created_at DESC`);
      return respond({ configured: true, accounts: rows.rows, portal });
    }
    const input = await req.json().catch(() => null);
    const bad = () => respond({ error: 'Check the account and permissions.' }, 400);
    if (!input || typeof input !== 'object') return bad();
    const { action, id, watchlist, valuation } = input;
    if (action !== 'create' && (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))) return bad();
    if (action === 'create' || action === 'permissions') {
      if (typeof watchlist !== 'boolean' || typeof valuation !== 'boolean' || !(watchlist || valuation)) return bad();
    }
    if (action === 'create' || action === 'reissue') {
      const token = randomBytes(32).toString('base64url');
      const hash = createHash('sha256').update(token).digest('hex');
      const handle = typeof input.handle === 'string' ? input.handle.trim().toLowerCase() : '';
      if (action === 'create' && !/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(handle)) return bad();
      const result = action === 'create'
        ? await pool.query(`INSERT INTO portal_accounts(id,handle,watchlist,valuation,invite_hash,invite_until)
            VALUES ($1,$2,$3,$4,$5,now()+interval '48 hours') RETURNING ${fields}`, [randomUUID(),handle,watchlist,valuation,hash])
        : await pool.query(`UPDATE portal_accounts SET invite_hash=$2,invite_until=now()+interval '48 hours'
            WHERE id=$1 AND password_hash IS NULL AND NOT suspended RETURNING ${fields}`, [id,hash]);
      if (!result.rowCount) return respond({ error: 'Invitation already used or revoked.' }, 409);
      return respond({ account: result.rows[0], invite: portal + '/#invite=' + token });
    }
    if (action === 'remove') {
      const removed = await pool.query('DELETE FROM portal_accounts WHERE id=$1 AND handle=$2', [id,input.handle]);
      return removed.rowCount ? respond({ removed: id }) : bad();
    }
    if (action === 'permissions') {
      const changed = await pool.query(`UPDATE portal_accounts SET watchlist=$2,valuation=$3 WHERE id=$1 RETURNING ${fields}`, [id,watchlist,valuation]);
      return changed.rowCount ? respond({ account: changed.rows[0] }) : bad();
    }
    if (action !== 'suspend' && action !== 'resume') return bad();
    const result = await pool.query(`WITH changed AS (
      UPDATE portal_accounts SET suspended=$2 WHERE id=$1 AND password_hash IS NOT NULL
        AND suspended <> $2 RETURNING ${fields}
    ), revoked AS (DELETE FROM portal_sessions WHERE account_id IN (SELECT id FROM changed))
    SELECT * FROM changed`, [id,action === 'suspend']);
    return result.rowCount ? respond({ account: result.rows[0] }) : bad();
  } catch (e: unknown) {
    if ((e as {code?:string})?.code === '23505') return respond({ error: 'That username is taken.' },409);
    return respond({ error: 'Customer service unavailable. Refresh before trying again.' },503);
  }
}
export const GET = manage;
export const POST = manage;
