import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validateChange, notAnAmount, readsLikeResult } from '../guidance-upgrades-validate';
import type { GuChange, GuGuidancePoint, GuMetric } from '../guidance-upgrades-types';
import { fromEvent, kindOf, measure, showRange, stated, tidy, toChange } from '../guidance-board/normalise';
import { beatCheck, credibility, freshness, partsOf, scoreOf, stopsOf, streetGap } from '../guidance-board/score';
import { WEIGHT } from '../guidance-board/config';
import { barsToCloses, betaOf, priceRead } from '../guidance-board/reaction';
import { cell, expectedMove, partTests, rankCorr, studyRows } from '../guidance-board/study';
import { assemble, earlier, finished, joinGraded, mergeRecords, readEstimate, tides } from '../guidance-board/server';
import { boardCsv, eurM, filterRows, GB_DEFAULT } from '../guidance-board/view';
import { withBoard } from '../guidance-board/track';
import type { GbChange, GbRecord, GbRow } from '../guidance-board/types';

const pt = (metric: GuMetric, lo: number, hi: number, x: Partial<GuGuidancePoint> = {}): GuGuidancePoint => ({ metric, period: 'FY26', low: lo, high: hi, midpoint: (lo + hi) / 2, isGrowthRate: false, currency: '$', unit: 'B', ...x });
const gc = (metric: GuMetric, b: GuGuidancePoint | null, a: GuGuidancePoint): GuChange => ({ metric, before: b, after: a, absoluteChange: null, percentageChange: null, percentagePointChange: null, direction: 'UP' });
const X = { announcementDate: '2026-11-05', market: 'US' as const };
const invalid = (c: GuChange) => validateChange(c, X).filter((i) => i.severity === 'INVALID').map((i) => i.code);
const ch = (o: Partial<GbChange> = {}): GbChange => { const c = { m: 'ADJ_EPS' as GuMetric, name: 'Adj. EPS', per: 'FY26', b: [2, 2.2] as [number, number], a: [2.2, 2.4] as [number, number], cur: '$', u: '', pct: false, ...o }; return { ...c, ...measure(c.m, c.pct, c.b, c.a), ...(o.est != null ? { est: o.est } : {}) }; };
const rec = (o: Partial<GbRecord> = {}): GbRecord => ({ id: `${o.t ?? 'AAA'}-${o.d ?? '2026-11-05'}-${o.k ?? 'RAISE'}`, m: 'US', t: 'AAA', n: 'Aaa Inc', d: '2026-11-05', k: 'RAISE', ch: [ch()], also: [], src: { n: '8-K', u: 'https://sec.gov/x', ty: '' }, why: '', fl: [], first: '', ...o });

