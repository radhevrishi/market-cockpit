// zzz1310d — anchored VWAP (IPO / Earnings) against hand-worked numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anchoredVwapSeries, anchoredVwapLast, pctFromVwap, ipoAnchor, earningsAnchorFromDate, earningsAnchor, estimateResultsBar,
  newestResultsDate, vwapState, ernVwapNote, vwapFigures, vwapPcts, isoOfDays, type VwapBars,
} from '../anchored-vwap';

const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≠ ${b}`);

// typical prices: (12+8+10)/3 = 10 · (13+11+12)/3 = 12 · (15+12+15)/3 = 14
const B: VwapBars = { d: ['2026-01-05', '2026-01-06', '2026-01-07'], h: [12, 13, 15], l: [8, 11, 12], c: [10, 12, 15], v: [100, 200, 100] };

test('VWAP = Σ(typical × volume) ÷ Σ volume from the anchor, with the volume-weighted σ', () => {
  const s = anchoredVwapSeries(B, 0);
  near(s.vwap[0], 10);
  near(s.vwap[1], (10 * 100 + 12 * 200) / 300);              // 11.333…
  near(s.vwap[2], (1000 + 2400 + 1400) / 400);                // 12
  // σ at bar 2: Σv·tp² / Σv − vwap² = (10000 + 28800 + 19600)/400 − 144 = 146 − 144 = 2
  near(s.sd[2], Math.sqrt(2));
  // anchored on bar 1: (12·200 + 14·100)/300 = 12.666…
  near(anchoredVwapSeries(B, 1).vwap[2], 3800 / 300);
  assert.equal(anchoredVwapSeries(B, 1).vwap[0], null);
  near(anchoredVwapLast(B, 0)!.vwap, 12);
});

test('no volume = not known; zero-volume bars add nothing', () => {
  const z = { ...B, v: [0, 0, 0] };
  assert.equal(anchoredVwapLast(z, 0), null);
  const p = { ...B, v: [0, 200, 100] };
  assert.equal(anchoredVwapSeries(p, 0).vwap[0], null);
  near(anchoredVwapSeries(p, 0).vwap[2], 3800 / 300);
});

test('% from VWAP', () => {
  assert.equal(pctFromVwap(110, 100), 10);
  assert.equal(pctFromVwap(90, 100), -10);
  assert.equal(pctFromVwap(null, 100), null);
  assert.equal(pctFromVwap(10, 0), null);
});

test('IPO anchor only when the series starts at the listing', () => {
  assert.deepEqual(ipoAnchor(['2025-03-10', '2025-03-11'], '2025-03-10'), { kind: 'ipo', i: 0, date: '2025-03-10' });
  assert.deepEqual(ipoAnchor(['2016-11-30'], '1996-01-01'), { kind: 'before', firstBar: '2016-11-30', listed: '1996-01-01' });
  // no listing date: a series that starts long after the window asked for = the listing
  assert.equal(ipoAnchor(['2024-06-01'], null, '2016-11-30')?.kind, 'ipo');
  assert.equal(ipoAnchor(['2016-12-01'], null, '2016-11-30')?.kind, 'before');
});

const E: VwapBars = {
  d: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'],
  o: [100, 100, 100, 100, 110], h: [101, 101, 101, 101, 115], l: [99, 99, 99, 99, 109], c: [100, 100, 100, 100, 112], v: [10, 10, 10, 10, 50],
};
test('earnings anchor: pre / post / unknown timing / non-trading day', () => {
  assert.equal(earningsAnchorFromDate(E, { date: '2026-11-05', src: 'EO', timing: 'pre' })?.date, '2026-11-05');
  assert.equal(earningsAnchorFromDate(E, { date: '2026-11-05', src: 'EO', timing: 'post' })?.date, '2026-11-06');
  const u = earningsAnchorFromDate(E, { date: '2026-11-05', src: 'EO' });
  assert.equal(u?.date, '2026-11-06'); assert.equal(u?.how, 'vol');   // next session traded more → the reaction day
  const sat = earningsAnchorFromDate({ d: ['2026-11-06', '2026-11-09'], v: [1, 1] }, { date: '2026-11-07', src: 'screener.in' });
  assert.equal(sat?.date, '2026-11-09'); assert.equal(sat?.how, 'next');
  // after-close release on the last bar: the reaction session has not come
  assert.equal(earningsAnchorFromDate(E, { date: '2026-11-06', src: 'EO', timing: 'post' }), null);
  assert.equal(earningsAnchorFromDate(E, { date: '2026-12-01', src: 'EO' }), null);
});

test('estimated anchor: gap on heavy volume, labelled est', () => {
  const n = 40;
  const b: VwapBars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10);
    const jump = i === 30;
    const px = i >= 30 ? 110 : 100;
    (b.d as string[]).push(d); (b.o as number[]).push(jump ? 108 : px); (b.h as number[]).push(px + 1); (b.l as number[]).push(px - 1); (b.c as number[]).push(px); (b.v as number[]).push(jump ? 1000 : 100);
  }
  assert.equal(estimateResultsBar(b), 30);
  const a = earningsAnchor(b, null);
  assert.equal(a?.i, 30); assert.equal(a?.src, 'est'); assert.equal(a?.how, 'est');
  // a known date wins over the estimate
  assert.equal(earningsAnchor(b, { date: b.d[35], src: 'EO', timing: 'pre' })?.i, 35);
  // an old known date (> 200 days) is not used
  assert.equal(earningsAnchor(b, { date: '2025-01-01', src: 'EO' })?.src, 'est');
});

test('newest results date wins; same day → the more exact source', () => {
  // zzz1311 — the graded filing (EO) wins over a weaker source dated < 45 days later (KAYNES: EO 12 Nov vs screener.in 21 Nov)
  assert.deepEqual(newestResultsDate([{ date: '2026-11-01', src: 'seen' }, { date: '2026-10-28', src: 'EO' }, null]), { date: '2026-10-28', src: 'EO' });
  assert.deepEqual(newestResultsDate([{ date: '2026-11-21', src: 'screener.in' }, { date: '2026-11-12', src: 'EO' }]), { date: '2026-11-12', src: 'EO' });
  assert.deepEqual(newestResultsDate([{ date: '2027-02-10', src: 'screener.in' }, { date: '2026-11-12', src: 'EO' }]), { date: '2027-02-10', src: 'screener.in' });
  assert.equal(newestResultsDate([{ date: '2026-11-01', src: 'screener.in' }, { date: '2026-11-01', src: 'EO' }])?.src, 'EO');
  assert.equal(newestResultsDate([]), null);
});

test('hold / reclaim / lost states and notes', () => {
  const vw = [10, 10, 10, 10];
  assert.deepEqual(vwapState([11, 12, 11, 12], vw, 0), { st: 'H', ago: null });
  assert.deepEqual(vwapState([11, 9, 9, 12], vw, 0), { st: 'R', ago: 1 });
  assert.deepEqual(vwapState([11, 12, 9, 9], vw, 0), { st: 'L', ago: 2 });
  assert.deepEqual(vwapState([9, 9, 9, 9], vw, 0), { st: 'B', ago: null });
  assert.match(ernVwapNote('H')!, /in profit/);
  assert.match(ernVwapNote('L', 2)!, /2 sessions ago/);
  assert.equal(ernVwapNote(null), null);
});

test('vwapFigures: both anchors and the row percentages', () => {
  const f = vwapFigures(E, '2026-11-02', { date: '2026-11-05', src: 'EO', timing: 'pre' });
  assert.equal(f.avwapIpoSt, 'ipo');
  assert.equal(isoOfDays(f.avwapIpoD), '2026-11-02');
  // Earnings VWAP from 2026-11-05: typical 100 (vol 10) and (115+109+112)/3 = 112 (vol 50) → (1000 + 5600) / 60 = 110
  near(f.avwapErn!, 110, 1e-9);
  assert.equal(isoOfDays(f.avwapErnR), '2026-11-05');
  assert.equal(f.avwapErnSt, 'H');   // close 100 = VWAP 100 on the anchor bar, then above
  assert.deepEqual(vwapPcts(121, f), { pctFromIpoVwap: vwapPcts(121, f).pctFromIpoVwap, pctFromErnVwap: 10 });
  const old = vwapFigures(E, '2001-01-01', null);
  assert.equal(old.avwapIpoSt, 'before');
  assert.equal(old.avwapIpo, undefined);
});
