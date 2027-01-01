import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convictionParts, sumPts, type BookRow, type Live } from '../results-book';
import { entryPrice, entryScenario, readEntryAnswer } from '../entry-scenario';
import type { EntryPlan } from '../entry-timing-server';
import { dashboardMarket, dueReviews, holdingTrends } from '../command-center/dashboard';

const now = new Date('2026-06-15T13:00:00Z');
const at = now.toISOString(),
  day = at.slice(0, 10);
test('unknown pledges are neutral, reported zero gets full credit and safety inputs stay bounded', () => {
  const score = (pl: number | null) =>
    convictionParts({ tier: 'STRONG' } as BookRow, { pl, rs: 180, px: 100, s200: 0, fsc: 130 } as Live, 'IN');
  const parts = score(null);
  assert.equal(parts[2].pts, 10);
  assert.equal(parts[3].pts, 10);
  assert.match(parts[3].lines.join(), /pledge unavailable/);
  assert.equal(sumPts(score(0)), sumPts(parts) + 2);
  assert.equal(sumPts(score(25)), sumPts(parts) - 2);
  for (const x of [NaN, -1, 101, Infinity]) assert.deepEqual(score(x), parts);
});

test('reject other issuers, invalid prices and cross-market plans and block stale setups', () => {
  const plan = {
    market: 'IN',
    t: 'M&M',
    px: 105,
    head: 'New result',
    label: 'First',
    step: 'FIRST',
    open: true,
    down: false,
    left: 5,
    pxOn: day,
    date: day,
    levels: { atr: 5, first: 105, pull: 100, floor: 95, high: 106, b: 98, d: day },
    path: {},
    words: {},
  } as EntryPlan;
  const read = (p: EntryPlan) =>
    readEntryAnswer({ ok: true, market: 'IN', rows: [{ t: 'M&M', plan: p }] }, 'IN', 'm&m');
  assert.equal(read(plan)?.plan?.px, 105);
  assert.equal(read({ ...plan, t: 'OTHER' }), undefined);
  assert.equal(read({ ...plan, market: 'US' }), undefined);
  for (const x of [0, -5, Infinity, NaN, 95, 108])
    assert.equal(read({ ...plan, levels: { ...plan.levels, pull: x } }), undefined);
  assert.deepEqual(entryScenario(plan, now), {
    stamp: day,
    stale: false,
    active: true,
    entry: 100,
    stop: 95,
    risk: 5,
    riskPct: 5,
    target: 110,
  });
  for (const pxOn of [null, '2026-06-02', '2026-06-16', 'bad'])
    assert.equal(entryScenario({ ...plan, pxOn }, now)?.active, false);
  assert.equal(entryScenario({ ...plan, down: true }, now)?.active, false);
});

test('dashboard rejects stale or foreign snapshots and separates valid benchmark data from bad breadth', () => {
  const j = {
    ok: true,
    market: 'IN',
    snapshotAt: at,
    builtAt: at,
    regime: { label: 'Bull' },
    breadth: { a50: 63, a200: 41, n: 25 },
    benches: [
      { name: 'Nifty', last: day, close: 25000 },
      { name: 'stale', last: '2025-01-01', close: 25000 },
    ],
  } as unknown as NonNullable<Parameters<typeof dashboardMarket>[0]>;
  const read = dashboardMarket(j, 'IN', now);
  assert.equal(read?.label, 'Bull');
  assert.deepEqual(
    read?.benches.map((x) => x.name),
    ['Nifty'],
  );
  assert.equal(dashboardMarket(j, 'US', now), null);
  assert.equal(dashboardMarket({ ...j, snapshotAt: '2026-06-02' }, 'IN', now), null);
  for (const a50 of [-1, 300, NaN]) {
    const r = dashboardMarket({ ...j, breadth: { ...j.breadth!, a50 } }, 'IN', now);
    assert.equal(r?.label, null);
    assert.equal(r?.breadth, null);
  }
});