describe('figures that are not amounts are thrown out (seen live on 22 Dec 2026)', () => {
  const bare = { currency: undefined, unit: undefined };
  test('debt ratio, years, footnote mark, page number', () => {
    assert.ok(invalid(gc('EBITDA', pt('EBITDA', 1.5, 1.5, { ...bare, raw: 'EBITDA to net debt ratio of 1.5' }), pt('EBITDA', 2.3, 2.3, { ...bare, raw: 'EBITDA to net debt ratio of 2.3' }))).includes('UNIT_ERROR'));
    assert.ok(invalid(gc('EBITDA', pt('EBITDA', 2026, 2026, { ...bare, raw: 'EBITDA CAGR from 2026 to 2030' }), pt('EBITDA', 2030, 2030, { ...bare, raw: 'EBITDA CAGR from 2026 to 2030' }))).includes('UNIT_ERROR'));
    assert.ok(invalid(gc('ADJ_EPS', pt('ADJ_EPS', 2.65, 2.65, { unit: '' }), pt('ADJ_EPS', 1, 1, { ...bare, raw: 'Adjusted EPS 1' }))).includes('UNIT_ERROR'));
    assert.match(notAnAmount('NET_PROFIT', pt('NET_PROFIT', 2, 15, { ...bare, raw: 'net income Page 2 of 15' }))!, /page number/);
  });
  test('real guides stay: with a sign, a scale, a growth rate, or no sentence kept', () => {
    assert.equal(notAnAmount('EPS', pt('EPS', 2, 2, { currency: '$', unit: '', raw: 'EPS of $2' })), null);
    assert.equal(notAnAmount('ADJ_EPS', pt('ADJ_EPS', 2.45, 2.55, { ...bare, raw: 'adjusted EPS of 2.45 to 2.55' })), null);
    assert.equal(notAnAmount('EBITDA', pt('EBITDA', 2030, 2030, { raw: 'EBITDA of $2,030 million', unit: 'M' })), null);
    assert.equal(notAnAmount('REVENUE', pt('REVENUE', 15, 15, { ...bare, raw: '' })), null);
    assert.equal(notAnAmount('EBITDA', pt('EBITDA', 12, 14, { ...bare, isGrowthRate: true, raw: 'EBITDA margin 12-14%' })), null);
  });
  test('sales value against revenue, loan growth against revenue growth', () => {
    const cr = { currency: '₹', unit: 'Cr' };
    assert.ok(invalid(gc('REVENUE', pt('REVENUE', 5000, 5000, { ...cr, raw: 'sales value of Rs 5,000 crore' }), pt('REVENUE', 4900, 4900, { ...cr, raw: 'revenue of Rs 4,900 crore' }))).includes('BASIS_MIX'));
    assert.deepEqual(invalid(gc('REVENUE', pt('REVENUE', 5, 5, { raw: 'revenue of $5 billion' }), pt('REVENUE', 5.2, 5.2, { raw: 'revenue of $5.2 billion' }))), []);
  });
});

describe('one size for every kind of guide', () => {
  test('amounts, growth points and margin points', () => {
    assert.deepEqual(measure('REVENUE', false, [100, 100], [110, 110]), { d: 10, e: 10 });
    assert.deepEqual(measure('REVENUE_GROWTH', true, [20, 20], [25, 25]), { d: 5, e: 4.17 });
    assert.deepEqual(measure('OP_MARGIN', true, [10, 10], [11, 11]), { d: 1, e: 10 });
    assert.deepEqual(measure('EPS', false, [-1, -1], [-0.5, -0.5]), { d: null, e: null });   // loss → smaller loss: no honest percentage
  });
  test('the figures decide the kind, not the headline', () => {
    assert.equal(kindOf([ch()], 'REAFFIRM'), 'RAISE');
    assert.equal(kindOf([ch(), ch({ m: 'REVENUE', b: [10, 10], a: [9, 9] })], 'RAISE'), 'MIXED');
    assert.equal(kindOf([ch({ a: [2, 2.2] })], 'RAISE'), 'REAFFIRM');
    assert.equal(kindOf([ch({ b: null })], 'CUT'), 'CUT');
  });
  test('writing: range, per share, percent, crore', () => {
    assert.equal(showRange([5.2, 5.3], { cur: '$', u: 'B', pct: false }), '$5.2–5.3B');
    assert.equal(showRange([2.4, 2.4], { cur: '$', u: '', pct: false }), '$2.40');
    assert.equal(showRange([20, 25], { cur: '', u: '%', pct: true }), '20–25%');
    assert.equal(showRange([725, 750], { cur: '₹', u: 'Cr', pct: false }), '₹725–750 Cr');
    assert.equal(showRange([-1.2, -1.1], { cur: '$', u: '', pct: false }), '−$1.20–−$1.10');
  });
  test('an event becomes a record; unverified ones do not', () => {
    const e: any = { guidance_event_id: 'g1', ticker: 'abc', company: 'Abc', market: 'US', announcement_date: '2026-11-05T12:00:00Z', verification: 'VERIFIED', classification: 'RAISE', sources: [{ name: '8-K', tier: 'PRIMARY', type: 'SEC filing', url: 'https://x' }], guidance_driver: '', changes: [gc('REVENUE', pt('REVENUE', 5, 5.2), pt('REVENUE', 5.3, 5.5, { raw: 'raises revenue guidance to $5.3 to $5.5 billion, which includes the acquisition of X' }))] };
    const r = fromEvent(e, '')!; assert.equal(r.t, 'ABC'); assert.equal(r.k, 'RAISE'); assert.equal(r.ch[0].e, 5.88); assert.deepEqual(r.fl, ['deal']);
    assert.equal(fromEvent({ ...e, verification: 'UNVERIFIED' }, ''), null);
    assert.equal(toChange(gc('EPS', null, { ...pt('EPS', 1, 1), low: null, high: null, midpoint: null })), null);
  });
});

