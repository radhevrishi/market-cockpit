// zzz1330 — the guidance bet: delivery, freshness, PEG, decision and plan — tested through a guidance investor's eyes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guDecision, deliveryOf, freshnessOf, periodEndMs } from '../gu-decision';

const now = new Date('2026-12-07T10:00:00Z');
const row = (p: Record<string, unknown> = {}): any => ({ key: 'IN|X', company: 'X Ltd', ticker: 'X', market: 'IN', raised: null, raisePct: null, raiseDate: null, eventId: null,
  growth: 'Revenue +40%', growthPct: 40, growthPeriod: 'FY27', growthTrust: 'verified', growthType: 'EXPLICIT', growthMetric: 'REVENUE', growthDate: '2026-11-15', verdict: 'WATCH', why: '', score: 0, size: 'SMALL_MID', capText: null, ...p });
const facts = (p: Record<string, unknown> = {}): any => ({ market: 'IN', ticker: 'X', period: 'Sep 2026', salesYoyQ: 42, patYoyQ: 50, pe: 30, ...p });
const sky = (score: number): any => ({ score, band: score >= 80 ? 'STRONG' : score >= 65 ? 'GOOD' : score >= 50 ? 'MIXED' : 'WEAK', mustMet: 5, mustKnown: 7, mustTotal: 7, checks: [], flags: [], capNote: null, summary: '' });
const fv = (upsidePct: number, marketPe = 30): any => ({ ok: true, base: { upsidePct }, marketPe });
const opp = (pace: number, need: number, far = false): any => ({ required: { computed: true, pacePct: pace, needPct: need, quartersDone: 2, far, reason: null, text: '' } });

test('periodEndMs: quarter label → last day of the month', () => {
  assert.equal(new Date(periodEndMs('Sep 2026')!).toISOString().slice(0, 10), '2026-09-30');
  assert.equal(new Date(periodEndMs('Mar 2027')!).toISOString().slice(0, 10), '2027-03-31');
  assert.equal(periodEndMs('bad'), null);
});
test('delivery from the guided year so far: ahead / on track / behind / far behind', () => {
  assert.equal(deliveryOf(row(), facts(), opp(48, 33), '2026-08-10').d, 'AHEAD');
  assert.equal(deliveryOf(row(), facts(), opp(37, 43), '2026-08-10').d, 'ON_TRACK');
  assert.equal(deliveryOf(row(), facts(), opp(22, 58), '2026-08-10').d, 'BEHIND');
  assert.equal(deliveryOf(row(), facts(), opp(10, 70, true), '2026-08-10').d, 'FAR_BEHIND');
  assert.equal(deliveryOf(row({ cutDate: '2026-11-20' }), facts(), opp(48, 33), '2026-08-10').d, 'FAR_BEHIND');
});
test('delivery from the latest quarter only when it was reported after the guide; profit guides use profit', () => {
  assert.equal(deliveryOf(row(), facts({ salesYoyQ: 46 }), null, '2026-08-10').d, 'AHEAD');
  assert.equal(deliveryOf(row(), facts({ salesYoyQ: 15 }), null, '2026-08-10').d, 'FAR_BEHIND');
  assert.equal(deliveryOf(row({ growthMetric: 'PAT' }), facts({ salesYoyQ: 10, patYoyQ: 41 }), null, '2026-08-10').d, 'ON_TRACK');
  assert.equal(deliveryOf(row(), facts({ period: 'Dec 2025' }), null, '2026-08-10').d, 'UNKNOWN');   // quarter far older than the guide
  assert.equal(deliveryOf(row({ growthPct: null }), facts(), null, '2026-08-10').d, 'UNKNOWN');
});
test('freshness: a quarter after the document = re-confirm', () => {
  const f1 = freshnessOf(row({ growthDate: '2026-08-12' }), facts({ period: 'Sep 2026' }), now);
  assert.equal(f1.stale, true); assert.equal(f1.newerQuarter, 'Sep 2026'); assert.match(f1.text, /results are out since/);
  const f2 = freshnessOf(row({ growthDate: '2026-11-15' }), facts({ period: 'Sep 2026' }), now);
  assert.equal(f2.stale, false); assert.equal(f2.docAgeDays, 22);
});
test('TOP setup: fresh, on track, good business, price not ahead (PEG ≤ 1.5 / fair value up)', () => {
  const d = guDecision(row(), facts(), sky(72), fv(20, 30), opp(41, 39), { now });
  assert.equal(d.decision, 'TOP'); assert.equal(d.peg, 0.8); assert.match(d.plan, /Starter position/); assert.match(d.plan, /guidance is cut/);
  assert.ok(d.conviction >= 70, String(d.conviction));
});
test('good but priced: PEG above 2.5 or fair value far below the price', () => {
  assert.equal(guDecision(row(), facts(), sky(72), fv(-40, 120), opp(41, 39), { now }).decision, 'GOOD_WAIT_PRICE');
  assert.equal(guDecision(row(), facts(), sky(72), fv(5, 110), opp(41, 39), { now }).decision, 'GOOD_WAIT_PRICE');
});
test('stale with no check possible → re-confirm; behind plan and weak business are called out', () => {
  assert.equal(guDecision(row({ growthDate: '2026-07-24' }), facts({ period: 'Jun 2026', salesYoyQ: null }), sky(70), fv(10), null, { now }).decision, 'RECHECK');
  assert.equal(guDecision(row(), facts(), sky(72), fv(30), opp(5, 80, true), { now }).decision, 'BEHIND_PLAN');
  assert.equal(guDecision(row(), facts(), sky(40), fv(30), opp(41, 39), { now }).decision, 'WEAK');
});
test('conviction orders the list: ahead + strong business + cheap > on track + mixed + priced', () => {
  const a = guDecision(row(), facts(), sky(80), fv(40, 20), opp(55, 30), { now }).conviction;
  const b = guDecision(row(), facts(), sky(55), fv(-30, 130), opp(38, 42), { now }).conviction;
  assert.ok(a > b + 25, `${a} vs ${b}`);
  const rw = guDecision(row(), facts(), sky(80), fv(40, 20), opp(55, 30), { now, rewarded: true }).conviction;
  assert.equal(a - rw, 4);
});
test('loss-making company: no PEG, says why', () => {
  const d = guDecision(row(), facts({ pe: -5 }), sky(70), { ok: true, base: { upsidePct: 10 }, marketPe: null } as any, opp(41, 39), { now });
  assert.equal(d.peg, null); assert.match(d.pegText || '', /not meaningful/);
});
