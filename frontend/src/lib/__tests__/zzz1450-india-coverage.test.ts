// zzz1450 — every India result on its own day, none missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  endOfLabel, endOfHeader, hubDaysFor, rightDayOf, reactionOf, cardOnDay, changeDay, fixOtherDayNotes, findMissing, dueAgain, storedFigures, dayForMissing, cardsOf,
} from '../india-coverage';

const T = '2026-12-23', END = '2026-09-30';
const card = (t: string, x: any = {}) => ({ ticker: t, company: `${t} Limited`, quarter: 'Q2 FY27', tier: 'STRONG', composite_score: 70, sales_curr_cr: 100, filing_date: '2026-10-18', ...x });
const hub = (rows: any[]) => hubDaysFor(rows.map(([ticker, resultDate, quality, quarter = 'Q2 FY27']) => ({ ticker, resultDate, quality, quarter })), END);

test('quarter names', () => {
  assert.equal(endOfLabel('Q2 FY27'), END); assert.equal(endOfLabel('H1 FY27'), END); assert.equal(endOfLabel('Q4 FY26'), '2026-03-31'); assert.equal(endOfLabel('H2 FY26'), '2026-03-31');
  assert.equal(endOfHeader('Sep 2026'), END); assert.equal(endOfHeader('Aug 2026'), null); assert.equal(endOfLabel(null), null);
});

test('the exchange time decides the day (Deepak Nitrite: filed 29 Oct, shown 18 Oct)', () => {
  const c = card('DEEPAKNTR', { filing_time_iso: '2026-10-29T12:44:00.000Z' });
  assert.deepEqual(rightDayOf(c, '2026-10-18', undefined, T), { day: '2026-10-29', basis: 'filing time' });
  // the calendar notes it a day later: the exchange time wins
  assert.equal(rightDayOf(c, '2026-10-18', hub([['DEEPAKNTR', '2026-10-30', 'Good']]).get('DEEPAKNTR'), T)!.day, '2026-10-29');
  assert.equal(rightDayOf(c, '2026-10-29', hub([['DEEPAKNTR', '2026-10-30', 'Good']]).get('DEEPAKNTR'), T), null);
  // 19:30 UTC is already the next day in India
  assert.equal(rightDayOf(card('X', { filing_time_iso: '2026-10-29T19:30:00.000Z' }), '2026-10-18', undefined, T)!.day, '2026-10-30');
});

test('a newspaper copy a day later does not move a card from its own day', () => {
  const c = card('X', { filing_time_iso: '2026-10-30T05:00:00.000Z' });
  assert.equal(rightDayOf(c, '2026-10-28', hub([['X', '2026-10-28', 'Upcoming']]).get('X'), T), null);
});

test('without a time: calendar, then board meeting; never back, never ahead of today', () => {
  assert.equal(rightDayOf(card('A'), '2026-10-18', hub([['A', '2026-11-04', 'Good']]).get('A'), T)!.day, '2026-11-04');
  assert.equal(rightDayOf(card('A'), '2026-10-18', hub([['A', '2026-11-04', 'Good'], ['A', '2026-11-03', 'Upcoming']]).get('A'), T)!.day, '2026-11-03');
  assert.equal(rightDayOf(card('A'), '2026-10-18', hub([['A', '2026-11-04', 'Upcoming']]).get('A'), T)!.basis, 'board meeting');
  assert.equal(rightDayOf(card('A'), '2026-10-28', hub([['A', '2026-10-05', 'Good']]).get('A'), T), null);
  assert.equal(rightDayOf(card('A'), '2026-10-18', hub([['A', '2026-10-19', 'Good']]).get('A'), T), null);
  assert.equal(rightDayOf(card('A'), '2026-12-10', hub([['A', '2026-12-30', 'Upcoming']]).get('A'), T), null);
  assert.equal(rightDayOf(card('A'), '2026-10-18', hub([['A', '2026-11-04', 'Good', 'Q1 FY27']]).get('A'), T), null);
});