describe('the company’s own words must support the move (all cases read live on 22 Dec 2026)', () => {
  const g = (b: [number, number], a: [number, number], raw: string, old: string, m = 'US', metric: GuMetric = 'REVENUE') => { const pct = /%/.test(raw), o = pct ? { isGrowthRate: true, currency: undefined, unit: '%' } : {}; return stated(gc(metric, pt(metric, ...b, { ...o, raw: old }), pt(metric, ...a, { ...o, raw })), m); };
  test('confirmed', () => {
    assert.ok(g([130, 150], [150, 150], 'revenue guidance to $150 million', '$130 million to $150 million'));
    assert.ok(g([1.685, 1.693], [1.732, 1.734], 'revenue guidance to $1.732 billion to $1.734 billion', '$1.685 billion to $1.693 billion'));
    assert.ok(g([23540, 24010], [23350, 23750], 'Net Sales $23,350 million - $23,750 million', 'Net Sales | $23,540 million - $24,010 million (earlier guidance: Results press release, 2026-07-31)'));
    assert.ok(g([15.5, 15.5], [16, 16], 'We are pleased to raise our consolidated EBIT margin guidance for FY 27 to 16% from the 15.5% we had shared', '', 'IN', 'OP_MARGIN'));
    assert.ok(g([500, 500], [450, 500], 'on our last call we spoke of crossing Rs. 500 crores in gross revenue and we now expect at least Rs. 450 crores', 'guidance of ₹500 crores', 'IN'));
    assert.ok(g([1.5, 3], [1, 2], 'revised outlook for rest of the year, our revenue growth guidance is 1% to 2%', '', 'IN', 'REVENUE_GROWTH'));
  });
  test('not confirmed: another measure, a repeat, a result, half a range', () => {
    assert.ok(!g([50, 50], [32, 32], 'Our Growth AUM are scaling up at 32% YoY', 'our earlier stated FY27 profit growth guidance of 50%', 'IN', 'REVENUE_GROWTH'));
    assert.ok(!g([17, 18], [21, 22], 'As communicated earlier, we have guided for overall advances growth of approximately 21–22%.', 'CASA growth will be 17% to 18%', 'IN', 'REVENUE_GROWTH'));
    assert.ok(!g([25, 25], [30, 30], 'management is maintaining its revenue growth guidance of approximately 30%.', 'we expect a growth of 25%', 'IN', 'REVENUE_GROWTH'));
    assert.ok(!g([20, 50], [15, 18], 'we have increased our FY27 outlook. We now expect revenue growth of 15% to 18%', 'the healthcare business can grow 20% to 50%', 'IN', 'REVENUE_GROWTH'));
    assert.ok(!g([11, 12], [12, 12], 'margins towards 11% to 12%', 'EBITDA Margin ~11%-12%', 'IN', 'OP_MARGIN'));
    assert.ok(!g([0.57, 0.61], [0.86, 0.88], '$0.57 - $0.61\n$0.86 - $0.88', '$0.57 - $0.61\n$0.86 - $0.88', 'US', 'EPS'));
    assert.ok(!g([1000, 1000], [1015, 1015], 'production of 1,015', '1,000', 'US', 'PRODUCTION'));
  });
  test('an unconfirmed move becomes “To check”: no score, not in the lists of raises and cuts', () => {
    const e: any = { guidance_event_id: 'p', ticker: 'PF', company: 'P', market: 'IN', announcement_date: '2026-10-23', verification: 'VERIFIED', classification: 'RAISE', sources: [], guidance_driver: '', changes: [gc('REVENUE_GROWTH', pt('REVENUE_GROWTH', 32, 32, { isGrowthRate: true, unit: '%', currency: undefined, raw: 'AUM up 32%' }), pt('REVENUE_GROWTH', 50, 50, { isGrowthRate: true, unit: '%', currency: undefined, raw: 'confident of our earlier stated profit growth guidance of 50%' }))] };
    assert.equal(fromEvent(e, '')!.k, 'UNSURE');
  });
  test('a finished result is never a new guide', () => {
    for (const t of ['profit increased 44.7% to $32.7 million', 'sales were 19.4%', 'EBITDA in the third quarter 2026 was $88.4 million', 'margin expanded from 1.7% to 3.4%']) assert.ok(readsLikeResult(t), t);
    for (const t of ['Net sales increased to a range of $1.760 billion to $1.800 billion.', 'Full year 2026 revenue guidance increased to $12 million', 'We now expect revenue of $5 billion', 'revenue outlook to more than $1 billion']) assert.ok(!readsLikeResult(t), t);
  });
  test('a narrower range is not a cut; FFO per share is a profit measure', () => {
    assert.equal(kindOf([ch({ b: [4.7, 4.8], a: [4.72, 4.77] })], 'CUT'), 'REAFFIRM');
    assert.equal(toChange(gc('OTHER', pt('OTHER', 0.56, 0.62, { unit: '' }), pt('OTHER', 0.46, 0.52, { unit: '', raw: 'Normalized FFO per Share $0.56 - $0.62 $0.46 - $0.52' })))!.name, 'FFO per share');
  });
});

