// zzz1472 — entry prices after a result or a raise.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { anchorOf, listItem, phaseOf, type Anchor } from '../results-book';
import { composeItem } from '../results-book-compose';
import { atrAt, ENTRY_TEST, entryHeadline, entryLabel, entryNow, entryWords, levelsOf, pathOf, raiseGroup, resultGroup, sessionsSince, stepOf, trendDown } from '../entry-timing';
import { pickNews } from '../entry-timing-server';

const day = (i: number) => new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10);
const bars = (n: number, f: (i: number) => { h: number; l: number; c: number }) => Array.from({ length: n }, (_, i) => ({ d: day(i), ...f(i) }));
const flat = (i: number) => ({ h: 102, l: 98, c: 100 + (i % 2) });
const a: Anchor = { d: '2026-12-10', b: 100, c: 110, x: 8, h: 0, i: 1, hi: 112, at: 4 };

describe('zzz1472 entry timing', () => {
  it('the daily range is the average of the sessions BEFORE the first day, the high is that of the first day', () => {
    const b = bars(80, (i) => (i < 60 ? flat(i) : i === 60 ? { h: 130, l: 105, c: 120 } : { h: 121, l: 117, c: 119 }));
    const ix = new Map(b.map((x) => [x.d, 100]));
    const r = anchorOf(b, ix, { fd: day(59), tm: `${day(59)}T12:00:00Z` }, 'IN')!;
    assert.equal(r.d, day(60)); assert.equal(r.hi, 130);
    assert.ok(Math.abs(r.at! - 4) < 0.1, `range ${r.at}`);                       // 25 points of the result day itself are not in it
    assert.ok(atrAt(b, 60)! > r.at!);
    assert.equal(anchorOf(b.map(({ l: _l, ...x }) => x), ix, { fd: day(59), tm: null }, 'IN')!.at, undefined);
  });
  it('prices and steps', () => {
    const l = levelsOf(a)!; assert.deepEqual([l.first, l.pull, l.high], [110, 106, 112]);
    assert.equal(stepOf(l, 106, 3), 'PULL'); assert.equal(stepOf(l, 107, 3), 'FIRST'); assert.equal(stepOf(l, 112, 3), 'FIRST');
    assert.equal(stepOf(l, 115, 3), 'ABOVE'); assert.equal(stepOf(l, 117, 3), 'RAN'); assert.equal(stepOf(l, 96.9, 3), 'GIVEN');
    assert.equal(stepOf(l, 106, 20), 'PULL'); assert.equal(stepOf(l, 106, 21), 'OVER'); assert.equal(stepOf(l, 90, 30), 'GIVEN');
    assert.equal(levelsOf({ ...a, at: null }), null); assert.equal(levelsOf(null), null);
  });
  it('after a weak first day the tested pullback price stays usable', () => {
    const l = levelsOf({ ...a, b: 156.14, c: 150.96, hi: 159.7, at: 9.71 })!;
    assert.ok(l.floor < l.pull); assert.equal(stepOf(l, 141, 5), 'PULL'); assert.equal(stepOf(l, 136, 5), 'GIVEN');
  });
  it('groups are the groups of the test', () => {
    const g = (sg: number | null, pg: number | null, x: number | null, turn: any = null) => resultGroup({ sg, pg, turn }, x);
    assert.equal(g(15, 25, 3), 'STRONG_UP'); assert.equal(g(15, 25, 2.9), 'GOOD'); assert.equal(g(14.9, 80, 9), 'OTHER'); assert.equal(g(20, null, 9), 'OTHER');
    assert.equal(g(20, null, 5, 'profit'), 'STRONG_UP'); assert.equal(g(20, 60, 5, 'loss'), 'OTHER'); assert.equal(g(20, 30, null), 'GOOD');
    assert.equal(raiseGroup('US'), 'RAISE'); assert.equal(raiseGroup('IN'), 'RAISE_IN');
  });
  it('counts sessions, not days, and labels only what is still a question', () => {
    const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];
    assert.equal(sessionsSince(days, '2026-12-10'), 2); assert.equal(sessionsSince(days, '2026-12-14'), 0); assert.equal(sessionsSince(days, '2026-01-01'), null); assert.equal(sessionsSince([], 'x'), null);
    assert.equal(entryLabel(entryNow(a, 106, days, 'STRONG_UP')), 'At pullback');
    assert.equal(entryLabel(entryNow(a, 106, days, 'OTHER')), null); assert.equal(entryNow(a, null, days, 'GOOD'), null);
  });
  it('the plan is only offered while the price fits it', () => {
    for (const m of ['IN', 'US'] as const) {
      assert.match(entryHeadline('STRONG_UP', m, 'FIRST'), /^Half now/); assert.match(entryHeadline('STRONG_UP', m, 'RAN'), /Do not chase/);
      assert.match(entryHeadline('GOOD', m, 'GIVEN'), /^No entry/); assert.match(entryHeadline('OTHER', m, 'PULL'), /No reason/);
      assert.match(entryHeadline('RAISE_IN', m, 'PULL'), /Not enough/);
      // honest words: neither plan is called proven
      assert.match(entryWords('STRONG_UP', m).trust, /not a proven winner/); assert.match(entryWords('RAISE', m).trust, /One period/);
      for (const g of ['STRONG_UP', 'GOOD', 'OTHER', 'RAISE', 'RAISE_IN'] as const) for (const t of Object.values(entryWords(g, m))) assert.doesNotMatch(t, /—|\bbest\b/i);
    }
  });
  it('a downtrend outranks the entry plan, by the same rule as Fading in the list', () => {
    for (const st of [1, 2, 3, 4, null]) for (const px of [98, 99.5, 120]) assert.equal(trendDown(st, px, 100), phaseOf({ st, px, s200: 100, en: 'NO' } as any, 5) === 'FADE', `${st} ${px}`);
    assert.equal(trendDown(null, 50, null), false);
  });
  it('when the pullback and the new high came', () => {
    const b = bars(60, (i) => (i <= 30 ? flat(i) : i === 31 ? { h: 112, l: 104, c: 110 } : i === 34 ? { h: 109, l: 105.5, c: 108 } : i === 40 ? { h: 115, l: 111, c: 113 } : { h: 111, l: 108, c: 110 }));
    const p = pathOf(b, { d: day(31), b: 100, first: 110, pull: 106, high: 112, atr: 4, floor: 97 });
    assert.equal(p.pullOn, day(34)); assert.equal(p.highOn, day(40)); assert.ok(p.ema21! > 100);
    assert.deepEqual(pathOf(b, { d: '2030-01-01', b: 1, first: 1, pull: 1, high: 1, atr: 1, floor: 1 }).pullOn, null);
  });
  it('newest news decides; a raise with the result counts as a raise in the USA only', () => {
    const n = (on: 'result' | 'raise', date: string) => ({ t: 'X', c: 'X', on, date, tm: null, tier: null, mc: 1, group: () => 'GOOD' as const });
    assert.equal(pickNews('US', n('result', '2026-11-01'), n('raise', '2026-11-01'))!.on, 'raise'); assert.equal(pickNews('IN', n('result', '2026-11-01'), n('raise', '2026-11-01'))!.on, 'result');
    assert.equal(pickNews('US', n('result', '2026-11-20'), n('raise', '2026-11-01'))!.on, 'result'); assert.equal(pickNews('IN', n('result', '2026-11-01'), n('raise', '2026-12-01'))!.on, 'raise');
    assert.equal(pickNews('IN', null, null), null);
  });
  it('the list row carries the label', () => {
    const r: any = { t: 'X', c: 'X Ltd', d: '2026-12-09', fd: '2026-12-09', tier: 'STRONG', q: 'Q2', sec: null, mc: 900, sg: 30, pg: 60, eg: null, turn: null, om: 10, omp: 8, sq: [], pq: [], cash: null, pe: null, fin: false, fc: null, gmx: null, sue: null, npm: null, tags: [], why: null, gd: null, gl: null, url: null, tm: null };
    const x = composeItem(r, { market: 'IN', rows: [r], snap: new Map([['X', { t: 'X', px: 106 }]]), anchors: { 'X|2026-12-09': a }, card: () => null, index: { small: 1, big: 1 }, sessions: ['2026-12-10', '2026-12-11'] });
    assert.deepEqual(x.et, { step: 'PULL', group: 'STRONG_UP', n: 1 }); assert.equal(listItem(x).el, 'At pullback'); assert.equal(listItem(x).es, 'PULL');
  });
  it('the table under "Does it work?" shows the latest period too', () => {
    for (const m of ['IN', 'US'] as const) for (const w of new Set(ENTRY_TEST[m].map((r) => r.what))) if (w !== 'Guidance raised') assert.equal(ENTRY_TEST[m].filter((r) => r.what === w).length, 2);
  });
});