test('share move of the right day, through a split', () => {
  const days = [{ d: '2026-10-29', px: { A: [105, 100, 1, 102] } }, { d: '2026-10-30', px: { A: [55, 52.5, 1, 53] } }];   // 1:2 split on the 30th
  const r = reactionOf('A', '2026-10-29', days)!;
  assert.equal(r.gap_pct, 2); assert.equal(r.d1_pct, 5); assert.ok(Math.abs(r.d2_pct! - 10) < 0.01); assert.ok(Math.abs(r.move_pct! - 10) < 0.01);
  assert.equal(reactionOf('A', '2026-10-01', days), null); assert.equal(reactionOf('B', '2026-10-29', days), null);
  const c = cardOnDay(card('A', { d1_pct: 9, grade_input: { v: 1, d1_pct: 9 } }), '2026-10-29', 'filing time', r, (x) => ({ ...x, tier: 'MIXED' }));
  assert.equal(c.d1_pct, 5); assert.equal(c.grade_input.filing_date, '2026-10-29'); assert.equal(c.tier, 'MIXED'); assert.equal(c.day_was, '2026-10-18');
  // no price file for the right day: empty, never the wrong day's move
  assert.equal(cardOnDay(card('A', { d1_pct: 9 }), '2026-10-29', 'x', null, () => null).d1_pct, null);
});

test('a day keeps its own cards, takes a company once, and its notes follow', () => {
  const day = { filing_date: 'x', by_tier: { BLOCKBUSTER: [], STRONG: [card('A')], MIXED: [card('P', { tier: 'MIXED', sales_curr_cr: null })], AVOID: [] }, _dropped: [{ ticker: 'N', reason: 'scheduled' }], _other_day_cards: [card('N')], raw_items_total: 99 };
  const r = changeDay(day, '2026-10-29', new Set(), [card('A', { composite_score: 1 }), card('N', { tier: 'AVOID' }), card('P')]);
  assert.deepEqual(r.added.map((c) => c.ticker), ['N', 'P']);
  assert.equal(cardsOf(r.payload).length, 3); assert.equal(r.payload._dropped.length, 0); assert.equal(r.payload._other_day_cards, undefined); assert.equal(r.payload.raw_items_total, 3);
  assert.equal(cardsOf(changeDay(day, 'd', new Set([`A|${END}`]), []).payload).length, 1);
  // two quarters filed on one day by a new listing: only the one meant is taken off or replaced
  const two = { by_tier: { BLOCKBUSTER: [], STRONG: [card('A'), card('A', { quarter: 'Q1 FY27' })], MIXED: [], AVOID: [] } };
  assert.deepEqual(cardsOf(changeDay(two, 'd', new Set([`A|${END}`]), []).payload).map((c) => c.quarter), ['Q1 FY27']);
  assert.equal(cardsOf(changeDay({ by_tier: { STRONG: [card('A', { quarter: 'Q1 FY27' })] } }, 'd', new Set(), [card('A')]).payload).length, 2);
  assert.equal(cardsOf(changeDay(null, '2026-11-01', new Set(), [card('A')]).payload).length, 1);
  const note = { by_tier: {}, _dropped: [{ ticker: 'A', reason: 'already shown on 2026-10-18 (same Q2 FY27 results)' }], _other_day_cards: [card('A', { _first_shown: '2026-10-18' })] };
  const mv = new Map([[`A|${END}`, '2026-10-29']]);
  assert.match(fixOtherDayNotes(note, '2026-11-10', mv)._dropped[0].reason, /2026-10-29/);
  assert.equal(fixOtherDayNotes(note, '2026-10-20', mv)._dropped.length, 0);
});

