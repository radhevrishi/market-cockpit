import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchUsBookQuotes } from '../us-book/quotes';

const ok = (p: number) => ({ ok: true, status: 200, json: async () => ({ chart: { result: [{ meta: { currency: 'USD', regularMarketPrice: p, regularMarketTime: 1765900000, range: '1d' } }] } }) });

test('a symbol Yahoo failed on the first host is asked again on the second host', async () => {
  const calls: string[] = [];
  const f: any = async (url: string) => {
    calls.push(url);
    if (url.includes('ADEA') && url.includes('query1')) return { ok: false, status: 429, json: async () => ({}) };
    if (url.includes('NOPE')) return { ok: false, status: 404, json: async () => ({}) };
    return ok(10);
  };
  const out = await fetchUsBookQuotes(['ADEA', 'AEIS', 'NOPE'], f);
  assert.equal(out.ADEA.price, 10);
  assert.equal(out.AEIS.price, 10);
  assert.equal(out.NOPE.price, null);
  assert.ok(calls.some((u) => u.includes('query2') && u.includes('ADEA')));
  assert.ok(!calls.some((u) => u.includes('query2') && u.includes('NOPE')), 'unknown symbol not retried');
});
