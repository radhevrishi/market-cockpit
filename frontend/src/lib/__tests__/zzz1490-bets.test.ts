// zzz1490 — Multibagger Bets: unknown never passes and never fails, one "no" decides, a tick cannot turn a "no", the pivot is marked before the breakout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answer, growthFor, isClose, missing, order, stageOfLadder, sum, waitFor, withMarks, type BetIn } from '../bets';
import { catFull, catName, catOf, catWhen, type Cat } from '../bets-catalyst';
import { chanceKey, chanceOf, chanceStudy } from '../bets-chance';
import { baseAt, emaOf, readChart, stopBefore, type ChartRead, type DayBar } from '../bets-chart';

const good = { t: 'ABC', n: 'Abc', ind: 'Machinery', mc: 5000, px: 110, revQYoY: 32, revTTMYoY: 28, epsQYoY: 45, epsTTMYoY: 38, roceTTM: 24, roceFY: 21, roceP: 20, cp3: 0.95, de: 0.2, fsc: 88, pe: 30, opmTTM: 19, opmFY: 16, plg: 0, q: 'Q2 FY27' };
const chart = { d: '2026-12-28', c: 110, ema50: 100, ema200: 90, rise50: true, rise200: true, rel: 4, ext: 22, trend: 'yes', trendMiss: [], base: { id: 'cup', name: 'Cup', pivot: 109, depth: 18, weeks: 12, marked: '2026-12-20' }, dry: 0.7, sell: 0.8, supply: null, heavyBreak: null, tested200: false,
  setup: 'BREAKOUT', sig: { d: '2026-12-28', volX: 2, close: 90, score: 80, ok: true, miss: [] }, toPivot: 0.9, entry: { from: 109, to: 112.27, trigger: 109, stop: 103, risk: 5.5, size: 9.1 }, baseState: 'yes', buy: 'yes', buyWhy: 'ok', line: { ema: 200, v: 90, pct: 22 } } as unknown as ChartRead;