test('missing = figures out and no card; new listings with the June quarter count; same company under another symbol does not', () => {
  const D = 86_400_000, ep = (d: string) => Date.parse(d + 'T00:00:00Z') / D;
  const many = Array.from({ length: 30 }, (_, i) => ({ t: `T${i}`, n: `Tee ${i}`, q: 'Sep 2026' }));
  const rows = [...many, { t: 'MISS', n: 'Miss Ltd', q: 'Sep 2026', mc: 5000, earnD: ep('2026-11-05') }, { t: 'NEWL', n: 'New Listing', q: 'Jun 2026', ipoD: ep('2026-12-02'), earnD: ep('2026-12-18') },
    { t: 'OLD', n: 'Old Filer', q: 'Jun 2026', ipoD: ep('2010-01-01') }, { t: 'SHYAMMETL', n: 'Shyam Metalics Ltd', q: 'Sep 2026' }, { t: 'PRE', n: 'Preview Co', q: 'Sep 2026' }];
  const seen = [...many.map((r) => ({ t: r.t, c: r.n, q: 'Q2 FY27', fig: true })), { t: 'SHYAM', c: 'Shyam Metalics Limited', q: 'Q2 FY27', fig: true }, { t: 'PRE', c: 'Preview Co', q: 'Q2 FY27', fig: false }];
  const f = findMissing(rows as any, seen, () => hub([['SME', '2026-11-13', 'Good'], ['MISS', '2026-11-05', 'Upcoming']]), new Map(), T);
  assert.deepEqual(f.missing.map((m) => m.t).sort(), ['MISS', 'NEWL', 'PRE', 'SME']);
  assert.equal(f.missing[0].t, 'MISS'); assert.equal(f.missing[0].dayBasis, 'board meeting');
  assert.equal(f.missing.find((m) => m.t === 'NEWL')!.quarter, 'Q1 FY27'); assert.equal(f.missing.find((m) => m.t === 'NEWL')!.day, '2026-12-18');
  assert.equal(f.missing.find((m) => m.t === 'SME')!.known, false);
  assert.equal(f.expected - f.shown, 3);
});

test('day of a missing result: looked up, then calendar, archive, screener.in', () => {
  assert.equal(dayForMissing('ITC', 'Q2 FY27', END, T, hub([['ITC', '2026-11-04', 'Good']]).get('ITC'), undefined, null).day, '2026-11-02');
  assert.equal(dayForMissing('ITC', 'Q3 FY27', '2026-12-31', '2027-02-01', undefined, '2027-01-29', null).day, '2027-01-29');
  assert.equal(dayForMissing('Z', 'Q2 FY27', END, T, undefined, '2026-12-05', '2026-11-05').day, '2026-11-05');
  assert.equal(dayForMissing('Z', 'Q2 FY27', END, T, undefined, undefined, null).day, null);
});

test('asked again: daily when figures are out, slower for the rest', () => {
  const now = Date.parse('2026-12-23T12:00:00Z'), at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  assert.equal(dueAgain({ known: true }, undefined, now), true); assert.equal(dueAgain({ known: true }, { at: at(5), n: 1, why: '' }, now), false); assert.equal(dueAgain({ known: true }, { at: at(21), n: 9, why: '' }, now), true);
  assert.equal(dueAgain({ known: false }, { at: at(21), n: 1, why: '' }, now), true); assert.equal(dueAgain({ known: false }, { at: at(48), n: 3, why: '' }, now), false);
});

test('second source: the stored company page gives the quarter', () => {
  const ref = { basis: 'consolidated', q: { headers: ['Sep 2025', 'Jun 2026', 'Sep 2026'], rows: { sales: [100, 110, 150], 'operating profit': [10, 12, 30], 'net profit': [5, 6, 15], 'eps in rs': [1, 1.2, 3] } } };
  const e = storedFigures({ sector: 'X', latest_quarter_end_iso: '2026-06-30' }, ref as any, END)!;
  assert.equal(e.sales_yoy_pct, 50); assert.equal(e.pat_yoy_pct, 200); assert.equal(e.opm_pct, 20); assert.equal(e.latest_quarter_end_iso, END); assert.equal(e.sector, 'X');
  assert.equal(storedFigures({}, ref as any, '2026-12-31'), null);
});

