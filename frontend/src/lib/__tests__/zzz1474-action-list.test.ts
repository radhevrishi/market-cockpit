import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, excessOf, markDecided, orderRows, splitRows, type Subject } from '../action-list';
import { candidates } from '../action-list-server';
import { USER_STATE_KEYS_CLIENT } from '../user-vault-keys';
import { viewOf } from '../list-record';

const T = '2026-12-28', bull = { kind: 'BULL' };
const ex = (o: any = {}) => ({ status: 'OK', ref: 'EMA200', refValue: 100, refPct: 12, level: null, levelPct: null, count: 0, exit: null, sessionsSinceExit: null, ema50: 105, ema200: 100, close: 112, at: '2026-12-24', extThresholdPct: 20, extended: false, ...o });
const facts = (o: any = {}) => ({ res: { d: '2026-11-05', q: 'Q2 FY27', g: 'STRONG' }, guide: null, fsc: 85, fscAt: '2026-03-31', lender: false, rev: 30, eps: 40, q: 'Q2 FY27', ...o });
const fit = (o: any = {}) => ({ maxEur: 3000, usualEur: 1000, fallPct: 12, by: 'name', limits: [{ id: 'name', maxEur: 3000, text: 'one company stays under 10% of the book' }], warnings: [], ...o });
const plan = (o: any = {}) => ({ on: 'result', date: '2026-12-15', tier: 'STRONG', group: 'STRONG_UP', step: 'FIRST', open: true, down: false, px: 112, levels: { pull: 106, first: 111, high: 115 }, words: { trust: 'Not a proven winner.' }, ...o });
const S = (o: any = {}): Subject => ({ m: 'IN', t: 'ABC', n: 'Abc Ltd', eur: 1500, pct: 2, exit: ex(), thesis: { state: 'ok', own: false, lines: [], known: null, id: '' }, f: facts(), plan: null, fit: fit(), due: null, pick: null, ...o }) as Subject;
const cut = { d: '2026-12-01', k: 'CUT', text: 'Sales FY27: 20% → 12%', url: null }, exit = { date: '2026-12-23', level: 98, price: 97 };

