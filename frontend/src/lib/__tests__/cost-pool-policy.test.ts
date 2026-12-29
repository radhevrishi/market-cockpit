import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pgIdleTimeoutMillis, pgApplicationName } from '../pg-pool-policy';

test('web retains idle sockets for 3 min; transient worker for 1 min', () => {
  assert.equal(pgIdleTimeoutMillis({}), 180_000);
  assert.equal(pgIdleTimeoutMillis({ MC_ROLE: 'job-worker' }), 60_000);
  assert.equal(pgApplicationName('db', {}), 'mc-web-db');
  assert.equal(pgApplicationName('kv', { MC_ROLE: 'job-worker' }), 'mc-worker-kv');
});
test('idle timeout override supports a safe rollback and rejects invalid settings', () => {
  assert.equal(pgIdleTimeoutMillis({ MC_PG_IDLE_SECONDS: '600' }), 600_000);
  assert.equal(pgIdleTimeoutMillis({ MC_PG_IDLE_SECONDS: '30' }), 30_000);
  for (const raw of ['', '0', '-1', 'Infinity', 'oops', '601']) assert.equal(pgIdleTimeoutMillis({ MC_PG_IDLE_SECONDS: raw }), 180_000);
});
test('both pools use the shared idle policy; burst capacity is unchanged', () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(src('../db.ts'), /max: 10,/);
  assert.match(src('../kv-pg.ts'), /max: Math\.max\(2, Number\(process\.env\.KV_PG_POOL\) \|\| 6\)/);
  assert.match(src('../db.ts'), /idleTimeoutMillis: pgIdleTimeoutMillis\(\)/);
  assert.match(src('../kv-pg.ts'), /idleTimeoutMillis: pgIdleTimeoutMillis\(\)/);
});
test('conversion index is partial, concurrent, and matches unchanged conversion filters', () => {
  const store = readFileSync(new URL('../doc-search/store.ts', import.meta.url), 'utf8');
  assert.match(store, /CREATE INDEX CONCURRENTLY IF NOT EXISTS search_chunk_unconverted_idx ON search_chunk \(id\) WHERE emb IS NOT NULL AND emb_v IS NULL/);
  assert.match(store, /SELECT id, emb FROM search_chunk WHERE emb IS NOT NULL AND emb_v IS NULL ORDER BY id LIMIT 500/);
  assert.match(store, /pg_try_advisory_lock/);
  assert.match(store, /RESET statement_timeout/);
  assert.match(store, /await ensureConversionIndex\(deadline\);\s+res.converted = await convertBytesToVector\(deadline\)/);
});
