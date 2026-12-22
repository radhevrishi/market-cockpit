import test from 'node:test';
import assert from 'node:assert/strict';
import { gapInterval, halfLife, medianOf, statusOf, walkBrier, type Case } from '../signal-stats';
import { independentSources } from '../evidence-sources';
import { filterCalm, fitHmm, regimeTest } from '../regime-model';
import { addRisk, bookRisk, kupiec, lastSessions, riskBasis, twins, varCheck, type RiskInput, type Series } from '../home-risk';
import { sellHistory, sellSummary, waitingRisk } from '../screener/sell-history';
import { exitRule } from '../exit-rule';
import { behaviour, euroCosts } from '../tradebook/behaviour';
import { buildLedger, dayMs, type Trade } from '../tradebook/core';
import { docLinks, nameKey, quoteLine, scoreRows } from '../signal-scorecard';

const lcg = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const normal = (r: () => number) => () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const days = (n: number, from = '2022-01-03') => { const o: string[] = []; for (let t = Date.parse(from + 'T00:00:00Z'); o.length < n; t += 86_400_000) { const w = new Date(t).getUTCDay(); if (w && w < 6) o.push(new Date(t).toISOString().slice(0, 10)); } return o; };

test('interval resamples whole 4-week blocks: many cases on few days stay wide', () => {
  const g = normal(lcg(1)); const wide: Case[] = [], indep: Case[] = [];
  for (let b = 0; b < 20; b++) { const shock = g() * 5; for (let i = 0; i < 100; i++) wide.push([b * 28 + 1, shock + g()]); }
  for (let i = 0; i < 2000; i++) indep.push([(i % 20) * 28 + 1, g() * 5]);
  const w = gapInterval(wide, null)!, n = gapInterval(indep, null)!;
  assert.ok(w.hi - w.lo > 3 * (n.hi - n.lo)); assert.equal(w.blocks, 20);
  assert.deepEqual(gapInterval(wide, null), w);          // same data, same answer
});
test('status: works / harms / no edge / too early', () => {
  assert.equal(statusOf(100, { lo: 0.2, hi: 3, blocks: 20 }), 'WORKS'); assert.equal(statusOf(100, { lo: -3, hi: -0.1, blocks: 20 }), 'RETIRED');
  assert.equal(statusOf(100, { lo: -1, hi: 1, blocks: 20 }), 'NO_EDGE'); assert.equal(statusOf(5000, { lo: 1, hi: 2, blocks: 5 }), 'EARLY'); assert.equal(statusOf(29, { lo: 1, hi: 2, blocks: 20 }), 'EARLY');
});
test('fading time: recovered from a clean curve, refused without proof', () => {
  const f = (h: number) => 6 * (1 - 0.5 ** (h / 15));
  assert.ok(Math.abs(halfLife({ 5: f(5), 20: f(20), 60: f(60) }, true)! - 15) <= 1);
  assert.equal(halfLife({ 5: f(5), 20: f(20), 60: f(60) }, false), null); assert.equal(halfLife({ 5: -1, 20: 2, 60: 3 }, true), null); assert.equal(halfLife({ 5: 0.5, 20: 2, 60: 6 }, true), null);
});
test('Brier: a coin scores 0.25, the first half predicts the second', () => {
  const cs: Case[] = Array.from({ length: 800 }, (_, i) => [i, i % 2 ? 1 : -1]);
  const b = walkBrier(cs, (v) => v > 0)!; assert.equal(b.p, 0.5); assert.equal(b.brier, 0.25); assert.equal(walkBrier(cs.slice(0, 20), (v) => v > 0), null);
});
test('evidence is counted once per source, not per tab', () => {
  assert.deepEqual(independentSources([{ family: 'SETUP' }, { family: 'MOMENTUM' }, { family: 'VOLUME' }, { family: 'SCREEN' }], []), ['PRICE']);
  assert.deepEqual(independentSources([{ family: 'EARNINGS', date: '2026-12-01' }, { family: 'EVENT', date: '2026-12-01' }, { family: 'GUIDANCE', date: '2026-12-02' }], []), ['COMPANY']);
  assert.deepEqual(independentSources([{ family: 'EARNINGS', date: '2026-12-01' }, { family: 'EVENT', date: '2026-12-11' }, { family: 'FLOW' }], []), ['COMPANY', 'EVENT', 'FLOW']);
});

