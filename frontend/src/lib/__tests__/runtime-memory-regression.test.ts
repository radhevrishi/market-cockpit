import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from 'node:test';

const frontend = resolve(__dirname, '../../..');

function runWithoutProviderCredentials(script: string) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '-e', script], {
    cwd: frontend,
    env: { NODE_ENV: 'test', PATH: process.env.PATH, TZ: 'UTC' },
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
}

test('US earnings archive reads honor the cache limit and can reload evicted sessions', () => {
  runWithoutProviderCredentials(`
    const assert = require('node:assert/strict');
    const { gzipSync } = require('node:zlib');
    globalThis.fetch = () => { throw new Error('Unexpected upstream request'); };
    const { GET } = require('./src/app/api/v1/earnings/graded-us/route.ts');
    const { kvSet } = require('./src/lib/kv.ts');
    const { US_ENGINE_VERSION } = require('./src/lib/us-engine-version.ts');
    const dates = Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10));
    async function read(date, expected) {
      const request = new Request('http://localhost/api/v1/earnings/graded-us?days=3&cache_only=1&date=' + date);
      const response = await GET(request);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-mc-cache'), expected, date);
      assert.equal((await response.json()).filing_date, date);
    }
    (async () => {
      for (const date of dates) {
        const payload = { filing_date: date, by_tier: { BLOCKBUSTER: [], STRONG: [], MIXED: [], AVOID: [] } };
        const z = gzipSync(JSON.stringify(payload)).toString('base64');
        await kvSet('us-graded:' + US_ENGINE_VERSION + ':' + date + '|3', { z }, 3600);
        await read(date, 'shared');
      }
      await read(dates.at(-1), 'hit');
      await read(dates[0], 'shared');
      await read(dates[0], 'hit');
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `);
});

test('Special Situations scheduler receives status without the full feed body', () => {
  runWithoutProviderCredentials(`
    const assert = require('node:assert/strict');
    globalThis.fetch = () => { throw new Error('Unexpected upstream request'); };
    const { GET } = require('./src/app/api/v1/special-situations/feed/route.ts');
    const { kvSet } = require('./src/lib/kv.ts');
    const { APP_JOBS } = require('./src/lib/app-scheduler.ts');
    (async () => {
      const ledger = 'x'.repeat(2 * 1024 * 1024);
      await kvSet('swr:specsit:feed:v1', { v: 1, ts: Date.now(), value: { total: 17, events: [], ledger } }, 3600);
      const url = 'http://localhost/api/v1/special-situations/feed';
      const full = await GET(new Request(url));
      const status = await GET(new Request(url + '?summary=1'));
      assert.equal(full.status, 200);
      assert.equal(status.status, full.status);
      assert.equal(status.headers.get('Cache-Control'), 'no-store');
      const fullBody = await full.json();
      const statusBody = await status.text();
      assert.equal(fullBody.ledger, ledger);
      assert.ok(Buffer.byteLength(statusBody) < 256);
      assert.deepEqual(JSON.parse(statusBody), { total: fullBody.total, cached: fullBody.cached,
        cache_age_min: fullBody.cache_age_min, cache_state: fullBody.cache_state });
      const job = APP_JOBS.find(row => row.name === 'refresh-special-situations');
      const result = await job.run({ slot: new Date(), call: async (path, opts) => {
        assert.equal(path, '/api/v1/special-situations/feed?refresh=1&summary=1');
        assert.equal(opts.method, 'GET');
        assert.equal(opts.retry, false);
        return { status: 200, ok: true, json: JSON.parse(statusBody), text: '', error: null, ms: 1 };
      }});
      assert.deepEqual(result, { ok: true, status: 200 });
      console.log('Replay bytes ' + ledger.length + ' to ' + Buffer.byteLength(statusBody));
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `);
});
