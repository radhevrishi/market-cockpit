// zzz1332 — USA guidance delivery year to date from SEC facts (fiscal year ending in January, like Nvidia).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { usDeliverySeries, monthOfEnd } from '../gu-us-quarters';
import { emptyFacts } from '../gu-skygold-facts';
import { requiredRemaining, type OppRow } from '../gu-opportunity';

const f = (start: string, end: string, m: number, form = '10-Q', filed = '2026-08-20') => ({ start, end, val: m * 1e6, form, filed });
const FACTS = { facts: { 'us-gaap': {
  Revenues: { units: { USD: [
    f('2025-01-27', '2025-04-27', 200), f('2025-04-28', '2025-07-27', 240), f('2025-07-28', '2025-10-26', 260),
    f('2025-01-27', '2025-10-26', 700), f('2025-01-27', '2026-01-25', 1000, '10-K', '2026-03-01'),
    f('2026-01-26', '2026-04-26', 280), f('2026-01-26', '2026-07-26', 600),
  ] } },
  NetIncomeLoss: { units: { USD: [
    f('2025-01-27', '2025-04-27', 20), f('2025-04-28', '2025-07-27', 24), f('2025-01-27', '2026-01-25', 100, '10-K', '2026-03-01'),
    f('2026-01-26', '2026-04-26', 30), f('2026-01-26', '2026-07-26', 66),
  ] } },
} } };
const R = (o: Partial<OppRow> = {}): OppRow => ({ market: 'US', growthPct: 40, growthTrust: 'verified', growthType: 'EXPLICIT', growthMetric: 'REVENUE', growthMetrics: ['REVENUE'], growthCohort: 'ANNUAL', growthPeriod: 'FY2027', raised: null, smallRaise: false, raiseDetail: null, cutDate: null, ...o } as OppRow);

describe('zzz1332 US delivery', () => {
  const s = usDeliverySeries(FACTS)!;
  test('a 52-week year ending early in a month counts as the month before', () => {
    assert.deepEqual(monthOfEnd('2026-01-03'), { m: 12, y: 2025 });
    assert.deepEqual(monthOfEnd('2026-01-25'), { m: 1, y: 2026 });
  });
  test('series: fiscal year ends January; Q4 and Q2 worked out from year-to-date totals', () => {
    assert.equal(s.fyEndMonth, 1);
    assert.deepEqual(s.years.labels, ['Jan 2026']); assert.deepEqual(s.years.sales, [1000]);
    const i = s.quarters.labels.indexOf('Jan 2026'); assert.equal(s.quarters.sales[i], 300);
    const j = s.quarters.labels.indexOf('Jul 2026'); assert.equal(s.quarters.sales[j], 320); assert.equal(s.quarters.pat[j], 36);
  });
  const F = { ...emptyFacts('US', 'NVX', 'test'), quarters: s.quarters, years: s.years, fyEndMonth: s.fyEndMonth };
  test('revenue +40% for FY2027: 600 done vs 440 → pace +36.4%, needs +42.9% in the last 2 quarters', () => {
    const q = requiredRemaining(R(), F);
    assert.equal(q.computed, true, q.reason || ''); assert.equal(q.quartersDone, 2); assert.equal(q.pacePct, 36.4); assert.equal(q.needPct, 42.9);
  });
  test('a bare year "2027" is read as the fiscal year', () => { assert.equal(requiredRemaining(R({ growthPeriod: '2027' }), F).computed, true); });
  test('EBITDA guidance is said to be not checkable from SEC quarters', () => {
    assert.match(requiredRemaining(R({ growthMetric: 'EBITDA', growthMetrics: ['EBITDA'] }), F).reason!, /EBITDA/);
  });
  test('no SEC series read yet → says so', () => {
    assert.match(requiredRemaining(R(), { ...emptyFacts('US', 'NVX', 'test') }).reason!, /SEC quarters are not read yet/);
  });
  test('India unchanged: March year end still default', () => {
    assert.equal(requiredRemaining(R({ market: 'IN' }), { ...emptyFacts('IN', 'X', 't') }).computed, false);
  });
});
