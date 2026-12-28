import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anchorOf, convictionParts, diffBook, withoutRedating, followThrough, listItem, newestPerCompany, pctRank, phaseOf, profitSurprise, reactionIndex, rowFromIndia, rowFromUs, rowsOfDay, sinceResult, stateOf, storyOf, sumPts, growthText, type BookRow, type DayBar, type Live } from '../results-book';
import { composeBook, composeItem, anchorKey, firstOfQuarter } from '../results-book-compose';
import { handRemoved, reconcileBench } from '../bench-sync';
import { noteGradedWrite, takeGradedWrites } from '../graded-dirty';
import { reactionCard, slimCard, bookDays, unpackAnchors } from '../results-book-server';

const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
const bars = (n: number, f = (i: number) => 100): DayBar[] => Array.from({ length: n }, (_, i) => ({ d: day(i), h: f(i) * 1.01, c: f(i) }));
const inCard = (o: any = {}) => ({ ticker: 'ABC', company: 'ABC Ltd', filing_date: '2026-11-12', quarter: 'Q2 FY27', market_cap_cr: 5000, sales_yoy_pct: 30, net_profit_yoy_pct: 50, eps_yoy_pct: 50, opm_pct: 20, opm_prev_pct: 15, sales_curr_cr: 100, sales_prev_cr: 77, pat_curr_cr: 15, pat_prev_cr: 10, eps_curr: 5, eps_prev: 3.3, cfo_to_pat_ratio: 1, fund_composite: 80, composite_score: 80, guidance_status: 'not raised', grade_input: { quarters_sales: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], quarters_pat: [1, 1, 1, 1, 2, 2, 2, 2, 3] }, ...o });
const row = (o: Partial<BookRow> = {}): BookRow => ({ ...rowFromIndia(inCard(), 'STRONG', '2026-11-12')!, ...o });
const live = (o: Partial<Live> = {}): Live => ({ px: 110, chg: 1, st: 2, en: 'ENTRY', enl: 'At 50-day', enn: '', rdy: true, s50: 105, s200: 90, rs: 80, de: 0.2, roce: 20, pl: null, fsc: 80, fcfm: 5, tv: 10, ...o });

describe('zzz1455 rows', () => {
  test('zzz1475: a company name never shows its web code', () => {
    assert.equal(rowFromIndia(inCard({ company: 'GE Vernova T&amp;D India Ltd' }), 'STRONG', 'x')!.c, 'GE Vernova T&D India Ltd');
    assert.equal(rowFromUs({ ticker: 'X', company: 'A &amp; B' }, 'STRONG', 'x')!.c, 'A & B');
  });
  test('India card: margins, quarters, "not raised" is not a raise', () => {
    const r = row(); assert.equal(r.npm, 15); assert.equal(r.gd, null); assert.equal(r.sq.length, 9); assert.equal(r.turn, null);
    assert.equal(rowFromIndia(inCard({ guidance_status: 'raised' }), 'STRONG', 'x')!.gd, 'raised');
    assert.equal(rowFromIndia(inCard({ pat_curr_cr: 5, pat_prev_cr: -2 }), 'STRONG', 'x')!.turn, 'profit');
  });
  test('US card: gross margin change needs the same quarter a year ago', () => {
    const r = rowFromUs({ ticker: 'x', filing_date: '2026-11-01', series: { revenue: [100, 100, 100, 100, 200], gross_profit: [40, 40, 40, 40, 90], net_income: [1, 1, 1, 1, 2] }, sales_yoy_pct: 100 }, 'STRONG', '2026-11-01')!;
    assert.equal(r.gmx, 5); assert.equal(r.t, 'X'); assert.equal(r.sue, null);
  });
  test('a filing without figures is not a result; the newest filing wins', () => {
    assert.equal(rowsOfDay('IN', { by_tier: { MIXED: [{ ticker: 'NOFIG', filing_date: '2026-11-12' }], STRONG: [inCard()] } }, '2026-11-12').length, 1);
    assert.deepEqual(newestPerCompany([row({ fd: '2026-08-10', tier: 'BLOCKBUSTER' }), row({ tier: 'MIXED' })]).map((r) => r.tier), ['MIXED']);
  });
  test('profit surprise: steady growth is no surprise, a jump is', () => {
    assert.ok(Math.abs(profitSurprise([10, 10, 10, 10, 12, 12, 12, 12, 14, 14, 14, 14])!) < 0.01);
    assert.ok(profitSurprise([10, 10, 10, 10, 12, 12, 12, 12, 40])! > 3);
    assert.equal(profitSurprise([1, 2, 3, 4, 5]), null);
  });
});

