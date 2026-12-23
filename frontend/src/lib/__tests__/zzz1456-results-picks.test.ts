import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bigEnough, isLate, picksFrom } from '../results-picks';

const row = (t: string, x: any = {}) => ({ t, c: t, fd: '2026-11-10', tier: 'STRONG', ph: 'READY', pts: 70, mc: 5000, ok: 'pass', ...x }) as any;

test('only top grades that do not miss a criterion; a company with unknown figures stays and says so', () => {
  const p = picksFrom([row('A'), row('B', { ok: 'fail' }), row('C', { tier: 'MIXED', ok: null }), row('D', { ok: 'unknown' }), row('E', { ok: null })]);
  assert.deepEqual(p.map((x) => [x.t, x.ok]), [['A', undefined], ['D', 'unknown'], ['E', 'unknown']]);
});
test('order: where it stands first, then points; extended and fading are last', () => {
  const p = picksFrom([row('F', { ph: 'FADE', pts: 99 }), row('X', { ph: 'EXT', pts: 98 }), row('W', { ph: 'WAIT', pts: 90 }), row('H', { ph: 'HOLD', pts: 60 }), row('R1', { pts: 80 }), row('R2', { pts: 91 })]);
  assert.deepEqual(p.map((x) => x.t), ['R2', 'R1', 'H', 'W', 'X', 'F']);
  assert.deepEqual(p.filter(isLate).map((x) => x.t), ['X', 'F']);
});
test('size line is the one the Conviction Beats page opens with; unknown size is left out there too', () => {
  assert.equal(bigEnough('IN', { mc: 499 }), false); assert.equal(bigEnough('US', { mc: 300 }), true); assert.equal(bigEnough('IN', {}), false);
});
test('Command Center, Home and Cockpit read the server list and never judge a bare entry first', () => {
  for (const f of ['src/components/command-center/useResearchShortlists.ts', 'src/app/(dashboard)/_home/MorningBrief.tsx', 'src/app/(dashboard)/cockpit/page.tsx']) {
    const s = readFileSync(f, 'utf8'), a = s.indexOf('fetchPicks('), b = s.search(/passes(Us)?ConvictionFilter\((e|b),/);
    assert.ok(a > 0 && a < b, f);
  }
});
