import { createHash, createHmac, randomBytes } from 'node:crypto';
import { dbQuery } from './db';
import { ensureSchema } from './db-migrate';
import { ownerCredentialFingerprint, SITE_COOKIE, SITE_COOKIE_MAX_AGE_S } from './site-auth';

const cookiePattern = new RegExp(`(?:^|;\\s*)${SITE_COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`);
const digestToken = (token: string) => createHash('sha256').update(token).digest('hex');

function tokenHash(req: Request): string | null {
  const token = cookiePattern.exec(req.headers.get('cookie') ?? '')?.[1];
  return token ? digestToken(token) : null;
}

function bindOwner(owner: string, hash: string): string {
  return createHmac('sha256', owner).update(`mc-owner-session:v1:${hash}`).digest('hex');
}

async function requireSessionStore(): Promise<void> {
  if (!(await ensureSchema())) throw new Error('Owner session store is unavailable.');
}

export async function createSiteSession(req: Request): Promise<string> {
  const owner = await ownerCredentialFingerprint();
  if (!owner) throw new Error('Owner credentials are unavailable.');
  await requireSessionStore();
  const token = randomBytes(32).toString('base64url');
  const hash = digestToken(token);
  await dbQuery(`
    WITH expired AS (
      DELETE FROM owner_site_session WHERE expires_at <= now() OR token_hash = $4
    )
    INSERT INTO owner_site_session (token_hash, owner_binding, expires_at)
    VALUES ($1, $2, now() + $3 * interval '1 second')`, [hash, bindOwner(owner, hash), SITE_COOKIE_MAX_AGE_S, tokenHash(req)]);
  return token;
}

export async function getSiteSessionOwner(req: Request): Promise<string | null> {
  const hash = tokenHash(req);
  if (!hash) return null;
  const owner = await ownerCredentialFingerprint();
  if (!owner) return null;
  try {
    await requireSessionStore();
    const active = await dbQuery(`SELECT 1 FROM owner_site_session
      WHERE token_hash = $1 AND owner_binding = $2 AND expires_at > now()`, [hash, bindOwner(owner, hash)]);
    return active.length > 0 ? owner : null;
  } catch {
    return null;
  }
}

export async function hasSiteSession(req: Request): Promise<boolean> {
  return (await getSiteSessionOwner(req)) !== null;
}

export async function revokeSiteSession(req: Request): Promise<void> {
  const hash = tokenHash(req);
  if (!hash) return;
  await requireSessionStore();
  await dbQuery('DELETE FROM owner_site_session WHERE token_hash = $1', [hash]);
}