describe('repeats and old figures', () => {
  test('the same new figures again within 60 days are one statement; a further raise is another', () => {
    const r = tidy([rec({ d: '2026-10-05' }), rec({ d: '2026-10-28' }), rec({ d: '2026-11-20', ch: [ch({ b: [2.2, 2.4], a: [2.5, 2.7] })] })]);
    assert.deepEqual(r.rows.map((x) => x.d), ['2026-10-05', '2026-11-20']); assert.equal(r.repeats, 1); assert.equal(r.fixed, 0);
  });
  test('145 → 150 in November, then “145 → 160”: the old figure becomes 150', () => {
    const c = (b: number, a: number) => ch({ m: 'REVENUE', name: 'Sales', u: 'M', b: [b, b], a: [a, a] });
    const r = tidy([rec({ d: '2026-11-10', ch: [c(145, 150)] }), rec({ d: '2026-12-21', ch: [c(145, 160)] })]);
    assert.equal(r.fixed, 1); assert.deepEqual(r.rows[1].ch[0].b, [150, 150]); assert.equal(r.rows[1].ch[0].d, 6.67); assert.ok(r.rows[1].fl.includes('prior-fixed'));
  });
  test('other companies and markets are never merged', () => assert.equal(tidy([rec(), rec({ t: 'BBB' }), rec({ m: 'IN' })]).rows.length, 3));
});

