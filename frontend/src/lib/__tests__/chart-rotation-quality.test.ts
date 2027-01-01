import test from 'node:test';
import assert from 'node:assert/strict';
import { backAdjustDividendsDetailed } from '../chart-math';
import { validChartBars, chartFetch, _resetChartLoadCache, sharedChartCache } from "../chart-load-cache";
import { flatRows, patchItem, sanitizeStore, watchlistWindow } from '../chart-watchlist';
import { mergeWatchlistStores } from '../chart-watchlist-merge';
import { benchReturns, pickRows, scoreAll } from '../rotation-engine/server';
import { buildGroups, groupStats, inGroup, sectorId, type Member } from '../rotation-engine/groups';
import { sortGroups } from '../rotation-engine/view';
import type { ScreenRow } from '../screener/types';

test('Watchlist restores sort per list and searches notes. Merge combines independent edits.', () => {
  const base = sanitizeStore({ lists: [{ id: 'a', name: 'Research', sections: [
    { id: 's', items: [{ m: 'IN', t: 'ZEE' }, { m: 'IN', t: 'M&M' }] },
  ] }, { id: 'b', name: 'Other', sort: { key: 'name', dir: 'asc' } }] });
  const local = structuredClone(base);
  local.lists[0] = patchItem(local.lists[0], 'IN:M&M', { note: ' Check EBITDA & growth ' });
  const remote = structuredClone(base);
  remote.lists[0].sort = { key: 'symbol', dir: 'asc' };
  const merged = mergeWatchlistStores(local, remote, base);
  const [a, b] = sanitizeStore(JSON.parse(JSON.stringify(merged))).lists;
  assert.equal(b.sort, undefined);
  assert.deepEqual(flatRows(a, a.sort!, {}, null).map(row => row.item.t), ['M&M', 'ZEE']);
  assert.deepEqual(flatRows(a, a.sort!, {}, null, { query: 'EBITDA' }).map(row => row.item.note), ['Check EBITDA & growth']);
  const cleared = patchItem(a, 'IN:M&M', { note: '  ' });
  assert.equal(cleared.sections[0].items[1].note, undefined);
  assert.equal(patchItem(a, 'IN:M&M', { note: 'x'.repeat(530) }).sections[0].items[1].note?.length, 500);
});

test('Future and malformed dividend events leave last candle intact, including in an empty time range', () => {
  const bars = [1, 2, 4].map(t => ({ t, o: 100, h: 102, l: 98, c: 100, v: 10 }));
  const events = [{ t: 5, amount: 10 }, { t: Infinity, amount: 1 }, { t: 4, amount: Infinity }];
  const a = backAdjustDividendsDetailed(bars, events);
  assert.equal(a.skipped, 3);
  assert.deepEqual(a.bars, bars);
  assert.equal(backAdjustDividendsDetailed([], events).skipped, 3);
  const middle = backAdjustDividendsDetailed(bars, [...events, { t: 3, amount: 10 }]);
  assert.deepEqual(middle.bars.map(b => b.c), [90, 90, 100]);
  assert.equal(middle.fallbacks.length, 1);
});

const make = (i: number, measured: boolean) => ({
  row: {},
  s: { t: 'SYM' + i, sec: 'sec:Energy', ind: 'ind:Gas', mc: 800, st: measured ? 2 : null,
    x1: measured ? 5 : null, x3: measured ? 10 : null, x6: i, x12: -i, v50: measured ? 5 : null },
}) as unknown as Member;
const group = (name: string, known: number) => groupStats(name, name, '', 'industry', name, Array.from({ length: 5 }, (_, i) => make(i, i < known)), null);

test('Rotation needs measured members for breadth and matched windows for quadrant', () => {
  const sparse = group('Sparse', 1);
  assert.deepEqual(sparse.coverage, { x1: 1, x3: 1, x6: 5, x12: 5, a50: 1, st2: 1 });
  assert.deepEqual([sparse.a50, sparse.st2, sparse.est, sparse.x3], [null, null, null, null]);
  const solid = group('Solid', 3);
  assert.deepEqual([solid.a50, solid.st2, solid.est?.quad], [100, 100, 'Leading']);
  for (const dir of [-1, 1] as const) {
    assert.equal(sortGroups([sparse, solid], 'rank', dir)[1].name, 'Sparse');
    assert.equal(sortGroups([sparse, solid], 'x1', dir)[1].name, 'Sparse');
  }
  const split = Array.from({ length: 5 }, (_, i) => make(i, true));
  split[0].s.x3 = split[1].s.x3 = split[2].s.x1 = split[3].s.x1 = null;
  const mismatched = groupStats('x', 'x', '', 'theme', 'x', split, null);
  assert.equal(mismatched.x3, 10);
  assert.equal(mismatched.est, null);
});

test('Rotation groups sectors separately from industries and orders by the selected horizon', () => {
  const members = Array.from({ length: 5 }, (_, i) => make(i, true));
  const groups = buildGroups(members, 'IN', null);
  assert.equal(groups.length, 2);
  assert.equal(sectorId('Unknown'), null);
  const sector = groups.find(g => g.kind === 'sector')!;
  assert.ok(inGroup(members[0].s, sector.id));
  assert.deepEqual([sector.x6, sector.x12], [2, -2]);
  const second = { ...sector, name: 'B', x6: -1, x12: 2 };
  assert.equal(sortGroups([sector, second], 'x6', -1)[0].name, 'Energy');
  assert.equal(sortGroups([sector, second], 'x12', -1)[0].name, 'B');
});

