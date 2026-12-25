// Why I own it: the draft, the rules, what counts as news, "seen, I keep it", and that missing figures never read as fine. Made-up companies.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ackAll, alertsOf, assess, behind, draftOf, entryOf, readRule, ruleText, salesFloor, thesisKey, type HoldingFacts, type ThesisFacts } from '../thesis-check';
import { businessNews, nextAuto, type AutoStore } from '../thesis-check-server';
import { bookFacts, bookPush } from '../book-watch';
import { orderActions } from '../home-actions';
import { assessHolding } from '../owner-briefs/thesis-watch';

const F = (p: Partial<ThesisFacts> = {}): ThesisFacts => ({ at: '2026-12-25T10:00:00.000Z', q: 'Sep 2026', rev: 40, eps: 60, opm: 20, opmFY: 19, debt: 12, lender: false, roce: 15, fsc: 90, fscAt: 'Mar 2026', px: 100, res: { d: '2026-11-10', q: 'Q2 FY27', g: 'STRONG' }, guide: null, event: null, ...p });
const H = (f: ThesisFacts | null, t = 'AAA', m: 'IN' | 'US' = 'IN'): HoldingFacts => ({ m, t, n: `${t} Ltd`, eur: 1000, f });
const later = (p: Partial<ThesisFacts>) => F({ at: '2027-02-20T10:00:00.000Z', q: 'Dec 2026', res: { d: '2027-02-10', q: 'Q3 FY27', g: 'STRONG' }, ...p });

describe('draft', () => {
  test('a fast grower stands on sales, with a floor below its present growth', () => {
    const d = draftOf(F(), 'IN'), main = d.triggers.filter((r) => r.main);
    assert.equal(d.clear, true); assert.deepEqual(main.map((r) => [r.kind, r.threshold]), [['sales', 15]]); assert.match(d.thesis, /Sales grew 40% and profit per share 60% in Sep 2026/);
    assert.deepEqual([80, 25, 20, 12, 8, -5].map(salesFloor), [15, 15, 10, 6, 0, 0]);
  });
  test('no growth, no raise, no event: it says so instead of finding a reason', () => {
    const d = draftOf(F({ rev: 3, eps: -20, opm: 8, opmFY: 8, roce: 9 }), 'IN');
    assert.equal(d.clear, false); assert.match(d.thesis, /no clear reason/); assert.ok(!d.triggers.some((r) => r.main));
  });
  test('an old raise is not a reason; a fresh one is', () => {
    const slow = { rev: 5, eps: 5, opm: 8, opmFY: 8, roce: 9 }, g = (d: string) => F({ ...slow, guide: { d, k: 'RAISE', text: 'Sales FY27: 10% → 14%', url: null } });
    assert.equal(draftOf(g('2026-03-01'), 'IN').clear, false); assert.equal(draftOf(g('2026-11-12'), 'IN').triggers[0].kind, 'guidance');
  });
  test('a results headline is not a business change', () => {
    for (const h of ['Q2 FY27 result filed 2026-10-31 — PAT +133.3% YoY', 'Acme Announces Third Quarter 2026 Financial Results With Record Backlog', 'Revenue $566.7M vs $337.9M a year ago · Net income $93.2M']) assert.equal(businessNews(h), null);
    assert.equal(businessNews('Orders totalling Rs 362 crores received'), 'Orders totalling Rs 362 crores received'); assert.ok(businessNews('word '.repeat(60))!.length < 175);
  });
  test('a lender gets no debt rule', () => assert.ok(!draftOf(F({ lender: true, debt: 80 }), 'IN').triggers.some((r) => r.kind === 'debt')));
});