// ── risk ──
const N = 560, D = days(N); const mk = (seed: number, sd: number, base?: number[], beta = 1): { s: Series; r: number[] } => { const g = normal(lcg(seed)); const r = Array.from({ length: N }, (_, i) => (base ? base[i] * beta : 0) + g() * sd); let p = 100; return { s: { d: D, c: r.map((x) => (p *= 1 + x)) }, r }; };
const ix = mk(1, 0.01), A = mk(2, 0.01, ix.r, 1), B = mk(3, 0.01, ix.r, 1), flat: Series = { d: D, c: D.map(() => 0.01) };
const input: RiskInput = { positions: [{ key: 'A', market: 'IN', valueEur: 6000, hist: A.s }, { key: 'B', market: 'IN', valueEur: 4000, hist: B.s }], index: { IN: ix.s, US: null }, fx: { IN: flat, US: flat } };
test('risk basis agrees with the book read Home already shows', () => {
  const b = lastSessions(riskBasis(input, 500)!, 250), r = bookRisk(input);
  assert.equal(b.R.length, r.sessions); assert.equal(b.cal[0], r.from);
  const s = [...b.R].sort((x, y) => x - y), i = (s.length - 1) * 0.05, v = s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i % 1);
  assert.ok(Math.abs(-v * 100 - r.var95Pct!) < 1e-9);
});
test('add risk: more of the same adds the book\'s own share, cash-like adds nothing, a hedge takes some off', () => {
  const b = lastSessions(riskBasis(input, 500)!, 250); let p = 1;
  const same: Series = { d: b.cal, c: b.R.map((x) => (p *= 1 + x)) }; let q = 1; const inv: Series = { d: b.cal, c: b.R.map((x) => (q *= 1 - x)) };
  const s = addRisk(b, { key: 'S', market: 'IN', hist: same }), h = addRisk(b, { key: 'H', market: 'IN', hist: inv });
  assert.ok(s.ok && Math.abs(s.addEur! / s.bookEur! - 1) < 0.05); assert.ok(s.corrBook! > 0.99); assert.ok(h.addEur! < 0);
  const cash = addRisk(b, { key: 'C', market: 'IN', hist: { d: b.cal, c: b.cal.map((_, i) => 100 + i * 1e-9) } }); assert.ok(Math.abs(cash.addEur!) < 0.01);
  assert.equal(addRisk(b, { key: 'N', market: 'IN', hist: { d: b.cal.slice(-30), c: b.cal.slice(-30).map(() => 1) } }).ok, false);
  assert.equal(addRisk(b, { key: 'O', market: 'IN', hist: { d: b.cal.slice(0, 200), c: b.cal.slice(0, 200).map((_, i) => 1 + i / 1e3) } }).ok, false);
});
test('adding to a name you own names another holding as the look-alike', () => { const b = lastSessions(riskBasis(input, 500)!, 250); assert.notEqual(addRisk(b, { key: 'A', market: 'IN', hist: A.s }).like?.key, 'A'); });
test('Kupiec: 5% misses fit, 12% do not', () => { assert.ok(kupiec(250, 12) > 0.8); assert.ok(kupiec(250, 21) < 0.05); assert.ok(kupiec(250, 0) < 0.001); assert.ok(Math.abs(kupiec(250, 19) - 0.081) < 0.02); });
test('bad-day check: steady market passes; a market that turns wild fails and the scaled number does better', () => {
  const g = normal(lcg(9)), calm = Array.from({ length: 500 }, () => g() * 0.01), cal = days(500);
  const ok = varCheck(calm, cal)!; assert.equal(ok.days, 250); assert.ok(ok.ok, String(ok.worse));
  const wild = calm.map((x, i) => (i > 300 ? x * 3 : x)), w = varCheck(wild, cal)!; assert.ok(!w.ok); assert.ok(w.scaled!.worse < w.worse); assert.equal(varCheck(calm.slice(0, 300), cal), null);
});
test('twins: only what the market does not explain', () => {
  const g = normal(lcg(5)), own = Array.from({ length: N }, () => g() * 0.02), tw = (s: number) => mk(s, 0.004, own.map((x, i) => x + ix.r[i]));
  const pos = [['T1', tw(11)], ['T2', tw(12)], ...Array.from({ length: 12 }, (_, i) => [`X${i}`, mk(20 + i, 0.015, ix.r)])] as Array<[string, { s: Series }]>;
  const t = twins(riskBasis({ ...input, positions: pos.map(([key, x]) => ({ key, market: 'IN', valueEur: 1000, hist: x.s })) }, 250)!); assert.equal(t[0].a + t[0].b, 'T1T2');
});

