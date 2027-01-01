import type { PoolClient } from 'pg';

// Configuration only. No sent status, delivery queue, push endpoints or keys.
// A restored definition is always paused and keeps the original stable ID.
export const ALERT_COLUMNS = 'id, name, spec, expires_at, created_at, updated_at, version';
export async function alertDefinitions(db: Pick<PoolClient,'query'>): Promise<Array<{id:string}>> {
  const { rows } = await db.query(`SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.id COLLATE "C"), '[]'::jsonb) AS definitions
    FROM (SELECT ${ALERT_COLUMNS} FROM price_alert WHERE status IN ('active','paused')) d`);
  return rows[0].definitions;
}
