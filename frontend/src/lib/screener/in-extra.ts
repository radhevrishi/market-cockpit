// zzz1449 — forensic score for India companies OUTSIDE the stock-screener list (NSE SME platform and BSE-only names). They appear on
// the guidance pages but said "not in our list". The list itself stays as it is: other screens rely on it.
// How it works: a page asks for a ticker the list does not have → the ticker is noted (screener_store, kind 'acc') → the next India
// build (every 20 minutes) reads its yearly accounts from its own screener.in page → the score is served from then on, re-read weekly.
import { dbQuery, getPool } from '@/lib/db';
import { fetchScreenerHtml } from '@/lib/earnings/screener-fetch';
import { marketDate } from '../exchange-calendar';
import { parseBseCode, screenerSymbol } from '@/lib/earnings/screener-documents';
import { pickScreenerHit } from '@/lib/screener-slug-pick';
import { accountsAgeDays, forensicLender, forensicRowFields, type FrRowFields } from '../forensic-risk';
import { inForensicYears, rawFromHtml, type InFigures } from './in-assemble';

export interface ExtraAccounts { bseCode?:string; mcAt?:string; n: string | null; mc: number | null; lender: boolean; fr: NonNullable<InFigures['fr']> }
export interface ExtraStored { acc?: ExtraAccounts; err?: string }
export type ExtraRow = { t: string; n?: string } & FrRowFields;
const TICKER = /^[A-Z0-9][A-Z0-9&-]{1,19}$/;
/** the address is public, so the list of noted names is bounded */
const MAX_KEPT = 600, PER_RUN = 40, REREAD_DAYS = 6;

/** BSE-only companies have their page under the BSE code (ZELIO = 544563). pickScreenerHit never takes a company on a fuzzy match. */
async function bseCodeOf(t: string): Promise<string | null> {
  const res = await fetch(`https://www.screener.in/api/company/search/?q=${encodeURIComponent(t)}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', Accept: 'application/json, text/plain, */*', Referer: 'https://www.screener.in/' }, cache: 'no-store', signal: AbortSignal.timeout(8_000) });
  const slug = res.ok ? pickScreenerHit(t, await res.json())?.slug : null;
  return slug && /^\d{5,7}$/.test(slug) ? slug : null;
}

/** Group accounts first; the parent company's when the group page has none, or older ones. No page under the ticker = the BSE code's page. */
export async function readAccounts(t: string, get: (url: string) => Promise<{ html?: string | null; ageMs?: number|null; cache?:string|null }> = (u) => fetchScreenerHtml(u, 15_000), codeOf: (t: string) => Promise<string | null> = bseCodeOf): Promise<ExtraStored> {
  const own = await readPage(screenerSymbol(t), get);
  if (own.err !== NO_PAGE || /^\d+$/.test(t)) return own;
  const code = await codeOf(t).catch(() => null);
  return code ? readPage(code, get) : own;
}
const NO_PAGE = 'page not found';
async function readPage(slug: string, get: (url: string) => Promise<{ html?: string | null; ageMs?: number|null; cache?:string|null }>): Promise<ExtraStored> {
  const sym = encodeURIComponent(slug);
  let best: ExtraAccounts | null = null, seen = false;
  for (const url of [`https://www.screener.in/company/${sym}/consolidated/`, `https://www.screener.in/company/${sym}/`]) {
    const { html, ageMs, cache } = await get(url);
    if (!html) continue;
    seen = true;
    const raw = rawFromHtml(html, {}), fr = inForensicYears(raw);
    if (!fr) continue;
    if (best && (accountsAgeDays(fr.at) ?? 1e9) >= (accountsAgeDays(best.fr.at) ?? 1e9)) continue;
    // A failed refresh re-writes the last good payload. Keep the actual
    // observation day inside it, never infer it from the database write.
    const code = parseBseCode(html) ?? /BSE:\s*(\d{6})\b/.exec(html)?.[1];
    const bseCode = code && !/NSE:\s*[A-Z0-9]/i.test(html) && (!/^\d+$/.test(slug) || code===slug) ? code : null;
    const age = ageMs ?? (!cache || cache==='miss' ? 0 : NaN);
    const mcAt = age>=0 && age<=365*86400000 ? marketDate('IN', new Date(Date.now()-age)) : null;
    best = { ...(bseCode ? {bseCode, ...(mcAt ? {mcAt} : {})} : {}), n: raw.name, mc: raw.mcapCr, lender: fr.lender || forensicLender(raw.sector, raw.industry), fr };
  }
  return best ? { acc: best } : { err: seen ? 'no yearly accounts on the page' : NO_PAGE };
}

