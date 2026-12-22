import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ageDays, exposure, NO_SECTOR, sizeOf, slices, style, topMultibaggers, type Pos } from '../command-center/control';
import { bookRisk, pairsOf, riskBasis, type Series } from '../home-risk';

const pos: Pos[] = [{ sym: 'A', market: 'US', valueEur: 600 }, { sym: 'B', market: 'US', valueEur: 200 }, { sym: 'C', market: 'IN', valueEur: 200 }];
const rows: Record<string, any> = { A: { sec: 'Technology', mc: 50_000, stage: 2, rsR: 90, nmTTM: 5, fsc: 80, revTTMYoY: 500 }, B: { sec: 'Technology', mc: 900, stage: 4, rsR: 40, nmTTM: -9, fsc: 30, revTTMYoY: 10 }, C: { ind: 'Pharma', mc: 5000 } };
const of = (p: Pos) => rows[p.sym] ?? null;
test('exposure: shares add to 100, sector falls back to the industry, unknown is said, effective names', () => {
  const x = exposure(pos, of)!; assert.equal(x.total, 1000); assert.deepEqual(x.sector.map((s) => [s.label, s.pct, s.n]), [['Technology', 80, 2], ['Pharma', 20, 1]]);
  assert.deepEqual(x.currency.map((s) => [s.label, s.pct]), [['Dollar', 80], ['Rupee', 20]]); assert.ok(Math.abs(x.effective - 1 / (0.36 + 0.04 + 0.04)) < 1e-9);
  assert.equal(x.size.find((s) => s.label === 'Large')!.pct, 60); assert.equal(exposure(pos, () => null)!.sector[0].label, NO_SECTOR); assert.equal(exposure(pos, () => null)!.knownPct, 0); assert.equal(exposure([], of), null); assert.deepEqual(slices([], () => 'x'), []);
});
test('style: weighted by money, extreme growth capped, not shown when under 60% is known', () => {
  const s = style(pos, of), v = (id: string) => s.find((l) => l.id === id)!; assert.equal(v('strength').value, 77.5); assert.equal(v('strength').knownPct, 80); assert.equal(v('stage4').value, 25); assert.equal(v('loss').value, 25); assert.equal(v('growth').value, 77.5);
  assert.equal(style(pos, (p) => (p.sym === 'B' ? rows.B : null)).every((l) => l.value === null), true);
});
test('size: money at risk ÷ distance to the stop, never above 10% of the book, bad input is refused in words', () => {
  const r = sizeOf({ entry: 100, stop: 90, bookEur: 100_000, riskPct: 0.5, perEur: 100, adv: 1, market: 'IN' }); assert.ok(typeof r !== 'string');
  assert.equal(r.shares, 5000); assert.equal(r.valueEur, 5000); assert.equal(r.lossEur, 500); assert.equal(r.bookPct, 5); assert.equal(r.days, 0.5); assert.equal(r.capped, false);
  const c = sizeOf({ entry: 100, stop: 99, bookEur: 100_000, riskPct: 0.5, perEur: 1, adv: null, market: 'US' }); assert.ok(typeof c !== 'string' && c.capped && c.bookPct === 10 && c.days === null);
  for (const x of [{ stop: 100 }, { stop: 0 }, { riskPct: 6 }, { bookEur: 0 }, { entry: 1e9, stop: 1 }]) assert.equal(typeof sizeOf({ entry: 100, stop: 90, bookEur: 100_000, riskPct: 0.5, perEur: 1, adv: null, market: 'US', ...x }), 'string');
});
test('Multibagger card: only small and mid caps with a known size, best score first', () => {
  const us = topMultibaggers([{ symbol: 'big', score: 99, marketCapB: 50 }, { symbol: 'x', score: 70, marketCapB: 2 }, { symbol: 'y', score: 80, marketCapB: 9.9 }, { symbol: 'none', score: 95 }], 'US'); assert.deepEqual(us.map((r) => r.sym), ['Y', 'X']);
  assert.deepEqual(topMultibaggers([{ symbol: 'L', score: 90, marketCapCr: 40_000 }, { symbol: 'S', score: 60, marketCapCr: 900 }], 'IN').map((r) => r.sym), ['S']); assert.equal(ageDays('2026-12-01T00:00:00Z', Date.parse('2026-12-22T00:00:00Z')), 21); assert.equal(ageDays(null), null);
});
test('moves together: two names with the same moves come first, a flat pair does not break it', () => {
  const d: string[] = []; for (let t = Date.UTC(2025, 0, 1); d.length < 200; t += 86_400_000) { const x = new Date(t); if (x.getUTCDay() % 6) d.push(x.toISOString().slice(0, 10)); }
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04, mk = (r: number[]): Series => { let p = 100; return { d, c: r.map((v) => (p *= 1 + v)) }; }, a = d.map(rnd), b = d.map(rnd);
  const h = { index: { IN: null, US: mk(d.map(rnd)) }, fx: { IN: null, US: mk(d.map(() => 0)) }, positions: [{ key: 'A', market: 'US' as const, valueEur: 100, hist: mk(a) }, { key: 'TWIN', market: 'US' as const, valueEur: 100, hist: mk(a.map((v) => v * 1.5)) }, { key: 'B', market: 'US' as const, valueEur: 100, hist: mk(b) }] };
  assert.equal(bookRisk(h).ok, true); const p = pairsOf(riskBasis(h)!); assert.deepEqual([p.pairs[0].a, p.pairs[0].b], ['A', 'TWIN']); assert.ok(p.pairs[0].corr > 0.99 && Math.abs(p.pairs[1].corr) < 0.4); assert.ok(p.avg! > 0.2 && p.avg! < 0.6);
});
test('wiring: every card uses the one contract, risk comes from Home’s engine, no trading words', () => {
  const s = readFileSync('src/components/command-center/ControlPanel.tsx', 'utf8'), ids = [...s.matchAll(/<ModuleCard id="(\w+)"/g)].map((m) => m[1]); assert.deepEqual(ids, ['book', 'spread', 'risk', 'together', 'style', 'alerts', 'multibagger']);
  assert.match(s, /portfolio\/home-risk/); assert.match(s, /_home\/book-read/); assert.doesNotMatch(s, /\b(BUY|SELL|ACCUMULATE)\b/); assert.match(readFileSync('src/app/(dashboard)/command-center/page.tsx', 'utf8'), /view'\) === 'book'/);
});
test('Multibagger page: a restored list keeps its saved date and is scored with today’s rules', () => {
  const d = 'src/app/(dashboard)/multibagger/'; assert.match(readFileSync(d + 'page.tsx', 'utf8'), /savedAt: mbServerSavedAt\.IN \?\?/); assert.match(readFileSync(d + 'usa-tab.tsx', 'utf8'), /const again = serverRows\.map\(\(r\) => \{ try \{ return scoreUSARow/);
  assert.match(readFileSync('src/app/api/v1/multibagger/snapshot/route.ts', 'utf8'), /ensuring \?\?= dbQuery/);
});
