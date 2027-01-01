import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILT_IN_SCREENS } from '../screener/filters';
import { SHORT_SCREENS, firstPassing, gapTo, STRETCH, trendGate } from '../command-center/screens';
import { stretchStep, underStep } from '../command-center/why-cc';
import { linesOf, withLines } from '../command-center/lines-live';

const row = (p: Record<string, unknown>) => ({ t: 'ABC', px: 100, ema50: 95, ema200: 90, ...p }) as any;
test('below the 200-day line is left out, a new listing without a line stays', () => {
  assert.equal(trendGate(row({ ema200: 101 })), 'under');
  assert.equal(trendGate(row({ ema200: 100 })), 'under');
  assert.equal(trendGate(row({ ema200: null, sma200: 101 })), 'under');
  assert.equal(trendGate(row({ ema200: null })), null);
  assert.equal(trendGate(row({ px: null })), null);
  assert.equal(trendGate(row({})), null);
});
test('stretched needs BOTH lines far below', () => {
  const l50 = 100 / (1 + (STRETCH.over50 + 1) / 100), l200 = 100 / (1 + (STRETCH.over200 + 1) / 100);
  assert.equal(trendGate(row({ ema50: l50, ema200: l200 })), 'stretched');
  assert.equal(trendGate(row({ ema50: l50, ema200: 95 })), null);   // only over the 50-day
  assert.equal(trendGate(row({ ema50: 95, ema200: l200 })), null);  // only over the 200-day
  assert.ok(Math.abs(gapTo(row({ ema50: 80 }), 50)! - 25) < 1e-9);
});
test('the reasons say the same as the rule', () => {
  for (const [a, b] of [[95, 101], [80, 70], [95, 70], [80, 95], [null, null], [null, 60]]) {
    const r = row({ ema50: a, ema200: b }), g = trendGate(r);
    assert.equal(underStep(r).ok, g !== 'under'); assert.equal(stretchStep(r).ok, g !== 'stretched');
  }
});
test('a cut list is filled with companies that pass', () => {
  const l = [row({ ema200: 120 }), row({ t: 'B' }), row({ ema200: 120 }), row({ t: 'C' }), row({ t: 'D' })];
  assert.deepEqual(firstPassing(l, 2, (r) => r).filter((r) => !trendGate(r)).map((r) => r.t), ['B', 'C']);
});
test('a company outside the screener data gets its lines from its chart; a live price wins', () => {
  const x = linesOf(Array.from({ length: 260 }, (_, i) => 300 - i))!;
  assert.equal(trendGate(withLines({ t: 'X' } as any, x)), 'under');
  assert.equal(withLines({ t: 'X', px: 500 } as any, x).px, 500);
  assert.equal(linesOf([1, 2, 3])!.ema200, null);
  assert.equal(linesOf([]), null);
});
test('the two portfolios and IPO VWAP screen bypass the trend gate, and IPO also ignores both optional EMA filters', () => {
  const s = readFileSync(join(__dirname, '../../components/command-center/CommandCenter.tsx'), 'utf8');
  assert.match(s, /if \(portfolio \|\| ipoScreen\) \{ keep\.push\(r\); continue; \}/);
  assert.match(s, /const ipoScreen\s*=\s*L\.screen === IPO_SCREEN/);
  assert.match(s, /const showTrend\s*=\s*!ipoScreen\s*&&\s*!commoditiesMode\s*&&\s*!shortScreen/);
  assert.match(s, /const emaOnly\s*=\s*!ipoScreen\s*&&\s*!portfolio\s*&&\s*keptEma/);
  assert.match(s, /salesOnly\s*\?\s*quarterlySales\(gated\.keep,\s*salesOf\)\s*:\s*null/);
  assert.match(s, /emaOnly\s*\?\s*salesRows\.filter\(aboveBothEMA\)\s*:\s*salesRows/);
  assert.match(s, /const salesRows\s*=\s*sales\?\.matches\s*\?\?\s*gated\.keep;/);
});
test('the short-selling screens are the one exception, and every one of them is covered', () => {
  const shorts = BUILT_IN_SCREENS.filter((s) => /\bshorts?\b/i.test(s.name)).map((s) => `ss:${s.id}`);
  assert.deepEqual([...SHORT_SCREENS].sort(), shorts.sort());
});
