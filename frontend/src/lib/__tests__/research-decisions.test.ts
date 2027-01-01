import { test } from 'node:test';
import assert from 'node:assert/strict';
import { industryFocus, proofFocus, focusRows, companyFocus, briefPct } from '../research-decisions';
import { betFocus } from '../bets-decisions';
import { activeHolding, changeLabel, groupFocus, cycleFocus, riskFocus } from '../rotation-decisions';
import { screenTI, type AsInput, type AsRow } from '../ai-screeners/core';
import type { RadarIndustry } from '../inflection/server';
import type { TgItem } from '../transformational/core';
import type { Cycle } from '../market-leadership/perf';
import type { MarketPayload } from '../market-leadership/server';
import type { GroupRow } from '../rotation-engine/types';
import type { Bet } from '../bets';

test('shortlist reserves a slot for a warning without duplicating it or mutating the list', () => {
  const rows = [false, false, false, true, true].map((risk, i) => ({ risk, i }));
  assert.deepEqual(
    focusRows(rows).map((r) => r.i),
    [0, 1, 3],
  );
  assert.deepEqual(
    focusRows(rows.slice(2)).map((r) => r.i),
    [2, 3, 4],
  );
  assert.equal(rows[2].i, 2);
  assert.equal(briefPct(null), '—');
  assert.equal(briefPct(0), '0%');
  assert.equal(changeLabel(0), '0 pp');
  assert.equal(changeLabel(NaN), '—');
});
test('industry focus respects mapped suppliers and size, keeps zero sales separate from missing', () => {
  const one = {
    id: 'a',
    companies: [
      { ticker: 'L', large: true },
      { ticker: 'S', revQYoY: 0, inUniverse: true },
    ],
    top: 70,
    confirmations: 0,
    signals: [{ headline: 'Orders increased', at: '2026-10-12' }],
  } as unknown as RadarIndustry;
  assert.match(industryFocus([one], true)[0].numbers, /S sales YoY 0%/);
  assert.equal(industryFocus([{ ...one, companies: one.companies.slice(0, 1) }], true).length, 0);
  assert.equal(industryFocus([{ ...one, signals: [] }], false).length, 0);
});
test('new risk outranks an older order and a credit downgrade does not become an opportunity', () => {
  const e = {
    ticker: 'AA',
    market: 'IN',
    kind: 'ORDERS',
    eventDate: '2026-12-01',
    headline: 'Order update',
    facts: { revenueYoY: 33, patYoY: null },
  } as TgItem;
  const card = companyFocus(e, ['Order ≥ 10% of annual sales', 'Credit downgrade'], false, null);
  assert.equal(card.label, 'Credit downgrade');
  assert.equal(card.risk, true);
  assert.match(card.numbers, /\+33%.*—/);
  assert.equal(companyFocus(e, [], true, null).label, 'Forensic warning');
});
test('missing trailing EPS growth cannot pass a PEG requirement', () => {
  const input = {
    m: 'IN',
    t: 'TEST',
    n: 'Test',
    ind: null,
    evidence: [],
    r: { t: 'TEST', pe: 20 },
    held: false,
    rejected: false,
    rs: null,
  } as AsInput;
  const ti = screenTI(input);
  assert.equal(ti.checks.find((c) => c.id === 'v-val')?.state, 'na');
  assert.equal(
    screenTI({ ...input, r: { ...input.r, pe: 100 } }).checks.find((c) => c.id === 'v-val')?.state,
    'fail',
  );
  const c = proofFocus({
    t: 'TEST',
    evidence: [{ line: 'Factory expansion delayed until next year' }],
    res: { TI: ti },
  } as AsRow);
  assert.equal(c.risk, true);
  assert.match(c.check, /delay/i);
  assert.match(c.numbers, /FCF unknown/);
});
test('a trigger is distinct from the upper limit and an invalid stop disqualifies a setup', () => {
  const b = {
    t: 'TEST',
    yes: 8,
    fig: { sales: 16, eps: 42 },
    qs: [],
    co: 'pass',
    ch: {
      buy: 'yes',
      trend: 'yes',
      baseState: 'yes',
      c: 100,
      base: { pivot: 100 },
      entry: { trigger: 100, to: 102, stop: 95 },
    },
  } as unknown as Bet;
  const s = betFocus(b, 'IN');
  assert.match(s.check, /Trigger ₹100.00 · cap ₹102.00 · stop ₹95.00/);
  b.ch!.entry!.stop = 80;
  const failed = betFocus(b, 'IN');
  assert.notEqual(failed.label, 'Rules met');
  assert.doesNotMatch(failed.check, /Trigger/);
});
test('held markers exclude closed quantities and non-US listings, including string zeros', () => {
  assert.ok(activeHolding(1, 'US'));
  assert.ok(activeHolding('2'));
  assert.ok(!activeHolding(0));
  assert.ok(!activeHolding('0'));
  assert.ok(!activeHolding(2, 'DE'));
  assert.ok(!activeHolding(NaN));
});
test('group shortcuts exclude unmeasured returns, avoid double counting, and flag narrow leadership', () => {
  const rows = [
    { id: 'a', x3: 19, a50: 38, n: 10, coverage: { x3: 8 } },
    { id: 'b', x3: 2, n: 3, a50: 52 },
    { id: 'z', x3: null },
  ] as unknown as GroupRow[];
  const r = groupFocus(rows, 'x3', 'a');
  assert.deepEqual(
    r.map((x) => x.id),
    ['a', 'b'],
  );
  assert.equal(r[0].risk, true);
  assert.match(r[0].numbers, /8 measured/);
  assert.deepEqual(groupFocus(rows, 'x12'), []);
});
test('cycle median excludes incomplete run and takes the biggest drawdown by magnitude', () => {
  const rows = [
    { gainPct: 12, fall: { depthPct: -40 } },
    { gainPct: 32, fall: { depthPct: 20 } },
    { current: true, gainPct: 122, months: 14, ledBy: [] },
  ] as unknown as Cycle[];
  const c = cycleFocus(rows);
  assert.match(c[1].name, /22%/);
  assert.match(c[1].numbers, /-40%/);
  assert.match(c[0].name, /122%/);
});
test('a missing recovery check is excluded from known checks and no history is neutral', () => {
  const p = {
    posture: { level: 'Elevated', label: 'Caution', watch: [], worsen: [], improve: [] },
    breadth: null,
    health: null,
    recovery: { stage: 'Early', checks: [{ state: 'unknown' }, { state: 'met' }] },
  } as unknown as MarketPayload;
  const c = riskFocus(p);
  assert.match(c[2].name, /1\/1/);
  assert.match(c[2].numbers, /1 unmeasured/);
  assert.match(c[1].name, /unknown/);
});
import { filterThemePerformance, themeBoard } from '../market-leadership/perf';
test('EMA and held-only checks precede medians and best-five truncation', () => {
  const members = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const [theme] = themeBoard(
    [{ id: 'one', name: 'test', group: 'g', emoji: '', members }],
    members.map((t, i) => ({ t, perf1M: i === 7 ? null : i + 1 })),
    new Map(),
  );
  const filtered = filterThemePerformance(theme, (t) => ['F', 'G', 'H'].includes(t));
  assert.deepEqual(
    filtered.best.map((x) => x.t),
    ['F', 'G', 'H'],
  );
  assert.equal(filtered.med.m1, 6.5);
  assert.equal(filtered.found, 3);
  assert.equal(filtered.n, 8);
  assert.equal(filterThemePerformance(theme, () => false).med.m1, null);
  assert.equal(theme.found, 8);
});