test('today-live gives only filings of the day asked; the cover read stores nothing and takes no names from the address', () => {
  const live = readFileSync('src/app/api/v1/earnings/today-live/route.ts', 'utf8');
  assert.match(live, /return onDay\(nseResultFilingsFromFeed\(json, date\), date\)/); assert.match(live, /return onDay\(out, date\)/); assert.match(live, /f\.filing_date === date/);
  const g = readFileSync('src/app/api/v1/earnings/graded/route.ts', 'utf8');
  const stop = g.indexOf('if (cover) return NextResponse.json({ ...payload'), write = g.indexOf('if (isRedisAvailable() && !hubFailReason) {');
  assert.ok(stop > 0 && stop < write); assert.match(g, /kvGet<any>\(COVER_ASK_KEY\(date\)\)/); assert.ok(!/searchParams\.get\('only'\)/.test(g));
});

test('zzz1451: a late copy of a filing does not pull a right card to a later day, and a card far too late goes back', () => {
  const c = { ticker: 'LATECOPY', quarter: 'Q2 FY27', filing_date: '2026-10-29' };
  const h = hubDaysFor([{ ticker: 'LATECOPY', resultDate: '2026-12-09', quality: 'Good', quarter: 'Q2 FY27' }, { ticker: 'LATECOPY', resultDate: '2026-10-29', quality: 'Upcoming', quarter: 'Q2 FY27' }], '2026-09-30').get('LATECOPY');
  assert.equal(rightDayOf(c, '2026-10-29', h, '2026-12-23', '2026-10-31'), null);
  assert.equal(rightDayOf(c, '2026-12-09', h, '2026-12-23', '2026-10-31')!.day, '2026-10-29');
  assert.equal(rightDayOf(c, '2026-12-09', undefined, '2026-12-23', '2026-11-02')!.day, '2026-11-02');
  // looked up one by one: before any other evidence, both ways, and only for that quarter
  assert.equal(rightDayOf({ ticker: 'KITEX', quarter: 'Q2 FY27', filing_time_iso: '2026-12-09T06:00:00.000Z' }, '2026-12-09', undefined, '2026-12-23')!.day, '2026-11-02');
  assert.equal(rightDayOf({ ticker: 'RPGLIFE', quarter: 'Q2 FY27' }, '2026-10-29', h, '2026-12-23'), null);
  assert.equal(rightDayOf({ ticker: 'KITEX', quarter: 'Q3 FY27' }, '2027-02-01', undefined, '2027-02-20'), null);
});

test('zzz1451: a BSE-only company is found by its exact full name, never by a similar one', async () => {
  const { pickScreenerByName } = await import('../screener-slug-pick');
  const list = [{ url: '/company/517494/', name: 'Accel Ltd' }, { url: '/company/ACCELYA/consolidated/', name: 'Accelya Solutions India Ltd' }, { url: '/company/511122/', name: 'First Custodian Fund (India) Ltd' }];
  assert.equal(pickScreenerByName('Accel Limited', list)?.slug, '517494');
  assert.equal(pickScreenerByName('First Custodian Fund India Ltd', list)?.slug, '511122');
  assert.equal(pickScreenerByName('Accelya Ltd', list), null);
  assert.equal(pickScreenerByName('Accel Ltd', [...list, { url: '/company/ACC2/', name: 'ACCEL LIMITED' }]), null, 'two pages with the name: no answer');
  assert.equal(pickScreenerByName('', list), null);
});

