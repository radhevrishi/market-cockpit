import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLibrary as build, listEntry, pickLibrary, shortFigure } from '../company-library';
import { growthStatementHold } from '../guidance-prior-match';
const buildLibrary = (r: any[], d: any[], s: any[], m: 'IN' | 'US') => build(r, d, s, m, new Date('2026-12-22T00:00:00Z'));

const pt = (o: any) => ({ metric: 'REVENUE', period: 'FY27', cohort: 'ANNUAL', periodEnd: '2027-03-31', display: '+45–50%', low: 45, high: 50, revision: 'MAINTAINED', sourceDate: '2026-08-14', statement: 'We will be doing a revenue growth of about 45% to 50% Y-o-Y.', sourceUrl: 'https://x', ...o });
const rec = (t: string, points: any[], market = 'IN') => ({ record: { ticker: t, company: `${t} Ltd-$`, market }, points });
const rows = [{ t: 'AAA', n: 'Aaa &amp; Sons', ind: 'Metals', mc: 900, px: 10, revTTMYoY: 20 }, { t: 'BIG', n: 'Big', mc: 90_000, revTTMYoY: 5 }];
const docs = [{ docId: '1', market: 'IN', ticker: 'AAA', company: 'x', kind: 'TRANSCRIPT', filedAt: '2026-11-02T10:00:00Z', url: 'u1' }, { docId: '2', market: 'IN', ticker: 'AAA', company: 'x', kind: 'PRESENTATION', filedAt: '2026-08-01T10:00:00Z', url: 'u2' },
  { docId: '3', market: 'IN', ticker: 'CCC', company: 'Ccc Ltd', kind: 'TRANSCRIPT', filedAt: '2026-10-01', url: 'u3' }, { docId: '4', market: 'US', ticker: 'USX', company: 'U', kind: 'TRANSCRIPT', filedAt: '2026-10-01', url: 'u4' }];

test('one entry per company, guidance and documents joined, other market left out', () => {
  const all = buildLibrary([rec('AAA', [pt({})]), rec('BIG', [pt({ low: 12, high: 12, display: '+12%' })]), rec('USX', [pt({})], 'US')], docs, rows, 'IN');
  assert.deepEqual(all.map((e) => e.t), ['AAA', 'CCC', 'BIG']);
  const a = all[0];
  assert.equal(a.n, 'Aaa & Sons'); assert.equal(a.docs, 2); assert.equal(a.last?.id, '1'); assert.equal(a.at, '2026-11-02');
  assert.equal(a.gap, 27.5);                       // middle of 45–50 less 20 now
  assert.equal(all[1].nLines, 0); assert.equal(all[1].gap, null);
});

test('a multi-year rate, a margin or a potential figure is never set against today\'s growth', () => {
  const gap = (o: any) => buildLibrary([rec('AAA', [pt(o)])], [], rows, 'IN')[0];
  assert.equal(gap({ cohort: 'MULTI_YEAR_CAGR' }).gap, null);
  const m = gap({ sourceMetricLabel: 'gross margin' }); assert.equal(m.gap, null); assert.match(String(m.lines[0].check), /margin/);
  const p = gap({ statement: 'The plant has a revenue potential of ₹500 crore.' }); assert.equal(p.gap, null); assert.ok(p.lines[0].check);
  assert.equal(gap({ metric: 'PAT' }).gap, null);
  assert.equal(gap({ period: 'FY28', periodEnd: '2028-03-31' }).gap, null);             // next year is not "this year"
  assert.equal(build([rec('AAA', [pt({})])], [], [{ t: 'AAA', revTTMYoY: -53 }], 'IN', new Date('2026-12-22T00:00:00Z'))[0].gap, null);   // sales halved: a split of the company
  assert.match(String(growthStatementHold('In EV space, through X, our associate company, we have sold 85 chargers this year', 'REVENUE', null)), /associate/);
  assert.match(String(growthStatementHold('FY27 pipeline exceeds INR 4,000 Cr.', 'REVENUE', -41)), /pipeline/);
  assert.equal(growthStatementHold('With this pipeline we expect revenue growth of 20%', 'REVENUE', null), null);
});

test('filters and search', () => {
  const all = buildLibrary([rec('AAA', [pt({ revision: 'RAISED', revisionVsPriorGuidance: { previous: { display: '+30% (old)' } } })]), rec('BIG', [pt({})])], docs, rows, 'IN');
  assert.equal(all.find((e) => e.t === 'AAA')!.lines[0].before, '+30%');
  const base = { sort: 'new' as const, smallMid: true, market: 'IN' as const };
  assert.deepEqual(pickLibrary(all, { ...base, show: 'guided' }).map((e) => e.t), ['AAA']);
  assert.deepEqual(pickLibrary(all, { ...base, show: 'guided', smallMid: false }).map((e) => e.t), ['AAA', 'BIG']);
  assert.deepEqual(pickLibrary(all, { ...base, show: 'raised' }).map((e) => e.t), ['AAA']);
  assert.deepEqual(pickLibrary(all, { ...base, show: 'raised', q: 'big' }).map((e) => e.t), ['BIG']);   // a search finds a hidden company
  assert.deepEqual(pickLibrary(all, { ...base, show: 'all', only: new Set(['CCC']) }).map((e) => e.t), ['CCC']);
});

test('short texts', () => {
  assert.equal(shortFigure('+81.3% vs FY26 actual (derived: ₹5,000 Cr vs ₹2,758 Cr)'), '+81.3%');
  assert.equal(shortFigure('+66.6% (a year, worked out)'), '+66.6%'); assert.equal(shortFigure('+45–50%'), '+45–50%'); assert.equal(shortFigure('3-yr revenue CAGR +70–75%'), '+70–75% a year');
  const e = buildLibrary([rec('AAA', [pt({ statement: 'word '.repeat(80) }), pt({}), pt({})])], [], rows, 'IN')[0];
  assert.equal(listEntry(e).lines.length, 2); assert.ok(listEntry(e).lines[0].quote.length < 175); assert.equal(e.lines.length, 3);
});

test('zzz1440: a pace "for the next 5 years" stays yearly, an unclear total is held back', async () => {
  const { totalToAnnual } = await import('../guidance-horizon');
  const { growthStatementHold } = await import('../guidance-prior-match');
  assert.equal(totalToAnnual('our target is to grow 15% to 20% for the next 5 years.', 15, 20, 'Next 5 years'), null);
  assert.equal(totalToAnnual('we plan to grow 50% over the next 3 years', 50, 50, 'Next 3 years')!.low, 14.5);
  assert.match(String(growthStatementHold('we are hopeful to grow more than 20% in next 2 to 3 years.', 'REVENUE', 6.3)), /a year or altogether/);
  assert.equal(growthStatementHold('we plan to grow 50% over the next 3 years', 'REVENUE', 14.5), null);
  assert.match(String(growthStatementHold('The total export sales which we are expecting this year is ₹750 crores.', 'REVENUE', -0.1)), /exports only/);
});
