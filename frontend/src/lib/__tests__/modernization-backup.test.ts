import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET } from '../../app/api/v1/user-state/route';
import { backupHash, verifyBackup, encryptBackup, decryptBackup, restoreCheck } from '../../../../.github/scripts/user-data-backup.mjs';
import { hashOf } from '../user-state-store';

function sample() {
  const value = { __raw: '{"notes":"₹ α","positions":[]}', parsed: { notes: '₹ α', positions: [] } };
  const book = { version: 1, owner: 'test', updatedAt: '2026-10-07T00:00:00Z', holdings: [], bench: [], cash: { EUR: 10.12 } };
  return { ok: true, formatVersion: 2, items: [{ key: 'mc:decisions:v1', value, hash: hashOf(value), version: 3, updatedAt: '2026-10-07T00:00:00Z' }], usBook: { key: 'us-book:v1:test', value: book, hash: hashOf(book) } };
}
function tradebookSample() {
  const snapshot = {
    trades: [{ key: 'synthetic-key', qty: 2, price: 99.123456, added_at: '2026-10-07T00:00:00.123456+00:00' }],
    files: [{ hash: 'synthetic-file', rows: 1, added: 1 }],
  };
  return { ...sample(), formatVersion: 3, tradebook: { snapshot, hash: hashOf(snapshot) } };
}
test('backup hashes agree with the server, including reordered JSONB and Unicode', () => {
  assert.equal(backupHash({ z: [null, '₹'], a: 1.2345678901234567 }), hashOf({ a: 1.2345678901234567, z: [null, '₹'] }));
  assert.equal(verifyBackup(sample()).items.length, 1);
});
test('omitted US coverage, duplicates and altered values invalidate the backup', () => {
  const missing = sample() as any; delete missing.usBook; assert.throws(() => verifyBackup(missing));
  const duplicate = sample(); duplicate.items.push(duplicate.items[0]); assert.throws(() => verifyBackup(duplicate));
  const changed = sample(); changed.usBook.value.cash.EUR = 99; assert.throws(() => verifyBackup(changed));
});
test('authenticated encryption round-trips and rejects wrong keys or tampering', () => {
  const data = sample(); const encrypted = encryptBackup(data, 'disposable-test-password');
  assert.deepEqual(decryptBackup(encrypted, 'disposable-test-password'), data);
  assert.throws(() => decryptBackup(encrypted, 'wrong-password'));
  const altered = JSON.parse(encrypted); const bytes = Buffer.from(altered.ciphertext, 'base64'); bytes[0] ^= 1; altered.ciphertext = bytes.toString('base64');
  assert.throws(() => decryptBackup(JSON.stringify(altered), 'disposable-test-password'));
  assert.throws(() => encryptBackup(data, ''));
});
test('nightly verification requires explicit tradebook coverage and detects missing or altered records', () => {
  assert.throws(() => verifyBackup(sample(), true), /tradebook coverage/);
  assert.throws(() => verifyBackup({ ...sample(), formatVersion: 3 }, true), /Tradebook integrity mismatch/);
  const data = tradebookSample();
  assert.equal(verifyBackup(data, true).tradebook.snapshot.trades.length, 1);
  data.tradebook.snapshot.trades[0].price = 100;
  assert.throws(() => verifyBackup(data, true), /Tradebook integrity mismatch/);
  data.tradebook.snapshot.files.push(data.tradebook.snapshot.files[0]);
  data.tradebook.hash = hashOf(data.tradebook.snapshot);
  assert.throws(() => verifyBackup(data, true), /duplicate tradebook row/);
});
test('encrypted backups with tradebook rows round-trip and retain the prior envelope format', () => {
  const data = tradebookSample();
  const encrypted = encryptBackup(data, 'disposable-test-password');
  assert.equal(JSON.parse(encrypted).format, 'MCBK2');
  assert.deepEqual(decryptBackup(encrypted, 'disposable-test-password'), data);
});
test('tradebook export rejects requests without the correct cron header', async () => {
  const syntheticSecret = 'synthetic-cron-secret';
  const original = process.env.CRON_SECRET;
  process.env.CRON_SECRET = syntheticSecret;
  try {
    const cases: HeadersInit[] = [{ cookie: 'mc_site=owner-cookie' }, { 'x-mc-key': syntheticSecret }, { 'x-cron-secret': 'incorrect-secret' }];
    for (const headers of cases) {
      const request = new NextRequest('https://example.test/api/v1/user-state?export=1&tradebook=1', { headers });
      const response = await GET(request);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
    }
  } finally {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  }
});
test('failed restore read-back rolls back and deletes the isolated KV key', async () => {
  const queries: string[] = []; let removed = '';
  const db = { query: async (sql: string) => { queries.push(sql); return { rows: [] }; } };
  await assert.rejects(restoreCheck(db, { set: async () => {}, get: async () => 'null', del: async (key: string) => { removed = key; } }, sample(), []), /count mismatch/);
  assert.equal(queries.at(-1), 'ROLLBACK'); assert.match(removed, /^backup_drill_[a-f0-9]+:us-book$/);
});
