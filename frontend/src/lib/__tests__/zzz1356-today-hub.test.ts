import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeVerdict } from '../verdict';

const base = { symbol: 'TALBROAUTO', market: 'IND' as const, company: '', sector: '', decay: null, holding: null, valuation: null };
const tech = { price: 400, ema21: 395, sma50: 390, sma200: 300, rs: 82 };

test('zzz1356 verdict: a Multibagger score saved before the latest STRONG result is not a conflict', () => {
  const v = computeVerdict({ ...base, tech, fundo: { score: 40, grade: 'D', asOf: '2026-11-11T19:52:25Z' }, bench: { tier: 'STRONG', score: 70, filingDate: '2026-11-13' } });
  assert.equal(v.conflicts.length, 0);
  assert.ok(v.chips.some((c) => /out of date/.test(c)));
});

test('zzz1356 verdict: a score saved after the result still votes and can conflict', () => {
  const v = computeVerdict({ ...base, tech, fundo: { score: 40, grade: 'D', asOf: '2026-11-20T00:00:00Z' }, bench: { tier: 'STRONG', score: 70, filingDate: '2026-11-13' } });
  assert.ok(v.conflicts.some((c) => /momentum without quality/.test(c)));
});

test('zzz1356 verdict: no upload date keeps the old behaviour', () => {
  const v = computeVerdict({ ...base, tech, fundo: { score: 40, grade: 'D' }, bench: null });
  assert.ok(v.conflicts.some((c) => /momentum without quality/.test(c)));
});

import { presetBarText } from '../india-cb-view';
import { INDIA_PRESET } from '../quality-preset';
import { sizeOf } from '../gu-focus';

test('zzz1357 Conviction Beats preset bar shows the live preset numbers', () => {
  const t = presetBarText();
  assert.match(t, new RegExp(`cash ≥${INDIA_PRESET.cfoPatMin}x`));
  assert.match(t, new RegExp(`Rule of 40 ≥${INDIA_PRESET.r40Min}\\b`));
});

test('zzz1357 guidance focus: a $27.5B US company is large (ceiling $10B)', () => {
  assert.equal(sizeOf('US', 'ULTA', { caps: { US: { ULTA: 27_500 } } }).size, 'LARGE');
  assert.equal(sizeOf('US', 'X', { caps: { US: { X: 9_000 } } }).size, 'SMALL_MID');
});
