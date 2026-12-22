// zzz1424 — Rotation & Leadership: every formula of the engine, on small hand-checked examples.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScreenRow } from '../screener/types';
import { WEIGHTS, type Mkt } from '../rotation-engine/config';
import { basePart, capOf, growthPart, instPart, median, percentiles, ramp, rsPart, scoreRow, stagePart } from '../rotation-engine/score';
import { above50Before, addMainNames, buildGroups, inGroup, themeOf, boardOf, capWeighted, estimate, groupStats, industryId, quadOf, quadShown, type Member } from '../rotation-engine/groups';
import { marketState } from '../rotation-engine/regime';
import { buildSignals, isUp, smartLists, stateOf, tightBreakout } from '../rotation-engine/signals';
import { addTrack, trackOf, TRACK_WINDOW } from '../rotation-engine/track';
import { benchReturns, circuitLocked, pickRows, scoreAll } from '../rotation-engine/server';
import type { GroupRow, StockRow } from '../rotation-engine/types';

const row = (o: Record<string, unknown> = {}) => ({ t: 'AAA', n: 'Aaa Ltd', px: 100, mc: 5000, adv$: 50, sesD: 20800, sesChg: 1, ...o }) as unknown as ScreenRow;
const BEST = { px: 100, sma50: 90, sma200: 80, hi52: 102, twSt: 2, twH: 2, accS: 80, udv: 2.2, vboD: 3, dlv10: 70, dlvChg: 12, ctrS: 80, revQYoY: 40, revTTMYoY: 20, epsQYoY: 60, epsTTMYoY: 30, perf1M: 10, perf3M: 30, perf6M: 50, perf1Y: 90 };
const TOP = { m1: 100, m3: 100, m6: 100, y1: 100 }, BENCH = { m1: 1, m3: 2, m6: 3, y1: 4 };

test('weights add up to 100', () => assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100));
test('ramp and median', () => {
  assert.equal(ramp(5, 0, 10), 0.5); assert.equal(ramp(-1, 0, 10), 0); assert.equal(ramp(30, 30, 5), 0); assert.equal(ramp(5, 30, 5), 1);
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null);
});
test('percentiles: unknown stays unknown, equal values share a place', () => {
  assert.deepEqual(percentiles([10, null, 30, 20]), [0, null, 100, 50]);
  assert.deepEqual(percentiles([5, 5, 9]), [25, 25, 100]);
  assert.deepEqual(percentiles([7]), [null]);
});
test('relative strength: rank counts in full only when the index was beaten', () => {
  assert.equal(rsPart(row(BEST), TOP, BENCH).pts, 35);
  const lag = rsPart(row(BEST), TOP, { m1: 99, m3: 99, m6: 99, y1: 99 });
  assert.equal(lag.pts, 21); assert.equal(lag.max, 35);
  assert.equal(rsPart(row({ perf3M: 5 }), { m3: 50 }, BENCH).max < 35, true);
});
test('stage part', () => {
  assert.equal(stagePart(row({ twSt: 2, twH: 2 })).pts, 20); assert.equal(stagePart(row({ twSt: 2, twH: 0 })).pts, 7);
  assert.equal(stagePart(row({ twSt: 4 })).pts, 0); assert.equal(stagePart(row({ twSt: 4 })).max, 20);
  assert.equal(stagePart(row({})).max, 0);
});
test('institutional part is out of 20 in both markets, delivery only in India', () => {
  const r = row({ accS: 75, udv: 2, vboD: 1, dlv10: 65, dlvChg: 10 });
  for (const m of ['IN', 'US'] as Mkt[]) assert.deepEqual(instPart(r, m), { pts: 20, max: 20 });
  assert.equal(instPart(row({ accS: 75, udv: 2, vboD: 1 }), 'IN').max, 16);
  assert.equal(instPart(row({ accS: 75, udv: 2, vdu: 0 }), 'US').pts, 15);
});
test('base and growth parts', () => {
  assert.deepEqual(basePart(row({ px: 95, hi52: 100, ctrS: 75 })), { pts: 15, max: 15 });
  assert.equal(basePart(row({ px: 70, hi52: 100, ctrS: 30 })).pts, 0);
  assert.equal(growthPart(row(BEST)).pts, 10);
  assert.equal(growthPart(row({ revQYoY: -10, epsQYoY: -10 })).pts, 0);
  assert.equal(growthPart(row({})).max, 0);
});
test('composite: perfect = 100, limits hold it down, missing data is never a zero', () => {
  assert.equal(scoreRow(row(BEST), 'IN', TOP, BENCH).score, 100);
  const s4 = scoreRow(row({ ...BEST, px: 100, sma200: 120, twSt: 4 }), 'IN', TOP, BENCH);
  assert.equal(s4.score, 35); assert.match(s4.cap!.why, /Stage 4/);
  assert.equal(capOf(row({ px: 100, sma200: 120, twSt: 2, twH: 2 }))!.max, 50);
  assert.equal(capOf(row({ px: 100, sma200: 80, twSt: 2, twH: 0 }))!.max, 65);
  const noGrowth = scoreRow(row({ ...BEST, revQYoY: null, revTTMYoY: null, epsQYoY: null, epsTTMYoY: null }), 'IN', TOP, BENCH);
  assert.equal(noGrowth.score, 100); assert.equal(noGrowth.cov, 90);
  assert.equal(scoreRow(row({ ...BEST, twSt: null }), 'IN', TOP, BENCH).score, null);
  assert.equal(scoreRow(row(BEST), 'IN', {}, BENCH).score, null);
});