test('zzz1453: calendar names reach the look-up; a listed company on an older quarter is checked too; the same company under another ticker is not', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ t: `T${i}`, n: `Tee ${i}`, q: 'Sep 2026' }));
  const rows = [...many, { t: 'GICL', n: 'Globe International Carriers Limited', q: 'Jun 2026' }, { t: 'QUIET', n: 'Quiet Ltd', q: 'Jun 2026' }];
  const seen = [...many.map((r) => ({ t: r.t, c: r.n, q: 'Q2 FY27', fig: true })), { t: '500672', c: 'Same Pharma Ltd', q: 'Q2 FY27', fig: true }];
  const row = (ticker: string, company: string) => ({ ticker, company, resultDate: '2026-11-13', quality: 'Upcoming', quarter: 'Q2 FY27' });
  const f = findMissing(rows as any, seen, (e) => hubDaysFor([row('ABCINDQ', 'ABC India Ltd'), row('GICL', 'Globe International Carriers Ltd'), row('SAMEPH', 'Same Pharma Limited'), row('T1', 'Tee 1'), row('NONAME', 'NONAME')], e), new Map(), T);
  assert.deepEqual(f.missing.map((m) => [m.t, m.n, m.known]), [['ABCINDQ', 'ABC India Ltd', false], ['GICL', 'Globe International Carriers Ltd', false], ['NONAME', null, false]]);
});

test('zzz1458: BSE codes are well formed and unique; a renamed company counts under its new ticker', async () => {
  const { INDIA_BSE_CODES } = await import('../../data/india-bse-codes');
  assert.equal(INDIA_BSE_CODES.size, 169);
  assert.equal(new Set(INDIA_BSE_CODES.values()).size, 169);
  for (const [t, c] of INDIA_BSE_CODES) { assert.match(t, /^[A-Z0-9]+$/); assert.match(c, /^5\d{5}$/); }
  assert.equal(INDIA_BSE_CODES.get('ACCEL'), '517494');
  const rows = Array.from({ length: 30 }, (_, i) => ({ t: `C${i}`, n: `Company number ${i}`, q: 'Sep 2026', mc: 10 }));
  const hub = () => new Map([['NOVARTIND', { filed: [], meeting: ['2026-11-03'], name: 'NOVARTIND' } as any], ['ACCEL', { filed: [], meeting: ['2026-11-13'], name: 'Accel Ltd' } as any]]);
  const r = findMissing(rows as any, [{ t: 'EVONILE', c: 'Evonile Pharma', q: 'Q2 FY27', fig: true }] as any, hub as any, new Map(), '2026-12-23');
  const small = r.missing.filter((m) => !m.known).map((m) => m.t);
  assert.deepEqual(small, ['ACCEL']);
});

test('zzz1460: a BSE code read back from the store as a number is still the page name', async () => {
  const { storedSlug } = await import('../screener-slug-pick');
  assert.equal(storedSlug(JSON.parse('517494')), '517494');
  assert.equal(storedSlug('517494'), '517494');
  assert.equal(storedSlug('ACCELYA'), 'ACCELYA');
  assert.equal(storedSlug('-'), '-');
  for (const v of [null, undefined, '', 0, {}]) assert.equal(storedSlug(v), null);
  for (const f of ['../../app/api/v1/earnings/enrich/route.ts', '../india-coverage-server.ts']) assert.doesNotMatch(readFileSync(new URL(f, `file://${__filename}`), 'utf8'), /kvGet<string>\(key\)/);
});

test('zzz1461: a late filer is not said to have its September figures "being read"', async () => {
  const { openWhy } = await import('../india-coverage');
  const { filedFiguresPendingReason } = await import('../india-results-filing');
  const now = Date.parse('2026-12-23T22:00:00Z');
  const raw = (day: string, have: string | null) => filedFiguresPendingReason('Q2 FY27', day, have, true);
  assert.equal(openWhy(raw('2026-11-28', '2026-06-30'), '2026-11-28', now), 'late filer: no figures for this quarter found, the newest figures we have are for Q1 FY27');
  assert.equal(openWhy(raw('2026-12-23', '2026-06-30'), '2026-12-23', now), 'results filed, not known yet for which quarter: the newest figures we have are for Q1 FY27');
  assert.match(openWhy(raw('2026-11-28', null), '2026-11-28', now), /older quarter$/);
  assert.equal(openWhy('no figures from any source yet', '2026-11-12', now), 'no figures from any source yet');
});
