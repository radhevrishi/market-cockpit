import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillLastSession } from '../market-leadership/server';
import { replacesDay, summarizeHistory, type ScoreDay } from '../command-center/score-history';

const bars = { d: ['2026-12-17', '2026-12-18'], c: [25000, 25100], v: [300, 200] };
const csv = (iso: string) => Promise.resolve({ rows: iso === '2026-12-21' ? [{ name: 'Nifty 50', close: 24800, volume: 3000 }] : [{ name: 'Nifty 50', close: 25100, volume: 2000 }] });

test('zzz1409d a missing last session of an Indian index is filled from the quote, then from NSE with scaled volume', async () => {
  const at = Date.parse('2026-12-21T10:00:00Z') / 1000;
  assert.deepEqual((await fillLastSession(bars, '2026-12-21', 'IN', 'Nifty 50', { regularMarketPrice: 24810, regularMarketTime: at, regularMarketVolume: 280 }, csv))!.v, [300, 200, 280]);
  const nse = (await fillLastSession(bars, '2026-12-21', 'IN', 'NIFTY 50', undefined, csv))!;
  assert.deepEqual([nse.d.at(-1), nse.c.at(-1), nse.v.at(-1)], ['2026-12-21', 24800, 300]);
  // a quote from an older day is never dated as the missing session; two missing sessions are not guessed
  const old = Date.parse('2026-12-18T10:00:00Z') / 1000;
  assert.equal(await fillLastSession(bars, '2026-12-21', 'US', undefined, { regularMarketPrice: 1, regularMarketTime: old }, csv), null);
  assert.equal(await fillLastSession(bars, '2026-12-22', 'IN', 'Nifty 50', undefined, csv), null);
});

test('zzz1409d a thin first record of the evening is replaced by a fuller one, never by a thinner one', () => {
  assert.equal(replacesDay(null, { scored: 5 }), true);
  assert.equal(replacesDay({ scored: null, universe: 2600 }, { scored: 900 }), true);
  assert.equal(replacesDay({ scored: 900, universe: 2600 }, { scored: 2400 }), true);
  assert.equal(replacesDay({ scored: 2400, universe: 2600 }, { scored: 2400 }), false);
});

test('zzz1409d the track record compares each grade with the middle company of the same day', () => {
  const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];
  const days: ScoreDay[] = dates.map((date) => ({ date, observedAt: date, universe: 3, points: [['UP', 80, 1.01], ['MID', 50, 1], ['DOWN', 20, 0.99]] }));
  const r = summarizeHistory('US', days, new Date('2026-12-15T02:00:00Z')).outcomes.filter((o) => o.horizon === 5);
  const of = (g: string) => r.find((o) => o.grade === g)!;
  assert.equal(of('C').excess, 0);
  assert.ok(of('A').excess! > 5 && of('D').excess! < -4);
  assert.deepEqual([of('A').beat, of('D').beat, of('A').days], [100, 0, 1]);
});
