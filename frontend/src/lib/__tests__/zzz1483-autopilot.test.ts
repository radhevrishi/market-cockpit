import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICS, backLine, checksOf, diffAlerts, digestText, fallAlert, howOf, readSettings, route, sellLine, toExtend, tradesOf, waitLine } from '../autopilot';
import { sanitizeAlertInput, type PriceAlert } from '../alerts/types';
const x = (o: any = {}) => ({ m: 'IN' as const, t: 'HAL', n: 'Hindustan Aero', status: 'HOLD', ref: 'EMA200', refValue: 100, level: null, px: 120, ...o });
const live = (w: any, o: any = {}): PriceAlert => ({ ...w.alert, id: w.id, status: 'active', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '', version: 1, lastFiredAt: null, fireCount: 0, ...o });
test('sell line: the line while over it, the exit level when under it, nothing after a sell signal', () => {
  assert.equal(sellLine(x())!.alert.conditions[0].value, 100);
  assert.equal(sellLine(x({ px: 97, level: 92, status: 'COUNTING' }))!.alert.conditions[0].value, 92);
  assert.equal(sellLine(x({ px: 90, level: 92 })), null);
  assert.equal(sellLine(x({ status: 'EXIT' })), null);
  assert.equal(backLine(x({ px: 90 }))!.alert.conditions[0].type, 'price_cross_up');
  assert.equal(backLine(x()), null);
  assert.equal(waitLine({ m: 'US', t: 'AAA', n: 'A', pull: 50, px: 49, why: 'x' }), null);
});
test('every automatic alert is one the price alert page accepts', () => {
  for (const w of [sellLine(x())!, backLine(x({ px: 90 }))!, waitLine({ m: 'US', t: 'AAA', n: 'A', pull: 50, px: 60, why: 'your watchlist' })!, fallAlert('IN'), fallAlert('US')]) { const r: any = sanitizeAlertInput(w.alert, new Date()); assert.ok(r.ok ?? r.alert ?? r.value, JSON.stringify(r)); }
});
test('the list follows the lines: small moves change nothing, sales remove, unread names and his deletions are respected', () => {
  const a = sellLine(x())!, near = sellLine(x({ refValue: 100.2 }))!, far = sellLine(x({ refValue: 103 }))!, all = { done: () => true, gone: new Set<string>() };
  assert.deepEqual(diffAlerts([near], [live(a)], all), { create: [], update: [], remove: [] });
  assert.equal(diffAlerts([far], [live(a)], all).update[0].alert.conditions[0].value, 103);
  assert.deepEqual(diffAlerts([], [live(a)], all).remove, ['auto:sell:IN:HAL']);
  assert.deepEqual(diffAlerts([], [live(a)], { ...all, done: () => false }).remove, []);
  assert.equal(diffAlerts([a], [], { ...all, gone: new Set([a.id]) }).create.length, 0);
  assert.equal(diffAlerts([], [live(a, { id: 'pa_his' })], all).remove.length, 0);
});
test('own alerts about to end run on, only when they had the usual month', () => {
  const now = new Date('2026-12-30T12:00:00Z'), a = live(sellLine(x())!, { id: 'pa_1', expiresAt: '2026-12-31T00:00:00.000Z' });
  assert.equal(toExtend([a], now).length, 1);
  assert.equal(toExtend([{ ...a, createdAt: '2026-11-01T00:00:00.000Z' }], now).length, 1);   // 60 days: extended once before
  assert.equal(toExtend([{ ...a, createdAt: '2026-12-20T00:00:00.000Z' }], now).length, 0);
  assert.equal(toExtend([{ ...a, status: 'paused' }], now).length, 0);
});
test('trades: new, more, less, sold out; a split or an unreadable book is no trade', () => {
  const was = { at: '', by: { A: { q: 10, p: 100 }, B: { q: 10, p: 100 }, C: { q: 10, p: 100 }, D: { q: 10, p: 100 } } };
  const t = tradesOf('IN', was, { A: { q: 15, p: 101 }, B: { q: 50, p: 20.4 }, D: { q: 4, p: 90 }, E: { q: 3, p: 9 } }, '2026-12-30', () => 'said');
  assert.deepEqual(t.map((r) => [r.t, r.k, r.q, r.left]).sort(), [['A', 'MORE', 5, 15], ['C', 'OUT', 10, 0], ['D', 'LESS', 6, 4], ['E', 'NEW', 3, 3]]);
  assert.equal(tradesOf('IN', null, { A: { q: 1, p: 1 } }, 'd', () => null).length, 0);
  assert.equal(tradesOf('IN', was, {}, 'd', () => null).length, 0);
});
test('checks after 30 and 90 days against the index', () => {
  const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const up = days.map((d, i) => ({ d, c: 100 + i })), flat = days.map((d) => ({ d, c: 100 }));
  const c = checksOf(up, flat, '2026-01-01', true, '2026-12-01'); assert.deepEqual(c.map((r) => [r.days, Math.round(r.pct), r.good]), [[30, 30, true]]);   // series ends before day 90
  assert.equal(checksOf(up, flat, '2026-01-01', false, '2026-12-01')[0].good, false);
  assert.equal(checksOf(up, flat, '2026-01-01', true, '2026-01-20').length, 0);
});
test('messages: own choice first, then quiet hours and weekend; nothing is lost when the daily messages are off', () => {
  const s = readSettings({ topics: { strong: 'never', 'bot-day': 'digest', nonsense: 'now' } });
  assert.equal(howOf(s, 'strong'), 'never'); assert.equal(howOf(s, 'bot-day'), 'now'); assert.deepEqual(Object.keys(s.topics), ['strong']);
  const noon = new Date('2026-12-29T11:00:00Z'), night = new Date('2026-12-29T23:30:00Z'), sat = new Date('2027-01-02T11:00:00Z'), d = readSettings(null);
  assert.equal(route(d, 'result', noon), 'now'); assert.equal(route(d, 'result', night), 'digest'); assert.equal(route(d, 'strong', sat), 'digest'); assert.equal(route(d, 'regime', noon), 'digest');
  const off = readSettings({ morning: false, evening: false }); assert.equal(route(off, 'regime', noon), 'now'); assert.equal(route(off, 'result', night), 'now');
  assert.equal(route(d, 'bot-day', night), 'now'); assert.equal(new Set(TOPICS.map((t) => t.id)).size, TOPICS.length);
});
test('digest: empty = none; long reports are shortened', () => {
  const e = { kind: 'morning' as const, d: '2026-12-30', site: 'https://s', acts: [], due: [], fired: [], movers: [], trades: [], queue: [], faults: [] };
  assert.equal(digestText(e), null);
  const r = digestText({ ...e, acts: [{ m: 'IN', t: 'HAL', act: 'SELL', todo: 'Sell it' }, { m: 'IN', t: 'B', act: 'WAIT', todo: '-' }], queue: [{ at: '', topic: 'regime', subject: 'India', text: 'line\n'.repeat(900) }] })!;
  assert.match(r.subject, /1 to do, 1 report/); assert.match(r.text, /SELL HAL: Sell it/); assert.ok(r.text.length < 3200); assert.match(r.text, /shortened/);
});