describe('score', () => {
  const cred = credibility({ raised: 0, cut: 0, repeated: 0 }, 0.7);
  const full = { r: rec({ est: { chg: 6, up: 8, down: 0, from: 3, to: 3.18, end: '2027-12-31', at: '' }, px: { pre: 100, last: 112, lastD: '2026-12-21', beta: 1, run: 2, react: 9, reactA: 8, f: [0, 1, 2, null], since: 3, sinceA: 2, n: 30 } }), cred: credibility({ raised: 2, cut: 0, repeated: 1 }, 0.7), bc: { v: 'MORE' as const, ratio: 2, on: 'EPS' as const }, gap: { pct: 4, on: 'EPS' }, exp: 3, ext50: 4 };
  test('weights add up to 100 and every part gives a reason', () => {
    assert.equal(Object.values(WEIGHT).reduce((a, b) => a + b, 0), 100);
    const p = partsOf(full); assert.equal(p.length, 8); assert.ok(p.every((x) => x.why.length > 10 && (x.pts == null || (x.pts >= 0 && x.pts <= x.max))));
  });
  test('all known: no band; unknown parts widen it and never raise the middle above a known good one', () => {
    const a = scoreOf(partsOf(full), 1), b = scoreOf(partsOf({ ...full, r: rec(), cred, bc: null, gap: null, exp: null, ext50: null }), 1);
    assert.equal(a.lo, a.hi); assert.equal(a.known, 100); assert.ok(a.s > b.s); assert.ok(b.hi - b.lo > 40 && b.known === 30);
  });
  test('a bigger raise never scores less; a one-off costs half the size points; a cut next to it takes the breadth points', () => {
    const size = (a: number, fl: GbRecord['fl'] = []) => partsOf({ ...full, r: rec({ ch: [ch({ a: [a, a] })], fl }) })[0].pts!;
    assert.ok(size(2.2) < size(2.5) && size(2.5) < size(3)); assert.ok(Math.abs(size(2.5, ['one-off']) - size(2.5) / 2) < 0.11);
    assert.equal(partsOf({ ...full, r: rec({ ch: [ch(), ch({ m: 'REVENUE', b: [10, 10], a: [9, 9] })] }) })[1].pts, 0);
  });
  test('age: half the distance to 40 after 45 days', () => { assert.equal(freshness('2026-11-07', '2026-12-22'), 0.5); const p = partsOf(full), a = scoreOf(p, 1), b = scoreOf(p, 0.5); assert.ok(Math.abs(b.now - (40 + (a.s - 40) / 2)) <= 1); assert.equal(a.s, b.s); });
  test('raise against the beat: EPS first, then sales in the right unit; never for a quarter guide', () => {
    assert.deepEqual(beatCheck([ch()], { eps: 0.1 }), { v: 'MORE', ratio: 2, on: 'EPS' });
    assert.equal(beatCheck([ch()], { eps: 0.4 })!.v, 'LESS'); assert.equal(beatCheck([ch()], { eps: 0.2 })!.v, 'SAME'); assert.equal(beatCheck([ch()], { eps: -0.05 })!.v, 'NO_BEAT');
    const rev = ch({ m: 'REVENUE', u: 'B', b: [5, 5], a: [5.1, 5.1] });   // +$100M; quarter $1,300M, 4% above expected = $50M
    assert.deepEqual(beatCheck([rev], { revPct: 4, revM: 1300 }), { v: 'MORE', ratio: 2, on: 'sales' });
    assert.equal(beatCheck([{ ...ch(), per: 'Q4 FY26' }], { eps: 0.1 }), null); assert.equal(beatCheck([ch()], null), null);
  });
  test('analysts: another basis (over 25% away) is not a surprise', () => { assert.deepEqual(streetGap([ch({ est: 2.2 })]), { pct: 4.5, on: 'Adj. EPS FY26' }); assert.equal(streetGap([ch({ est: 1.2 })]), null); });
  test('track record: thin stays thin, two cuts = unreliable, always raising = guides low', () => {
    assert.equal(cred.label, 'Thin record'); assert.equal(credibility({ raised: 0, cut: 2, repeated: 0 }, 0.7).label, 'Unreliable');
    const g = credibility({ raised: 4, cut: 0, repeated: 0 }, 0.7); assert.ok(g.guidesLow && g.label === 'Reliable' && g.p > cred.p && g.hi - g.lo < cred.hi - cred.lo);
  });
  test('what would prove it wrong uses the company’s own numbers', () => { const s = stopsOf(full.r, 0).join(' '); assert.match(s, /\$100/); assert.match(s, /\$3\.00/); assert.match(s, /FY26/); assert.doesNotMatch(s, /already happened/); });
});

