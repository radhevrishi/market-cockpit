// zzz1477 — faults seen with the owner's real book: a holding whose sell rule was not read, a count under the line, a hard fall today.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, splitRows, type Subject } from '../action-list';
import { readTwice } from '../read-twice';
import { mbTopOf } from '../command-center/control';

const ex = (o: any = {}): any => ({ status: 'OK', ref: 'EMA200', refValue: 100, refPct: 12, level: null, levelPct: null, count: 0, exit: null, sessionsSinceExit: null, touchedAt: null, ema50: 105, ema200: 100, close: 112, at: '2026-12-24', extThresholdPct: 20, extended: false, young: false, ...o });
const S = (o: Partial<Subject> = {}): Subject => ({ m: 'IN', t: 'AAA', n: 'Aaa', eur: 1000, pct: 1, exit: ex(), thesis: null, f: { res: null, guide: null, fsc: 80, fscAt: null, lender: false, rev: null, eps: null, q: null } as any, plan: null, fit: null, due: null, pick: null, ...o });
const go = (o: Partial<Subject>) => decide(S(o), { kind: 'BULL' }, '2026-12-28');

test('a holding without a read sell rule says so', () => {
  const r = go({ exit: null });
  assert.match(r.todo, /not checked/); assert.match(r.why.join(' '), /could not be read/); assert.deepEqual(r.missing.includes('sell rule'), true);
});
test('closes under the line are counted aloud; two of three need a look', () => {
  const one = go({ exit: ex({ status: 'COUNTING', count: 1, refPct: -0.7 }) }), two = go({ exit: ex({ status: 'COUNTING', count: 2, refPct: -2 }) });
  assert.match(one.why.join(' '), /1 of 3 closes under its 200-day line/); assert.equal(one.look, false); assert.equal(two.look, true);
  assert.notEqual(one.id, two.id);
});
test('a fall of nine percent or more is not "nothing to do"', () => {
  const r = go({ exit: ex({ move: { pct: -10.1, d: '2026-12-28' } }) });
  assert.equal(r.act, 'WAIT'); assert.equal(splitRows([r], {}).today.length, 1); assert.match(r.why[0], /Fell 10% today/);
  assert.equal(go({ exit: ex({ move: { pct: -6.4, d: '2026-12-28' } }) }).look, false);
  assert.equal(go({ exit: ex({ move: { pct: -12, d: '2026-12-23' } }) }).look, false, 'an old fall is not news');
  assert.equal(go({ exit: ex({ status: 'EXIT', exit: { date: '2026-12-28', level: 90, price: 88, ref: 'EMA200' }, sessionsSinceExit: 0, move: { pct: -12, d: '2026-12-28' } }) }).act, 'SELL', 'a sell stays a sell');
});
test('what did not answer is read again, and only that', async () => {
  const asked: string[][] = [];
  const left = await readTwice(['a', 'b', 'c'], async (xs) => { asked.push([...xs]); return asked.length === 1 ? ['b', 'c'] : asked.length === 2 ? ['c'] : ['c']; }, [0, 0]);
  assert.deepEqual(asked, [['a', 'b', 'c'], ['b', 'c'], ['c']]); assert.deepEqual(left, ['c']);
});
test('nightly top list keeps small and mid caps only', () => {
  const t = mbTopOf([{ symbol: 'BIG', company: 'Big', score: 99, grade: 'A+', marketCapCr: 90_000 }, { symbol: 'S1', company: 'S1', score: 80, grade: 'A', marketCapCr: 900 }, { symbol: 'S2', company: 'S2', score: 90, grade: 'A', marketCapCr: 900 }], 'IN');
  assert.equal(t.n, 2); assert.deepEqual(t.rows.map((r) => r.sym), ['S2', 'S1']);
});
