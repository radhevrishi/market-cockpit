// zzz1197 — publish a screener snapshot only when its rows changed (cost audit item 3). The India build runs three times an hour and
// the US build four times a day; most runs produce exactly the same rows (nothing new from NSE / SEC / screener.in), yet each one
// rewrote the whole multi-MB JSONB row and made every reader re-load it. Now: the rows' fingerprint is kept in meta.rowsHash; same
// fingerprint → only meta is updated (checkedAt + notes; Postgres keeps the stored rows untouched) and built_at stays, so the page's
// snapshot cache keeps its copy. Any change in a price, figure, profile or rule changes the rows and publishes as before.
// Rollback: SCREENER_ALWAYS_PUBLISH=1.
import { createHash } from 'crypto';
import { publicationQuery as dbQuery } from './build-lease';
import { noteSnapshotWritten, noteSnapshotMetadataWritten } from './snapshot-cache';
import { archiveNewSetups } from '../command-center/new-setups-server';
import { SCREENER_ROWS_V } from './rows-version';
import { NEW_SETUPS_KIND } from '../command-center/new-setups';
import { rowsJson, type ScreenRow, type ScreenMarket } from './types';

export const rowsHashOf = (json: string): string => createHash('sha1').update(json).digest('hex');

/** Pure: should the snapshot be replaced? */
export function shouldPublish(storedHash: string | null | undefined, newHash: string, always = process.env.SCREENER_ALWAYS_PUBLISH === '1'): boolean {
  return always || !storedHash || storedHash !== newHash;
}

export async function publishSnapshot(m: ScreenMarket, rows: ScreenRow[], meta: Record<string, unknown>): Promise<{ published: boolean }> {
  const json = rowsJson(rows);
  const hash = rowsHashOf(json);
  const checkedAt = new Date().toISOString();
  let stored: string | null = null;
  let baseline: { rows: ScreenRow[]; builtAt: string } | null = null;
  try {
    const [existing] = await dbQuery<{ h: string | null; baseline: ScreenRow[] | null; built_at: Date | string }>(
      `SELECT meta->>'rowsHash' AS h, built_at,
         CASE WHEN NOT EXISTS (SELECT 1 FROM screener_store WHERE market = $1 AND ticker = 'market' AND kind = $2) THEN rows END AS baseline
       FROM screener_snapshot WHERE market = $1`, [m, NEW_SETUPS_KIND],
    );
    stored = existing?.h ?? null;
    if (existing?.baseline?.length) baseline = { rows: existing.baseline, builtAt: new Date(existing.built_at).toISOString() };
  } catch { stored = null; } // unknown → publish
  const full = JSON.stringify({ ...meta, rowsHash: hash, rowsV: SCREENER_ROWS_V, checkedAt, runner: process.env.SCREENER_BUILD_RUNNER === 'github' ? 'github' : 'railway' });
  const archive = (observed = rows, at = checkedAt, fingerprint = hash, seed = false) => archiveNewSetups(m, observed, fingerprint, at, seed).catch(e => {
    console.warn('[new-setups] Could not archive', m, e instanceof Error ? e.message : e);
  });
  if (baseline) await archive(baseline.rows, baseline.builtAt, stored ?? 'existing-snapshot', true);
  if (!shouldPublish(stored, hash)) {
    await dbQuery(`UPDATE screener_snapshot SET meta = $2 WHERE market = $1`, [m, full]);
    noteSnapshotMetadataWritten(m, JSON.parse(full));
    await archive();
    return { published: false };
  }
  await dbQuery(`INSERT INTO screener_snapshot (market, built_at, rows, meta) VALUES ($1, now(), $2, $3) ON CONFLICT (market) DO UPDATE SET built_at = now(), rows = EXCLUDED.rows, meta = EXCLUDED.meta`,
    [m, json, full]);
  noteSnapshotWritten(m);   // zzz1053: the shared snapshot cache re-reads it on the next request
  await archive();
  return { published: true };
}
