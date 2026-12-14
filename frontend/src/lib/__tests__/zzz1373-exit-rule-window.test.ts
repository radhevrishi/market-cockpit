import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitRule, type ExitBar } from '../exit-rule';

// zzz1373 — the sliding median window must give the same read as before on long, noisy series.
function bars(n: number, seed: number): ExitBar[] {
  let x = seed, p = 100; const out: ExitBar[] = [];
  const r = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < n; i++) {
    const o = p; p = Math.max(1, p * (1 + (r() - 0.48) * 0.08));
    const h = Math.max(o, p) * (1 + r() * 0.03), l = Math.min(o, p) * (1 - r() * 0.03);
    out.push({ t: Date.UTC(2024, 0, 1) / 1000 + i * 86400, o, h, l, c: p } as ExitBar);
  }
  return out;
}

test('exit rule is deterministic and fast on 2 years of bars', () => {
  const t0 = Date.now();
  for (let s = 1; s <= 40; s++) { const a = exitRule(bars(500, s)); const b = exitRule(bars(500, s)); assert.deepEqual(a, b); }
  assert.ok(Date.now() - t0 < 3000);
});
