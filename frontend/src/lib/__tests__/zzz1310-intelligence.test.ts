import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUBS } from '../nav-hubs';
import { TAB_FEEDS, SOURCE_BY_ID } from '../intelligence/inventory';
import { capexEvidence, pgelEvidence, techWarnings } from '../intelligence/evidence';
import { buildRsScan, matchesPreset } from '../rs-scanner/core';

test('zzz1310e — every main hub tab says how it feeds the Intelligence tab (no tab missed)', () => {
  const missing = HUBS.flatMap((h) => h.tabs.map((t) => t.href)).filter((href) => !TAB_FEEDS[href]);
  assert.deepEqual(missing, [], `tabs without an Intelligence feed entry: ${missing.join(', ')}`);
  for (const [href, f] of Object.entries(TAB_FEEDS)) for (const id of f.sources) assert.ok(SOURCE_BY_ID.has(id), `${href} names unknown source ${id}`);
});

test('zzz1310 — capex evidence: only ranked small / mid projects scoring 60+ in the last 120 days', () => {
  const p = { ticker: 'PGEL', company: 'PG Electroplast', score: 80, ranked: true, lastDate: '2026-11-01', key: 'k', stage: 'BOARD_APPROVED', product: 'washing machines', amount: 250, amountUnit: 'INR_CR' as const, sizePct: 60, sizeBase: 'net fixed assets' };
  const e = capexEvidence(p, '2026-11-30')!;
  assert.equal(e.points, 16); assert.equal(e.family, 'EVENT'); assert.match(e.line, /₹250 Cr \(60% of net fixed assets\)/);
  assert.equal(capexEvidence({ ...p, ranked: false }, '2026-11-30'), null);
  assert.equal(capexEvidence({ ...p, score: 55 }, '2026-11-30'), null);
  assert.equal(capexEvidence({ ...p, lastDate: '2026-05-01' }, '2026-11-30'), null);
});

test('zzz1310 — Next PGEL confirms at 60+, and a price below the Earnings VWAP is a warning', () => {
  assert.equal(pgelEvidence('X', { score: 59 }, '2026-11-30'), null);
  assert.equal(pgelEvidence('X', { score: 78, stage: 'Capacity built' }, '2026-11-30')!.points, 10);
  assert.match(techWarnings({ avwapErnSt: 'L', pctFromErnVwap: -6.2 }).join(' '), /6\.2% below its Earnings VWAP/);
  assert.equal(techWarnings({ avwapErnSt: 'H', pctFromErnVwap: 4 }).length, 0);
});

test('zzz1310e — RS scan builds and presets run on plain rows', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ t: `T${i}`, n: `Co ${i}`, mc: 1000 + i, ind: i % 2 ? 'A' : 'B', price: 100, perf3M: i, perf6M: i, perfY: i, rs: i * 3, tv: 5, twSt: 2 }));
  const s = buildRsScan('IN', rows, '2026-11-30T00:00:00Z');
  assert.ok(s.rows.length > 0);
  for (const p of ['all', 'rsl-lead', 'rsl-new', 'rising', 'top-groups', 'rs80-high-s2'] as const) for (const r of s.rows) matchesPreset(r, p);
});
