// zzz1379 — Mac desktop app shortcuts + Home layout sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deskShortcut, shortcutList } from '../desktop-keys';
import { HUBS } from '../nav-hubs';

const k = (o: Partial<{ key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>) =>
  ({ key: '', code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });

test('app window: ⌘1–7 open the hubs, ⌘0 Home, ⌘[ ⌘] back / forward', () => {
  const o = { mac: true, standalone: true, typing: false };
  for (let i = 1; i <= HUBS.length; i++) assert.deepEqual(deskShortcut(k({ key: String(i), code: `Digit${i}`, metaKey: true }), o), { kind: 'go', href: HUBS[i - 1].home, label: `${HUBS[i - 1].icon} ${HUBS[i - 1].label}` });
  assert.equal((deskShortcut(k({ key: '0', code: 'Digit0', metaKey: true }), o) as any).href, '/');
  assert.deepEqual(deskShortcut(k({ key: '[', metaKey: true }), o), { kind: 'back' });
  assert.deepEqual(deskShortcut(k({ key: ']', metaKey: true }), o), { kind: 'forward' });
  assert.equal(deskShortcut(k({ key: '9', code: 'Digit9', metaKey: true }), o), null);
});

test('browser tab: ⌘digit stays with the browser; ⌥digit opens hubs (Option changes e.key on a Mac, so e.code is read)', () => {
  const o = { mac: true, standalone: false, typing: false };
  assert.equal(deskShortcut(k({ key: '1', code: 'Digit1', metaKey: true }), o), null);
  assert.equal((deskShortcut(k({ key: '¡', code: 'Digit1', altKey: true }), o) as any).href, HUBS[0].home);
  assert.equal(deskShortcut(k({ key: '[', metaKey: true }), o), null);
});

test('? opens the list, but not while typing', () => {
  assert.deepEqual(deskShortcut(k({ key: '?', shiftKey: true }), { mac: true, standalone: true, typing: false }), { kind: 'help' });
  assert.equal(deskShortcut(k({ key: '?', shiftKey: true }), { mac: true, standalone: true, typing: true }), null);
  assert.ok(shortcutList({ mac: true, standalone: true }).some(([a]) => a === '⌘K'));
});

test('manifest: Mac app opens in the existing window; Home has four numbered sections and masonry', () => {
  const m = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'public', 'manifest.json'), 'utf8'));
  assert.deepEqual(m.launch_handler.client_mode, ['navigate-existing', 'auto']);
  assert.ok(m.shortcuts.length >= 1 && m.shortcuts.length <= 10);
  const home = readFileSync(join(__dirname, '..', '..', 'app', '(dashboard)', '_home', 'MorningBrief.tsx'), 'utf8');
  for (const id of ['home-book', 'home-act', 'home-ideas', 'home-change', 'home-news']) assert.ok(home.includes(`id="${id}"`) || home.includes(`'${id}'`), id);
  assert.match(home, /function Masonry/);   // zzz1383 — explicit columns (CSS columns left blank space)
  assert.match(home, /setDockBadge\(actionCount\)/);
  assert.match(home, /actionItems\.map/);   // zzz1381 — the count opens exactly its list
});