// ── regime ──
test('calm / stormy model finds the two states and reads only the past', () => {
  const g = normal(lcg(3)); const st: number[] = [], r: number[] = []; for (let i = 0; i < 3000; i++) { const s = Math.floor(i / 300) % 4 === 3 ? 1 : 0; st.push(s); r.push(s ? -0.002 + g() * 0.03 : 0.0006 + g() * 0.008); }
  const p = fitHmm(r); assert.ok(Math.abs(p.sd[0] - 0.008) < 0.001 && Math.abs(p.sd[1] - 0.03) < 0.004);
  const f = filterCalm(r, p); assert.ok(f.filter((x, i) => (x >= 0.5 ? 0 : 1) === st[i]).length / 3000 > 0.93);
  assert.deepEqual([...filterCalm(r.slice(0, 900), p)], [...f.slice(0, 900)]);
  let c = 100; const d = days(3001); const t = regimeTest({ d, c: [100, ...r.map((x) => (c *= 1 + x))] })!; assert.ok(t.use, t.verdict); assert.ok(t.sized.dd > t.hold.dd);
});
test('no states, no use: plain noise is rejected', () => { const g = normal(lcg(8)); let c = 100; const t = regimeTest({ d: days(3000), c: Array.from({ length: 3000 }, () => (c *= 1 + 0.0004 + g() * 0.01)) })!; assert.equal(t.use, false); });

// ── sell rule record ──
const bars = (seed: number, n = 900) => { const g = normal(lcg(seed)); const d = days(n, '2022-06-01'); let p = 100; const c = d.map((_, i) => (p *= 1 + 0.0012 * Math.sin(i / 60) * 4 + g() * 0.012)); const o = c.map((x, i) => (i ? c[i - 1] : x)); return { d, o, c, h: c.map((x, i) => Math.max(x, o[i]) * 1.004), l: c.map((x, i) => Math.min(x, o[i]) * 0.996), v: c.map(() => 5e6) }; };
test('sell history: every case is a signal of the rule and its result is the share minus the index', () => {
  const b = bars(4), bench = new Map(b.d.map((x, i) => [x, 100 * 1.0002 ** i]));
  const h = sellHistory(b, 'IN', bench), hist = exitRule(b.d.map((x, i) => ({ t: Date.parse(x + 'T00:00:00Z'), o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i] }))).history;
  assert.ok(h.sxE!.length > 0 && h.sxB!.length > 0);
  const on = new Set(hist.map((e) => Date.parse(e.date) / 86_400_000));
  for (const c of h.sxE!) { assert.ok(on.has(c[0])); const i = b.d.indexOf(new Date(c[0] * 86_400_000).toISOString().slice(0, 10)); if (c[3] != null) assert.ok(Math.abs(c[3] - ((b.c[i + 20] / b.c[i] - 1) * 100 - (1.0002 ** 20 - 1) * 100)) < 0.11); }
  for (const c of h.sxB!) for (const e of on) assert.ok(!(c[0] >= e && c[0] - e < 28 && (() => { const a = b.d.indexOf(new Date(e * 86_400_000).toISOString().slice(0, 10)), z = b.d.indexOf(new Date(c[0] * 86_400_000).toISOString().slice(0, 10)); return z - a <= 20; })()));
  assert.equal(sellHistory({ ...b, v: b.v.map(() => 1) }, 'IN', bench).sxE, undefined);   // thin shares are left out
});
test('sell summary: positive edge = selling helped; euro range hidden when it did not hold', () => {
  const g = normal(lcg(6)); const E: any[] = [], B: any[] = [];
  for (let i = 0; i < 2000; i++) { const d = 19700 + (i % 500); E.push([d, 1, g() - 1, g() * 3 - 4, g() - 8, g() * 3 - 4]); B.push([d, 0, g(), g() * 3, g(), g() * 3]); }
  const s = sellSummary('IN', [{ sxV: 1, sxE: E, sxB: B }], 1, 'x')!; assert.equal(s.status, 'WORKS'); assert.ok(Math.abs(s.h[20].edge! - 4) < 0.5); assert.ok(s.lagged! > 85);
  const w = waitingRisk(1000, s)!; assert.ok(w.lo < w.mid && w.mid < w.hi && Math.abs(w.mid + 40) < 5);
  assert.equal(waitingRisk(1000, { ...s, move: { ...s.move!, held: 70 } }), null); assert.equal(waitingRisk(null, s), null);
  const rows = scoreRows({ sell: { IN: s }, strong: {}, grades: {}, board: null, buy: {} }); assert.equal(rows[0].status, 'WORKS'); assert.equal(rows[0].edge, s.h[20].edge); assert.equal(rows[0].beat, 100 - s.lagged!);
  assert.ok(medianOf([1, 2, 3, 4]) === 2.5);
});

