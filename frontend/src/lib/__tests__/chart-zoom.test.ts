import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartZoom } from '../chart-zoom';

function harness() {
  let now = 0, id = 0, reduced = false;
  const frames = new Map<number, FrameRequestCallback>();
  const factors: number[] = [];
  const anchors: Array<{ x: number; y: number } | undefined> = [];
  const zoom = chartZoom((factor, point) => {
    factors.push(factor);
    anchors.push(point);
  }, () => reduced, {
    now: () => now,
    request: fn => { frames.set(++id, fn); return id; },
    cancel: key => { frames.delete(key); },
  });
  const step = (ms: number) => {
    now += ms;
    const queue = [...frames.values()];
    frames.clear();
    queue.forEach(fn => fn(now));
  };
  return { ...zoom, factors, anchors, frames, step, reduce: () => { reduced = true; } };
}

test('rapid wheel zoom has one frame pending and uses the latest pointer', () => {
  for (const hz of [60, 120, 144]) {
    const z = harness();
    for (let x = 1; x <= 5; x++) z.push(1.15, { x, y: 10 });
    assert.equal(z.frames.size, 1);
    const count = Math.ceil(90 * hz / 1000);
    for (let i = 0; i < count; i++) z.step(1000 / hz);
    assert.equal(z.frames.size, 0);
    assert.equal(z.factors.length, count);
    assert.ok(z.anchors.every(p => p?.x === 5 && p.y === 10));
    assert.ok(Math.abs(z.factors.reduce((a, b) => a * b, 1) - 1.15 ** 5) < 1e-10);
  }
});

test('direction reversal affects the very next frame and cancellation stops pending zoom', () => {
  const z = harness();
  z.push(1.15); z.step(16);
  z.push(1 / 1.15); z.step(16);
  assert.ok(z.factors[0] > 1 && z.factors[1] < 1);
  z.cancel(); z.step(100);
  assert.equal(z.factors.length, 2);
  assert.equal(z.frames.size, 0);
});

test('a long burst stays bounded and reduced motion never queues animation', () => {
  const z = harness();
  for (let i = 0; i < 100; i++) z.push(1.15);
  assert.equal(z.frames.size, 1);
  z.step(100);
  assert.ok(Math.abs(z.factors[0] - 3) < 1e-10);
  z.push(1.15);
  z.reduce();
  z.push(0.9);
  assert.equal(z.frames.size, 0);
  assert.equal(z.factors[1], 0.9);
});
