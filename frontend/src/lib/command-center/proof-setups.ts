import { dbQuery } from '../db';
import { addDays, marketDate } from '../exchange-calendar';
import { eligible, evaluate, type Filing } from '../ai-screeners/research';
import { getSnapshot } from '../screener/snapshot-cache';
import { datedShortlistEntries, evidenceDate } from './research-shortlists';

export const PROOF_SETUPS_KIND = 'cc-execution-proof-v1';

/** Refresh only from the scheduled, authenticated Radar coverage with already-loaded filings. */
export async function archiveExecutionProof(filings: readonly Filing[], generatedAt: string, now = new Date()) {
  const maxAge = 7 * 86_400_000;
  const fresh = (at?: string | null) => {
    const age = now.getTime() - Date.parse(at ?? '');
    return age >= 0 && age <= maxAge;
  };
  if (!fresh(generatedAt) || !filings.length) return;
  const snapshot = await getSnapshot('IN');
  if (!snapshot?.rows.length || !fresh(snapshot.builtAt)) return;
  const byTicker = new Map(filings.map(f => [f.symbol?.toUpperCase(), f]));
  const today = marketDate('IN', now);
  const hits = snapshot.rows.flatMap(r => {
    const filing = byTicker.get(r.t.toUpperCase());
    if (!filing || !eligible('IN', r)) return [];
    const result = evaluate('IN', 'PROOF', r, now.getTime(), filing);
    return result?.pass ? [{ ticker: result.ticker, date: evidenceDate('IN', result.filing?.date) }] : [];
  });
  const dates = new Map<string, Record<string, true>>();
  for (const e of datedShortlistEntries('ai:PROOF', hits, today)) {
    const names = dates.get(e.date) ?? Object.create(null) as Record<string, true>;
    names[e.ticker] = true;
    dates.set(e.date, names);
  }
  for (const [date, names] of dates) {
    await dbQuery(
      `INSERT INTO screener_store (market, ticker, kind, payload, updated_at) VALUES ('IN', $1, $2, $3::jsonb, now())
       ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = screener_store.payload || EXCLUDED.payload, updated_at = now()
       WHERE NOT screener_store.payload @> EXCLUDED.payload`,
      [date, PROOF_SETUPS_KIND, JSON.stringify(names)],
    );
  }
  await dbQuery("DELETE FROM screener_store WHERE market = 'IN' AND kind = $1 AND ticker < $2", [PROOF_SETUPS_KIND, addDays(today, -7)]);
}
