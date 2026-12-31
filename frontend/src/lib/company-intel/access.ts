import { safeEqual } from '../site-auth';
import { secretFromRequest } from '../request-secret';

/** A collector credential is valid for uploads only. Never promote it to a site-wide service key. */
export function uploadCredential(req: Pick<Request,'method'|'headers'|'url'>) {
  if (!['POST','DELETE'].includes(req.method) || !/^\/api\/v1\/company-intel\/[^/]+\/?$/.test(new URL(req.url).pathname)) return false;
  const expected = process.env.COMPANY_INTEL_SECRET || process.env.CRON_SECRET;
  const provided = secretFromRequest(req);
  return !!expected && expected.length >= 12 && !!provided && safeEqual(expected,provided);
}
