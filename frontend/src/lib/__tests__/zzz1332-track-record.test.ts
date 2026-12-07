// zzz1332 — guidance track record: raises / repeats / cuts in 2 years and finished guided years delivered or missed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { trackRecord } from '../gu-track-record';
import { guDecision } from '../gu-decision';

const NOW = new Date('2026-12-07T00:00:00Z');
const YEARS = { labels: ['Mar 2024', 'Mar 2025', 'Mar 2026'], sales: [1000, 1250, 1500], op: [null, null, null], pat: [100, 110, 150] };
const e = (date: string, period: string, low: number, high: number | null, revision?: string, metric = 'REVENUE') => ({ date, metric, period, periodKind: 'FY', low, high, revision });

describe('zzz1332 track record', () => {
  test('finished FY26 revenue: guided 15–20%, actual +20% → BEAT; FY25 guided 30% actual +25% → MET within 2 pts? no → MISSED', () => {
    const t = trackRecord([e('2025-05-10', 'FY26', 15, 20, 'INITIAL'), e('2025-11-10', 'FY26', 18, 20, 'RAISED'), e('2025-01-10', 'FY25', 30, null, 'INITIAL')], YEARS, 3, NOW);
    const fy26 = t.years.find((y) => y.period === 'FY26')!; assert.equal(fy26.actual, 20); assert.equal(fy26.low, 18); assert.equal(fy26.result, 'MET');
    const fy25 = t.years.find((y) => y.period === 'FY25')!; assert.equal(fy25.result, 'MISSED');
    assert.equal(t.raised, 1); assert.equal(t.label, 'MIXED');
  });
  test('delivered and raised, no cut → RELIABLE; text says so', () => {
    const t = trackRecord([e('2025-05-10', 'FY26', 15, 18, 'INITIAL'), e('2025-11-10', 'FY26', 17, 19, 'RAISED'), e('2026-05-10', 'FY27', 20, 25, 'INITIAL')], YEARS, 3, NOW);
    assert.equal(t.years[0].result, 'BEAT'); assert.equal(t.label, 'RELIABLE'); assert.match(t.text, /delivered 1 of 1/);
  });
  test('two cuts → UNRELIABLE, and a reliable-looking setup is held back from Top', () => {
    const t = trackRecord([e('2025-08-01', 'FY26', 10, null, 'LOWERED'), e('2026-02-01', 'FY27', 8, null, 'LOWERED')], YEARS, 3, NOW);
    assert.equal(t.cut, 2); assert.equal(t.label, 'UNRELIABLE');
    const r: any = { key: 'k', company: 'X', ticker: 'X', market: 'IN', growthPct: 30, growthTrust: 'verified', growthType: 'EXPLICIT', growthMetric: 'REVENUE', growthCohort: 'ANNUAL', growthPeriod: 'FY27', raised: null, cutDate: null, growthDate: '2026-11-20' };
    const opp: any = { required: { computed: true, pacePct: 40, needPct: 25, quartersDone: 2, far: false } };
    const a = guDecision(r, null, { score: 80 } as any, null, opp, { now: NOW });
    const b = guDecision(r, null, { score: 80 } as any, null, opp, { now: NOW, track: t });
    assert.equal(a.decision, 'TOP'); assert.notEqual(b.decision, 'TOP'); assert.ok(b.conviction < a.conviction);
  });
  test('unfinished year and old entries are ignored; nothing → NEW', () => {
    const t = trackRecord([e('2026-05-10', 'FY27', 20, 25, 'INITIAL'), e('2023-01-01', 'FY23', 10, null, 'LOWERED')], YEARS, 3, NOW);
    assert.equal(t.years.length, 0); assert.equal(t.cut, 0); assert.equal(t.label, 'NEW');
    assert.equal(trackRecord([], null, 3, NOW).label, 'NEW');
  });
  test('profit guidance reads the profit row', () => {
    const t = trackRecord([e('2025-05-10', 'FY26', 30, 40, 'INITIAL', 'PAT')], YEARS, 3, NOW);
    assert.equal(t.years[0].actual, 36.4); assert.equal(t.years[0].result, 'MET');
  });
});
