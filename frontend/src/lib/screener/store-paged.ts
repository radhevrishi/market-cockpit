// zzz1366 — read every screener_store row of one kind in pages of 300 (ticker order), pausing between pages.
// One SELECT of all ~2,600 India company pages (or all price-figure rows) made the database driver parse every row's
// JSON in one go and held the server ~0.5–1 s at the :05/:25/:45 builds. Same rows, same result; null = a page failed
// (callers keep their old all-or-nothing meaning: a half-read store is never used).
import { dbQuery } from '@/lib/db';
import { yieldToServer } from './yield';

export const STORE_PAGE = 300;

export async function pagedStoreRows<T extends { ticker: string }>(market: 'US' | 'IN', kind: string, extraCols = '', page = STORE_PAGE): Promise<T[] | null> {
  const out: T[] = [];
  let after = '';
  for (;;) {
    const rows = await dbQuery<T>(
      `SELECT ticker, payload${extraCols ? `, ${extraCols}` : ''} FROM screener_store WHERE market = $1 AND kind = $2 AND ticker > $3 ORDER BY ticker LIMIT $4`,
      [market, kind, after, page]).catch(() => null);
    if (!rows) return null;
    for (const r of rows) out.push(r);
    if (rows.length < page) return out;
    after = rows[rows.length - 1].ticker;
    await yieldToServer();
  }
}