describe('zzz1455 the session that first traded on the result', () => {
  const b = bars(300, (i) => (i <= 260 ? 100 : 110)), fd = day(260);
  test('India: after the close moves the next session, in trading hours the same one, no time = next', () => {
    assert.deepEqual(reactionIndex(b, { fd, tm: `${fd}T12:00:00.000Z` }, 'IN'), { pre: 260, at: 261 });
    assert.deepEqual(reactionIndex(b, { fd, tm: `${fd}T06:57:00.000Z` }, 'IN'), { pre: 259, at: 260 });
    assert.deepEqual(reactionIndex(b, { fd, tm: null }, 'IN'), { pre: 260, at: 261 });
  });
  test('USA: close before the filing day to the close after it; no later session = nothing yet', () => {
    assert.deepEqual(reactionIndex(b, { fd, tm: null }, 'US'), { pre: 259, at: 261 });
    assert.equal(reactionIndex(b, { fd: day(299), tm: null }, 'IN'), null);
  });
  test('weekend filing goes to the first session after it', () => {
    const w = b.filter((x) => x.d !== day(250) && x.d !== day(251));
    assert.equal(w[reactionIndex(w, { fd: day(250), tm: null }, 'IN')!.at].d, day(252));
  });
  test('move against the index and distance from the high', () => {
    const a = anchorOf(b, new Map(b.map((x) => [x.d, 50])), { fd, tm: null }, 'IN')!;
    assert.equal(a.x, 10); assert.equal(a.h, -1); assert.equal(a.b, 100);
    assert.deepEqual(sinceResult(a, 121, 55), { sn: 10, sx: 0, sb: 21 });
    assert.deepEqual(sinceResult(a, null, 55), { sn: null, sx: null, sb: null });
  });
});

describe('zzz1455 scores', () => {
  test('percentile tables rise and stay in 0-100', () => {
    for (const k of ['react', 'high', 'npm', 'sue', 'opm', 'gm', 'avgIN', 'avgUS']) { let p = -1; for (let v = -100; v <= 100; v += 0.5) { const x = pctRank(k, v); assert.ok(x >= p && x >= 0 && x <= 100, `${k} ${v}`); p = x; } }
  });
  test('follow-through needs two known figures and rises with them', () => {
    assert.equal(followThrough({ a: null, npm: 10, sue: null, om: 1, omp: 1, gmx: null, fin: false }, 'IN').score, null);
    const at = (x: number, h: number) => followThrough({ a: { d: '', b: 1, c: 1, x, h, i: 1 }, npm: 10, sue: null, om: null, omp: null, gmx: null, fin: false }, 'IN').score!;
    assert.ok(at(8, -2) > 80 && at(-8, -60) < 20);
  });
  test('points: parts never pass their maximum, unknown figures earn half, lenders skip cash and debt', () => {
    for (const l of [null, live(), live({ st: 4, rs: 0, de: 3, fsc: 10, pl: 50, px: 80 })]) for (const m of ['IN', 'US'] as const) { const p = convictionParts(row({ fs: { score: 100, parts: [] } }), l, m); assert.equal(p.reduce((s, x) => s + x.max, 0), 100); assert.ok(p.every((x) => x.pts >= 0 && x.pts <= x.max)); assert.ok(sumPts(p) <= 100); }
    assert.match(convictionParts(row({ fin: true }), live(), 'IN')[3].lines[0], /Lender/);
  });
  test('status words', () => {
    assert.equal(phaseOf(live(), 5), 'READY'); assert.equal(phaseOf(live({ en: 'EXTENDED' }), 30), 'EXT'); assert.equal(phaseOf(live(), -5), 'FADE');
    assert.equal(phaseOf(live({ en: 'BETWEEN' }), 1), 'HOLD'); assert.equal(phaseOf(live({ st: 4 }), 1), 'FADE'); assert.equal(phaseOf(null, null), 'WAIT'); assert.equal(phaseOf(live({ st: 1 }), 1), 'WAIT');
  });
  test('story: exit line is below the price, sizes are capped, figures only', () => {
    const o = { market: 'IN' as const, rows: [], snap: new Map([['ABC', { t: 'ABC', px: 110, sma50: 105, sma200: 90, ema21: 109, twSt: 2, rs: 80 }]]), anchors: { [anchorKey(row())]: { d: '2026-11-13', b: 95, c: 100, x: 4, h: -3, i: 50 } }, card: () => inCard(), index: { small: 51, big: 51 } };
    const x = composeItem(row(), o), s = storyOf(x, 'IN');
    assert.equal(s.line!.label, 'the 50-day average'); assert.ok(s.line!.px < 110 && s.line!.size <= 10); assert.ok(s.good.some((g) => /market liked it/.test(g)));
    assert.equal(x.sn, 10); assert.equal(x.sx, 8); assert.ok(['pass', 'fail', 'unknown'].includes(String(x.ok)));
    const li = listItem(x); assert.ok(!('a' in li)); assert.equal(li.x, 4); assert.ok(Object.values(li).every((v) => v != null));
  });
  test('growth words', () => { assert.equal(growthText(5000), '×51'); assert.equal(growthText(-12.4), '−12%'); assert.equal(growthText(80, 'profit'), 'loss → profit'); assert.equal(growthText(null), '–'); });
});