const mk = (r: Record<string, unknown> = {}, x: Partial<BetIn> = {}): BetIn => ({ m: 'IN', r: { ...good, ...r }, book: { tier: 'STRONG', q: 'Q2 FY27', fd: '2026-11-01' }, theme: null, cats: [], looked: [], read: false, raise: null, guide: null, ladder: null, plant: null, cyclical: false, chart, ...x });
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
  assert.equal(r1.entry!.stop, Math.round(stopBefore(up, up.length - 1)! * 100) / 100);
});
test('chart: too little history is no answer; the average starts from its first full window', () => {
  assert.equal(readChart(bars().slice(-200), new Map(), 'US'), null); const e = emaOf([1, 2, 3, 4], 3); assert.ok(Number.isNaN(e[1])); assert.equal(e[2], 2); assert.equal(e[3], 3);
});
test('the test figures on the page are the stored ones', () => {
  const p = JSON.parse(readFileSync(new URL('../../data/bets-proof.json', import.meta.url), 'utf8')), n = (id: string) => ['IN', 'US'].reduce((a, m) => a + p.markets[m].steps.find((x: any) => x.id === id).n, 0);
  const page = readFileSync(new URL('../../components/bets/BetsBoard.tsx', import.meta.url), 'utf8'); assert.ok(page.includes(`${n('all')} of ${n('any').toLocaleString('en-US')} breakouts`));
});
const cat = (x: Partial<Cat> = {}): Cat => ({ k: 'ORDER', t: 'Order for transformers', d: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10), done: true, pct: 30, of: 'yearly sales', amt: null, src: 'exchange filing', url: null, own: true, ...x });
test('catalyst: large, done and from the company itself = yes; anything else found = partly; nothing found says where we looked', () => {
  const e = (c: Cat[]) => s(answer(mk({}, { cats: c })), 'edge');
  assert.equal(e([cat()]), 'yes'); assert.equal(e([cat({ pct: 24 })]), 'part'); assert.equal(e([cat({ own: false })]), 'part'); assert.equal(e([cat({ done: false })]), 'part'); assert.equal(e([]), '?');
  assert.match(answer(mk({}, { cats: [], read: true, looked: ['exchange filings', 'guidance changes'] })).qs[1].lines[0].t, /No qualifying match.*exchange filings, guidance changes/);
});
test('zzz1491: a results headline or a letterhead is not a catalyst', () => {
  const c = (t: string) => catOf({ text: t, d: '2026-12-01', src: 'exchange filing', url: null, own: true }, 'IN', 1000, 5000);
  for (const t of ['Revenue $197.1M vs $143.4M a year ago (+37.5%) · Net income $63.32M', 'Cognex Reports Third Quarter 2026 Results', 'ISO 14001:2015 and 45001:2018 certified company) CIN:L85110KA1954PLC000759', 'CORONA Remedies reports Q2FY27 unaudited results: Revenue ₹441.2 Cr']) assert.equal(c(t), null, t);
  assert.equal(c('Company has secured an order worth ₹300 Cr from Power Grid for transformers')?.pct, 30);
});
test('zzz1492: profit from a tiny year before is not evidence, sales decide', () => {
  const b = answer(mk({ epsQYoY: 1309 })); assert.equal(b.fig.low, true); assert.equal(s(b, 'growth'), 'yes'); assert.match(b.qs[2].lines[1].t, /very small profit/);
  assert.equal(s(answer(mk({ epsQYoY: 1309, revQYoY: 9 })), 'growth'), 'part'); assert.equal(answer(mk({ epsQYoY: 90 })).fig.low, false);
});
test('zzz1492: tailwind is measured, two of three; a weak industry never fails a company', () => {
  const th = (x: object) => ({ name: 'Machinery', structural: false, flow: false, x3: -4, g: 14, gAll: 14, label: 'Machinery', ...x }), a = (x: object) => answer(mk({}, { theme: th(x) }));
  assert.equal(s(a({}), 'theme'), 'part'); assert.equal(s(a({ g: 20, flow: true, x3: 5 }), 'theme'), 'yes'); assert.equal(s(a({ structural: true, flow: true, x3: 5 }), 'theme'), 'yes'); assert.equal(s(a({ g: 20, flow: true }), 'theme'), 'part', 'a group behind the index does not count');
  const w = a({ g: 2 }); assert.equal(s(w, 'theme'), 'no'); assert.equal(w.co, 'pass');
});
test('zzz1492: change is read from the figures', () => {
  assert.equal(s(answer(mk()), 'change'), 'yes'); assert.equal(s(answer(mk({ jcMarginStep: -4 })), 'change'), 'no'); assert.equal(s(answer(mk({ jcMarginStep: 0.2 })), 'change'), 'part');
});
test('zzz1492: a signal first, then the higher chance; a dead base is never "close"', () => {
  const c = (x: object) => answer(mk({}, { chart: { ...chart, buy: 'part', ...x } as ChartRead })), near = c({ setup: 'FORMING', toPivot: -2 }), far = c({ setup: 'FORMING', toPivot: -9 }), gone = c({ setup: 'MISSED', toPivot: 22, baseState: 'no', buy: 'no', buyWhy: 'This entry is gone: wait for a new base.' });
  assert.ok(near.chance!.p20 > far.chance!.p20); assert.ok(order(near, far) < 0); assert.ok(order(answer(mk()), near) < 0);
  assert.equal(isClose(near, 'IN'), true); assert.equal(isClose(gone, 'IN'), false); assert.match(waitFor(gone), /new base/);
  assert.match(waitFor(c({ heavyBreak: '2026-12-15' })), /15 Dec.*new base/); assert.ok(missing(near).includes('Entry') || missing(near).length > 0);
});
test('zzz1492: the chance on the page is the measured one', () => {
  for (const m of ['IN', 'US'] as const) { const x = chanceStudy(m)!; assert.ok(x.shares > 300); assert.ok(x.after['60'].n >= 90);   // zzz1503c: the signal asks for buyers on the test day, so there are fewer cases
    }
  assert.equal(chanceKey('yes', 'FORMING', -2, false), 'yes|near'); assert.equal(chanceKey('yes', 'FORMING', -2, true), 'yes|heavy'); assert.equal(chanceOf('IN', null), null);
});