test('holding breadth preserves missing coverage, per-market checkpoint dates and special tickers', () => {
  const rows = new Map([
    ['M&M', { scanAt: day, pxAt: day, px: 100, ema200: 103 }],
    ['ZERO', { px: 11, ema200: 0 }],
    ['ACE', { scanAt: day, pxAt: day, px: 120, ema200: 110 }],
  ]);
  assert.deepEqual(holdingTrends('M&M,ACE,M&M,GONE,ZERO', rows, day), {
    names: ['M&M', 'ACE', 'GONE', 'ZERO'],
    known: 2,
    weak: ['M&M'],
  });
  const review = (next: string) => ({ check: { at, next, score: 0, risk: 'Check thesis' } });
  assert.deepEqual(
    dueReviews(
      'IN',
      {
        'US:ACE': review(day),
        'IN:ACE': review('2026-07-01'),
        'IN:M&M': review(day),
        'IN:BAD': review('bad'),
      },
      day,
    ).map((x) => x.ticker),
    ['M&M'],
  );
});

test('restored prior seasons update pledge treatment once without changing grade or mutating saved scores', async () => {
  const { restoreSeason } = await import('../results-book-restore');
  const row = { tier: 'STRONG', t: 'TEST', l: { pl: null } } as unknown as import('../results-book').BookItem;
  const cp = convictionParts(row, { pl: 0 } as Live, 'IN');
  const pts = sumPts(cp);
  const old = {
    market: 'IN',
    v: 'prior',
    rows: [{ ...row, cp, pts }],
  } as import('../results-book').BookAnswer;
  const next = await restoreSeason({ answer: null }, 'IN', async () => old);
  assert.equal(next?.rows[0].pts, pts - 2);
  assert.equal(next?.rows[0].tier, row.tier);
  assert.equal(old.rows[0].pts, pts);
  const second = await restoreSeason({ answer: null }, 'IN', async () => next);
  assert.equal(second, next);
});

test('fresh builds do not advance stale quotes or validate disputed closes', () => {
  const last = { d: '2026-06-12', c: 100 },
    fallback = { px: 100, pxOn: last.d };
  for (const pxAt of [undefined, '2026-06-11', '2026-06-16', 'bad'])
    assert.deepEqual(entryPrice('IN', { px: 104, pxAt }, at, last, day), fallback);
  assert.deepEqual(entryPrice('IN', { px: 104, pxAt: day, pxConflict: 1 }, at, last, day), fallback);
  assert.deepEqual(entryPrice('IN', { px: 104, pxAt: day }, at, last, day), { px: 104, pxOn: day });
  const point = { px: 100, ema200: 110, scanAt: day, pxAt: day };
  const rows = new Map([
    ['A', { ...point, scanAt: last.d }],
    ['B', { ...point, pxAt: last.d }],
    ['C', { ...point, pxConflict: 1 as const }],
    ['D', { ...point, pxAt: last.d, scanPx: 120 }],
  ]);
  const result = holdingTrends('A,B,C,D', rows, day);
  assert.equal(result.known, 1);
  assert.deepEqual(result.weak, []);
});

test('thesis requires comparable profit history, correct direction and actual leverage',async()=>{
 const {storyOf}=await import('../results-book');
 const row={pq:[null,null,null,null,null,20],sg:-42,turn:'toloss',l:{de:99}} as unknown as import('../results-book').BookItem;
 const story=storyOf(row,'IN');
 assert.doesNotMatch(story.good.join(),/Highest/);
 assert.match(story.bad.join(),/Sales fell 42%/);
 assert.match(story.bad.join(),/profit to loss/);
 assert.match(story.bad.join(),/Check equity/);
 for(const de of [-1,99])assert.match(convictionParts(row,{de} as Live,'IN')[3].lines.join(),/check equity/);
 const comparable=storyOf({...row,turn:null,pq:[1,2,3,4,5,6],l:{de:1.25} as Live},'IN');
 assert.match(comparable.good.join(),/Highest quarterly profit/);
 assert.match(comparable.bad.join(),/1.25× equity/);
});
