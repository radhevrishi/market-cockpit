import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { Chart } from 'klinecharts';
import { attachTvFeel, isActiveChart } from '../../components/charts/tv-feel';

test('chart grid follows focus, respects controls and reduced motion, and detaches cleanly', () => {
  const dom = new JSDOM('<div tabindex="0"></div><div tabindex="0"></div><div role="listbox" tabindex="0"></div><input>');
  const w = dom.window;
  const [a, b, list] = Array.from(w.document.querySelectorAll('div'));
  const input = w.document.querySelector('input')!;
  const globals = { window: w, document: w.document, getComputedStyle: w.getComputedStyle.bind(w) };
  const old = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.defineProperty(w, 'matchMedia', { value: () => ({ matches: true }), configurable: true });
  const calls: unknown[] = [];
  const make = (name: string) => ({
    subscribeAction() {}, unsubscribeAction() {},
    getBarSpace: () => ({ bar: 8 }),
    scrollByDistance: (dx: number, ms: number) => calls.push([name, dx, ms]),
    scrollToRealTime: (ms: number) => calls.push([name, 'latest', ms]),
  } as unknown as Chart);
  const c1 = make('first'), c2 = make('second');
  const key = (el: HTMLElement, key: string, shiftKey = false) =>
    el.dispatchEvent(new w.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
  const remove: Array<() => void> = [];
  try {
    for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true });
    remove.push(attachTvFeel(c1, a));
    remove.push(attachTvFeel(c2, b));
    a.dispatchEvent(new w.MouseEvent('mouseenter'));
    b.focus();
    assert.ok(isActiveChart(c2));
    assert.equal(key(b, 'ArrowRight', true), false);
    input.focus();
    assert.equal(key(input, 'End'), true);
    list.focus();
    assert.equal(key(list, 'ArrowLeft'), true);
    a.focus();
    assert.equal(key(a, 'End'), false);
    assert.deepEqual(calls, [['second', -80, 0], ['first', 'latest', 0]]);
    while (remove.length) remove.pop()!();
    assert.equal(key(a, 'End'), true);
    assert.equal(w.document.querySelectorAll('.mc-tv-latest').length, 0);
    assert.equal(isActiveChart(c1), false);
  } finally {
    for (const detach of remove) detach();
    for (const [k, desc] of old) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
    w.close();
  }
});
