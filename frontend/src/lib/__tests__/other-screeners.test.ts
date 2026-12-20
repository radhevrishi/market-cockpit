import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchOtherPresets, otherPresets, OTHER_SCREENERS_ID, REJECT_SCANNER_ID } from '../screener/other-presets';
import { BUILT_IN_SCREENS } from '../screener/filters';
import { pickerGroups } from '../screener/screen-picker';
import type { ScreenRow } from '../screener/types';

test('the 21 requested presets are available in Stock Screener and scoped to their markets', () => {
  const builtIn = new Set(BUILT_IN_SCREENS.map(s => s.id));
  const india = otherPresets('IN');
  const usa = otherPresets('US');
  assert.equal(india.length, 20);
  assert.equal(usa.length, 8);
  assert.ok(india.every(s => s.market === 'IN'));
  assert.ok(usa.every(s => s.market === 'US'));
  assert.ok(india.some(s => s.id === REJECT_SCANNER_ID && s.filters.length === 0));
  assert.ok(usa.some(s => s.id === 'us-weekly-gainer-usa'));
  for (const market of ['IN', 'US'] as const) {
    const groups = pickerGroups(BUILT_IN_SCREENS, builtIn, [], '', [], market, true);
    assert.deepEqual(groups.find(g => g.id === OTHER_SCREENERS_ID)?.screens, otherPresets(market));
    const visible = groups.flatMap(g => g.screens.map(s => s.id));
    assert.equal(new Set(visible).size, visible.length);
    assert.equal(visible.length, BUILT_IN_SCREENS.filter(s => s.market === market).length);
  }
});

test('named setups share screen rules, deduplicate tickers, and keep the unfiltered universe opt-in', () => {
  const presets = otherPresets('IN');
  const rows = [
    { t: 'BOTH', mc: 800, px: 100, chg: 6, chg1W: 9, sma21: 88, sma50: 85, revQYoY: 23, epsQYoY: 15, vol: 900_000, avgVol10: 900_000 },
    { t: 'ALLONLY', mc: 1, px: 1 },
  ] as ScreenRow[];
  const now = new Date('2026-12-18T12:00:00Z');
  const combined = matchOtherPresets(rows, presets, '', now);
  assert.deepEqual([...combined.keys()], ['BOTH']);
  assert.ok(combined.get('BOTH')?.some(s => s.id === 'in-daily-gainers'));
  assert.ok(combined.get('BOTH')?.some(s => s.id === 'in-weekly-gainers'));
  assert.ok(combined.get('BOTH')?.every(s => s.id !== REJECT_SCANNER_ID));
  const daily = matchOtherPresets(rows, presets, 'in-daily-gainers', now);
  assert.deepEqual(daily.get('BOTH')?.map(s => s.id), ['in-daily-gainers']);
  assert.deepEqual([...matchOtherPresets(rows, presets, REJECT_SCANNER_ID, now).keys()], ['BOTH', 'ALLONLY']);
});