describe('prices', () => {
  const T0 = Date.parse('2026-01-01'), days = Array.from({ length: 300 }, (_, i) => T0 + i * 86_400_000), ix = days.map((_, i) => 100 * (1 + 0.01 * Math.sin(i))), iso = (i: number) => new Date(days[i]).toISOString().slice(0, 10);
  const B = barsToCloses(days.map((t, i) => ({ t, c: ix[i] })));
  test('two-day reaction, then from the second close; nothing before the event is used afterwards', () => {
    const s = barsToCloses(days.map((t, i) => ({ t, c: i < 200 ? 50 : i === 200 ? 55 : 60 }))), flat = barsToCloses(days.map((t) => ({ t, c: 100 }))), p = priceRead(s, flat, iso(200))!;
    assert.equal(p.pre, 50); assert.equal(p.react, 20); assert.equal(p.reactA, 20); assert.deepEqual(p.f, [0, 0, 0, 0]); assert.equal(p.since, 0); assert.equal(p.sp![p.spI!], 100);
    assert.deepEqual(priceRead(s, flat, iso(299))!.react, null); assert.equal(priceRead(s, flat, '2027-01-01')?.react ?? null, null);
  });
  test('beta: twice the index gives about 1.67 after the pull toward 1; no history = 1', () => {
    const s = barsToCloses(days.map((t, i) => ({ t, c: 50 * (ix[i] / 100) ** 2 }))); assert.ok(Math.abs(betaOf(s, B, 200) - 1.67) < 0.02); assert.equal(betaOf(s, B, 30), 1);
  });
  test('today’s unfinished bar is left out', () => {
    const x = { d: ['2026-12-21', '2026-12-22'], c: [1, 2] };
    assert.equal(finished(x, 'US', new Date('2026-12-22T20:00:00Z')).d.length, 1); assert.equal(finished(x, 'US', new Date('2026-12-22T21:20:00Z')).d.length, 2);
    assert.equal(finished(x, 'IN', new Date('2026-12-22T09:00:00Z')).d.length, 1); assert.equal(finished(x, 'IN', new Date('2026-12-22T10:20:00Z')).d.length, 2);
  });
});

describe('test of the past', () => {
  test('few months = too early to judge, whatever the result', () => { const c = cell(Array.from({ length: 80 }, (_, i) => [20_000 + (i % 80), 5] as const)); assert.equal(c.st, 'EARLY'); assert.equal(c.med, 5); assert.equal(c.hit, 100); assert.equal(c.halves, 'both'); });
  test('rank correlation', () => { const a = Array.from({ length: 20 }, (_, i) => i); assert.equal(rankCorr(a, a), 1); assert.equal(rankCorr(a, [...a].reverse()), -1); assert.equal(rankCorr([1, 2], [1, 2]), null); });
  test('usual move by size needs 8 cases', () => { const g = Array.from({ length: 30 }, (_, i) => ({ size: i, react: i < 10 ? 1 : i < 20 ? 3 : 9 })); assert.equal(expectedMove(g)(28), 9); assert.equal(expectedMove(g)(2), 1); assert.equal(expectedMove(g.slice(0, 5))(3), null); });
});