test('a quiet holding waits and asks for nothing', () => { const r = decide(S(), bull, T); assert.equal(r.act, 'WAIT'); assert.equal(r.look, false); });
test('the sell rule comes first; after three sessions the signal is an old one', () => {
  const a = decide(S({ exit: ex({ status: 'EXIT', exit, sessionsSinceExit: 1 }), plan: plan() }), bull, T); assert.equal(a.act, 'SELL'); assert.equal(a.old, false); assert.equal(a.amount, 1500); assert.ok(a.but.some((x) => /graded Strong/.test(x)));
  assert.equal(decide(S({ exit: ex({ status: 'EXIT', exit, sessionsSinceExit: 9 }) }), bull, T).old, true);
});
test('his own broken reason sells, an automatic one only trims', () => {
  const t = (own: boolean) => ({ state: 'broken', own, lines: ['Sales −5% on the year before'], known: null, id: 'sales@Q2' });
  assert.equal(decide(S({ thesis: t(true) }), bull, T).act, 'SELL'); assert.equal(decide(S({ thesis: t(false) }), bull, T).act, 'TRIM');
});
test('one warning waits, two trim, three sell; the same bad quarter counts once', () => {
  const avoid = { d: '2026-11-05', q: 'Q2 FY27', g: 'AVOID' };
  assert.equal(decide(S({ f: facts({ res: avoid }) }), bull, T).act, 'WAIT');
  assert.equal(decide(S({ f: facts({ res: avoid }), thesis: { state: 'warn', own: false, lines: ['Q2 FY27 result graded Avoid, filed 5 Nov 2026'], known: null, id: 'result@x' } }), bull, T).act, 'WAIT');
  assert.equal(decide(S({ f: facts({ res: avoid, guide: cut }) }), bull, T).act, 'TRIM');
  assert.equal(decide(S({ f: facts({ res: avoid, guide: cut, fsc: 30 }) }), bull, T).act, 'SELL');
});
test('too big: down to the line, and the total shrinks with the sale', () => {
  const x = excessOf(S({ eur: 15_000, pct: 15 }))!; assert.ok(Math.abs((15_000 - x.eur) / (100_000 - x.eur) - 0.1) < 1e-9);
  assert.ok(excessOf(S({ eur: 9000, pct: 9, fit: fit({ fallPct: 12 }) }))); assert.equal(excessOf(S({ eur: 5000, pct: 5, fit: fit({ fallPct: 12 }) })), null);
});
test('buying: half now and half at the pullback after a strong first day, all at the pullback, nothing yet on a quiet one', () => {
  const b = decide(S({ eur: 0, pct: null, thesis: null, plan: plan() }), bull, T); assert.equal(b.act, 'BUY'); assert.equal(b.amount, 1000); assert.match(b.todo, /€500 now, the other €500 at ₹106/);
  assert.match(decide(S({ eur: 0, thesis: null, plan: plan({ step: 'PULL' }) }), bull, T).todo, /Buy about €1,000/);
  assert.match(decide(S({ eur: 0, thesis: null, plan: plan({ group: 'GOOD' }) }), bull, T).todo, /only at ₹106/);
  assert.equal(decide(S({ plan: plan() }), bull, T).act, 'ADD');
});
test('nothing is bought over a warning, a downtrend market, a result next day, no room, or a fact that was not read', () => {
  const c = (o: any, mk: any = bull) => decide(S({ eur: 0, pct: null, thesis: null, plan: plan(), ...o }), mk, T).act;
  assert.equal(c({ f: facts({ fsc: 35 }) }), 'WAIT'); assert.equal(c({}, { kind: 'BEAR' }), 'WAIT'); assert.equal(c({}, null), 'WAIT'); assert.equal(c({ due: { d: '2026-12-29' } }), 'WAIT');
  assert.equal(c({ fit: fit({ maxEur: 0 }) }), 'WAIT'); assert.equal(c({ fit: null }), 'WAIT'); assert.equal(c({ exit: null }), 'WAIT'); assert.equal(c({ f: null }), 'WAIT'); assert.equal(c({ exit: ex({ status: 'EXIT', exit, sessionsSinceExit: 2 }) }), 'WAIT');
  assert.equal(decide(S({ eur: 0, thesis: null, plan: plan() }), { kind: 'CORRECTION' }, T).amount, 500);
});
test('support entry only without a verdict of the news against it', () => {
  const pick = { pts: 90, ph: 'READY', tier: 'STRONG', d: '2026-11-05' }, c = (o: any) => decide(S({ eur: 0, thesis: null, pick, ...o }), bull, T).act;
  assert.equal(c({}), 'BUY'); assert.equal(c({ plan: plan({ open: false, step: 'GIVEN' }) }), 'WAIT'); assert.equal(c({ plan: plan({ open: false, down: true }) }), 'WAIT'); assert.equal(c({ pick: { ...pick, ph: 'FADE' } }), 'WAIT');
});
test('results due and new results ask for his eyes', () => {
  const d = decide(S({ due: { d: '2026-12-29' } }), bull, T); assert.equal(d.look, true); assert.match(d.why[0], /tomorrow/);
  assert.equal(decide(S({ f: facts({ res: { d: '2026-12-27', q: 'Q3', g: 'MIXED' } }) }), bull, T).look, true);
});
test('Decided hides a row until a fact changes', () => {
  const r = decide(S({ f: facts({ guide: cut, fsc: 30 }) }), bull, T), m = markDecided({}, r.id, true, '2026-12-28T08:00:00Z');
  assert.equal(splitRows([r], m).done.length, 1);
  const next = decide(S({ f: facts({ guide: { ...cut, d: '2026-12-20' }, fsc: 30 }) }), bull, T); assert.equal(splitRows([next], m).today.length, 1);
  assert.deepEqual(markDecided(m, r.id, false, '2026-12-28T09:00:00Z'), {}); assert.deepEqual(markDecided({ old: '2026-01-01T00:00:00Z' }, 'x', false, '2026-12-28T09:00:00Z'), {});
  assert.ok((USER_STATE_KEYS_CLIENT as readonly string[]).includes('mc:action-list:decided:v1'));
});
test('order: new sells, old sells, trims, adds, buys, waits', () => {
  const r = (act: any, o: any = {}) => ({ ...decide(S(), bull, T), act, ...o });
  assert.deepEqual(orderRows([r('WAIT'), r('BUY'), r('SELL', { old: true }), r('TRIM'), r('SELL'), r('ADD')]).map((x) => x.act + (x.old ? '!' : '')), ['SELL', 'SELL!', 'TRIM', 'ADD', 'BUY', 'WAIT']);
});
test('candidates: small and mid, criteria met, newest word on guidance is a raise', () => {
  const p = (t: string, o: any = {}) => ({ t, c: t, tier: 'STRONG', d: '2026-11-05', ph: 'READY', pts: 80, mc: 5000, ...o }) as any, g = (t: string, k: string, d: string) => ({ t, k, d, mc: 5000, fsc: 80, sc: { now: 60 } });
  assert.deepEqual(candidates('US', [p('A'), p('BIG', { mc: 20_000 }), p('OPEN', { ok: 'unknown' }), p('HELD'), p('FAD', { ph: 'FADE' })], [g('R', 'RAISE', '2026-12-20'), g('C', 'RAISE', '2026-12-10'), g('C', 'CUT', '2026-12-20')], new Set(['HELD']), T).sort(), ['A', 'R']);
});
test('his shares stay private: no company page line, and the record shows counts only', () => {
  assert.match(readFileSync('src/lib/evidence-page-server.ts', 'utf8'), /startsWith\('act:'\) \? undefined/);
  assert.doesNotMatch(JSON.stringify(viewOf({ market: 'IN', at: T, lastDay: T, lists: { 'act:sell': [{ t: 'SECRETCO', d: T, r: [null, null, null] }] } }, 'IN')), /SECRETCO/);
});
