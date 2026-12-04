// zzz883 — "is this request from the owner?" for route handlers that are not under a protected prefix but have an owner-only switch.
import { hasServiceKey } from './site-auth';
import { hasSiteSession } from './site-session';

export async function siteAuthOk(req: Request): Promise<boolean> {
  return hasServiceKey(req.headers.get('x-mc-key'))
    || hasServiceKey(req.headers.get('x-cron-secret'))
    || await hasSiteSession(req);
}