describe('the record', () => {
  test('facts of the day are kept, figures follow the engine, rejected ones go, older ones stay', () => {
    const old = [rec({ first: 'x', beat: { eps: 0.1 }, ch: [ch({ est: 2.2 })] }), rec({ t: 'BAD', d: '2026-11-20' }), rec({ t: 'OLD', d: '2026-06-01' })];
    const now = [rec({ ch: [ch({ a: [2.3, 2.5] })] }), rec({ t: 'NEW', d: '2026-12-01' })], m = mergeRecords(old, now, '2026-12-22');
    assert.deepEqual(m.map((r) => r.t), ['NEW', 'AAA', 'OLD']); const a = m[1]; assert.equal(a.first, 'x'); assert.equal(a.beat!.eps, 0.1); assert.equal(a.ch[0].est, 2.2); assert.deepEqual(a.ch[0].a, [2.3, 2.5]);
  });
  test('a half-empty answer of the engine deletes nothing', () => { const old = Array.from({ length: 10 }, (_, i) => rec({ t: `T${i}` })); assert.equal(mergeRecords(old, [rec({ t: 'T0' })], '2026-12-22').length, 10); });
  test('graded result of the day: beat and analysts’ figure in the guide’s unit', () => {
    const r = joinGraded(rec({ ch: [ch({ m: 'REVENUE', u: 'B', b: [5, 5], a: [5.2, 5.2] })] }), { revenue_curr_musd: 1300, grade_input: { consensus_beat_abs: 0.12, revenue_beat_pct: 4 }, guidance_figures: [{ metric: 'revenue', period_label: 'FY2026', basis: null, est: 5_100_000_000 }] });
    assert.equal(r.ch[0].est, 5.1); assert.deepEqual(r.beat, { eps: 0.12, revPct: 4, revM: 1300 });
  });
  test('estimates: the value before the announcement is kept, also when next year becomes this year', () => {
    const row = (o: any) => ({ period: '+1y', end_date: '2027-12-31', current: 3.3, d7: 3.2, d30: 3, d60: 2.9, d90: 2.8, up7: 1, up30: 5, down7: 0, down30: 1, ...o }), now = new Date('2026-12-22T00:00:00Z');
    const e = readEstimate([row({})], '2026-12-02', now, null)!; assert.equal(e.from, 3); assert.equal(e.chg, 10); assert.equal(e.up, 5);
    const l = readEstimate([row({ period: '0y', current: 3.6 }), row({ end_date: '2028-12-31', current: 9 })], '2026-12-02', new Date('2027-01-20'), e)!; assert.equal(l.from, 3); assert.equal(l.chg, 20);
    assert.equal(readEstimate([row({})], '2026-08-01', now, null), null);
  });
  test('earlier statements only; the same news in both sources counts once', () => assert.deepEqual(earlier('AAA', '2026-11-05', [rec({ d: '2026-08-05' }), rec({ d: '2026-12-01', k: 'CUT' })], [{ date: '2026-08-06', revision: 'RAISED' }, { date: '2026-05-05', revision: 'LOWERED' }]), { raised: 1, cut: 1, repeated: 0 }));
  test('Focus list track record gets the raises; a ledger entry of the same news wins', () => {
    const o = withBoard({ AAA: [{ date: '2026-11-04', metric: 'EPS', period: 'FY26', low: 1, high: 2, revision: 'RAISED' }] }, [rec(), rec({ d: '2026-08-05' }), rec({ t: 'BBB', k: 'CUT' })], '2025-01-01');
    assert.equal(o.AAA.length, 2); assert.equal(o.BBB[0].revision, 'LOWERED');
  });
});

