// zzz1368 — server side of lib/filing-leak: the company's own name (stock-screener snapshot) and a purge of stored rows that carry
// another company's filing. Run by the filing-archive and transformational-archive jobs; safe to run often (only flagged rows go).
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { namesOtherCompany } from '@/lib/filing-leak';

const names: Partial<Record<'IN' | 'US', { built: string; at: number; map: Map<string, string> }>> = {};
export async function companyNames(market: 'IN' | 'US'): Promise<Map<string, string>> {
  const m = names[market];
  if (m && Date.now() - m.at < 30 * 60_000) return m.map;
  const snap = await Promise.race([getSnapshot(market), new Promise<null>((r) => setTimeout(() => r(null), 4000))]).catch(() => null);
  if (!snap) return m?.map || new Map();
  const map = new Map<string, string>();
  for (const row of snap.rows as any[]) if (row?.t && row.n) map.set(String(row.t).toUpperCase(), String(row.n));
  names[market] = { built: snap.builtAt, at: Date.now(), map };
  return map;
}
export async function companyNameOf(market: 'IN' | 'US', ticker: string): Promise<string | null> {
  return (await companyNames(market).catch(() => new Map<string, string>())).get(ticker.toUpperCase()) || null;
}

/** Deletes stored rows whose filing line names another company. Never throws. */
export async function purgeLeakedFilings(): Promise<{ transformational: number; intel: number; archive: number }> {
  const out = { transformational: 0, intel: 0, archive: 0 };
  try {
    const { ensureSchema } = await import('@/lib/db-migrate');
    if (!(await ensureSchema())) return out;
    const { dbQuery } = await import('@/lib/db');
    const { yieldToServer } = await import('@/lib/screener/yield');
    const IN = await companyNames('IN').catch(() => new Map<string, string>());
    const US = await companyNames('US').catch(() => new Map<string, string>());
    const nameOf = (m: string, t: string, own?: string | null) => own || (m === 'US' ? US : IN).get(String(t || '').toUpperCase()) || null;
    const re = '(informed|intimated|submitted|announced)\\s+(to\\s+)?the\\s+exchange';
    const tg = await dbQuery<any>(`SELECT id, market, ticker, data->>'company' AS company, data->>'headline' AS h, data->>'quote' AS q, data->>'whatChanged' AS w
      FROM transformational_event WHERE (data->>'headline') ~* $1 OR (data->>'quote') ~* $1 OR (data->>'whatChanged') ~* $1 LIMIT 20000`, [re]).catch(() => []);
    const tgBad: string[] = [];
    for (let i = 0; i < tg.length; i++) {
      const r = tg[i], co = nameOf(r.market, r.ticker, r.company);
      if ([r.h, r.q, r.w].some((t) => namesOtherCompany(t, co, r.ticker))) tgBad.push(r.id);
      if (i % 500 === 499) await yieldToServer();
    }
    for (let i = 0; i < tgBad.length; i += 500) await dbQuery('DELETE FROM transformational_event WHERE id = ANY($1::text[])', [tgBad.slice(i, i + 500)]).catch(() => 0);
    out.transformational = tgBad.length;
    const ie = await dbQuery<any>(`SELECT id, market, ticker, company, headline FROM intel_event WHERE headline ~* $1 LIMIT 20000`, [re]).catch(() => []);
    const ieBad = ie.filter((r) => namesOtherCompany(r.headline, nameOf(/US/.test(String(r.market)) ? 'US' : 'IN', r.ticker, r.company), r.ticker)).map((r) => r.id);
    for (let i = 0; i < ieBad.length; i += 500) await dbQuery('DELETE FROM intel_event WHERE id = ANY($1::text[])', [ieBad.slice(i, i + 500)]).catch(() => 0);
    out.intel = ieBad.length;
    // the India filing archive keeps the NSE summary line in `text`
    const fa = await dbQuery<any>(`SELECT id, symbol, text FROM filing_archive WHERE market='IN' AND text ~* $1 AND d >= (now() - interval '120 days')::date LIMIT 100000`, [re]).catch(() => []);
    const faBad: string[] = [];
    for (let i = 0; i < fa.length; i++) {
      const r = fa[i];
      if (namesOtherCompany(r.text, IN.get(String(r.symbol).toUpperCase()) || null, r.symbol)) faBad.push(r.id);
      if (i % 2000 === 1999) await yieldToServer();
    }
    for (let i = 0; i < faBad.length; i += 500) await dbQuery('DELETE FROM filing_archive WHERE id = ANY($1::text[])', [faBad.slice(i, i + 500)]).catch(() => 0);
    out.archive = faBad.length;
  } catch (e: any) { console.warn('[filing-leak] purge failed:', e?.message || e); }
  return out;
}
