// zzz1382 — the Zerodha login is stored encrypted and survives a restart until it expires.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sealSession, openSession, type StoredKiteSession } from '../zerodha-session-store';

const env = { KITE_API_SECRET: 'kite-secret', CRON_SECRET: 'cron' };
const s: StoredKiteSession = { owner: 'o', alias: 'main', accountHash: 'h', expires: Date.now() + 3_600_000, revision: 4, credentials: { apiKey: 'k', accessToken: 'tok-123', expectedUserId: 'AB1234' } };

test('sealed session opens with the same keys and hides the token', () => {
  const sealed = sealSession(s, env)!;
  assert.ok(sealed.startsWith('v1.') && !sealed.includes('tok-123') && !sealed.includes('AB1234'));
  assert.deepEqual(openSession(sealed, env), s);
});
test('wrong key, tampering, expiry or no secrets → nothing', () => {
  const sealed = sealSession(s, env)!;
  assert.equal(openSession(sealed, { ...env, CRON_SECRET: 'other' }), null);
  assert.equal(openSession(sealed.slice(0, -4) + 'AAAA', env), null);
  assert.equal(openSession(sealSession({ ...s, expires: Date.now() - 1 }, env), env), null);
  assert.equal(sealSession(s, {}), null);
  assert.equal(openSession(42, env), null);
});
