// zzz1490 — Multibagger Bets: unknown never passes and never fails, one "no" decides, a tick cannot turn a "no", the pivot is marked before the breakout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answer, growthFor, namesEvent, order, stageOfLadder, sum, waitFor, withMarks, type BetIn } from '../bets';
import { baseAt, emaOf, readChart, stopBefore, type ChartRead, type DayBar } from '../bets-chart';

const good = { t: 'ABC', n: 'Abc', ind: 'Machinery', mc: 5000, px: 110, revQYoY: 32, revTTMYoY: 28, epsQYoY: 45, epsTTMYoY: 38, roceTTM: 24, roceFY: 21, roceP: 20, cp3: 0.95, de: 0.2, fsc: 88, pe: 30, opmTTM: 19, opmFY: 16, plg: 0, q: 'Q2 FY27' };
const chart = { d: '2026-12-28', c: 110, ema50: 100, ema200: 90, rise50: true, rise200: true, rel: 4, ext: 22, trend: 'yes', trendMiss: [], base: { id: 'cup', name: 'Cup', pivot: 109, depth: 18, weeks: 12, marked: '2026-12-20' }, dry: 0.7, sell: 0.8, supply: null, heavyBreak: null, tested200: false,
  setup: 'BREAKOUT', sig: { d: '2026-12-28', volX: 2, close: 90, score: 80, ok: true, miss: [] }, toPivot: 0.9, entry: { from: 109, to: 112.27, trigger: 109, stop: 103, risk: 5.5, size: 9.1 }, baseState: 'yes', buy: 'yes', buyWhy: 'ok', line: { ema: 200, v: 90, pct: 22 } } as unknown as ChartRead;
const mk = (r: Record<string, unknown> = {}, x: Partial<BetIn> = {}): BetIn => ({ m: 'IN', r: { ...good, ...r }, book: { tier: 'STRONG', q: 'Q2 FY27', fd: '2026-11-01' }, theme: null, event: null, raise: null, guide: null, ladder: null, plant: null, cyclical: false, chart, ...x });
const s = (b: ReturnType<typeof answer>, id: string) => b.qs.find((q) => q.id === id)!.s;

test('company and chart right = every rule met', () => { const b = answer(mk()); assert.equal(b.co, 'pass'); assert.equal(b.g, 'buy'); assert.equal(b.core, 4); assert.equal(b.qs.length, 10); });
test('a missing figure is not known: neither a pass nor a fail', () => {
  const b = answer(mk({ cp3: null })); assert.equal(s(b, 'cash'), 'part'); assert.equal(b.co, 'open'); assert.equal(b.g, 'proof');
  assert.equal(s(b, 'edge'), '?'); assert.equal(s(answer(mk({}, { chart: null })), 'trend'), '?');
  assert.equal(sum([]), '?'); assert.equal(sum([{ s: 'yes', t: '' }, { s: '?', t: '' }]), 'part'); assert.equal(sum([{ s: 'no', t: '' }, { s: 'yes', t: '' }]), 'no');
});
test('his limits', () => {
  assert.equal(s(answer(mk({ fsc: 71 })), 'trust'), 'part'); assert.equal(s(answer(mk({ fsc: 60 })), 'trust'), 'no');
  assert.equal(s(answer(mk({ cp3: 0.79 })), 'cash'), 'part'); assert.equal(s(answer(mk({ roceTTM: 17.9 })), 'cash'), 'part'); assert.equal(s(answer(mk({ de: 0.75 })), 'cash'), 'part');
  assert.equal(s(answer(mk({}, { guide: { metric: 'PAT', period: 'FY27', text: '20%', low: 20, date: null, url: null } })), 'triple'), 'part');
  const ev = (pct: number | null, official = true, check = false) => s(answer(mk({}, { event: { d: '2026-12-01', head: 'Order', big: false, pct, official, check, url: null } })), 'edge');
  assert.equal(ev(25), 'yes'); assert.equal(ev(24), 'part'); assert.equal(ev(40, false), 'part'); assert.equal(ev(40, true, true), 'part');
});
test('chart right, company fails = leave alone; chart wrong = watch', () => {
  assert.equal(answer(mk({ epsQYoY: -10 })).g, 'ignore');
  const w = answer(mk({}, { chart: { ...chart, buy: 'part', buyWhy: 'Wait for a close above 109.' } as ChartRead })); assert.equal(w.g, 'watch'); assert.match(waitFor(w), /109/);
  assert.ok(order(answer(mk()), answer(mk({ cp3: null }))) < 0);
});
test('growth: guidance first, else the pace, where profit may outrun sales only by half', () => {
  assert.deepEqual(growthFor({ guide: null }, 20, 90), { v: 30, src: 'pace' }); assert.deepEqual(growthFor({ guide: null }, 20, 15), { v: 15, src: 'pace' }); assert.equal(growthFor({ guide: null }, null, 40), null);
  const b = answer(mk({ pe: 40 }, { guide: { metric: 'EPS', period: 'FY27', text: '25%', low: 25, date: null, url: null } })); assert.deepEqual(b.mult, { same: 3.1, stress: 1.9 });   // 1.25^5 × 25 ÷ 40 = 1.91, his own example
});
test('a tick settles an open question only', () => {
  const b = answer(mk({ opmTTM: 10 })); assert.equal(s(b, 'change'), 'no'); const t = withMarks(b, { ok: ['change', 'edge', 'cash', 'break'], at: '' });
  assert.equal(s(t, 'change'), 'no'); assert.equal(s(t, 'edge'), 'yes'); assert.equal(t.g, b.g); assert.equal(t.yes, b.yes + 1);
});
test('stages', () => { assert.deepEqual([0, 1, 4, 6, 8, 10].map(stageOfLadder), [null, 2, 3, 4, 5, 6]); });