describe('zzz1455 change log', () => {
  const st = stateOf([row({ t: 'A' }), row({ t: 'B', tier: 'BLOCKBUSTER' }), row({ t: 'C' }), row({ t: 'D', tier: 'MIXED' })]);
  test('joined, up, down, left, with the reason; no line without a change', () => {
    assert.deepEqual(diffBook(st, [row({ t: 'A' }), row({ t: 'D', tier: 'MIXED' })], 'now'), []);
    const c = diffBook(st, [row({ t: 'A', tier: 'BLOCKBUSTER' }), row({ t: 'B' }), row({ t: 'C', tier: 'MIXED', why: 'cash is thin' }), row({ t: 'E' })], 'now');
    assert.deepEqual(c.map((x) => [x.t, x.k]), [['A', 'up'], ['B', 'down'], ['C', 'out'], ['E', 'added']]); assert.match(c[2].why, /cash is thin/);
    assert.match(diffBook(st, [row({ t: 'C', tier: 'AVOID', fd: '2027-02-01', q: 'Q3 FY27' })], 'now')[0].why, /new Q3 FY27 result graded AVOID/);
  });
});

describe('zzz1471 the same result under another day is not news', () => {
  test('no line when only the day was corrected; a new quarter still gives one', () => {
    const st = stateOf([row({ t: 'A', fd: '2026-10-28' })]);
    assert.deepEqual(diffBook(st, [row({ t: 'A', fd: '2026-10-18' })], 'n'), []);
    assert.equal(diffBook(st, [row({ t: 'A', fd: '2027-01-30', q: 'Q3 FY27' })], 'n')[0].k, 'added');
  });
  test('lines of a mass re-dating leave the log, the real one of the same pass stays', () => {
    const mass = Array.from({ length: 80 }, (_, i) => ({ at: 'x', t: `T${i}`, c: '', k: 'added' as const, from: 'STRONG' as const, to: 'STRONG' as const, why: '' }));
    const real = { at: 'x', t: 'NEW', c: '', k: 'added' as const, from: null, to: 'STRONG' as const, why: '' }, few = { ...mass[0], at: 'y' };
    assert.deepEqual(withoutRedating([...mass, real, few]).map((c) => c.t), ['NEW', 'T0']);
  });
  test('a day the coverage check emptied is not rebuilt, nor filled from an older engine', () => {
    const s = readFileSync(join(__dirname, '..', '..', 'app', 'api', 'v1', 'earnings', 'graded', 'route.ts'), 'utf8');
    assert.match(s, /bypassEmptyCache = [^\n]*!\(cached as any\)\?\.coverage_at/); assert.match(s, /if \(prior\?\.coverage_at && rows\.length === 0\) break;/);
  });
});