const stock = (o: Partial<StockRow> = {}): StockRow => ({ t: 'AAA', n: 'Aaa', ex: 'NSE', th: 'defence', ind: 'ind:X', mc: 5000, adv: 50, px: 100, chg: 1, s: 80, cov: 100, p: {} as StockRow['p'], cap: null, rs: 90, rs1: 88, rs4: 80, x1: 5, x3: 12, x6: 20, x12: 40, st: 2, h: 2, wk: 10, acc: 'B', udv: 1.4, vr: 1, vb: null, vq: null, dl: 50, dc: 3, dd: 5, ct: 65, ctl: 6, ctp: 3, bo: null, rev: 20, revT: 15, eps: 30, epsT: 20, v50: 5, v200: 20, fl: [], ...o });
const mem = (s: Partial<StockRow> = {}, r: Record<string, unknown> = {}): Member => ({ s: stock(s), row: row({ t: s.t ?? 'AAA', mc: s.mc ?? 5000, sma50: 95, ...r }) });
const board = (x: number, y: number, from: 'Leading' | 'Improving' | 'Weakening' | 'Lagging' | null = null): GroupRow['board'] => ({ x, y, quad: quadOf(x, y), trail: [], vel: 1, from });

test('rotation map quadrants and the member read', () => {
  assert.equal(quadOf(101, 101), 'Leading'); assert.equal(quadOf(101, 99), 'Weakening'); assert.equal(quadOf(99, 101), 'Improving'); assert.equal(quadOf(99, 99), 'Lagging');
  assert.deepEqual(estimate(4, 6), { x: 103, y: 102, quad: 'Leading' });
  assert.equal(estimate(0, 6)!.quad, 'Weakening'); assert.equal(estimate(1, -6)!.quad, 'Improving'); assert.equal(estimate(null, 3), null);
  assert.equal(boardOf({ rsRatio: 101, rsMomentum: 99, quadrant: 'nonsense' }), null);
  assert.equal(quadShown({ board: board(101, 101), est: { x: 90, y: 90, quad: 'Lagging' } }), 'Leading');
});
test('cap-weighted return uses the caps at the start of the window', () => {
  // 100 → 200 (+100%) and 900 → 900 (0%): 1,000 grew to 1,100 = +10%, not +18%
  assert.equal(capWeighted([{ mc: 200, ret: 100 }, { mc: 900, ret: 0 }]), 10);
  assert.equal(capWeighted([]), null);
});
test('group figures: Stage 2 share, breadth now and before, middle stock', () => {
  const g = groupStats('defence', 'Defence', '', 'theme', 'X', [mem({ t: 'A', v50: 5 }, { perf1M: 10, sesChg: 1 }), mem({ t: 'B', st: 4, v50: -2, rs: 30, s: 20 }, { px: 100, sma50: 102, sesChg: -5, perf1M: -4 }), mem({ t: 'C', v50: 1, rs: 60, s: 66 }, { perf1M: 3 })], null);
  assert.equal(g.n, 3); assert.equal(g.st2, 67); assert.equal(g.a50, 67); assert.equal(g.a50p, 100); assert.equal(g.rs, 60); assert.equal(g.e1, 3); assert.equal(g.lead, 2);
  assert.equal(above50Before(row({ px: 100, sma50: 102, sesChg: -5 })), true); assert.equal(above50Before(row({ sma50: null })), null);
  assert.equal(industryId('Others'), null); assert.equal(industryId('Cables'), 'ind:Cables');
});

