import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLOCATION_INDICATORS, INDIA_BREADTH_BANDS, indiaBreadthBand, indiaBreadthOf } from '../allocation-signals';
import { BUILT_IN_SCREENS } from '../screener/filters';

test('zzz1409c India breadth: newest point and the one a week before, gaps and order do not matter', () => {
  const p = (d: string, a200: number | null) => ({ d, a200, a50: 40 });
  const r = indiaBreadthOf([p('2026-12-21', 41.3), p('2026-12-11', 47), p('2026-12-15', 45), p('2026-12-22', null)]);
  assert.deepEqual(r, { d: '2026-12-21', a200: 41.3, a50: 40, weekAgo: { d: '2026-12-11', a200: 47 } });
  assert.equal(indiaBreadthOf([p('2026-12-21', 41.3)])!.weekAgo, null);
  assert.equal(indiaBreadthOf(null), null);
});

test('zzz1409c bands cover 0 to 100 without holes, and the US ESG index is no longer read for India', () => {
  for (let v = 0; v <= 100; v += 0.5) assert.ok(indiaBreadthBand(v), String(v));
  assert.equal(INDIA_BREADTH_BANDS.reduce((n, b) => n + b.cases, 0), 58); // 61 month-ends, the last 3 have no 3-month result yet
  assert.deepEqual([...ALLOCATION_INDICATORS], ['NDFI']);
});

test('zzz1409c Rule of 40 needs a tradable share in India; the US screen is unchanged', () => {
  const f = (id: string) => BUILT_IN_SCREENS.find((s) => s.id === id)!.filters as Array<{ key?: string; field?: string }>;
  assert.equal(f('tv-rule-of-40-in').length, 3);
  assert.equal(f('tv-rule-of-40').length, 2);
});
