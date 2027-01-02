import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript';
import { NextRequest } from 'next/server';
import { hashOf, isUserStateKey } from '../user-state-store';
import { syncVaultOnce } from '../user-vault-client';
import { NOTES_BUNDLE, NOTES_PREFIX } from '../user-vault-keys';

const key = 'mc:decisions:v1';
const initial = '{"name": "₹ example", "price": 0}';

// Exercise the real handler with an isolated store. Never read or write a user's database.
function fixture() {
  const values = new Map<string, unknown>([[key, { __raw: initial, parsed: JSON.parse(initial) }]]);
  const state = { version: 3, reads: 0 };
  const store = {
    hashOf, isUserStateKey,
    listUserState: async () => {
      state.reads++;
      return { store: 'postgres', keys: [...values].map(([key, value]) => ({ key, version: state.version, hash: hashOf(value), bytes: 42 })) };
    },
    getUserState: async (k: string) => values.has(k) ? { key: k, version: state.version, value: values.get(k) } : null,
  };
  const file = join(__dirname, '../../app/api/v1/user-state/route.ts');
  const req = createRequire(file);
  const local = (id: string) => id === '@/lib/user-state-store' ? store :
    req(id.startsWith('@/') ? join(__dirname, '../../', id.slice(2)) : id);
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const out = { exports: {} as { GET(r: NextRequest): Promise<Response> } };
  new Function('require', 'module', 'exports', js)(local, out, out.exports);
  return { values, state, read: (query: string, headers?: HeadersInit) =>
    out.exports.GET(new NextRequest('https://fixture.invalid/api/v1/user-state?' + query, { headers })) };
}

test('polling only reuses current metadata, normal list and restore formats stay available', async () => {
  const { values, read, state } = fixture();
  const url = 'list=1&versions=1';
  const compact = await read(url);
  const headers = { 'If-None-Match': compact.headers.get('etag')! };
  assert.deepEqual((await compact.json()).keys, [{ key, version: 3 }]);
  const same = await read(url, headers);
  assert.equal(same.status, 304);
  assert.equal(await same.text(), '');
  assert.equal(same.headers.get('cache-control'), 'no-store');
  assert.equal(state.reads, 2);
  assert.ok((await (await read('list=1', headers)).json()).keys[0].hash);
  state.version++;
  assert.equal((await read(url, headers)).status, 200);
  assert.deepEqual((await (await read('key=' + key)).json()).value, values.get(key));
  assert.deepEqual((await (await read('key=' + key + '&raw=1')).json()).value, { __raw: initial });
  const note = { [NOTES_PREFIX + 'A']: 'private', __raw: 'should not mask notes' };
  values.set(NOTES_BUNDLE, note);
  assert.deepEqual((await (await read('key=' + NOTES_BUNDLE + '&raw=1')).json()).value, note);
  assert.equal((await read('key=not-allowed&raw=1')).status, 400);
});

test('304 still restores missing values and pushes edits, failed validation never triggers writes', async () => {
  const { values, read, state } = fixture();
  const browser = globalThis as any;
  const saved = { window: browser.window, localStorage: browser.localStorage, fetch: globalThis.fetch };
  const items = new Map<string, string>();
  const polls: number[] = [];
  let failed = false, writes = 0;
  try {
    browser.window = { dispatchEvent() {} };
    browser.localStorage = { get length() { return items.size; }, key: (i: number) => [...items.keys()][i],
      getItem: (s: string) => items.get(s) ?? null, setItem: (s: string, v: string) => items.set(s, v) };
    globalThis.fetch = async (input, init) => {
      if (init?.method === 'PUT') {
        writes++;
        const body = JSON.parse(String(init.body));
        assert.equal(body.baseVersion, state.version);
        values.set(body.key, body.value);
        return Response.json({ ok: true, version: ++state.version });
      }
      const query = String(input).split('?')[1];
      if (failed) return new Response(null, { status: 401 });
      const response = await read(query, init?.headers);
      if (query.startsWith('list=')) polls.push(response.status);
      else assert.ok(query.endsWith('raw=1'));
      return response;
    };
    assert.deepEqual((await syncVaultOnce()).pulled, [key]);
    assert.equal(items.get(key), initial);
    items.delete(key);
    assert.deepEqual((await syncVaultOnce()).pulled, [key]);
    items.set(key, '{"edited":true}');
    assert.deepEqual((await syncVaultOnce()).pushed, [key]);
    assert.deepEqual(polls, [200, 304, 304]);
    assert.equal((await syncVaultOnce()).error, undefined);
    assert.equal(polls.at(-1), 200);
    items.set(key, '{"edited":false}');
    failed = true;
    assert.match((await syncVaultOnce()).error!, /401/);
    assert.equal(writes, 1);
    failed = false;
    assert.deepEqual((await syncVaultOnce()).pushed, [key]);
    assert.equal(polls.at(-1), 200);
    assert.equal(writes, 2);
    values.set(key, { __raw: 'remote edit' });
    state.version++;
    assert.deepEqual((await syncVaultOnce()).pulled, [key]);
    assert.equal(items.get(key), 'remote edit');
    assert.ok(items.has('mc:vault:backup:' + key));
  } finally { Object.assign(browser, saved); }
});
