// zzz1334 — the owner's EMA exit rule (lib/exit-rule).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { exitRule, extendedThreshold, adjustIndiaGaps, type ExitBar } from '../exit-rule';

const D0 = Date.parse('2025-01-01T00:00:00Z');
const mk = (closes: number[], lows?: number[]): ExitBar[] =>
  closes.map((c, i) => ({ t: D0 + i * 86_400_000, o: c, h: c * 1.01, l: lows?.[i] ?? c * 0.99, c }));
const flat = (n: number, v: number) => Array.from({ length: n }, (_, i) => v - (n - 1 - i) * 0.05);   // gently rising, ends at v

describe('zzz1334 EMA exit rule', () => {
  test('needs 55 bars', () => { assert.equal(exitRule(mk(flat(50, 10))).status, 'NO_DATA'); });

  test('extended threshold: floor 20, cap 50, 4x typical range', () => {
    assert.equal(extendedThreshold(2), 20);
    assert.equal(extendedThreshold(7), 28);
    assert.equal(extendedThreshold(20), 50);
  });

  test('one or two closes below only count; a close back above resets', () => {
    const r = exitRule(mk([...flat(260, 100), 85, 86]));
    assert.equal(r.status, 'COUNTING'); assert.equal(r.count, 2); assert.equal(r.ref, 'EMA200');
    const back = exitRule(mk([...flat(260, 100), 85, 101]));
    assert.equal(back.count, 0); assert.ok(['OK', 'WATCH'].includes(back.status));
  });

  test('three closes below arm the lowest low of those three; a later break exits', () => {
    const closes = [...flat(260, 100), 85, 84, 86];
    const lows = [...flat(260, 99), 83, 82.5, 84];
    const armed = exitRule(mk(closes, lows));
    assert.equal(armed.status, 'ARMED'); assert.equal(armed.level, 82.5);
    const warn = exitRule(mk([...closes, 83], [...lows, 81.5]));        // dipped under, closed above → warning only
    assert.equal(warn.status, 'TOUCHED'); assert.equal(warn.level, 82.5);
    const out = exitRule(mk([...closes, 82], [...lows, 81.5]));          // closed under → sell at the close
    assert.equal(out.status, 'EXIT'); assert.equal(out.exit?.level, 82.5); assert.equal(out.exit?.price, 82);
  });

  test('new listing (under 210 sessions) watches the 50-EMA; under 55 = no data', () => {
    assert.equal(exitRule(mk(flat(40, 100))).status, 'NO_DATA');
    const r = exitRule(mk([...flat(120, 100), 90, 89, 88]));
    assert.equal(r.young, true); assert.equal(r.ref, 'EMA50'); assert.equal(r.status, 'ARMED');
  });

  test('a stock far above its 200-EMA watches the 50-EMA', () => {
    const rise = Array.from({ length: 120 }, (_, i) => 100 + i * 1.5);
    const r = exitRule(mk([...flat(160, 100), ...rise]));
    assert.equal(r.extended, true); assert.equal(r.ref, 'EMA50');
  });

  test('zzz1334c: a stock that stops being far above switches to the 200-EMA (IOLCP case) — no 50-EMA sell', () => {
    const base = flat(220, 100);
    const up = Array.from({ length: 40 }, (_, i) => 100 + (i + 1) * 1);       // to 140: far above the 200-EMA
    const down = Array.from({ length: 22 }, (_, i) => 140 - (i + 1) * 1.2);    // slow slide to ~114: under the 50-EMA, still above the 200-EMA
    const r = exitRule(mk([...base, ...up, ...down]));
    assert.equal(r.ref, 'EMA200');
    assert.ok((r.refPct ?? 0) > 0);
    assert.ok(r.status === 'OK' || r.status === 'WATCH', r.status + ' ' + r.note);
  });

  test('zzz1334c: a 30%+ overnight jump in India is a corporate action — earlier bars are scaled', () => {
    const bars = mk([700, 710, 728.25, 272, 260]);
    bars[3].o = 260;                                         // HEGAM 4 → 7 Sep 2026
    const { bars: a, adjusted } = adjustIndiaGaps(bars);
    assert.equal(adjusted.length, 1);
    assert.ok(Math.abs(a[2].c - 260) < 0.01);                 // the old close now sits at the new level
    assert.equal(a[4].c, 260);                                // later bars unchanged
    assert.equal(adjustIndiaGaps(mk([100, 104, 96, 101])).adjusted.length, 0);   // normal days untouched
  });
});
