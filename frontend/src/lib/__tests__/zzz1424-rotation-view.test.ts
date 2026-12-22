// zzz1424 — Rotation & Leadership page: filters, sorting, exports, windowed rows, old links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { csvText, filterStocks, NO_FILTER, sortGroups, sortStocks, spread1m, tvText, windowOf } from '../rotation-engine/view';
import type { GroupRow, StockRow } from '../rotation-engine/types';
import { mergedTarget } from '../page-merges';
import { hubFor } from '../nav-hubs';

const row = (t: string, o: Partial<StockRow> = {}): StockRow => ({ t, n: `${t} Ltd`, ex: 'NSE', th: 'power', ind: 'ind:Cables', mc: 5000, adv: 10, px: 100, chg: 1, s: 70, cov: 100, p: { rs: [30, 35], stage: [18, 20], inst: [10, 20], base: [8, 15], growth: [4, 10] }, cap: null, rs: 90, rs1: 88, rs4: 80, x1: 4, x3: 12, x6: 20, x12: 40, st: 2, h: 2, wk: 8, acc: 'B', udv: 1.4, vr: 1, vb: null, vq: null, dl: 45, dc: 3, dd: 4, ct: 60, ctl: 3, ctp: 2, bo: null, rev: 20, revT: 15, eps: 30, epsT: 25, v50: 5, v200: 20, fl: [], ...o }) as StockRow;

test('filters: theme or industry, size line per market, list, stage, score, warnings, search', () => {
  const a = [row('A'), row('B', { th: 'banks', ind: 'ind:Banks' }), row('BIG', { mc: 31_000 }), row('LOCK', { fl: ['circuit'] as StockRow['fl'] }), row('NOS', { s: null, st: 1 })];
  const t = (f: Partial<typeof NO_FILTER>) => filterStocks(a, { ...NO_FILTER, ...f }, 'IN').map((x) => x.t).join();
  assert.equal(t({}), 'A,B,LOCK,NOS');
  assert.equal(t({ smallMid: false }), 'A,B,BIG,LOCK,NOS');
  assert.equal(t({ group: 'banks' }), 'B');
  assert.equal(t({ group: 'ind:Cables', hideFlags: true, minScore: 65 }), 'A');
  assert.equal(t({ list: new Set(['B', 'NOS']) }), 'B,NOS');
  assert.equal(t({ stage2: true, q: 'b l' }), 'B');
  assert.equal(filterStocks([row('U', { mc: 9_999 }), row('V', { mc: 10_001 })], NO_FILTER, 'US').length, 1);
});
test('sorting: unknown figures stay last in both directions; the RS column can sort its change', () => {
  const a = [row('A', { x3: null }), row('B', { x3: 5, rs4: 95 }), row('C', { x3: 9, rs4: 60 })];
  assert.equal(sortStocks(a, 'x3', -1).map((x) => x.t).join(), 'C,B,A');
  assert.equal(sortStocks(a, 'x3', 1).map((x) => x.t).join(), 'B,C,A');
  assert.equal(sortStocks(a, 'rs4', -1).map((x) => x.t).join(), 'C,A,B');
});
test('groups: quadrant order, then lead; equal minus cap weighting', () => {
  const g = (id: string, quad: string | null, x3: number, e1: number | null = 3) => ({ id, name: id, emoji: '', kind: 'theme', group: null, n: 5, board: quad ? { x: 1, y: 1, quad, trail: [], vel: null, from: null } : null, est: null, x3, e1, c1: 5 }) as unknown as GroupRow;
  const a = [g('w', 'Weakening', 9), g('l1', 'Leading', 2), g('n', null, 50, null), g('l2', 'Leading', 6), g('i', 'Improving', 1)];
  assert.equal(sortGroups(a, 'rank', 1).map((x) => x.id).join(), 'l2,l1,i,w,n');
  assert.equal(spread1m(a[0]), -2);
  assert.equal(sortGroups(a, 'ew', -1).at(-1)!.id, 'n');
});
test('exports: TradingView needs the exchange, CSV is safe to open in a spreadsheet', () => {
  assert.match(tvText([row('KAYNES'), row('BAJAJ-AUTO'), row('543193', { ex: 'BSE' })], 'Leaders', 'IN'), /NSE:KAYNES,NSE:BAJAJ_AUTO,BSE:543193/);
  assert.match(tvText([row('NVDA', { ex: 'NASDAQ' })], 'Leaders', 'US'), /NASDAQ:NVDA/);
  const c = csvText([row('A', { n: '=cmd, "x"', x1: -4 })], (id) => id ?? '');
  assert.match(c, /"'=cmd, ""x"""/);
  assert.match(c, /,-4,/);
  const [head, line] = csvText([row('A')], () => 'g').split('\n');
  assert.equal(head.split(',').length, line.split(',').length);
});
test('windowed list draws only the rows on screen', () => {
  assert.deepEqual(windowOf(3000, 0, 700, 44), { from: 0, to: 24 });
  assert.deepEqual(windowOf(3000, 44_000, 700, 44), { from: 992, to: 1024 });
  assert.deepEqual(windowOf(3, 9_000, 700, 44), { from: 3, to: 3 });
});
test('old Theme Rotation links land on the merged page', () => {
  assert.equal(mergedTarget('/multibagger', '?tab=theme-rotation&region=india'), '/market-leadership?market=india');
  assert.equal(mergedTarget('/multibagger', 'tab=excel'), null);
  assert.equal(hubFor('/multibagger', 'tab=theme-rotation')?.tab.label, 'Rotation & Leadership');
  assert.equal(hubFor('/market-leadership', 'tab=risk')?.link, '/market-leadership?tab=risk');
});

test('zzz1425: a price above its buy point never reads "-3% to go"', async () => {
  const { pivotGap } = await import('../rotation-engine/view');
  assert.equal(pivotGap(4.2), '4% to go');
  assert.equal(pivotGap(-3.1), '3% above pivot');
  assert.equal(pivotGap(-0.2), 'at the pivot');
});
