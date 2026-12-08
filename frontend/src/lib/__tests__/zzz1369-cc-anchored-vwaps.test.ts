// zzz1369 — Command Center anchored VWAPs (Results / Catalyst / 52W high / IPO) and the EMA 10 / 21 toggles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickCatalyst, high52Index, barAtOrBefore, vwapFrom, carryOnto, pctVs, vwapVerdict, CATALYST_KINDS } from '../cc-anchored-vwaps';
import type { FeedEvent } from '../command-center/event-feed';

const ev = (o: Partial<FeedEvent>): FeedEvent => ({ id: Math.random().toString(36), date: '2026-10-01', kind: 'ORDER', title: 'Order / contract received', source: 'NSE', importance: 2, ...o });
const DAY = 86_400_000;
const t0 = Date.parse('2025-01-01T00:00:00Z');

test('catalyst = newest notable, non-negative, non-results event within 12 months', () => {
  const list = [
    ev({ date: '2026-11-20', kind: 'RESULTS', importance: 3, title: 'Results filed' }),
    ev({ date: '2026-11-25', kind: 'RATING', importance: 2, tone: 'neg', title: 'Credit rating downgraded / negative' }),
    ev({ date: '2026-11-10', kind: 'INSIDER', importance: 1 }),
    ev({ date: '2026-09-02', kind: 'DEAL', importance: 2, title: 'Acquisition / investment' }),
    ev({ date: '2026-10-15', kind: 'ORDER', importance: 2 }),
    ev({ date: '2026-12-20', kind: 'ORDER', importance: 2, title: 'future' }),
  ];
  assert.equal(pickCatalyst(list, '2026-12-08')?.date, '2026-10-15');
  assert.equal(pickCatalyst([ev({ date: '2025-06-01' })], '2026-12-08'), null);   // older than 12 months
  assert.equal(pickCatalyst([], '2026-12-08'), null);
  // small insider buys are not a catalyst; a large one (importance 3) is
  assert.equal(pickCatalyst([ev({ date: '2026-12-01', kind: 'INSIDER', importance: 2, tone: 'pos' })], '2026-12-08'), null);
  assert.equal(pickCatalyst([ev({ date: '2026-12-01', kind: 'INSIDER', importance: 3, tone: 'pos' })], '2026-12-08')?.kind, 'INSIDER');
  assert.ok(!CATALYST_KINDS.has('RESULTS') && !CATALYST_KINDS.has('MEETING') && !CATALYST_KINDS.has('LEGAL'));
  // same day: the later filing time wins
  const a = ev({ date: '2026-11-01', at: '2026-11-01T04:00:00Z', title: 'a' }), b = ev({ date: '2026-11-01', at: '2026-11-01T09:00:00Z', title: 'b' });
  assert.equal(pickCatalyst([b, a], '2026-12-08')?.title, 'b');
});

test('52-week high bar: highest high in the last 365 days, newest on a tie', () => {
  const bars = Array.from({ length: 500 }, (_, i) => ({ t: t0 + i * DAY, h: i === 20 ? 999 : i === 300 || i === 410 ? 150 : 100 }));
  assert.equal(high52Index(bars), 410);   // the 999 at bar 20 is more than a year back
  assert.equal(high52Index([]), -1);
});

test('anchored VWAP from a bar, and carried from the full history onto the shown bars', () => {
  const bars = [
    { t: 1, h: 10, l: 10, c: 10, v: 100 },
    { t: 2, h: 20, l: 20, c: 20, v: 100 },
    { t: 3, h: 30, l: 30, c: 30, v: 200 },
  ];
  assert.deepEqual(vwapFrom(bars, 1), [null, 20, (20 * 100 + 30 * 200) / 300]);
  assert.deepEqual(vwapFrom(bars, -1), [null, null, null]);
  const full = vwapFrom(bars, 0);
  assert.deepEqual(carryOnto([1, 2, 3], full, [2, 3, 4]), [full[1], full[2], full[2]]);
  assert.deepEqual(carryOnto([5], [7], [1]), [null]);
  assert.equal(barAtOrBefore([1, 5, 9], 6), 1);
  assert.equal(barAtOrBefore([1, 5, 9], 0), -1);
});

test('price vs VWAP reads as profit / under water', () => {
  assert.equal(pctVs(110, 100), 10);
  assert.equal(pctVs(null, 100), null);
  assert.match(vwapVerdict(10), /in profit/);
  assert.match(vwapVerdict(-3), /under water/);
  assert.match(vwapVerdict(0.2), /even/);
});

test('Command Center chart: VWAPs on by default, EMA 10 / 21 off by default and remembered, lines labelled', () => {
  const src = readFileSync(join(__dirname, '../../components/charts/MultiChart.tsx'), 'utf8');
  assert.match(src, /DEFAULT_OVERLAYS: CcOverlays = \{[^}]*vRes: true, vCat: true, vHi: true, vIpo: true, e10: false, e21: false/);
  assert.match(src, /e10: x\.e10 === true, e21: x\.e21 === true/);   // only on when the owner switched them on
  assert.match(src, /vRes: x\.vRes !== false/);                         // on unless switched off
  assert.match(src, /name: 'mcVwapTags'/);                               // name tag at the end of each line
  assert.match(src, /name: 'MC_AVWAP'/);
});
