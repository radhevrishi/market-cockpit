import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleUpdates } from '../visible-updates';
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
test('reads coalesce and retry after reconnection, pause hidden and detach on unmount', async () => {
  const doc = Object.assign(new EventTarget(), { hidden: true }),
    win = new EventTarget();
  let now = 0,
    connected = true;
  const calls: AbortSignal[] = [];
  const stop = visibleUpdates(
    async (s) => {
      calls.push(s);
      if (calls.length === 1) throw Error('offline');
      return true;
    },
    900000,
    true,
    {
      doc: doc as unknown as Document,
      win: win as unknown as Window & typeof globalThis,
      time: () => now,
      online: () => connected,
    },
  );
  const flip = () => doc.dispatchEvent(new Event('visibilitychange'));
  await tick();
  assert.equal(calls.length, 0);
  doc.hidden = false;
  flip();
  flip();
  await tick();
  assert.equal(calls.length, 1);
  now = 19_999;
  flip();
  await tick();
  assert.equal(calls.length, 1);
  now = 20_000;
  flip();
  await tick();
  assert.equal(calls.length, 2);
  now += 600_000;
  flip();
  await tick();
  assert.equal(calls.length, 2);
  connected = false;
  now += 600_000;
  flip();
  await tick();
  assert.equal(calls.length, 2);
  connected = true;
  win.dispatchEvent(new Event('online'));
  await tick();
  assert.equal(calls.length, 3);
  stop();
  assert.ok(calls[2].aborted);
  win.dispatchEvent(new Event('online'));
  await tick();
  assert.equal(calls.length, 3);
});