describe('page rows', () => {
  const snap = new Map([['AAA', { t: 'AAA', n: 'Aaa', sec: 'Tech', mc: 2000, px: 110, sma50: 100 } as any], ['BIG', { t: 'BIG', n: 'Big', sec: 'Tech', mc: 50_000 } as any]]);
  const a = assemble('US', [rec({ d: '2026-10-01' }), rec({ d: '2026-12-01', ch: [ch({ b: [2.2, 2.4], a: [2.6, 2.6] })] }), rec({ t: 'BIG', d: '2026-12-10' }), rec({ t: 'CUT', k: 'CUT', d: '2026-12-11', ch: [ch({ a: [1, 1] })] })], { snap, led: new Map() }, new Date('2026-12-22T12:00:00Z'));
  const x = { now: '2026-12-22T12:00:00Z', held: new Set(['US:CUT']), seenAt: null };
  test('raises still in force by default, small and mid filter applies to searches, cuts have no score', () => {
    assert.deepEqual(filterRows(a.rows, GB_DEFAULT, x).map((r) => r.t).sort(), ['AAA','BIG']);
    assert.deepEqual(filterRows(a.rows, { ...GB_DEFAULT, cap: 'SMALL' }, x).map((r) => [r.t, r.d]), [['AAA', '2026-12-01']]);
    assert.equal(a.rows.find((r) => r.k === 'CUT')!.sc, null); assert.equal(a.rows.find((r) => r.d === '2026-10-01')!.newer, '2026-12-01');
    assert.deepEqual(filterRows(a.rows, { ...GB_DEFAULT, kind: 'ALL', cap: 'ALL', mine: true }, x).map((r) => r.t), ['CUT']);
    assert.equal(filterRows(a.rows, { ...GB_DEFAULT, cap: 'SMALL', q: 'big' }, x).length, 0);
    assert.equal(filterRows(a.rows, { ...GB_DEFAULT, cap: 'ALL', q: 'big' }, x).length, 1);
  });
  test('euro size for both markets; CSV cannot run a formula', () => {
    const fx = { eurUsd: 1.1, usdInr: 90 }; assert.equal(Math.round(eurM({ m: 'US', mc: 1100 }, fx)!), 1000); assert.equal(Math.round(eurM({ m: 'IN', mc: 9900 }, fx)!), 1000); assert.equal(eurM({ m: 'IN', mc: 1 }, { eurUsd: null, usdInr: 90 }), null);
    const evil = { ...a.rows[0], n: '=HYPERLINK("x")' } as GbRow; assert.match(boardCsv([evil], fx), /"'=HYPERLINK\(""x""\)"/);
  });
  test('sectors, study and part tests accept a small record', () => {
    assert.equal(tides(a.rows, '2026-12-22').all.up, 2); assert.ok(Array.isArray(studyRows(a.rows, 0.2))); assert.ok(partTests(a.rows).every((p) => p.st === 'EARLY'));
  });
});

test('KSHINTL and other historical operating comparisons do not constitute guidance',()=>{
  const text="Turning now to capacity: Based on available capacity, total utilization in Q2 of FY '27 improved to 76% from 73% last quarter.";
  for(const raw of [text,'Sales in Q3 rose to INR 135 crore from INR 110 crore in the previous quarter.',
    'Turning now to margins, EBITDA margin contracted from 20% to 17% year-on-year.',
    'Revenue increased to $110 million from $100 million in the prior year.']){
    assert.ok(readsLikeResult(raw),raw);
  }
  for(const raw of ['We increased guidance to 76% from the 73% target announced last quarter.',
    'We now expect sales to rise 20% year on year.','Our outlook for utilisation improved to 76% from the previous quarter forecast of 73%.']){
    assert.equal(readsLikeResult(raw),false,raw);
  }
  const cap=(n:number,raw:string)=>pt('CAPACITY_UTIL',n,n,{period:'FY27',raw,unit:'%',currency:'',isGrowthRate:true});
  const c=gc('CAPACITY_UTIL',cap(73,'73%'),cap(76,text));
  assert.equal(stated(c,'IN'),false);
  const event=fromEvent({ticker:'KSHINTL',market:'IN',verification:'VERIFIED',classification:'RAISE',
    announcement_date:'2026-11-09',changes:[c]} as any,'2027-01-02')!;
  assert.equal(event.k,'UNSURE');assert.equal(event.ch[0].d,null);
  assert.match(event.ch[0].review!,/Reported/);
  const legacy=rec({ch:[ch({quote:text})]});
  const [retired]=mergeRecords([legacy],[],'2027-01-02');
  assert.equal(retired.k,'UNSURE');assert.equal(retired.ch[0].d,null);
  assert.equal(retired.ch[0].quote,text);assert.equal(legacy.k,'RAISE');
  assert.deepEqual(mergeRecords([retired],[],'2027-01-02'),[retired]);
});