// a riser, a 9-week flat base, then a breakout
const bars = (last: Partial<DayBar>[] = []): DayBar[] => {
  const out: DayBar[] = []; let t = Date.parse('2025-06-02T00:00:00Z');
  const add = (c: number, v: number, hi = c * 1.006, lo = c * 0.994) => { while (new Date(t).getUTCDay() % 6 === 0) t += 86_400_000; out.push({ d: new Date(t).toISOString().slice(0, 10), o: c, h: hi, l: lo, c, v }); t += 86_400_000; };
  for (let i = 0; i < 260; i++) add(50 * 1.0027 ** i, 1000);
  const top = out[out.length - 1].c; for (let i = 0; i < 45; i++) add(top * (0.97 + 0.02 * Math.sin(i / 4)), i > 30 ? 500 : 900);
  for (const x of last) { add(top, 1000); Object.assign(out[out.length - 1], x); }
  return out;
};
test('chart: a breakout counts only against a pivot marked earlier, and a weak day does not confirm it', () => {
  const quiet = bars(), b0 = baseAt(quiet, quiet.length - 1); assert.ok(b0, 'the base is found'); assert.ok(b0.pivot > quiet[quiet.length - 1].c);
  const flat = new Map(quiet.map((x) => [x.d, 100])), r0 = readChart(quiet, flat, 'US')!; assert.equal(r0.setup, 'FORMING'); assert.equal(r0.buy, 'part');
  const c = b0.pivot * 1.015, up = bars([{ o: b0.pivot * 0.99, l: b0.pivot * 0.985, h: c * 1.001, c, v: 700 }]), r1 = readChart(up, new Map(up.map((x) => [x.d, 100])), 'US')!;
  assert.equal(r1.setup, 'BREAKOUT'); assert.ok(r1.base!.marked < r1.d); assert.equal(r1.buy, 'part'); assert.match(r1.buyWhy, /volume/);
  assert.equal(r1.entry!.stop, Math.round(stopBefore(up, up.length - 1) * 100) / 100);
});
test('chart: too little history is no answer; the average starts from its first full window', () => {
  assert.equal(readChart(bars().slice(-200), new Map(), 'US'), null); const e = emaOf([1, 2, 3, 4], 3); assert.ok(Number.isNaN(e[1])); assert.equal(e[2], 2); assert.equal(e[3], 3);
});
test('the test figures on the page are the stored ones', () => {
  const p = JSON.parse(readFileSync(new URL('../../data/bets-proof.json', import.meta.url), 'utf8')), n = (id: string) => ['IN', 'US'].reduce((a, m) => a + p.markets[m].steps.find((x: any) => x.id === id).n, 0);
  const page = readFileSync(new URL('../../components/bets/BetsBoard.tsx', import.meta.url), 'utf8'); assert.ok(page.includes(`${n('all')} of ${n('any').toLocaleString('en-US')} breakouts`));
});
test('zzz1491: a results headline or a letterhead is not a catalyst', () => {
  for (const t of ['Revenue $197.1M vs $143.4M a year ago (+37.5%) · Net income $63.32M', 'Arrow Electronics Reports Record Quarterly Revenue and EPS --Total Revenue', 'Cognex Reports Third Quarter 2026 Results', 'ISO 14001:2015 and 45001:2018 certified company) CIN:L85110KA1954PLC000759', 'Board approved Q2 FY27 results, appointed Rajdeep Tripathy as VP-HR, and noted 5 MW solar plant commissioning.', 'CORONA Remedies reports Q2FY27 unaudited results: Revenue ₹441.2 Cr']) assert.equal(namesEvent(t), false, t);
  for (const t of ['Powell was awarded two mega (5) orders during the fiscal fourth quarter, one in the LNG end market amounting to approximately $250 million', 'Inauguration of NdFeB Permanent Magnet Manufacturing Facility', 'Clearance for Capacity Expansion', 'commenced commercial operations within committed timeline at Bhuj', 'During this quarter, the Company has successfully bagged new orders from reputed Companies']) assert.equal(namesEvent(t), true, t);
});
