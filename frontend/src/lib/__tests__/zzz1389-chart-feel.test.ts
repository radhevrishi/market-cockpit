import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kineticStep, glideDistance, isMouseNotch, notchZoomFactor, drawingHotkey, typeToSearchChar } from '../chart-feel';

test('momentum slows down and stops; a faster flick glides further', () => {
  const r = kineticStep(2, 16)!;
  assert.ok(r.v < 2 && r.v > 1.8);
  assert.equal(kineticStep(0.01, 16), null);
  const slow = glideDistance(0.5), fast = glideDistance(2);
  assert.ok(fast > slow && slow > 0);
  assert.ok(glideDistance(-2) < 0);
  assert.ok(fast < 1000);   // never flies off the whole history
});

test('mouse notch vs trackpad', () => {
  assert.equal(isMouseNotch({ deltaMode: 0, deltaY: 100, wheelDeltaY: -120 } as any), true);
  assert.equal(isMouseNotch({ deltaMode: 1, deltaY: 3 } as any), true);
  assert.equal(isMouseNotch({ deltaMode: 0, deltaY: 4.2, wheelDeltaY: -5 } as any), false);
  assert.ok(notchZoomFactor(-100) > 1 && notchZoomFactor(100) < 1);
  assert.ok(Math.abs(notchZoomFactor(-100) * notchZoomFactor(100) - 1) < 1e-9);
});

test('TradingView drawing keys by key code (works with ⌥ on a Mac)', () => {
  const k = (code: string, extra = {}) => drawingHotkey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code, ...extra });
  assert.equal(k('KeyH'), 'mcHLine');
  assert.equal(k('KeyT'), 'segment');
  assert.equal(k('KeyF'), 'fibonacciLine');
  assert.equal(k('KeyR'), null);                         // Alt+R stays "reset chart"
  assert.equal(k('KeyR', { shiftKey: true }), 'mcRect');
  assert.equal(drawingHotkey({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyH' }), null);
});

test('type to search: plain letters and digits only', () => {
  const t = (key: string, extra = {}) => typeToSearchChar({ key, altKey: false, ctrlKey: false, metaKey: false, ...extra });
  assert.equal(t('n'), 'N');
  assert.equal(t('5'), '5');
  assert.equal(t('n', { metaKey: true }), null);
  assert.equal(t('ArrowLeft'), null);
  assert.equal(t('?'), null);
});
