// zzz1436 — scheduled jobs longer than 5 minutes: the request to our own server must not be fetch (300 s limit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { longRequest } from '../long-request';

const serve = async (h: http.RequestListener) => {
  const s = http.createServer(h); await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.closeAllConnections(); s.close(); } };
};

test('sends method, headers and body, and returns the status and text', async () => {
  const s = await serve((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { res.statusCode = 503; res.end(JSON.stringify({ m: req.method, k: req.headers['x-k'], b })); }); });
  try {
    const r = await longRequest(`${s.url}/a?x=1`, { method: 'POST', headers: { 'x-k': 'v' }, body: '{"n":"é"}', timeoutMs: 5_000 });
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(r.text), { m: 'POST', k: 'v', b: '{"n":"é"}' });
  } finally { s.close(); }
});
test('its own time limit ends the wait as a TimeoutError; a closed server is an error', async () => {
  const s = await serve(() => { /* never answers */ });
  try { await assert.rejects(longRequest(s.url, { timeoutMs: 80 }), (e: any) => e.name === 'TimeoutError'); } finally { s.close(); }
  await assert.rejects(longRequest(s.url, { timeoutMs: 2_000 }));
});
test('the worker call and the long scheduler calls use it', () => {
  assert.match(readFileSync('src/lib/job-worker.ts', 'utf8'), /longRequest\(`\$\{workerBase\(\)\}\/api\/v1\/ops\/run-job`/);
  assert.match(readFileSync('src/lib/app-scheduler.ts', 'utf8'), /limit > LONG_REQUEST_MS/);
});
