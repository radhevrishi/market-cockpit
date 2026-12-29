import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fundLike, multiyearBase, mybCell, mybRowFields, MYB_PARTS, MYB_PROOF, MULTIYEAR_BASE_ID } from '../screener/multiyear-base';
import { maFigures, maRowFields, MA_SCREEN_ID, yearPerf } from '../screener/ma-screen';
import { trendInputs, trendScreenId, trendSnapshotFields } from '../screener/fresh-trends';
import { BUILT_IN_SCREENS, runScreen } from '../screener/filters';
import type { DailyBars } from '../screener/tech';
import type { ScreenRow } from '../screener/types';

/** weekday bars that end on `end`, closes from f(share of the history gone, index) */
function bars(n: number, f: (x: number, i: number) => number, end = '2026-12-28', vol: (i: number) => number = () => 1000): DailyBars {
  const d: string[] = [];
  for (let t = Date.parse(end); d.length < n; t -= 86_400_000) { const w = new Date(t).getUTCDay(); if (w && w !== 6) d.push(new Date(t).toISOString().slice(0, 10)); }
  d.reverse();
  const c = d.map((_, i) => f(i / (n - 1), i));
  return { d, c, o: [...c], h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), v: d.map((_, i) => vol(i)) };
}
const END = '2026-12-28', N = 1300;                       // five years
const range = (x: number) => 80 + 20 * Math.cos(x * Math.PI * 8);   // 100 → 60 → 100, four times