describe('zzz1455 browser copy', () => {
  const e = (t: string, o: any = {}) => ({ ticker: t, filing_date: '2026-11-10', tier: 'STRONG', quarter: 'Q2', fiscal_year: 2027, ...o });
  const o = { bin: [] as any[], from: '2026-08-20', complete: true, now: 'n' };
  test('adds, regrades, removes the ones that left, keeps history and older names', () => {
    const r = reconcileBench({ A: e('A', { roce: 20 }), GONE: e('GONE'), OLD: e('OLD', { filing_date: '2026-05-01' }), 'A@Q1-2027': e('A', { quarter: 'Q1' }) } as any, [e('A', { tier: 'BLOCKBUSTER' }), e('N')] as any, o);
    assert.deepEqual(Object.keys(r.map).sort(), ['A', 'A@Q1-2027', 'N', 'OLD']); assert.equal(r.map.A.tier, 'BLOCKBUSTER'); assert.equal((r.map.A as any).roce, 20); assert.deepEqual(r.removed, ['GONE']); assert.equal(r.added, 1); assert.equal(r.regraded, 1);
  });
  test('an incomplete server list removes nothing; the same list twice changes nothing', () => {
    assert.ok('GONE' in reconcileBench({ GONE: e('GONE') } as any, [e('A')] as any, { ...o, complete: false }).map);
    const a = reconcileBench({} as any, [e('A')] as any, o); assert.equal(reconcileBench(a.map, [e('A')] as any, o).changed, false);
  });
  test('a new quarter replaces the old one, which stays as history', () => {
    const r = reconcileBench({ A: e('A', { quarter: 'Q1', filing_date: '2026-08-25' }) } as any, [e('A')] as any, o); assert.ok(r.map['A@Q1-2027']); assert.equal(r.map.A.filing_date, '2026-11-10');
  });
  test('a name removed by hand stays out; "Clear all" does not count as that', () => {
    const at = '2026-12-01T10:00:00.000Z';
    assert.equal(reconcileBench({} as any, [e('A')] as any, { ...o, bin: [{ ...e('A'), removed_at: at }] }).map.A, undefined);
    assert.equal(handRemoved(Array.from({ length: 40 }, (_, i) => ({ ...e(`T${i}`), removed_at: at }))).size, 0);
  });
});

describe('zzz1455 server parts', () => {
  test('first-day move of a card follows the session that traded on the result, and so does its sentence', () => {
    const c = { ticker: 'A', d1_pct: -4, market_context: ['D1_DROP', 'THIN'], market_reaction: { d1_pct: -4, tags: ['D1_DROP'], note: 'old' } }, an = (x: number) => ({ d: '2026-11-13', b: 100, c: x, x: 1, h: null, i: null });
    assert.equal(reactionCard(c, null), c);
    const up = reactionCard(c, an(106)); assert.equal(up.d1_pct, 6); assert.equal(up.market_reaction, null); assert.deepEqual(up.market_context, ['THIN']);
    assert.match(reactionCard(c, an(93)).market_reaction.note, /fell 7% on the first day/); assert.equal(c.d1_pct, -4);
  });
  test('India: the same quarter filed twice, or under a second symbol, is the first card', () => {
    const r = firstOfQuarter([row({ t: 'SHYAMMETL', c: 'Shyam Metalics Ltd', d: '2026-11-01' }), row({ t: 'SHYAM', c: 'Shyam Metalics Limited', d: '2026-11-12' }), row({ t: 'SHYAMMETL', c: 'Shyam Metalics Ltd', d: '2026-11-20' }), row({ t: 'SHYAMMETL', c: 'Shyam Metalics Ltd', d: '2026-08-02', q: 'Q1 FY27' })]);
    assert.deepEqual(r.map((x) => `${x.t} ${x.d}`), ['SHYAMMETL 2026-11-01', 'SHYAMMETL 2026-08-02']);
  });
  test('graded writes are noted once per day and market, nothing else is', () => {
    takeGradedWrites('IN'); takeGradedWrites('US');
    for (const k of ['graded:v28:2026-12-23', 'graded:v28:2026-12-23', 'us-graded:v9:2026-12-22|1', 'graded:lock:x', 'other']) noteGradedWrite(k);
    assert.deepEqual(takeGradedWrites('IN'), ['2026-12-23']); assert.deepEqual(takeGradedWrites('US'), ['2026-12-22']); assert.deepEqual(takeGradedWrites('IN'), []);
  });
  test('stored cards lose the grader input and gain its quarters', () => { const c = slimCard(inCard(), '2026-11-12'); assert.equal(c.grade_input, undefined); assert.equal(c.quarters_sales.length, 8); assert.equal(c.seen_date, '2026-11-12'); });
  test('days: India every day, USA weekdays', () => { assert.equal(bookDays('IN', '2026-12-23').length, 131); assert.ok(bookDays('US', '2026-12-23').every((d) => new Date(d).getUTCDay() % 6 !== 0)); });
  test('seed file: every line is complete and in order', () => {
    const seed = JSON.parse(readFileSync(join(__dirname, '..', '..', 'data', 'results-anchors-seed.json'), 'utf8'));
    for (const m of ['IN', 'US'] as const) { const a = unpackAnchors(seed, m); assert.ok(Object.keys(a).length > 2000); for (const [k, v] of Object.entries(a)) assert.ok(v.b > 0 && v.c > 0 && v.d >= k.split('|')[1], k); }
  });
  test('composeBook keeps one row per company', () => { assert.equal(composeBook({ market: 'IN', rows: [row(), row({ fd: '2026-08-01' })], snap: new Map(), anchors: {}, card: () => null, index: { small: null, big: null } }).length, 1); });
});