/** Pure: stored accounts → the forensic fields of a row. A noted ticker without a read yet = a bare row ("next data update"). */
export function extraRow(t: string, p: ExtraStored, now = Date.now()): ExtraRow | null {
  if (p.acc) return { t, ...(p.acc.n ? { n: p.acc.n } : {}), ...forensicRowFields('IN', p.acc.fr, { marketCap: p.acc.mc, lender: p.acc.lender, now }) };
  return p.err ? null : { t };
}

/** For the slim stock-screener answer. Never throws; notes unknown tickers for the next build. */
export async function extraForensic(tickers: string[]): Promise<ExtraRow[]> {
  const list = Array.from(new Set(tickers.filter((t) => TICKER.test(t))));
  if (!list.length || !getPool()) return [];
  try {
    const rows = await dbQuery<{ ticker: string; payload: ExtraStored }>(`SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = 'acc' AND ticker = ANY($1)`, [list]);
    const known = new Set(rows.map((r) => r.ticker)), fresh = list.filter((t) => !known.has(t));
    if (fresh.length) await dbQuery(`INSERT INTO screener_store (market, ticker, kind, payload, updated_at) SELECT 'IN', x, 'acc', '{}'::jsonb, now() FROM unnest($1::text[]) x
      WHERE (SELECT count(*) FROM screener_store WHERE market = 'IN' AND kind = 'acc') < $2 ON CONFLICT (market, ticker, kind) DO NOTHING`, [fresh, MAX_KEPT]);
    return [...rows.map((r) => extraRow(r.ticker, r.payload)), ...fresh.map((t): ExtraRow => ({ t }))].filter((r): r is ExtraRow => !!r);
  } catch { return []; }
}

/** At the end of an India build: read the noted companies (never read first, then the oldest). */
export async function refreshExtra(listed: readonly string[], budgetMs: number, notes: string[]): Promise<void> {
  // a company that has joined the main list, or could not be read (a refused page too), is dropped here; the next visit notes the latter again
  await dbQuery(`DELETE FROM screener_store WHERE market = 'IN' AND kind = 'acc' AND (ticker = ANY($1) OR (payload ? 'err' AND updated_at < now() - interval '1 day'))`, [listed]);
  const due = await dbQuery<{ ticker: string; payload: ExtraStored }>(`SELECT ticker, payload FROM screener_store WHERE market = 'IN' AND kind = 'acc'
    AND (payload = '{}'::jsonb OR (payload ? 'acc' AND updated_at < now() - make_interval(days => $1))) ORDER BY (payload = '{}'::jsonb) DESC, updated_at LIMIT $2`, [REREAD_DAYS, PER_RUN]);
  const end = Date.now() + budgetMs;
  let ok = 0, bad = 0;
  for (const { ticker, payload } of due) {
    if (Date.now() > end) break;
    const got = await readAccounts(ticker).catch((): ExtraStored => ({ err: 'not read' }));
    if (got.acc) ok++; else bad++;
    await dbQuery(`UPDATE screener_store SET payload = $2, updated_at = now() WHERE market = 'IN' AND kind = 'acc' AND ticker = $1`, [ticker, JSON.stringify(got.acc || !payload.acc ? got : payload)]);
    await new Promise((r) => setTimeout(r, 400));
  }
  if (due.length) notes.push(`forensic score for companies outside this list (SME, BSE only): ${ok} read this run, ${bad} without usable accounts, ${Math.max(0, due.length - ok - bad)} still waiting`);
}