test('a five-year range is found on all three charts, close to its ceiling', () => {
  const r = multiyearBase(bars(N, range), END)!;
  assert.deepEqual([r.D, r.W, r.M, r.stage], [true, true, true, 2]);
  assert.ok(Math.abs(r.ceiling - 100) < 0.1 && r.years > 4.8 && r.visits >= 4);
  assert.equal(r.score, r.parts.reduce((a, b) => a + b, 0));
  r.parts.forEach((p, i) => assert.ok(p >= 0 && p <= MYB_PARTS[i][1]));
  assert.equal(MYB_PARTS.reduce((a, b) => a + b[1], 0), 100);
});
test('the break-out is dated, does not move the ceiling, and its volume is measured', () => {
  const b = bars(N, (x, i) => (i >= N - 4 ? 106 : range(x)), END, (i) => (i === N - 4 ? 3000 : 1000)), r = multiyearBase(b, END)!;
  assert.deepEqual([r.stage, r.brokeAgo, r.brokeVol], [3, 3, 3]);
  assert.ok(Math.abs(r.ceiling - 100) < 0.1 && r.gap > 5.5 && r.gap < 6.5);
  // the unfinished session is not read
  assert.equal(multiyearBase(b, b.d[N - 5])!.stage, 2);
});
test('not a base: steady riser, one top then a long slide, collapse, under three years, far above or far under the ceiling', () => {
  assert.equal(multiyearBase(bars(N, (x) => 60 * Math.exp(x * 0.5)), END), null);
  assert.equal(multiyearBase(bars(N, (x) => 100 - 50 * x), END), null);
  assert.equal(multiyearBase(bars(N, (x) => 60 + 40 * Math.cos(x * Math.PI * 8)), END), null);   // 80% deep
  assert.equal(multiyearBase(bars(650, range), END), null);
  assert.equal(multiyearBase(bars(N, (x, i) => (i >= N - 20 ? 140 : range(x))), END), null);
  assert.equal(multiyearBase(bars(N, (x) => 80 + 20 * Math.cos(x * Math.PI * 7)), END), null);     // ends at the floor, 40% under
});
test('a fall INTO the range does not set the ceiling', () => {
  const r = multiyearBase(bars(1700, (x, i) => (i < 400 ? 130 - i * 0.075 : range((i - 400) / 1299))), END)!;
  assert.ok(r && r.ceiling < 105.5, String(r?.ceiling));
});
test('row fields: old readings and funds are left out, words are plain', () => {
  const r = multiyearBase(bars(N, range), END)!, f = mybRowFields(r);
  assert.deepEqual([f.mybTf, f.mybTfs, mybCell(f, 'mybSt'), mybCell(f, 'mybTf')], [3, 'DWM', 'Close to breakout', 'D + W + M']);
  assert.equal(mybCell({ ...f, px: 101 }, 'mybSt'), 'Above the ceiling now, no close yet');
  assert.equal(trendSnapshotFields({ myb: r }, END, 'US').mybTf, 3);
  assert.equal(trendSnapshotFields({ myb: r }, '2027-01-15', 'US').mybTf, undefined);
  assert.equal(trendSnapshotFields({ myb: r }, END, 'US', 100, true).mybTf, 0);
  assert.equal(trendSnapshotFields({ myb: 0 }, END, 'IN').mybTf, 0);
  const fin = { sec: 'Finance', hasFigures: false, emp: null };
  assert.equal(fundLike({ ...fin, n: 'Gabelli Equity Trust Inc. (The)', ind: 'Investment Managers' }), true);
  assert.equal(fundLike({ ...fin, n: 'Blackrock Enhanced Equity Dividend Trust', ind: 'Finance Companies' }), true);
  assert.equal(fundLike({ ...fin, n: 'Blackrock MuniYield Quality Fund Inc.', ind: 'Investment Bankers/Brokers/Service' }), true);
  assert.equal(fundLike({ ...fin, n: 'Blackrock Limited Duration Income Trust', sec: 'Consumer Discretionary', ind: 'Other Consumer Services' }), true);
  assert.equal(fundLike({ ...fin, n: 'BlackRock Technology and Private Equity Term Trust Common Shares of Beneficial Interest', sec: null, ind: null }), true);
  assert.equal(fundLike({ ...fin, n: 'Universal Health Realty Income Trust', sec: 'Real Estate', ind: 'Real Estate Investment Trusts' }), false);
  assert.equal(fundLike({ ...fin, n: 'Hilltop Holdings Inc.', ind: 'Major Banks', emp: 3530 }), false);
  assert.equal(fundLike({ ...fin, n: 'Small Trust Bancorp', ind: 'Savings Institutions' }), false);
});
test('moving-average screen: edges, the January rule and the size limit per market', () => {
  assert.equal(yearPerf('2026-12-31', 30, 10), 30);
  assert.equal(yearPerf('2027-01-04', 1, 28), 28);
  const b = bars(260, () => 100, END, (i) => (i === 259 ? 1500 : 1000)), ma = maFigures(b, END)!;
  assert.deepEqual([ma.s20, ma.rv], [100, 1.5]);
  const f = maRowFields({ ma, sma200: 90, perfYTD: 30, perf1Y: 20 }, END, '2026-12-24', 102);
  assert.deepEqual([f.sma20, f.maG20, f.maG200, f.yrP, f.rvS], [100, 2, 13.33, 30, 1.5]);
  for (const m of ['US', 'IN'] as const) {
    const s = BUILT_IN_SCREENS.find((x) => x.id === trendScreenId(MA_SCREEN_ID, m))!;
    const ok = { px: 102.9, sma20: 100, maG200: 3, rsiM: 55.1, yrP: 25.1, rsR: 80, mc: 10_000 } as ScreenRow;
    const rows = [ok, { ...ok, px: 103.1 }, { ...ok, px: 99.9 }, { ...ok, maG200: 2.9 }, { ...ok, rsiM: 55 }, { ...ok, yrP: 25 }, { ...ok, rsR: 79 }, { ...ok, mc: 9_999 }].map((r, i) => ({ ...r, t: String(i) }));
    assert.deepEqual(runScreen(rows, s.filters, new Date()).map((r) => r.t), ['0']);
    const y = BUILT_IN_SCREENS.find((x) => x.id === trendScreenId(MULTIYEAR_BASE_ID, m))!;
    const by = [{ mybTf: 2 }, { mybTf: 1 }, { mybTf: 0 }, {}].map((r, i) => ({ t: String(i), mc: 5000, 'adv$': 5, ...r } as ScreenRow));
    assert.deepEqual(runScreen(by, y.filters, new Date()).map((r) => r.t), ['0']);
  }
});
test('the test result in words equals the figures of the test', () => {
  const j = JSON.parse(readFileSync('scripts/multiyear-proof/result.json', 'utf8'));
  for (const m of ['US', 'IN'] as const) {
    const x = j.markets[m], g = (id: string) => x.groups.find((k: any) => k.id === id).h, t = MYB_PROOF[m];
    for (const v of [x.stocks, g('break')[0].n, Math.abs(g('break')[0].med), Math.abs(g('break')[2].med), Math.abs(g('inside')[2].med), g('break3')[2].med, ...(m === 'IN' ? [g('plain')[0].med, g('plain')[2].med] : [])]) assert.ok(new RegExp(`\\b${String(v).replace('.', '\\.')}\\b`).test(t), `${m} ${v}`);
  }
});

test('zzz1501: an empty list says whether the readings are missing (own reading per screen)', () => {
  const row = (x: object) => ({ sma200: 10, ...x }) as never;
  const none = Array.from({ length: 10 }, () => row({}));
  const read = Array.from({ length: 10 }, () => row({ mybTf: 0, rvS: 1 }));
  for (const id of [MULTIYEAR_BASE_ID, MA_SCREEN_ID] as const) {
    assert.equal(trendInputs(none, id)?.ok, false);
    assert.equal(trendInputs(read, id)?.ok, true);
  }
});
