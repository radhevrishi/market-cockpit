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
  const frames = new Map<number, FrameRequestCallback>();
  let seq = 0;
  const motion = { matches: true };
  const globals = {
    window: w, document: w.document, getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: (fn: FrameRequestCallback) => { frames.set(++seq, fn); return seq; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  };
  const old = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.defineProperty(w, 'matchMedia', { value: () => motion, configurable: true });
  const calls: unknown[] = [];
  const make = (name: string) => ({
    subscribeAction() {}, unsubscribeAction() {},
    getBarSpace: () => ({ bar: 8 }),
    getSize: () => ({ left: 10, top: 20, width: 300, height: 190 }),
    zoomAtCoordinate: (scale: number, anchor: unknown, ms: number) => calls.push([name, scale, anchor, ms]),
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
    motion.matches = false;
    const wheel = (x: number) => a.dispatchEvent(new w.WheelEvent('wheel', {
      clientX: x, clientY: 80, deltaMode: 1, deltaY: -3, bubbles: true, cancelable: true,
    }));
    assert.equal(wheel(390), true, 'outside the price pane');
    for (let i = 0; i < 100; i++) assert.equal(wheel(20 + i), false);
    assert.equal(frames.size, 1);
    const queue = [...frames.values()];
    frames.clear();
    for (const fn of queue) fn(performance.now() + 150);
    assert.equal(calls.length, 3);
    const [cell, scale, anchor, duration] = calls[2] as [string, number, unknown, number];
    assert.equal(cell, 'first');
    assert.ok(Math.abs(scale - 3) < 1e-10);
    assert.deepEqual(anchor, { x: 109, y: 60 });
    assert.equal(duration, 0, 'engine must not start a second animation');
    wheel(80);
    w.dispatchEvent(new w.Event('blur'));
    assert.equal(frames.size, 0);
    wheel(90);
    assert.equal(frames.size, 1);
    while (remove.length) remove.pop()!();
    assert.equal(frames.size, 0);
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
