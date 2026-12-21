import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignedReturns, bookRisk, percentile, returnsOf, stressBook, type Series } from '../home-risk';
import { breadthNote, costOfWaiting, diffSnap, gateProblems, orderActions, sellKind } from '../home-actions';

const days = (n: number) => { const o: string[] = []; let t = Date.parse('2026-01-01T00:00:00Z'); while (o.length < n) { const d = new Date(t); if (d.getUTCDay() % 6) o.push(d.toISOString().slice(0, 10)); t += 86_400_000; } return o; };
const D = days(201);
const series = (r: (i: number) => number): Series => { let c = 100; return { d: D, c: D.map((_, i) => (i ? (c *= 1 + r(i)) : c)) }; };
const wave = (i: number) => ((i * 7919) % 41 - 20) / 1000;          // −2% … +2%, fixed
const other = (i: number) => ((i * 104729) % 37 - 18) / 1000;
const flat = series(() => 0);

test('one stock = the index: beta 1, one bet, 100% of the risk; VaR is the 5th percentile', () => {
  const s = series(wave);
  const r = bookRisk({ positions: [{ key: 'A', market: 'IN', valueEur: 100, hist: s }], index: { IN: s, US: null }, fx: { IN: flat, US: null } });
  assert.ok(r.ok); assert.ok(Math.abs(r.beta.IN! - 1) < 1e-9); assert.ok(Math.abs(r.bets! - 1) < 1e-9); assert.ok(Math.abs(r.contrib[0].riskPct - 100) < 1e-9);
  assert.ok(Math.abs(r.var95Pct! + percentile([...returnsOf(s).values()], 0.05) * 100) < 1e-9);
  assert.ok(r.cvar95Pct! >= r.var95Pct!);
});
test('a second, unrelated stock adds bets and risk shares sum to 100%', () => {
  const r = bookRisk({ positions: [{ key: 'A', market: 'IN', valueEur: 50, hist: series(wave) }, { key: 'B', market: 'IN', valueEur: 50, hist: series(other) }], index: { IN: series(wave), US: null }, fx: { IN: flat, US: null } });
  assert.ok(r.bets! > 1.4); assert.ok(Math.abs(r.contrib.reduce((a, c) => a + c.riskPct, 0) - 100) < 1e-6);
});
test('currency moves count: a flat stock in a moving currency still has risk', () => {
  const r = bookRisk({ positions: [{ key: 'A', market: 'US', valueEur: 100, hist: flat }], index: { IN: null, US: series(other) }, fx: { IN: null, US: series(wave) } });
  assert.ok(r.ok && r.volPct! > 5);
});
test('missing history is named, and under 80% coverage nothing is shown', () => {
  const ix = series(wave);
  const few: Series = { d: D.slice(-10), c: ix.c.slice(-10) };
  const r = bookRisk({ positions: [{ key: 'A', market: 'IN', valueEur: 60, hist: ix }, { key: 'NEW', market: 'IN', valueEur: 40, hist: few }], index: { IN: ix, US: null }, fx: { IN: flat, US: null } });
  assert.equal(r.ok, false); assert.match(r.reason!, /60%/); assert.deepEqual(r.missing, ['NEW']); assert.equal(r.var95Pct, null);
  assert.equal(bookRisk({ positions: [{ key: 'A', market: 'IN', valueEur: 1, hist: ix }], index: { IN: null, US: null }, fx: { IN: flat, US: null } }).ok, false);
});
test('stress: market shock through beta, currency shock on the whole dollar side incl. cash', () => {
  const s = stressBook({ inEur: 1000, usEur: 500, usCashEur: 100, beta: { IN: 1.2, US: null } });
  assert.ok(Math.abs(s.find((x) => x.id === 'in10')!.eur + 120) < 1e-9);
  assert.ok(Math.abs(s.find((x) => x.id === 'usd8')!.eur + 48) < 1e-9);
  assert.ok(!s.some((x) => x.id === 'us10'));   // unknown beta = no number
});
test('a sell signal is new for 3 sessions, then open; order = kind then euros', () => {
  assert.equal(sellKind('EXIT', 1), 'SELL_NEW'); assert.equal(sellKind('EXIT', 146), 'SELL_OPEN'); assert.equal(sellKind('TOUCHED', null), 'WARN'); assert.equal(sellKind('OK', null), null);
  const o = orderActions([{ act: 'WARN' as const, eur: 900, k: 1 }, { act: 'SELL_NEW' as const, eur: 10, k: 2 }, { act: 'SELL_NEW' as const, eur: 50, k: 3 }]);
  assert.deepEqual(o.map((x) => x.k), [3, 2, 1]);
  const w = costOfWaiting(10, 473.45, 403.5)!; assert.ok(Math.abs(w.amount + 699.5) < 1e-6); assert.ok(Math.abs(w.pct + 14.77) < 0.01);
  assert.equal(costOfWaiting(10, null, 5), null);
});
test('no all-clear over a gap; narrow market is said; diff keeps only meaningful moves', () => {
  assert.equal(gateProblems([{ source: 'a', ok: true, detail: '' }, { source: 'b', ok: false, detail: 'x' }]).length, 1);
  assert.match(breadthNote('BULL', 42)!, /only 42%/); assert.equal(breadthNote('BULL', 61), null); assert.equal(breadthNote('BULL', null), null);
  const a = { at: '', valueEur: null, status: { 'IN:A': 'OK', 'IN:B': 'WATCH', 'IN:C': 'EXIT' }, regime: { US: 'BULL' } };
  const c = diffSnap(a, { ...a, status: { 'IN:A': 'EXIT', 'IN:B': 'OK', 'IN:D': 'OK' }, regime: { US: 'CORRECTION' } });
  assert.deepEqual(c.map((x) => x.key), ['r-US', 's-IN:A', 'n-IN:D', 'g-IN:C']);
  assert.deepEqual(diffSnap(null, a), []);
});

test('a move on a day the index calendar misses is not lost; regime step down is bad news', () => {
  const cal = ['2026-01-29', '2026-01-30', '2026-02-02'];
  const r = alignedReturns({ d: ['2026-01-29', '2026-01-30', '2026-02-01', '2026-02-02'], c: [100, 100, 90, 90] }, cal);
  assert.ok(Math.abs(r.get('2026-02-02')! + 0.1) < 1e-9);
  const s0 = { at: '', valueEur: null, status: {}, regime: { IN: 'BULL' } };
  assert.equal(diffSnap(s0, { ...s0, regime: { IN: 'PULLBACK' } })[0].tone, 'bad');
});
