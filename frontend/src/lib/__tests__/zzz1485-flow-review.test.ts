import test from 'node:test';
import assert from 'node:assert/strict';
import { around, askAgain, companyOf, continueAt, dropKind, listKey, ownKeys, pageName, type KeptList } from '../page-flow';
import { against, closedDays, holidayAhead, partOf, readSpan, remindersOf, reviewDue, tasksOf } from '../review';
import { digestText } from '../autopilot';

test('a company link gives the ticker and its market', () => {
  assert.deepEqual(companyOf('/stock-sheet?ticker=NBIS&market=US'), { t: 'NBIS', m: 'US' });
  assert.deepEqual(companyOf('/charts?ticker=3IINFOLTD'), { t: '3IINFOLTD', m: null });
  assert.deepEqual(companyOf('/command-center?symbol=ACE'), { t: 'ACE', m: null });
  assert.equal(companyOf('/command-center?symbol=ACE', '/us-portfolio-book')?.m, 'US');
  assert.equal(companyOf('/news'), null);
});
test('list keys: letters without a modifier only, and not where the page has its own', () => {
  const k = (key: string, x = {}) => listKey({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...x });
  assert.equal(k('j'), 1); assert.equal(k('k'), -1); assert.equal(k('Enter'), 'open'); assert.equal(k('w'), 'watch'); assert.equal(k('r', { metaKey: true }), null); assert.equal(k('x'), null);
  assert.ok(ownKeys('/command-center')); assert.ok(!ownKeys('/watchlists'));
});
test('previous and next company come from the list he left', () => {
  const l: KeptList = { from: 'Conviction Beats', href: '/x', at: 0, items: [{ t: 'A', m: 'IN' }, { t: 'B', m: null }, { t: 'C', m: 'IN' }] };
  const b = around(l, { t: 'B', m: 'IN' }); assert.equal(b?.prev?.t, 'A'); assert.equal(b?.next?.t, 'C');
  assert.equal(around(l, { t: 'A', m: 'US' }), null); assert.equal(around(l, { t: 'A', m: 'IN' })?.prev, null);
});
test('dropped files are recognised by content', () => {
  assert.equal(dropKind('U1.csv', '\uFEFFStatement,Header,Field Name,Field Value\nStatement,Data,BrokerName,Interactive Brokers'), 'ibkr');
  assert.equal(dropKind('x.csv', 'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id'), 'zerodha');
  assert.equal(dropKind('photo.png', ''), null); assert.equal(dropKind('screen.csv', 'symbol,price'), null);
});
test('only a cut-off read of our own is asked again', () => {
  const o = 'https://a.b'; assert.ok(askAgain('GET', '/api/v1/news', o, 503)); assert.ok(askAgain('GET', '/api/v1/news', o, 'network'));
  assert.ok(!askAgain('POST', '/api/v1/news', o, 503)); assert.ok(!askAgain('GET', '/api/v1/news', o, 500)); assert.ok(!askAgain('GET', 'https://c.d/api/x', o, 502));
});
test('another device: continue only there, fresh, and only at an address of ours', () => {
  const p = { href: '/watchlists', name: 'Watchlist', at: 1e12, dev: 'a' };
  assert.ok(continueAt(p, 'b', 1e12 + 60_000)); assert.equal(continueAt(p, 'a', 1e12 + 60_000), null); assert.equal(continueAt(p, 'b', 1e12 + 48 * 3_600_000), null); assert.equal(continueAt({ ...p, href: '//evil.x' }, 'b', 1e12), null);
  assert.equal(pageName('/'), 'Home');
});
test('periods: the first days of a new month still show the one that ended', () => {
  const m = readSpan('month', '2027-01-02'); assert.equal(m.from, '2026-12-01'); assert.equal(m.to, '2026-12-31'); assert.ok(m.over);
  const y = readSpan('year', '2027-01-05'); assert.equal(y.from, '2026-01-01'); assert.equal(y.label, '2026');
  assert.equal(readSpan('week', '2026-12-28').from, '2026-12-21');
});
test('closed days ahead are named, and there is no line on an ordinary day', () => {
  assert.match(holidayAhead('2026-12-31').join(), /No trading tomorrow \(1 January\).*the USA/); assert.deepEqual(holidayAhead('2026-12-15'), []);
  assert.ok(closedDays('2026-12-31', 3).some((d) => d.m === 'US' && d.d === '2027-01-01'));
});
test('reminders: old data only, never something he does not use', () => {
  const now = new Date('2026-12-29T09:00:00Z'), none = { us: null, kite: null, kiteLast: null, cash: null };
  assert.deepEqual(remindersOf(none, now), []);
  assert.deepEqual(remindersOf({ us: '2026-12-01T00:00:00Z', kite: 'login', kiteLast: '2026-12-10T00:00:00Z', cash: '2026-12-28T00:00:00Z' }, now).map((r) => r.id), ['us', 'kite']);
  assert.deepEqual(remindersOf({ ...none, kite: 'ok', kiteLast: '2026-12-01T00:00:00Z' }, now), []);
});
test('the checklist ticks itself; an unread source is never ticked', () => {
  const t = tasksOf({ open: null, broken: null, stale: 0, due: 0, remind: [], checks: [] }), by = (id: string) => t.find((x) => x.id === id)!;
  assert.equal(by('sell').done, false); assert.equal(by('why').done, false); assert.equal(by('wait').done, true);
  assert.equal(tasksOf({ open: [], partly: true, broken: 0, stale: 0, due: 0, remind: [], checks: [] }).find((x) => x.id === 'sell')!.done, false);
  assert.equal(tasksOf({ open: [{ m: 'IN', t: 'A', n: 'A', act: 'ADD', todo: '' }], broken: 0, stale: 0, due: 0, remind: [], checks: [] }).find((x) => x.id === 'sell')!.done, true);
});
test('the book over a period: a name without a price at the start is left out and counted', () => {
  const p = partOf('IN', [{ t: 'A', n: 'A', qty: 10, p0: 100, p1: 110 }, { t: 'B', n: 'B', qty: 10, p0: 100, p1: 90 }, { t: 'C', n: 'C', qty: 5, p0: null, p1: 50 }], 1, 'Nifty', null);
  assert.ok(Math.abs(p.pct!) < 1e-9); assert.equal(p.read, 2); assert.equal(p.of, 3); assert.equal(p.up[0].t, 'A'); assert.equal(p.down[0].t, 'B');
  assert.equal(against(3, 1), '2.0 points better'); assert.equal(against(1, 3), '2.0 points worse');
});
test('reviews go out on Sunday evening, on the 1st and on 31 December', () => {
  assert.equal(reviewDue({ d: '2027-01-03', h: 17, dow: 0 }), 'week'); assert.equal(reviewDue({ d: '2027-01-01', h: 9, dow: 5 }), 'month'); assert.equal(reviewDue({ d: '2026-12-31', h: 22, dow: 4 }), 'year'); assert.equal(reviewDue({ d: '2026-12-30', h: 17, dow: 3 }), null);
});
test('daily message: closed days and old data have their own part', () => {
  const base = { kind: 'evening' as const, d: '2026-12-31', site: 'https://x', acts: [], due: null, fired: [], movers: [], trades: [], queue: [], faults: [] };
  assert.equal(digestText(base), null); const t = digestText({ ...base, days: ['No trading tomorrow.'], remind: ['Old cash.'] })!.text;
  assert.match(t, /THE EXCHANGES\n- No trading tomorrow/); assert.match(t, /YOUR OWN DATA\n- Old cash/);
});
