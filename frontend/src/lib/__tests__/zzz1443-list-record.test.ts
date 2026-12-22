import test from 'node:test';
import assert from 'node:assert/strict';
import { addDay, moveFromNextOpen, sentenceOf, viewOf, LR_LISTS, type LrRow, type LrStore } from '../list-record';
import { MIN_BLOCKS, MIN_CASES } from '../signal-stats';

const bars = (n: number, start = '2026-01-01', p = 100, step = 1) => Array.from({ length: n }, (_, i) => ({ t: Date.parse(start) / 1000 + i * 86400, o: p + i * step - 0.5, h: p + i * step + 1, l: p + i * step - 1, c: p + i * step, v: 1 }));

test('a name counts once in 60 days per list, then again', () => {
  let r = addDay([], ['ABC', 'abc', 'XYZ'], '2026-01-05');
  assert.equal(r.length, 2);
  r = addDay(r, ['ABC'], '2026-02-10'); assert.equal(r.length, 2);
  r = addDay(r, ['ABC'], '2026-03-10'); assert.equal(r.length, 3);
});

test('the move starts at the NEXT open, and unfinished or unknown sessions give nothing', () => {
  const b = bars(10);
  // on the list on day 0 (close 100): bought at day 1 open 100.5, sold at day 5 close 105
  assert.ok(Math.abs(moveFromNextOpen(b as any, '2026-01-01', 5, '2026-01-10')! - ((105 - 100.5) / 100.5) * 100) < 1e-9);
  assert.equal(moveFromNextOpen(b as any, '2026-01-06', 5, '2026-01-10'), null);
  assert.equal(moveFromNextOpen(b as any, '2026-01-01', 5, '2026-01-05'), null, 'today is not finished');
  assert.equal(moveFromNextOpen(b as any, '2025-12-31', 5, '2026-01-10'), null, 'session not in the data');
});

const store = (id: string, rows: LrRow[]): LrStore => ({ market: 'IN', at: '2026-12-22T00:00:00Z', lastDay: '2026-12-22', lists: { [id]: rows } });
const many = (n: number, v: (i: number) => number, gap: number): LrRow[] => Array.from({ length: n }, (_, i) => ({ t: `T${i}`, d: new Date(Date.parse('2025-01-01') + i * gap * 86400_000).toISOString().slice(0, 10), r: [v(i), v(i), null] }));

test('nothing is claimed before enough names from enough separate periods', () => {
  const few = viewOf(store('jcurve', many(MIN_CASES + 5, () => 9, 0)), 'IN').lists[0];
  assert.equal(few.h[1].status, 'EARLY');
  assert.match(sentenceOf(few, 'index'), /Too early to judge/);
  assert.equal(viewOf(null, 'IN').lists.length, 0);
});

test('a warning list succeeds when its names fall behind', () => {
  const n = 80, gap = Math.ceil((28 * (MIN_BLOCKS + 3)) / n) + 1;
  const down = (i: number) => -6 - (i % 5);
  const w = viewOf(store('mb:low', many(n, down, gap)), 'IN').lists[0], g = viewOf(store('mb:top', many(n, down, gap)), 'IN').lists[0];
  assert.equal(w.h[1].status, 'WORKS'); assert.match(sentenceOf(w, 'index'), /warning was right/);
  assert.equal(g.h[1].status, 'RETIRED'); assert.match(sentenceOf(g, 'index'), /did harm/);
  assert.ok(LR_LISTS['mb:low'].warn);
});

test('an offer paid "less withholding taxes" is read, a nominal value is not', async () => {
  const { offerFromText } = await import('../special-sit-deals');
  assert.equal(offerFromText('each share will be converted into the right to receive $8.50 per share in cash, without interest and less any applicable withholding taxes')?.price ?? null, 8.5);
  assert.equal(offerFromText('validly tendered in the offer, one (1) ordinary share of NewCo, with a nominal value $1.00 per share (each a NewCo Share)'), null);
});