describe('check', () => {
  const e = entryOf(H(F()), F());
  test('nothing breaks on the figures it was written from, for strong and weak companies', () => {
    for (const f of [F(), F({ rev: -30, eps: -80, fsc: 30, debt: 70, res: { d: '2026-11-10', q: 'Q2 FY27', g: 'AVOID' } })]) assert.equal(assess(entryOf(H(f), f), f, 'IN').live.length, 0);
  });
  test('main rule breaks = reason broken; one side rule = a warning; two = broken', () => {
    assert.equal(assess(e, later({ rev: 4 }), 'IN').state, 'broken');
    assert.equal(assess(e, later({ debt: 40 }), 'IN').state, 'warn');
    assert.equal(assess(e, later({ debt: 40, eps: -10 }), 'IN').state, 'broken');
    assert.equal(assess(e, later({ fsc: 35 }), 'IN').state, 'broken');
  });
  test('"seen" is quiet for this quarter only', () => {
    const f = later({ rev: 4 }), seen = { ...e, ack: ackAll(assess(e, f, 'IN')) };
    assert.equal(assess(seen, f, 'IN').state, 'known');
    assert.equal(assess(seen, { ...f, q: 'Mar 2027', rev: 2 }, 'IN').state, 'broken');
  });
  test('a cut counts only after the reason was saved', () => {
    const cut = (d: string) => ({ guide: { d, k: 'CUT' as const, text: 'Sales FY27: 20% → 10%', url: null } });
    assert.equal(assess(e, later(cut('2026-12-01')), 'IN').live.length, 0); assert.equal(assess(e, later(cut('2027-02-10')), 'IN').live[0].kind, 'guidance');
  });
  test('missing figures are "not readable", never fine', () => {
    assert.equal(assess(e, null, 'IN').state, 'blind');
    const r = assess(e, later({ rev: null }), 'IN'); assert.equal(r.rules[0].st, 'unknown'); assert.equal(r.unread, 1); assert.match(r.line, /6 of 7 rules checked/);
  });
  test('US entries never meet an India company of the same ticker', () => { assert.equal(thesisKey('US', 'infy'), 'US:INFY'); assert.equal(thesisKey('IN', 'INFY'), 'INFY'); });
  test('own rules: price and words', () => {
    assert.equal(readRule({ kind: 'price', label: '', threshold: 120 }, F(), null, 'US').st, 'trip'); assert.equal(readRule({ kind: 'custom', label: '', note: 'plant opens' }, null, null).st, 'manual');
    assert.equal(ruleText({ kind: 'price', label: '', threshold: 1200 }, 'IN'), 'Price falls below ₹1,200');
  });
  test('a newer quarter than the figures is said', () => { assert.match(behind(F({ q: 'Jun 2026' }))!, /Q2 FY27 was filed/); assert.equal(behind(F()), null); });
});

describe('automatic reasons are written once', () => {
  const day = '2026-12-25', a = nextAuto(null, [H(F()), H(null, 'BBB')], day, true)!;
  test('no figures or a silent source: nothing is written', () => { assert.deepEqual(Object.keys(a.by), ['AAA']); assert.deepEqual(nextAuto(null, [H(F())], day, false)!.by, {}); });
  test('a later day keeps the starting point; a holding back after weeks starts anew', () => {
    const b = nextAuto(a, [H(later({ rev: 1 }))], '2026-12-26', true)!; assert.equal(b.by.AAA.base!.rev, 40); assert.equal(b.by.AAA.held, '2026-12-26');
    assert.equal(nextAuto(a, [H(later({ rev: 1 }))], '2027-02-20', true)!.by.AAA.base!.rev, 1); assert.equal(nextAuto(a, [H(F())], day, true), null);
  });
  test('a long absence of ONE source does not reset a holding that is still there', () => {
    let s: AutoStore = a; for (let d = 26; d < 31; d++) s = nextAuto(s, [H(F({ rev: 1 }))], `2026-12-${d}`, false) ?? s; assert.equal(s.by.AAA.base!.rev, 40);
  });
});

describe('where it is shown', () => {
  const e = entryOf(H(F()), F()), al = alertsOf([{ h: H(later({ rev: 4 })), e }, { h: H(later({ debt: 40 }), 'CCC'), e: { ...e, ticker: 'CCC' } }, { h: H(F(), 'DDD'), e }]);
  test('alerts: broken first, quiet holdings left out, a new quarter gives a new id', () => {
    assert.deepEqual(al.map((x) => [x.t, x.state]), [['AAA', 'broken'], ['CCC', 'warn']]);
    assert.notEqual(al[0].id, alertsOf([{ h: H({ ...later({ rev: 4 }), q: 'Mar 2027' }), e }])[0].id);
  });
  test('phone notice: urgent sends the broken reason only, all sends both', () => {
    const x = { m: 'IN' as const, today: '2027-02-20', exits: {}, due: [], results: [], reasons: al };
    assert.deepEqual(bookFacts(x, 'urgent').map((f) => f.sym), ['AAA']); assert.equal(bookFacts(x, 'all').length, 2); assert.equal(bookFacts({ ...x, m: 'US' }, 'all').length, 0);
    assert.match(bookPush(bookFacts(x, 'urgent'))!.url, /open=AAA/);
  });
  test('Home: after a new sell signal, before results due', () => assert.deepEqual(orderActions([{ act: 'DUE' as const, eur: 9 }, { act: 'REASON' as const, eur: 1 }, { act: 'SELL_NEW' as const, eur: 1 }]).map((x) => x.act), ['SELL_NEW', 'REASON', 'DUE']));
  test('morning mail: a broken rule is news once, then "still"', () => {
    const c = [{ id: 'sales', key: 'Dec 2026', rule: 'Sales growth falls below 15%', text: 'Sales +4%', own: true, main: true }];
    const one = assessHolding({ ticker: 'AAA', checks: c }, null); assert.equal(one.result.verdict, 'IMPAIRED'); assert.match(one.result.action, /your own invalidation trigger/);
    const two = assessHolding({ ticker: 'AAA', checks: c }, one.state); assert.equal(two.result.changes.length, 0); assert.equal(two.result.stillFlagged.length, 1);
  });
});
