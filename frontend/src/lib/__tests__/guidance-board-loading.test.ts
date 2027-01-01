import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useBoard } from '../../components/guidance-upgrades/use-board';

test('board and Focus share requests, retry just the warming market, and retain known data on a failed refresh', async t => {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true });
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const saved = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true });
  const root = createRoot(document.querySelector('main')!);
  let current!: ReturnType<typeof useBoard>;
  function Consumer() {
    current = useBoard();
    return createElement('span', null, current.packs.map(p => p.market).join(' '));
  }
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const hits = { US: 0, IN: 0 };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const market = url.endsWith('in') ? 'IN' : 'US';
    if (++hits[market] !== 2 && market === 'IN') return Response.json({ error: 'Warming' }, { status: 503 });
    return Response.json({ ok: true, market, builtAt: '2027-01-01', sourceAt: '2027-01-01', rows: [] });
  });
  const resume = () => act(async () => { document.dispatchEvent(new dom.window.Event('visibilitychange')); });
  try {
    await act(async () => root.render(createElement('div', null, createElement(Consumer), createElement(Consumer))));
    assert.deepEqual(hits, { US: 1, IN: 1 });
    assert.match(current.err.IN || '', /Retrying/);
    assert.deepEqual(current.packs.map(p => p.market), ['US']);
    now += 9000;
    await resume();
    assert.deepEqual(hits, { US: 1, IN: 1 });
    now += 1000;
    await resume();
    assert.deepEqual(hits, { US: 1, IN: 2 });
    assert.equal(current.err.IN, undefined);
    assert.equal(document.body.textContent, 'US INUS IN');
    await act(async () => current.read(true));
    assert.deepEqual(hits, { US: 2, IN: 3 });
    assert.match(current.err.IN || '', /Warming/);
    assert.equal(document.body.textContent, 'US INUS IN');
    assert.equal(current.busy, false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
