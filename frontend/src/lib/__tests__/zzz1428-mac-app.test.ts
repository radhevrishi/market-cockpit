// zzz1428 — free Mac app features: home state, quick note, book alerts, resize curve, shortcuts, PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { briefingSections, bookTotals, compareDays, kasselDay, searchAnswers, type HomeState } from '../home-state';
import { addNoteLine, noteOf, quickNoteInput } from '../quick-note';
import { bookFacts, bookPush, dueUntil } from '../book-watch';
import { resizeCurve, addRisk, type RiskBasis } from '../home-risk';
import { deskShortcut, tickerFromHref } from '../desktop-keys';
import { buildBriefing, pdfText } from '../home-brief-pdf';

const now = Date.parse('2026-12-22T14:00:00Z');
const st = (o: Partial<HomeState> = {}): HomeState => ({ v: 1, at: '2026-12-22T12:00:00Z', day: '2026-12-22', scope: 'BOTH', pricesAt: { IN: now, US: null }, fxAsOf: null, actionsAt: null, total: 1100, shares: 1000, cash: 100, dayEur: -10, dayPct: -1, gainEur: 50, badDayEur: 20, bets: 4.8,
  riskTop: [{ m: 'IN', sym: 'AAA', riskPct: 12, weightPct: 5 }], positions: [{ sym: 'AAA', m: 'IN', eur: 600, day: -10 }, { sym: 'BBB', m: 'US', eur: 400, day: null }],
  actions: [{ m: 'IN', sym: 'AAA', kind: 'New sell signal', text: 'closed under ₹90', eur: 600, href: '/x' }], openSells: [], next: [{ m: 'US', sym: 'OLD', date: '2026-12-21' }, { m: 'US', sym: 'BBB', date: '2026-12-23' }], unpriced: [], gaps: [], ...o });

