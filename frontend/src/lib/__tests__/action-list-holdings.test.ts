import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_ID } from '../config';
import { decodePortfolioState, readIndiaHoldings } from '../portfolio-durable';
import { readHeld } from '../thesis-check-server';
import { createActionListReader } from '../action-list-server';
import type { ActionList } from '../action-list';

test('India reads the same account as Portfolio, preserving raw rows but counting positive quantities only', async () => {
  const holdings = [
    { symbol: 'SOLD', quantity: 0 },
    { symbol: ' current-BE.NS ', quantity: 7 },
    { symbol: 'CURRENT', quantity: 2 },
    { symbol: 'FOREIGN', quantity: 15, market: 'US' },
  ];
  const india = () => readIndiaHoldings(async (key) => {
    assert.equal(key, `portfolio:${CHAT_ID || 'default'}`);
    return decodePortfolioState({ holdings });
  });
  assert.deepEqual(await india(), holdings);
  assert.deepEqual(await readHeld('IN', india), { held: [{ m: 'IN', t: 'CURRENT', qty: 9 }], left: [] });
});

test('confirmed empty is authoritative and a missing or failed read never revives a backup', async () => {
  assert.deepEqual(await readIndiaHoldings(async () => decodePortfolioState({ holdings: [] })), []);
  await assert.rejects(readIndiaHoldings(async () => decodePortfolioState(null)), /unavailable/);
  await assert.rejects(readIndiaHoldings(async () => decodePortfolioState({ holdings: [{ symbol: 'BAD', quantity: 'n/a' }] })), /unavailable/);
  await assert.rejects(readIndiaHoldings(async () => { throw Error('offline'); }), /offline/);
});

type Books = Record<'IN' | 'US', Awaited<ReturnType<typeof readHeld>> | null>;
const positions = (qty: number): Books => ({
  IN: { held: qty ? [{ m: 'IN', t: 'OLD', qty }] : [], left: [] },
  US: { held: [], left: [] },
});
const list = (books: Books): ActionList => {
  const held = [...(books.IN?.held ?? []), ...(books.US?.held ?? [])];
  return {
    ok: true, at: new Date().toISOString(), market: { IN: null, US: null },
    rows: held.map(({ m, t, qty }) => ({
      id: t, act: 'SELL', m, t, n: t, eur: qty, pct: null, todo: 'Sell the whole holding', amount: qty,
      why: [], but: [], missing: [], look: true, old: false, rank: 0, href: '',
    })),
    watch: [], failed: books.IN ? [] : ['your India holdings'], holdings: held.length, checked: held.length, left: [],
  };
};

test('recheck holdings before serving a cached sell, including on cold start and forced refresh', async () => {
  let books = positions(10), count = 0;
  let stored: { signature: string; list: ActionList } | null = null;
  const reader = () => createActionListReader({
    read: async () => books,
    build: async (b) => { count++; return list(b); },
    load: async () => stored,
    save: async (entry) => { stored = entry; },
  });
  const hot = reader();
  assert.equal((await hot()).rows[0].amount, 10);
  assert.equal((await reader()()).rows[0].amount, 10);
  assert.equal(count, 1);
  books = positions(3);
  assert.equal((await hot()).rows[0].amount, 3);
  books = positions(0);
  assert.deepEqual((await reader()()).rows, []);
  assert.deepEqual((await hot()).rows, []);
  assert.deepEqual((await hot({ fresh: true })).rows, []);
  books = { ...positions(0), IN: null };
  assert.deepEqual((await hot()).failed, ['your India holdings']);
  books = { ...positions(0), US: { held: [{ m: 'US', t: 'OLD', qty: 3 }], left: [] } };
  assert.equal((await hot()).rows[0].m, 'US');
});

test('a sync during a slow calculation cannot publish the old sell or leak it to a new refresh', async () => {
  let books = positions(10), release!: () => void, started!: () => void;
  const wait = new Promise<void>((done) => { release = done; });
  const loading = new Promise<void>((done) => { started = done; });
  const saved: number[] = [];
  const get = createActionListReader({
    read: async () => books,
    build: async (b) => {
      if (b.IN?.held.length) { started(); await wait; }
      return list(b);
    },
    load: async () => null,
    save: async (entry) => { saved.push(entry.list.holdings); },
  });
  const first = get();
  await loading;
  books = positions(0);
  const second = get({ fresh: true });
  release();
  for (const result of await Promise.all([first, second])) assert.deepEqual(result.rows, []);
  assert.deepEqual(saved, [0]);
});
