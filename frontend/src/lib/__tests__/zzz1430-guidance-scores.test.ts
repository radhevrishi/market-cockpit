import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitPeers, peerValue, type PeerRow } from '../gu-peer-value';
import { guidedYear, guideGrowth } from '../gu-guide-growth';
import { overallScore } from '../gu-overall';
import { requiredRemaining } from '../gu-opportunity';
import { completeFacts, type SkyFacts } from '../gu-skygold-facts';
import { scoreAll } from '../gu-score-bundle';
import { buildFocusList } from '../gu-focus';
import { boardEvent, focusEvents } from '../guidance-board/to-events';
import { orderByScore } from '../guidance-board/scores';
import type { GbRow } from '../guidance-board/types';

const peers = (n = 400): PeerRow[] => Array.from({ length: n }, (_, i) => { const nm = (i % 30) - 5, g = (i % 41) - 10, op = nm + 4; return { t: `P${i}`, mc: 500 + i * 10, ps: Math.exp(0.4 + 0.05 * Math.max(nm, 0) + 0.015 * g + ((i * 7) % 11 - 5) * 0.03), nmTTM: nm, opmTTM: op, revTTMYoY: g, revAYoY: g, sec: i % 2 ? 'Tech' : 'Health', ind: 'X' }; });
test('peer value: a company at half the price of its peers reads as below them, a lender gets none, a thin market gets no line', () => {
  const m = fitPeers('US', peers()); assert.ok(m && m.r2 > 0.9);
  const at = (f: number, x: Partial<PeerRow> = {}) => peerValue(m, { ...peers()[100], t: 'Z', ps: Math.exp(0.4 + 0.05 * 5 + 0.015 * 8) * f, nmTTM: 5, opmTTM: 9, revTTMYoY: 8, revAYoY: 8, ...x })!;
  assert.ok(Math.abs(at(1).gapPct) < 12); assert.ok(at(0.5).gapPct > 60 && at(2).gapPct < -40); assert.ok(at(1).lowPct < at(1).gapPct && at(1).highPct > at(1).gapPct);
  assert.equal(peerValue(m, { ...peers()[100], ind: 'Regional banks' }), null); assert.equal(fitPeers('US', peers(120)), null);
});
const facts = (x: Partial<SkyFacts> = {}): SkyFacts => ({ market: 'US', years: { labels: ['Dec 2024', 'Dec 2025'], sales: [80, 100], pat: [4, 8], op: [6, 11] }, fyEndMonth: 12, salesTtm: 118, price: 10, mcap: 500, ...x } as unknown as SkyFacts);
const row = (x: Partial<GbRow> = {}): GbRow => ({ id: 'e1', m: 'US', t: 'AAA', n: 'Aaa Inc', d: '2026-11-05', k: 'RAISE', head: 0, also: [], fl: [], ch: [{ m: 'REVENUE', name: 'Sales', per: 'FY2026', b: [120, 124], a: [130, 134], cur: '$', u: 'M', pct: false, d: 8.2, e: 8.2 }], src: { n: '8-K', u: null, ty: '8-K' }, ...x } as unknown as GbRow);
const focus = (r: GbRow) => buildFocusList(null, [boardEvent(r)], new Date('2026-11-06'), 9)[0];
test('a raise in dollars gets its growth from the last full year; quarters, margins and one part of the business do not', () => {
  assert.deepEqual([guidedYear('FY27'), guidedYear('CY2026'), guidedYear('Q4 FY26'), guidedYear('FY26-28')], [2027, 2026, null, null]);
  const g = guideGrowth(focus(row()), facts()); assert.equal(g?.growthPct, 32); assert.equal(g?.derived, true);
  const rate = (text: string[]) => guideGrowth(focus(row({ text, ch: [{ m: 'REVENUE_GROWTH', name: 'Sales growth', per: 'FY2026', b: [30, 34], a: [41, 45], cur: '', u: '%', pct: true, d: 11, e: null }] } as unknown as GbRow)), facts());
  assert.equal(rate(['We now expect revenue growth of 41% to 45%'])?.growthPct, 43);
  assert.equal(rate(['We now expect rental revenue growth of 41% to 45%']), null); assert.equal(rate(['Same-store sales growth of 41% to 45%']), null);
});
test('a raise in the board reaches the Focus list once, a replaced raise does not, a row to check does not', () => {
  const win = [{ guidance_event_id: 'e1' }, { guidance_event_id: 'w', market: 'US', ticker: 'AAA', announcement_date: '2026-11-05' }, { guidance_event_id: 'n', market: 'US', ticker: 'NEW', announcement_date: '2026-11-06' }] as never[];
  const out = focusEvents([row(), row({ id: 'old', d: '2026-10-01', newer: '2026-11-05' } as Partial<GbRow>), row({ id: 'u', t: 'UNS', k: 'UNSURE' }), row({ id: 'c', t: 'CUT', k: 'CUT' })], win);
  assert.deepEqual(out.map((e) => e.guidance_event_id), ['e1', 'c', 'n']); assert.equal(focusEvents([], win).length, 3);
});
test('delivery: a company whose last quarter already does what is left is not called behind', () => {
  const q = (last: number) => facts({ salesTtm: 130, quarters: { labels: ['Mar 2025', 'Jun 2025', 'Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026'], sales: [18, 19, 21, 22, 24, 38, last], pat: [1, 1, 1, 1, 1, 2, 3], op: [] }, years: { labels: ['Dec 2024', 'Dec 2025'], sales: [70, 80], pat: [4, 8], op: [6, 11] } } as never);
  const r = { ...focus(row()), growthPct: 118, growthTrust: 'verified', growthMetric: 'REVENUE', growthMetrics: ['REVENUE'], growthPeriod: 'FY2026', growthCohort: 'ANNUAL' } as never;
  const a = requiredRemaining(r, q(58)), b = requiredRemaining(r, q(20));
  if (a.computed) { assert.equal(a.far, false); assert.ok(a.runRate! <= 1.1); }
  if (b.computed) assert.ok(b.runRate! > 1.1);
  assert.ok(a.computed && b.computed, `${a.reason} ${b.reason}`);
});
test('overall: the stated weights, known parts only, at least two', () => {
  assert.equal(overallScore(80, 60, null)?.score, Math.round((80 * 0.4 + 60 * 0.35) / 0.75)); assert.equal(overallScore(80, null, null), null);
});
test('US figures the page source leaves empty come from the screener row, and a pledge or weak accounts are carried', () => {
  const f = completeFacts(facts({ debtToEquity: null, pe: null } as never), { t: 'AAA', de: 0.4, pe: 21, revTTMYoY: 30, fsc: 35 }, null);
  assert.equal(f.debtToEquity, 0.4); assert.equal(f.pe, 21); assert.equal(f.accounts, 35);
});
test('one calculation: board and Focus read the same object; order is highest first, unknown last', () => {
  const now = new Date('2026-11-06'), r = focus(row()), a = scoreAll(r, facts(), { now }), b = scoreAll(r, facts(), { now });
  assert.deepEqual([a.sky.score, a.mb.score, a.opp.score, a.dec.decision, a.dec.conviction], [b.sky.score, b.mb.score, b.opp.score, b.dec.decision, b.dec.conviction]);
  const m = new Map([['US:AAA', { ...a, overall: { score: 50, parts: [] } }], ['US:BBB', { ...a, overall: { score: 70, parts: [] } }]]), rows = [row(), row({ id: 'x', t: 'XXX' }), row({ id: 'b', t: 'BBB' })];
  assert.deepEqual(orderByScore(rows, m, 'overall').map((x) => x.t), ['BBB', 'AAA', 'XXX']); assert.deepEqual(orderByScore(rows, m, 'overall', 60).map((x) => x.t), ['BBB']);
  const page = readFileSync('src/app/(dashboard)/guidance-upgrades/page.tsx', 'utf8'); assert.match(page, /onScores=\{onScores\}/); assert.match(page, /scores=\{board\.map\}/);
});
