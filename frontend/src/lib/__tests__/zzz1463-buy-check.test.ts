import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buyLine, checkBuy, sizeForRisk, BUY_LINES, type BuyInput } from '../buy-check';
import { addRisk, bookRisk, riskBasis, type RiskInput, type Series } from '../home-risk';

const d: string[] = []; for (let t = Date.UTC(2025, 0, 1); d.length < 251; t += 86_400_000) { const x = new Date(t); if (x.getUTCDay() % 6) d.push(x.toISOString().slice(0, 10)); }
let seed = 11; const rnd = (k: number) => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * k; };
const mk = (r: number[]): Series => { let p = 100; return { d, c: r.map((v) => (p *= 1 + v)) }; };
const noise = (k: number) => d.map(() => rnd(k)), flat = mk(d.map(() => 0)), own = Array.from({ length: 20 }, () => noise(0.04));
const input: RiskInput = { positions: own.map((r, i) => ({ key: `H${i}`, market: 'US' as const, valueEur: 1000, hist: mk(r) })), index: { IN: null, US: mk(noise(0.01)) }, fx: { IN: null, US: flat } };
const basis = riskBasis(input)!, book = own.map((_, i) => ({ key: `H${i}`, market: 'US' as const, valueEur: 1000, sector: i < 5 ? 'Tech' : `S${i}` }));
const calm = mk(noise(0.04)), wild = mk(noise(0.12));
const ask = (x: Partial<BuyInput> = {}) => checkBuy({ key: 'NEW', market: 'US', amount: 1000, book, basis, hist: calm, sector: 'New', dayEur: 1e6, stop: { pct: 10, line: '50-day', exit: false }, ...x });
const lim = (c: ReturnType<typeof ask>, id: string) => c.limits.find((l) => l.id === id)!.maxEur;

test('each line, put back into its own formula, is just kept', () => {
  const c = ask({ sector: 'Tech' }), n = lim(c, 'name'), s = lim(c, 'sector'); assert.equal(basis.rows.length, 20);
  assert.ok(n / (20_000 + n) <= 0.1 && (n + 100) / (20_000 + n + 100) > 0.1); assert.ok((5000 + s) / (20_000 + s) <= 0.3 && (5100 + s) / (20_100 + s) > 0.3);
  assert.ok(c.fallPct! >= 100 / 11 - 1e-9, 'a price 10% above the line falls 9.1% to it'); const f = lim(c, 'stop'); assert.ok((f * c.fallPct!) / 100 <= 100 && ((f + 10) * c.fallPct!) / 100 > 100);
  assert.equal(c.maxEur, Math.min(...c.limits.map((l) => l.maxEur))); assert.equal(c.limits.find((l) => l.id === c.by)!.maxEur, c.maxEur);
  assert.equal(lim(ask({ dayEur: 400 }), 'trading'), 200); assert.equal(c.sector!.before, 25); assert.ok(Math.abs(c.sector!.after - 6000 / 210) < 1e-9);
});
test('usual size: the share then carries the risk of an average holding, a wild share gets less, never above twice the middle holding', () => {
  const X = basis.rows[0].r, rest = X.map((_, t) => basis.rows.slice(1).reduce((a, h) => a + 1000 * h.r[t], 0)), v = sizeForRisk(X, rest, 0.05, 1e6);
  const r = bookRisk({ ...input, positions: input.positions.map((p, i) => (i ? p : { ...p, valueEur: v })) }); assert.ok(Math.abs(r.contrib.find((c) => c.key === 'H0')!.riskPct - 5) < 0.01, 'the same risk share as on Home');
  const a = ask(), w = ask({ hist: wild }); assert.ok(w.usualEur! < a.usualEur! * 0.6, `${w.usualEur} ${a.usualEur}`); assert.ok(a.usualEur! > 600 && a.usualEur! < 1500); assert.ok(ask({ hist: mk(noise(0.002)) }).usualEur! <= 2000); assert.ok(w.fallPct! > a.fallPct!);
});
test('the answer: fits, bigger than usual, too big, no room, against the sell rule, partly', () => {
  assert.equal(ask({ amount: 700 }).state, 'fits'); assert.equal(ask({ hist: wild, amount: 540 }).state, 'large'); assert.equal(ask({ amount: 5000 }).state, 'over'); assert.match(buyLine(ask({ amount: 5000 })).text, /At most €/);
  const full = ask({ book: book.map((h) => ({ ...h, sector: 'New' })) }); assert.equal(full.state, 'full'); assert.equal(full.by, 'sector'); assert.equal(full.maxEur, 0); assert.match(buyLine(full).text, /New stays under 30%/);
  const out = ask({ stop: { pct: -4, line: '200-day', exit: true } }); assert.equal(out.state, 'rule'); assert.match(out.warnings[0], /200-day/); assert.ok(out.limits.some((l) => l.id === 'stop'), 'the ordinary swing still limits it');
  assert.equal(ask({ stop: { pct: -1, line: '50-day', exit: false } }).state, 'fits'); assert.match(ask({ stop: { pct: -1, line: '50-day', exit: false } }).warnings[0], /1\.0% under/);
  for (const x of [{ basis: null }, { hist: null }, { sector: null }, { dayEur: null }, { stop: null }]) { const c = ask({ amount: 500, ...x }); assert.equal(c.state, 'partly', JSON.stringify(Object.keys(x))); assert.ok(c.unknown.length); assert.doesNotMatch(buyLine(c).text, /undefined|NaN|null/); }
});
test('a share already held: its present value counts in every line, and it is not compared with itself', () => {
  const c = ask({ key: 'H0', hist: mk(own[0]), sector: 'Tech' }); assert.equal(c.heldEur, 1000); assert.equal(c.name.before, 5); assert.ok(!c.alike.some((a) => a.key === 'H0')); assert.ok(!c.sector!.names.includes('H0')); assert.equal(c.sector!.before, 25);
  assert.equal(lim(c, 'name'), 1100); assert.ok(c.usualEur! < 300, 'it already carries about an average share'); assert.match(buyLine(c).text, /more/); assert.ok(Math.abs(c.lossEur! - 2000 * c.fallPct! / 100) < 1e-9);
});
test('a twin is named as a warning and never lowers the size line; the bad day is Home’s own figure', () => {
  const twin = mk(own[3].map((v) => v * 1.1)), c = ask({ hist: twin, amount: 500 }); assert.equal(c.alike[0].key, 'H3'); assert.ok(c.alike[0].corr > 0.99); assert.match(c.warnings.join(' '), /much like H3/); assert.ok(c.limits.every((l) => ['name', 'sector', 'stop', 'trading'].includes(l.id)));
  assert.deepEqual(c.risk, addRisk(basis, { key: 'NEW', market: 'US', hist: twin }, 500)); assert.ok(BUY_LINES.alike > 0.5);
});
test('wiring: one check on Home, Command Center and the Company page; the sell line comes from the one exit rule', () => {
  const f = (p: string) => readFileSync(p, 'utf8'); assert.match(f('src/app/(dashboard)/_home/BookRisk.tsx'), /<BuyCheck /); assert.match(f('src/components/command-center/ControlPanel.tsx'), /<BuyResult c=/); assert.match(f('src/components/evidence/EvidencePage.tsx'), /<BuyCheck sym=/);
  assert.match(f('src/app/api/v1/portfolio/home-risk/route.ts'), /exitReadOf/); assert.match(f('src/app/api/v1/exit-rule/route.ts'), /exitReadOf/); assert.doesNotMatch(f('src/components/portfolio/BuyCheck.tsx'), /\b(BUY|SELL|ACCUMULATE)\b/);
});