test('totals: last move is measured against the previous value of the names that have one', () => {
  const t = bookTotals([{ valueEur: 110, dayEur: 10, costEur: 90 }, { valueEur: 50, dayEur: null, costEur: null }], 40);
  assert.deepEqual([t.value, t.total, t.day, t.dayPct, t.gain], [160, 200, 10, 10, 20]);
});
test('the day is the Kassel date', () => assert.equal(kasselDay(new Date('2026-12-22T23:30:00Z')), '2026-12-23'));
test('compare days: a name without a price on one day is not a buy or a sale', () => {
  const b = st({ total: 1500, positions: [{ sym: 'AAA', m: 'IN', eur: 650, day: 0 }, { sym: 'CCC', m: 'IN', eur: 300, day: 0 }], unpriced: ['BBB'] });
  const d = compareDays(st(), b);
  assert.equal(d.total, 400); assert.deepEqual(d.changes.map((c) => [c.sym, c.kind, c.eur]), [['CCC', 'new', 300], ['AAA', 'moved', 50]]);
});
test('⌘K answers: clear questions only, past results left out, age said', () => {
  assert.equal(searchAnswers(st(), 'riskiest position', now)[0].label, 'Riskiest: AAA');
  assert.deepEqual(searchAnswers(st(), 'next results', now).map((a) => a.label), ['Next results: BBB']);
  assert.match(searchAnswers(st(), 'needs me', now)[0].detail, /2 h ago/);
  for (const q of ['port', 'results', 'resu', 'total', 'today', 'INFY', 'risk']) assert.equal(searchAnswers(st(), q, now).length, 0, q);
  assert.match(searchAnswers(st({ actions: [], gaps: ['x'] }), 'what needs me', now)[0].label, /incomplete/);
});
test('quick note goes on top, keeps the old note, the status and the reason; a full note is refused', () => {
  const map: any = { AAA: { symbol: 'AAA', market: 'IN', status: 'BUY', reason: 'why', date: '2026-01-01', chartNote: 'old' } };
  const r = quickNoteInput(map, 'nse:aaa', 'IN', ' new line ', new Date('2026-12-22T14:05:00Z'));
  assert.ok(r.error === undefined); assert.equal(r.input.chartNote, '22 Dec 2026, 15:05: new line\nold'); assert.equal(r.input.status, 'BUY'); assert.equal(r.input.reason, 'why'); assert.equal(r.input.date, '2026-01-01');
  assert.equal(noteOf(map, 'AAA', 'US'), '');
  assert.equal(addNoteLine('x'.repeat(3995), 'hello', new Date()), null);
  assert.ok(quickNoteInput(map, '', 'IN', 'x').error); assert.ok(quickNoteInput(map, 'A', 'IN', ' ').error);
  const legacy = quickNoteInput({}, '3IINFOLTD', 'IN', 'n', new Date(), { note: 'browser note', rejected: true } as any);
  assert.ok(legacy.error === undefined); assert.match(legacy.input.chartNote!, /browser note$/); assert.equal(legacy.input.status, 'REJECTED');
});
test('book alerts: new sell signals and results by the next session; old signals and warnings stay quiet', () => {
  assert.equal(dueUntil('2026-12-22'), '2026-12-23'); assert.equal(dueUntil('2026-12-25'), '2026-12-28'); assert.equal(dueUntil('2026-12-26'), '2026-12-28');
  const x = { m: 'IN' as const, today: '2026-12-22', exits: { NEW: { status: 'EXIT', sessionsSinceExit: 0, exit: { date: '2026-12-22', level: 90 }, refValue: 100 }, OLD: { status: 'EXIT', sessionsSinceExit: 40, exit: { date: '2026-10-01', level: 1 } }, WARN: { status: 'TOUCHED' } },
    due: [{ sym: 'D', date: '2026-12-23' }, { sym: 'LATE', date: '2026-12-29' }], results: [{ sym: 'R', date: '2026-12-21', grade: 'STRONG', sales: 20, profit: 30 }] };
  assert.deepEqual(bookFacts(x, 'urgent').map((f) => f.sym), ['NEW', 'D']); assert.deepEqual(bookFacts(x, 'all').map((f) => f.sym), ['NEW', 'D', 'R']); assert.equal(bookFacts(x, 'off').length, 0);
  const one = bookPush(bookFacts(x, 'urgent').slice(0, 1))!; assert.equal(one.title, 'Sell signal: NEW'); assert.match(one.body, /₹90 on Tue/); assert.equal(one.url, '/command-center?symbol=NEW&market=IN');
  const two = bookPush(bookFacts(x, 'urgent'))!; assert.equal(two.url, '/?show=actions'); assert.match(two.title, /2 things on your India book/); assert.equal(bookPush([]), null);
});
test('resize: 100% is today; buying more equals the "test a buy" answer; selling the risky name lowers the loss', () => {
  const n = 120, cal = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10));
  const w = (i: number, k: number) => Math.sin(i * k) * 0.02, A = cal.map((_, i) => w(i, 1.7) * 2), B = cal.map((_, i) => w(i, 2.9) / 4);
  const b: RiskBasis = { cal, R: cal.map((_, i) => 0.5 * A[i] + 0.5 * B[i]), covered: 1000, rows: [{ key: 'A', market: 'IN', valueEur: 500, r: A }, { key: 'B', market: 'IN', valueEur: 500, r: B }], fx: { IN: new Map(cal.map((d) => [d, 0])), US: new Map() } };
  const r = resizeCurve(b, 'A', 'IN')!; const at = (p: number) => r.curve.find((c) => c.pct === p)!.eur;
  assert.equal(r.curve.length, 41); assert.ok(Math.abs(at(100) - r.baseEur) < 1e-9); assert.ok(at(0) < at(50) && at(50) < at(100) && at(100) < at(200));
  let c = 100; const hist = { d: cal, c: cal.map((_, i) => (c = i ? c * (1 + A[i]) : c)) };
  const base = resizeCurve({ ...b, cal: cal.slice(1), R: b.R.slice(1), rows: b.rows.map((x) => ({ ...x, r: x.r.slice(1) })) }, 'A', 'IN')!;
  const add = addRisk({ ...b }, { key: 'A', market: 'IN', hist }, 500);
  assert.ok(Math.abs(add.addEur! - (base.curve.find((q) => q.pct === 200)!.eur - base.baseEur)) < 1e-6);
  assert.equal(resizeCurve(b, 'A', 'US'), null);
});
test('keys N and G, not while typing or with ⌘; dragged links give the ticker', () => {
  const k = (key: string, o = {}) => ({ key, code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o }), o = { mac: true, standalone: false, typing: false };
  assert.deepEqual(deskShortcut(k('n'), o), { kind: 'note' }); assert.deepEqual(deskShortcut(k('g'), o), { kind: 'glance' });
  assert.equal(deskShortcut(k('n'), { ...o, typing: true }), null); assert.equal(deskShortcut(k('n', { metaKey: true }), o), null);
  assert.equal(tickerFromHref('/command-center?symbol=3IINFOLTD&market=IN'), '3IINFOLTD'); assert.equal(tickerFromHref('/stock-sheet?ticker=INFY.NS'), 'INFY'); assert.equal(tickerFromHref('/exit-rules'), null);
});
test('briefing: every figure has its time, gaps are printed, the PDF is built', async () => {
  const s = st({ gaps: ['US results not read'], unpriced: ['ZZZ'] }), secs = briefingSections(s);
  assert.match(secs[0].note!, /India prices Tue/); assert.deepEqual(secs[secs.length - 1].rows, [['US results not read'], ['No price: ZZZ']]);
  assert.equal(pdfText('−₹90 → “x” 🚨€5'), '-Rs 90 to "x" €5');
  const d = await buildBriefing(s); assert.ok(d.getNumberOfPages() >= 1 && d.output().startsWith('%PDF'));
});