test('Rotation excludes off-session stocks and uses the matching benchmark close even if newer bars exist', async () => {
  const d = Array.from({ length: 42 }, (_, i) => new Date(Date.UTC(2026, 8, i + 1)).toISOString().slice(0, 10));
  const c = d.map((_, i) => i === 41 ? 900 : i === 40 ? 110 : 100);
  const bars = { d, c, v: c };
  assert.deepEqual(benchReturns(bars, '2026-11-30'), {});
  assert.equal(benchReturns(bars, d[40]).m1, 10);
  const all = Array.from({ length: 11 }, (_, i) => ({
    t: 'X' + i, n: 'X' + i, sec: 'Energy', px: 100, mc: 900, adv$: 50, sesChg: 1,
    sesD: 20800 - (i === 10 ? 1 : 0), perf1M: 15,
  } as unknown as ScreenRow));
  const current = pickRows(all, 'IN')!;
  assert.equal(current.left.stale, 1);
  const scored = await scoreAll(current.rows, 'IN', benchReturns(bars, d[40]), async () => {});
  assert.equal(scored.length, 10);
  assert.equal(scored[0].s.x1, 5);
  assert.equal(scored[0].s.sec, 'sec:Energy');
});

test('Invalid and mismatched daily bars do not poison the cache or interfere with intraday data', async () => {
  const bars = { t: [1, 2], o: [1, 1], h: [1, 1], l: [1, 1], c: [1, 1], v: [0, 0] };
  assert.equal(validChartBars(bars), true);
  assert.equal(validChartBars({ ...bars, v: [0, NaN] }), false);
  assert.equal(validChartBars({ ...bars, c: [] }), false);
  assert.equal(validChartBars({ ...bars, t: [1, 1] }), false);
  const daily = '/api/v1/chart/ACE?market=IN&interval=1d';
  const intraday = '/api/v1/chart-intraday/ACE?market=IN&interval=5m';
  _resetChartLoadCache(async () => ({
    ok: true, status: 200, json: async () => ({ ok: true, ticker: 'ACE', market: 'IN', interval: '5m', bars }),
  }));
  try {
    assert.equal((await chartFetch(daily)).ok, false);
    assert.equal(sharedChartCache().has(daily), false);
    assert.equal((await chartFetch(intraday)).ok, true);
  } finally { _resetChartLoadCache(); }
});

test('A 1,000-name watchlist keeps its scroll height, active and focused entries and true drag index', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ m: 'IN' as const, t: 'X' + i }));
  const shown = watchlistWindow(rows, 400, 430, new Set(['IN:X3', 'IN:X900']));
  assert.equal(shown.reduce((n, c) => n + ('gap' in c ? c.gap : 1), 0), 1000);
  assert.deepEqual(shown.flatMap(c => 'item' in c ? [c.index] : []), [3, ...Array.from({ length: 30 }, (_, i) => 400 + i), 900]);
  assert.deepEqual(watchlistWindow([], 1, 4, new Set()), []);
});

test('Recent listings contribute only to completed return windows and retain raw screener history', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    t: 'STOCK' + i, px: 100, mc: 5000, adv$: 50, sesD: 20800, ipoD: 20800 - (i === 0 ? 30 : 15),
    perf1M: 10, perf3M: 11, perf6M: 12, perf1Y: 13,
  } as unknown as ScreenRow));
  const pick = pickRows(rows, 'IN')!;
  assert.equal(pick.rows[0].perf1M, 10);
  assert.equal(pick.rows[1].perf1M, null);
  assert.equal(pick.rows[0].perf3M, null);
  assert.equal(rows[1].perf1Y, 13);
  const members = await scoreAll(pick.rows, 'IN', { m1: 5, m3: 5, m6: 5, y1: 5 }, async () => {});
  assert.equal(members[0].s.x1, 5);
  assert.equal(members[1].s.x1, null);
  assert.equal(members[1].s.p.rs[1], 0);
  assert.equal(groupStats('x', 'x', '', 'theme', 'x', members, null).e1, null);
});

test('rotation uses one labelled sector mapping when the direct field is absent across India', async () => {
  const members = Array.from({length: 12}, (_,i) => ({
    t:'X'+i, n:'Firm '+i, sec:null, ind:i<6?'Bank':'Software', tvSec:i===11?null:i<6?'Finance':'Technology Services',
    px:100, mc:900, adv$:50, sesD:20800, perf6M:i<6?11:3,
  } as unknown as ScreenRow));
  const score = (rows:ScreenRow[]) => scoreAll(rows,'IN',{m6:5},async()=>{});
  const result = await score(members);
  const groups = buildGroups(result,'IN',null);
  const sectors = groups.filter(g=>g.kind==='sector');
  assert.deepEqual(sectors.map(s=>[s.name,s.n,s.x6]),[['Finance',6,6],['Technology Services',5,-2]]);
  assert.equal(groups.filter(g=>g.kind==='industry').length,2);
  assert.equal(result[11].s.sec,null);
  assert.equal(result[0].s.sectorEstimated,true);
  const direct = await score(members.map((r,i)=>({...r,sec:i===0?null:'Financial services'})));
  assert.equal(direct[1].s.sec,'sec:Financial services');
  assert.equal(direct[0].s.sec,null);
  assert.ok(!direct[1].s.sectorEstimated);
});
