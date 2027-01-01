import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActionList, { useActionList, type ActionListRead } from '../../components/action-list/ActionList';
import { invalidateIndiaBook } from '../current-india-book';
import { CHAT_ID } from '../config';
import { type Act, type ActionRow } from '../action-list';

function row(t: string, act: Act = 'SELL', m: 'IN' | 'US' = 'IN'): ActionRow {
  return { id: [act, m, t].join(':'), act, m, t, n: t, eur: null, pct: null, amount: null,
    why: [], but: [], missing: [], look: act !== 'WAIT', old: false, rank: 0, href: '/chart',
    todo: act === 'SELL' ? 'Sell the whole holding' : act };
}

test('Home and Cockpit only count current holdings, including during a forced refresh and portfolio changes', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const globals = { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage,
    navigator: dom.window.navigator, self: dom.window, IS_REACT_ACT_ENVIRONMENT: true, fetch: globalThis.fetch };
  const saved = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, writable: true, configurable: true });
  const root = createRoot(document.querySelector('#root')!);
  let read!: ActionListRead;
  function Home() {
    read = useActionList();
    return React.createElement(ActionList, { read, scope: 'BOTH' });
  }
  const stale = {
    ok: true, at: new Date().toISOString(), failed: [], holdings: 7, checked: 7,
    rows: [row('CARBORUNIV'), row('PACEDIGITK'), row('KEEP'), row('ZERO', 'TRIM'), row('GONE', 'ADD'),
      row('SOLD', 'WAIT'), row('USONLY', 'SELL', 'US'), row('NEW', 'BUY'), row('KEEP', 'BUY')],
    watch: [row('LATER', 'WAIT'), row('KEEP', 'WAIT')],
  };
  const requests: string[] = [];
  let holdings = [{ symbol: 'keep-BE.NS', quantity: 3 }, { symbol: 'ZERO', quantity: 0 }, { symbol: 'GONE', quantity: 5, market: 'US' }];
  let available = true;
  let delayBook = false;
  let release!: () => void;
  globalThis.fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    if (url.startsWith('/api/v1/portfolio/action-list')) return Response.json(stale);
    assert.equal(url, '/api/portfolio?chatId=' + encodeURIComponent(CHAT_ID));
    const reply = Response.json({ exists: true, version: 3, holdings }, { status: available ? 200 : 503 });
    if (delayBook) await new Promise<void>(resolve => { release = resolve; });
    return reply;
  };
  try {
    localStorage.setItem('mc_portfolio_holdings', JSON.stringify([{ symbol: 'CARBORUNIV', quantity: 1 }]));
    await act(async () => root.render(React.createElement(Home)));
    assert.deepEqual(read.list?.rows.map(r => r.t), ['KEEP', 'USONLY', 'NEW']);
    assert.deepEqual(read.list?.watch.map(r => r.t), ['LATER']);
    assert.equal(read.list?.holdings, 2);
    assert.equal(read.list?.checked, 2);
    assert.doesNotMatch(document.body.textContent!, /CARBORUNIV|PACEDIGITK/);
    assert.match(document.body.textContent!, /Sell 2/);

    const rebuild = () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Work out again')!.click();
    await act(async () => rebuild());
    assert.ok(requests.includes('/api/v1/portfolio/action-list?fresh=1'));
    assert.doesNotMatch(document.body.textContent!, /CARBORUNIV|PACEDIGITK/);
    assert.deepEqual(read.list?.rows.map(r => r.t), ['KEEP', 'USONLY', 'NEW']);

    delayBook = true;
    await act(async () => rebuild());
    assert.doesNotMatch(document.body.textContent!, /Sell the whole holding/);

    // An authoritative empty book wins even when an older request finishes later.
    delayBook = false;
    holdings = [];
    await act(async () => { window.dispatchEvent(new dom.window.Event('mc:portfolio:updated')); });
    await act(async () => release());
    assert.deepEqual(read.list?.rows.map(r => r.t), ['USONLY', 'NEW', 'KEEP']);
    assert.equal(read.list?.holdings, 1);
    assert.doesNotMatch(document.body.textContent!, /CARBORUNIV|PACEDIGITK/);
    assert.match(document.body.textContent!, /Sell 1/);

    available = false;
    await act(async () => { window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'mc_portfolio_holdings' })); });
    assert.deepEqual(read.list?.rows.map(r => r.t), ['USONLY']);
    assert.ok(read.list?.failed.includes('your India holdings'));
  } finally {
    await act(async () => root.unmount());
    invalidateIndiaBook();
    dom.window.close();
    for (const [k, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, k, descriptor);
      else Reflect.deleteProperty(globalThis, k);
    }
  }
});

test('concurrent reads share a request, never retain a snapshot or reuse a superseded response', async (t) => {
  const { currentIndiaBook } = await import('../current-india-book');
  invalidateIndiaBook();
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; invalidateIndiaBook(); });
  const reply: Array<(r: Response) => void> = [];
  globalThis.fetch = (_, options) => {
    assert.equal(options?.cache, 'no-store');
    assert.ok(options?.signal);
    return new Promise(resolve => reply.push(resolve));
  };
  const old = currentIndiaBook();
  assert.equal(currentIndiaBook(), old);
  invalidateIndiaBook();
  const fresh = currentIndiaBook();
  reply[0](Response.json({ exists: true, holdings: [{ symbol:'CARBORUNIV', quantity:10 }] }));
  assert.equal(await old, null);
  assert.equal(currentIndiaBook(), fresh);
  reply[1](Response.json({ exists:true, holdings:[] }));
  assert.deepEqual(await fresh, []);
  for (const body of [{ exists:false, holdings:[] }, {exists:true, holdings:[{symbol:'PACEDIGITK',quantity:'bad'}]}, {}]) {
    const next = currentIndiaBook();
    reply.at(-1)!(Response.json(body));
    assert.equal(await next, null);
  }
  assert.equal(reply.length,5);
});