const bench = (o: Record<string, unknown> = {}) => ({ name: 'Nifty 500', vs20: 1, vs50: 2, vs200: 5, dd: 3, last: '2026-12-21', ret: {}, dist: { count: 2, volumeOk: true }, ...o }) as any;
const breadth = (o: Record<string, unknown> = {}) => ({ n: 1500, a20: 60, a50: 62, a200: 58, a50Prev: 60, nh: 80, nl: 20, nlKnown: true, adv: 800, dec: 600, stage2: 40, ...o }) as any;
const health = (p: number) => ({ n: 20, healthy: p / 5, healthyPct: p }) as any;
test('market label: four states and an honest unknown', () => {
  assert.equal(marketState(bench(), breadth(), health(60)).state, 'RISK_ON');
  assert.equal(marketState(bench(), breadth({ a50: 38, a200: 41, nh: 17, nl: 51 }), health(30)).state, 'SELECTIVE');
  assert.equal(marketState(bench({ vs50: -3, vs200: -4, dist: { count: 7, volumeOk: true } }), breadth({ a50: 30, a200: 30, nh: 5, nl: 90 }), health(10)).state, 'RISK_OFF');
  assert.equal(marketState(bench({ vs50: 3, vs200: -1 }), breadth(), health(60)).state, 'CHOPPY');
  assert.equal(marketState(null, breadth(), health(60)).state, 'UNKNOWN');
  assert.equal(marketState(bench(), breadth({ n: 20 }), null).state, 'UNKNOWN');
});

test('breakouts from a tight base need volume, a firm close and (India) delivery that did not fall', () => {
  const ok = { vboD: 0, vboX: 2.1, dcr: 80 };
  assert.match(tightBreakout(mem({ ct: 70 }, ok), 'IN')!, /2\.1× normal volume/);
  assert.equal(tightBreakout(mem({ ct: 70, dc: -1 }, ok), 'IN'), null);
  assert.ok(tightBreakout(mem({ ct: 70, dc: null }, ok), 'US'));
  assert.equal(tightBreakout(mem({ ct: 40 }, ok), 'IN'), null);
  assert.equal(tightBreakout(mem({ ct: 70, fl: ['circuit'] }, ok), 'IN'), null);
  assert.equal(tightBreakout(mem({ ct: 70 }, { ...ok, vboD: 1 }), 'IN'), null);
});
test('daily feed: rotation both ways, new strength, breadth loss, broken leader', () => {
  const G = (id: string, b: GroupRow['board'], o: Partial<GroupRow> = {}) => ({ ...groupStats(id, id, '', 'theme', 'X', [mem(), mem(), mem(), mem(), mem()], b), ...o });
  const groups = [G('up', board(99, 101)), G('down', board(101, 99)), G('thin', board(102, 102), { a50: 50 })];
  const members = [mem({ t: 'NEW', rs: 97 }), mem({ t: 'BROKE', v50: -2, rs: 80 }, { px: 100, sma50: 102, sesChg: -5 }), mem({ t: 'SAME', rs: 98 })];
  const prev = { d: '2026-12-18', g: { up: ['Lagging', 40], down: ['Leading', 60], thin: ['Leading', 70] } as any, s: { NEW: [70, 90], BROKE: [80, 92], SAME: [80, 97] } as any };
  const { sig } = buildSignals({ m: 'IN', members, groups, prev, week: { ...prev, d: '2026-12-14' } });
  const has = (k: string) => sig.filter((x) => x.kind === k).map((x) => x.ref);
  assert.deepEqual(has('ROTATION_UP'), ['up']); assert.deepEqual(has('ROTATION_DOWN'), ['down']); assert.deepEqual(has('LEAD_BREADTH'), ['thin']);
  assert.deepEqual(has('NEW_RS'), ['NEW']); assert.deepEqual(has('LEADER_BREAK'), ['BROKE']);
  assert.ok(sig.every((x) => !/\b(buy|sell)\b/i.test(x.text)));
  assert.equal(isUp('Lagging', 'Improving'), true); assert.equal(isUp('Leading', 'Weakening'), false);
  const st = stateOf('2026-12-21', members.map((x) => x.s), groups);
  assert.deepEqual(st.g.up, ['Improving', 100]); assert.deepEqual(st.s.NEW, [80, 97]);
});
test('automatic lists', () => {
  const g = { ...groupStats('defence', 'Defence', '', 'theme', 'X', [mem(), mem(), mem()], board(99, 101)) };
  const members = [mem({ t: 'OK' }), mem({ t: 'FAR', dd: 40 }), mem({ t: 'LOCK', fl: ['circuit'] }), mem({ t: 'S4', st: 4 }), mem({ t: 'DONE', bo: 2 })];
  const L = Object.fromEntries(smartLists(members, [g], [], 'IN').map((l) => [l.id, l.t]));
  assert.deepEqual(L.fresh, ['DONE', 'OK']); assert.deepEqual(L.tight, ['OK']); assert.deepEqual(L.market, ['DONE', 'FAR', 'OK']); assert.deepEqual(L.newrs, []);
});