// ── habits ──
const tr = (side: 'buy' | 'sell', date: string, qty: number, price: number, i: number): Trade => ({ symbol: 'AAA', isin: 'INE000A01010', date, exchange: 'NSE', segment: 'EQ', series: 'EQ', side, qty, price, tradeId: `t${i}`, orderId: `o${i}`, time: `${date}T10:0${i}:00` } as any);
test('mirror: held through a signal, sold after it, and hold times', async () => {
  const b = bars(4), eb = b.d.map((x, i) => ({ t: dayMs(x), o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i] })), sig = exitRule(eb).history.filter((e) => b.d.indexOf(e.date) + 25 < b.d.length)[0], i = b.d.indexOf(sig.date);
  const run = async (sellAt: string | null) => { const t = [tr('buy', b.d[i - 60], 10, b.c[i - 60], 1), ...(sellAt ? [tr('sell', sellAt, 10, b.c[b.d.indexOf(sellAt)], 2)] : [])]; return behaviour(buildLedger(t), t, () => eb, () => 100, (_, s) => s, 'x'); };
  const kept = await run(null), sold = await run(b.d[i + 1]); const first = (x: typeof kept) => x.signals;
  assert.ok(first(kept).kept.n >= 1); assert.equal(first(kept).sold.n, 0); assert.equal(first(sold).kept.n, 0); assert.equal(first(sold).sold.n, 1);
  const all = [...kept.signals.worst, ...kept.signals.best].find((c) => c.date === sig.date); if (all) assert.ok(Math.abs(all.amount! - 10 * (b.c[i + 20] - b.c[i])) <= 1);
  // sold on session 10 after the signal: the amount stops there
  const mid = await run(b.d[i + 10]); const m = [...mid.signals.worst, ...mid.signals.best].find((c) => c.date === sig.date); if (m) assert.ok(Math.abs(m.amount! - 10 * (b.c[i + 10] - b.c[i])) <= 1);
  assert.equal(sold.hold.winners.n + sold.hold.losers.n, 1);
});
test('euro cost: each lot at its own rate; one unread day = no cost for that name', () => {
  const r = euroCosts([{ symbol: 'A', date: '2024-01-01', qty: 10, px: 90 }, { symbol: 'A', date: '2025-01-01', qty: 10, px: 100 }, { symbol: 'B', date: '1999-01-01', qty: 1, px: 1 }], (d) => (d === '2024-01-01' ? 90 : d === '2025-01-01' ? 100 : null), 110);
  assert.equal(r.by.A.costEur, 20); assert.ok(Math.abs(r.by.A.costEurToday - 1900 / 110) < 1e-9); assert.deepEqual(r.missing, ['B']); assert.equal(r.by.B, undefined);
});
test('document links: whole distinctive names with a stated tie only', () => {
  const names = new Map([['HAL', 'Hindustan Aeronautics Limited'], ['TITAN', 'Titan Company Limited'], ['ABC', 'Abcor Castings Ltd'], ['TATAP', 'Tata Power Company Limited']]);
  const by = { ABC: [{ line: 'We received orders worth ₹20 crore from Hindustan Aeronautics Limited for titan rings.', date: '2026-11-01' }, { line: 'Hindustan Aeronautics published its results.' }] };
  const l = docLinks(by, names, new Set(['HAL', 'TITAN'])); assert.equal(l.length, 1); assert.equal(l[0].other, 'ABC'); assert.equal(nameKey('Titan Limited'), null);
  assert.equal(nameKey('Tata Power Company Limited'), 'tata power');
  const k = docLinks({ HAL: [{ line: 'We signed an agreement with Airbus and our customers include NASA.' }, { line: 'Our customers rely on artificial intelligence.' }, { line: 'HAL won an order from the ministry.' }] }, names, new Set(['HAL'])); assert.deepEqual(k.map((x) => x.name).sort(), ['Airbus', 'NASA']);
});

test('zzz1420: a quoted sentence loses the SEC cover text and never ends inside a word', () => {
  assert.equal(quoteLine('EX-99.1 2 adea-ex99_1.htm EX-99.1 EX-99.1 Exhibit 99.1 FOR IMMEDIATE RELEASE ADEIA ANNOUNCES RESULTS Signed renewal with Google'), 'ADEIA ANNOUNCES RESULTS Signed renewal with Google');
  assert.equal(quoteLine('We supply BHEL.'), 'We supply BHEL.');
  assert.match(quoteLine('supply contract '.repeat(30)), /(supply|contract)…$/);
});
