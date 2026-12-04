import type { PoolClient } from 'pg';

export const TRADEBOOK_TRADE_COLUMNS = 'key, isin, symbol, trade_date, exchange, segment, side, qty, price, order_id, trade_id, exec_time, file_hash, added_at';
export const TRADEBOOK_FILE_COLUMNS = 'hash, name, from_date, to_date, rows, added, uploaded_at';

export interface TradebookSnapshot {
  trades: Array<{ key: string }>;
  files: Array<{ hash: string }>;
}

/** Use a single database snapshot and keep PostgreSQL's timestamp precision. */
export async function readTradebookSnapshot(db: Pick<PoolClient, 'query'>): Promise<TradebookSnapshot> {
  const { rows } = await db.query<TradebookSnapshot>(`
    SELECT
      coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.key COLLATE "C")
        FROM (SELECT ${TRADEBOOK_TRADE_COLUMNS} FROM tradebook_trade) t), '[]'::jsonb) AS trades,
      coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.hash COLLATE "C")
        FROM (SELECT ${TRADEBOOK_FILE_COLUMNS} FROM tradebook_file) f), '[]'::jsonb) AS files
  `);
  return rows[0];
}
