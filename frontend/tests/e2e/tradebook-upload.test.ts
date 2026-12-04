import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { GET } from '../../src/app/api/v1/tradebook/route';
import { POST } from '../../src/app/api/v1/tradebook/upload/route';
import { isProtectedApi } from '../../src/lib/site-auth';
import { getPool } from '../../src/lib/db';
import { tradeIdentity, type Trade } from '../../src/lib/tradebook/core';
import { TRADEBOOK_UPLOAD_CHUNK_SIZE as chunkSize } from '../../src/lib/tradebook/import-validation';

const database = process.env.TRADEBOOK_SYNTHETIC_DATABASE_URL;
const url = 'http://localhost/api/v1/tradebook';
const day = '2026-12-04';
const trades: Trade[] = Array.from({ length: chunkSize + 1 }, (_, index) => {
  const trade: Trade = {
    key: '', isin: 'SYM:SYNTH', symbol: 'SYNTH', date: day, exchange: 'NSE',
    segment: 'EQ', side: 'buy', qty: 2, price: 10, orderId: '1234567890123456789',
    tradeId: String(index + 1), time: null,
  };
  return { ...trade, key: tradeIdentity(trade) };
});

function post(body: unknown) {
  return POST(new NextRequest(url + '/upload', { method: 'POST', body: JSON.stringify(body) }));
}

test('tradebook route commits the whole synthetic file and rolls back rejected uploads', { skip: !database }, async () => {
  assert.equal(isProtectedApi(new URL(url + '/upload').pathname), true);
  assert.ok(database);
  const target = new URL(database);
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.pathname, '/market_cockpit_synthetic');
  const schema = 'upload_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: database });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  target.searchParams.set('options', '-c search_path=' + schema);
  process.env.DATABASE_URL = target.toString();
  const pool = getPool();
  assert.ok(pool);
  const file = { hash: randomUUID(), name: 'synthetic.csv', from: day, to: day, rows: trades.length };
  const uploadId = randomUUID();
  const first = { file, uploadId, trades: trades.slice(0, chunkSize), last: false, offset: 0 };
  const last = { file, uploadId, trades: trades.slice(chunkSize), last: true, offset: chunkSize };
  const count = async () => (await pool.query('SELECT count(*)::int AS n FROM tradebook_trade')).rows[0].n;

  try {
    assert.equal((await post(last)).status, 409);
    assert.equal((await post({ ...first, uploadId: undefined, offset: undefined })).status, 400);
    assert.equal((await post(first)).status, 200);
    assert.equal((await post(first)).status, 200);
    assert.equal(await count(), 0);
    assert.deepEqual((await (await GET(new NextRequest(url))).json()).files, []);

    const conflict = { ...trades[0], price: 11 };
    assert.equal((await post({ ...last, trades: [conflict] })).status, 409);
    assert.equal(await count(), 0);

    // Force a database failure after the trade inserts, when writing file metadata.
    await pool.query("ALTER TABLE tradebook_file ADD CONSTRAINT synthetic_rejection CHECK (name <> 'synthetic.csv')");
    try {
      assert.equal((await post(last)).status, 503);
      assert.equal(await count(), 0);
    } finally {
      await pool.query('ALTER TABLE tradebook_file DROP CONSTRAINT synthetic_rejection');
    }

    const results = await Promise.all([post(last), post(last)]);
    assert.deepEqual(results.map(r => r.status), [200, 200]);
    const acknowledgements = await Promise.all(results.map(r => r.json()));
    assert.deepEqual(acknowledgements.map(r => r.added).sort((a, b) => a - b), [0, trades.length]);
    assert.equal(acknowledgements.filter(r => r.duplicateFile).length, 1);
    assert.equal(await count(), trades.length);
    const files = (await (await GET(new NextRequest(url))).json()).files;
    assert.equal(files.length, 1);
    assert.equal(files[0].rows, trades.length);
    assert.equal(files[0].added, trades.length);
    assert.equal((await pool.query('SELECT 1 FROM tradebook_upload_chunk')).rowCount, 0);
  } finally {
    try {
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
