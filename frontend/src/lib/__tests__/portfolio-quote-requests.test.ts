import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchPortfolioQuotes } from '../../app/(dashboard)/portfolio/helpers';

const quote = (ticker: string, price: number) => ({ ticker, price, indexGroup: 'Mid' });
const reply = (stocks: unknown) => Response.json({ stocks });

test('one healthy bulk response supplies all priced holdings', async t => {
  const fetcher = t.mock.method(globalThis, 'fetch', async () => reply([quote('ONE', 20), quote('TWO', 10)]));
  const result = await fetchPortfolioQuotes(['ONE', 'TWO'], new AbortController().signal);
  assert.deepEqual(result.map(q => q.price), [20, 10]);
  assert.equal(fetcher.mock.callCount(), 1);
});

test('the per-symbol lookup covers a holding with a zero bulk price', async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    requests.push(input);
    return input.startsWith('/api/market/quote?') ? reply([quote('TWO', 11)]) : reply([quote('ONE', 20), quote('TWO', 0)]);
  });
  const result = await fetchPortfolioQuotes(['ONE', 'TWO'], new AbortController().signal);
  assert.equal(result.at(-1)?.price, 11);
  assert.deepEqual(requests.slice(1), ['/api/market/quote?symbols=TWO']);
});

test('cancelling the bulk read prevents subsequent fallbacks', async t => {
  const ctrl = new AbortController();
  const fetcher = t.mock.method(globalThis, 'fetch', async (_input: string, init?: RequestInit) => {
    ctrl.abort();
    init?.signal?.throwIfAborted();
    return reply([]);
  });
  await assert.rejects(() => fetchPortfolioQuotes(['ONE'], ctrl.signal), { name: 'AbortError' });
  assert.equal(fetcher.mock.callCount(), 1);
});