test('track record: judged against the middle company of the same day', () => {
  assert.equal(TRACK_WINDOW('2026-11-21', '2026-12-21'), true); assert.equal(TRACK_WINDOW('2026-12-01', '2026-12-21'), false);
  const s: Record<string, [number, number]> = {}, rows: ScreenRow[] = [];
  for (let i = 0; i < 200; i++) { s[`T${i}`] = [i < 100 ? 80 : 30, 50]; rows.push(row({ t: `T${i}`, perf1M: i < 100 ? 10 : 0 })); }
  const store = addTrack({}, { d: '2026-11-21', g: {}, s }, rows), t = trackOf(store);
  assert.equal(t.days, 1); assert.deepEqual(t.bands[0], { band: '75+', n: 100, excess: 5, beat: 100 }); assert.equal(t.bands[3].beat, 0); assert.equal(t.bands[1].excess, null);
  assert.deepEqual(addTrack({}, { d: 'x', g: {}, s: {} }, rows), {});
});

test('circuit limits, illiquid, stale and conflicting prices', async () => {
  assert.equal(circuitLocked({ sesChg: 9.999, dcr: 100 }, 'IN'), true); assert.equal(circuitLocked({ sesChg: -4.999, dcr: 0 }, 'IN'), true);
  assert.equal(circuitLocked({ sesChg: 9.99, dcr: 80 }, 'IN'), false); assert.equal(circuitLocked({ sesChg: 7.2, dcr: 100 }, 'IN'), false); assert.equal(circuitLocked({ sesChg: 10, dcr: 100 }, 'US'), false);
  const all = [...Array.from({ length: 10 }, (_, i) => row({ t: `${i}AB`, perf1M: i, perf3M: i, perf6M: i, perf1Y: i, rsS5: i, rsS20: i, twSt: 2, sma50: 90, sma200: 80 })), row({ t: 'THIN', adv$: 0.1 }), row({ t: 'OLD', sesD: 20780 }), row({ t: 'CONF', pxConflict: 'x' })];
  const p = pickRows(all, 'IN')!;
  assert.equal(p.rows.length, 10); assert.equal(p.left.illiquid, 1); assert.equal(p.left.stale, 1); assert.equal(p.left.conflict, 1);
  const m = await scoreAll(p.rows, 'IN', BENCH, async () => {});
  assert.equal(m[9].s.rs, 99); assert.equal(m[0].s.rs, 1); assert.equal(m[9].s.x3, 7); assert.equal(m[9].s.v50, 11.1);
  assert.equal(pickRows([], 'IN'), null);
});
test('index return over the same window as the stocks', () => {
  const d: string[] = [], c: number[] = [];
  for (let i = 0; i < 400; i++) { d.push(new Date(Date.UTC(2025, 10, 20) + i * 86400000).toISOString().slice(0, 10)); c.push(100 + i); }
  const r = benchReturns({ d, c, v: c }, d[399]);
  assert.equal(r.m1, Math.round((499 / 468 - 1) * 10000) / 100); assert.ok(r.y1! > 0);
});

test('zzz1427: every theme that is shown has companies to click through to', () => {
  const r = (t: string, ind: string) => themeOf({ t, n: `${t} Ltd`, ind, sec: null } as never, 'IN');
  assert.equal(r('MODIS', 'Residential, Commercial Projects'), 'in-realty'); assert.equal(r('AAA', 'Civil Construction'), 'in-infra');
  assert.equal(r('SKYGOLD', 'Civil Construction'), 'in-retail');   // a hand-checked name wins over the label
  const a = [mem({ t: 'CRWD', th: 'us-software', ind: 'ind:Software' }), mem({ t: 'ZS', th: 'us-software', ind: 'ind:Software' }), ...Array.from({ length: 6 }, (_, i) => mem({ t: `S${i}`, th: 'us-software', ind: 'ind:Software' }))];
  addMainNames(a, 'US'); addMainNames(a, 'US');
  assert.equal(a[0].s.th, 'us-software'); assert.equal(inGroup(a[0].s, 'us-cyber'), true); assert.equal(inGroup(a[2].s, 'us-cyber'), false);
  assert.equal(a[0].s.also!.filter((x) => x === 'us-cyber').length, 1);
  assert.equal(a.some((x) => x.s.also?.includes('us-software')), false);   // a full theme is left alone
  const g = buildGroups(a, 'US', [{ id: 'us-cyber', rsRatio: 101, rsMomentum: 101, quadrant: 'Leading' }, { id: 'us-copper', rsRatio: 101, rsMomentum: 101, quadrant: 'Leading' }]);
  const cyber = g.find((x) => x.id === 'us-cyber')!;
  assert.equal(cyber.n, 2); assert.equal(cyber.main, true); assert.equal(g.some((x) => x.id === 'us-copper'), false);
});
