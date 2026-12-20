import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PBar } from '../chart-patterns';
import type { Chain } from '../options-ideas/options';
import { emptyPutStudy, mergePutStudy, pickGuidePut, putBlock, putDate, scanPutSetups, type PutCandidate } from '../options-ideas/put-screen';

const daily = (length = 65) => Array.from({ length }, (_, i): PBar => ({
  t: Date.UTC(2026, 0, i + 1), o: 100, c: 100, h: 102, l: i === 20 ? 70 : 98, v: 1_000_000,
}));
const at = (bars: PBar[], i: number, patch: Partial<PBar>) => Object.assign(bars[i], patch);
const run = (bars: PBar[]) => scanPutSetups(bars, 'US', 'TEST', null, putDate(bars.at(-1)!), '2026-01-01');

test('uses the frozen breakout level and the first closing failure', () => {
  const b = daily();
  at(b, 62, { c: 104, h: 105 });
  at(b, 63, { c: 103, h: 106 });
  at(b, 64, { c: 101, h: 102 });
  const row = run(b).rows.find(r => r.id === 'breakout');
  assert.equal(row?.trigger, 102);
  assert.equal(row?.stop, 106);
  const extended = [...b, { ...b[64], t: b[64].t + 86_400_000 }];
  assert.equal(run(extended).rows.some(r => r.id === 'breakout'), false);
});

test('records dated put setups after the live shortlist has rolled to a new session', () => {
  const b = daily(66);
  at(b, 62, { c: 104, h: 105 });
  at(b, 63, { c: 103, h: 106 });
  at(b, 64, { c: 101, h: 102 });
  const expected = putDate(b[65]);
  const setupDay = putDate(b[64]);
  const scan = scanPutSetups(b, 'US', 'TEST', null, expected, '2026-01-01', setupDay);
  assert.deepEqual(scan.recentSignals, [{ ticker: 'TEST', asOf: setupDay }]);
  assert.equal(scan.rows.some(row => row.id === 'breakout'), false);
  assert.deepEqual(scanPutSetups(b, 'US', 'TEST', null, expected, '2026-01-01', expected).recentSignals, []);
});

test('flags unfilled gaps and bear flags only after a completed breakdown', () => {
  const gap = daily();
  at(gap, 64, { o: 94, h: 94, l: 90, c: 93, v: 2_000_000 });
  assert.equal(run(gap).rows.find(r => r.id === 'gap')?.trigger, 98);
  at(gap, 64, { h: 98 });
  assert.equal(run(gap).rows.some(r => r.id === 'gap'), false);
  const flag = daily();
  for (const [j, c, v] of [[60, 88, 2_000_000], [61, 89, 900_000], [62, 90, 800_000], [63, 91, 700_000], [64, 87, 1_000_000]]) {
    at(flag, j, { o: c, h: c + 1, l: c - 1, c, v });
  }
  assert.equal(run(flag).rows.find(r => r.id === 'flag')?.trigger, 88);
  assert.equal(run(flag.slice(0, -1)).rows.some(r => r.id === 'flag'), false);
});

test('counts distinct failed reclaim attempts and rejects outdated sessions', () => {
  const b = daily();
  for (const [i, c] of [[57, 96], [58, 101], [59, 102], [60, 98], [61, 99], [62, 101], [63, 102], [64, 97]]) {
    at(b, i, { o: c, h: c + 1, l: c - 1, c });
  }
  assert.equal(run(b.slice(0, 61)).rows.find(r => r.id === 'reclaim')?.attempt, 1);
  assert.equal(run(b).rows.find(r => r.id === 'reclaim')?.attempt, 2);
  assert.deepEqual(scanPutSetups(b, 'US', 'TEST', null, '2026-12-01', '2026-01-01').rows, []);
});

test('replays next-open fills, adverse stop gaps, and invalid or exhausted entries', () => {
  const b = daily(72);
  at(b, 64, { o: 94, h: 94, l: 90, c: 93, v: 2_000_000 });
  for (let i = 65; i <= 69; i++) at(b, i, { o: 92, h: 93, l: 80, c: 86 });
  const won = run(b).study;
  assert.equal(won.gap.recent.n, 1);
  assert.equal(won.gap.recent.wins, 1);
  const merged = emptyPutStudy();
  mergePutStudy(merged, won);
  assert.deepEqual(merged.gap, won.gap);
  at(b, 67, { o: 96, h: 98, l: 89, c: 90 });
  assert.ok(run(b).study.gap.all.sumR < -2);
  at(b, 65, { o: 96, h: 98, l: 89, c: 90 });
  assert.equal(run(b).study.gap.all.n, 0);
});

const candidate: PutCandidate = { id: 'gap', market: 'US', ticker: 'TEST', name: null, asOf: '2026-12-15', price: 99,
  trigger: 102, stop: 104, support: 85, roomR: 2.8, nextEarnings: null, lot: null, monthlyWeak: null };
const now = new Date('2026-12-16T18:00:00Z');
const expiry = '2027-01-29';
const quote = { strike: 100, bid: 3.8, ask: 4, iv: .3, oi: 200, last: 3.9, volume: 95 };
const chain: Chain = { source: 'Test chain', asOf: now.toISOString(), spot: 100, spotAt: now.getTime(),
  expiries: [expiry], byExpiry: { [expiry]: { calls: [], puts: [quote] } } };

test('only quoted puts qualify and the probability uses ask-based breakeven', () => {
  const selected = pickGuidePut(candidate, chain, now);
  assert.ok(selected);
  assert.equal(selected.breakEven, 96);
  assert.equal(selected.maxLoss, 400);
  assert.ok(selected.probability > .3 && selected.probability < .5);
  assert.equal(pickGuidePut(candidate, { ...chain, spot: 105 }, now), null);
  assert.equal(pickGuidePut(candidate, { ...chain, spotAt: now.getTime() - 3 * 86_400_000 }, now), null);
  assert.equal(pickGuidePut({ ...candidate, nextEarnings: '2027-01-06' }, chain, now), null);
  assert.equal(pickGuidePut({ ...candidate, market: 'IN' }, chain, now), null);
  assert.equal(pickGuidePut(candidate, { ...chain, byExpiry: { [expiry]: { calls: [], puts: [{ ...quote, ask: 6 }] } } }, now), null);
});

test('sparse or losing backtests keep a fully quoted setup on watch', () => {
  const study = emptyPutStudy();
  const row = { ...candidate, contract: pickGuidePut(candidate, chain, now), chainChecked: true };
  assert.match(putBlock(row, study)!, /30 recent/);
  study.gap.all = { n: 200, wins: 120, sumR: 40 };
  study.gap.recent = { n: 35, wins: 14, sumR: -2 };
  assert.match(putBlock(row, study)!, /lost money/);
  study.gap.recent.sumR = 5;
  assert.equal(putBlock(row, study), null);
});