test('zzz1493: talk, accounting and buybacks are no catalyst; orders told in a call are', async () => {
  const { catOf, paperLines, catsOf } = await import('../bets-catalyst');
  const r = (text: string, m: 'IN' | 'US' = 'IN', src = 'earnings call') => catOf({ text, d: null, src, url: null, own: true }, m, 1000, 5000, Date.parse('2026-12-29'));
  for (const t of ['We can double our capacity in the same shed to 20 MT', 'You -- we have received the first order, right?', 'The company commissioned a dedicated aerospace facility in January 2025', 'We may be doubling the capacity to 200 MT in FY28', 'In 2020 we acquired our first plant with 500 units']) assert.equal(r(t), null, t);
  for (const t of ['The board approved a $150 million increase to its existing stock repurchase program to acquire shares', 'The facility increases the borrowing capacity from $600 million to $900 million', 'The increase was driven by costs related to the acquisition of Copra']) assert.equal(r(t, 'US', 'SEC press release'), null, t);
  const o = r('Recently, the company has received single largest order inflow of Rs. 504 Cr for the kaiga 5 & 6 projects')!; assert.equal(o.k, 'ORDER'); assert.equal(o.done, true); assert.equal(o.pct, 50); assert.equal(o.amt, '₹504 Cr');
  assert.equal(r('Received orders worth Rs. 600 crore to be executed over 3 years')!.pct, 20);
  assert.equal(r('The Company has won new orders with a lifetime value of INR 1,000 crore from an EV maker')!.pct, null);
  const p = r('At Dewas, annual forging capacity is planned to increase from 3,000 tonnes to 5,000 tonnes by Q1 FY28')!; assert.equal(p.done, false); assert.equal(p.pct, 67);
  assert.equal(r('Commencement of commercial production at the new unit in Pune')!.done, true);
  assert.equal(catsOf([o, { ...o, t: 'Another wording about reactors altogether' }], Date.parse('2026-12-29')).length, 1);
  assert.ok(paperLines('Slide words without any stop '.repeat(20) + 'The company has received Rs. 45 Cr of orders from SLB for data centre parts • next')[0].includes('₹45 Cr of orders'));
});

test('zzz1494: a stated size is a deal or an order, never a price per share, a duration or a turnover', () => {
  const at = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), x = (text: string, src = 'exchange filing', own = false) => catOf({ text, d: at, src, url: null, own } as any, 'IN', null, 1000);
  assert.match(x('Acquires 24.75 lakh SSWPL shares at ₹74.47, ₹18.43 Cr')!.amt ?? '', /18/);
  assert.equal(x('Secured via long-term contracts/partnerships with airport operators 8.41 years Contract Remaining', 'investor presentation Nov 2026', true), null);
  assert.equal(x('It is a good quality asset that we propose to acquire with topline of more than ₹25 crore', 'earnings call Nov 2026', true), null);
  const v = x('H1 FY27 revenue ₹1,142.6 Cr (+35%), PAT ₹185.7 Cr (+85%), 350 Cr capacity expansion')!; assert.match(v.amt ?? '', /350/); assert.equal(v.done, false);
});
test('zzz1494: several orders of a period are named as a total and never a full yes', () => {
  const c = catOf({ text: 'We secured record Q2 order inflows of ₹2,111 crores, up 70% year-on-year, taking H1 order inflows to ₹3,786 crores, up 18%', d: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), src: 'earnings call Nov 2026', url: null, own: true } as any, 'IN', null, 9000)!;
  assert.equal(c.sum, true); assert.equal(catFull(c, Date.now()), false); assert.equal(catName(c), 'Orders in the period'); assert.match(catWhen(c), /earnings call/);
});
test('zzz1494: a breakout that fell back just under the pivot and one that fell far are different states', () => {
  assert.equal(chanceKey('yes', 'FAILED', -2, false), 'yes|back'); assert.equal(chanceKey('yes', 'FAILED', -6, false), 'yes|fell'); assert.equal(chanceKey('yes', 'MISSED', 12, false), 'yes|gone');
});
test('zzz1494: an order over several years is compared with one year of sales', () => {
  const d = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10), x = (text: string, sales: number) => catOf({ text, d, src: 'exchange filing', url: null, own: true }, 'IN', sales, 9000)!;
  const h = x('Happy Forgings gets global OEM mandate for heavy forged components; OEM invests ₹31 Cr; ~₹500–550 Cr cumulative order (CY2028–2033).', 1765);
  assert.equal(h.pct, 5.2); assert.equal(catFull(h, Date.now()), false);
  const o = x('Olectra arm Evey gets BMTC LOA for 700 electric buses; ~₹800 Cr supply order, 20-month delivery.', 2580); assert.equal(o.pct, 19);
});
test('zzz1494: talk about an order book, collections or costs is no event; a finished takeover is', () => {
  const x = (text: string, src = 'earnings call') => catOf({ text, d: '2026-11-01', src, url: null, own: true }, 'IN', 1000, 9000, Date.parse('2026-12-29'));
  assert.equal(x('We have secured some ₹80 crores of business out of this ₹950 crores order books'), null);
  assert.equal(x('The machinery costs increased by about 25% with the capacity'), null);
  assert.equal(x('We added 116 new contracts and collections were the highest at ₹4,285 Cr')!.pct, null);
  assert.equal(x('The acquisition of Owen Springs Limited, approved by the Board on 24 July 2026, was completed on 1 September 2026.', 'investor presentation')!.done, true);
});

