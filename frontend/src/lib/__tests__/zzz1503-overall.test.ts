import { test } from 'node:test';
import assert from 'node:assert/strict';
import { above200, BETS_V, flowWords, levelsOf, type Bet } from '../bets';
import { catOf, type Raw } from '../bets-catalyst';
import { fiveYears } from '../decision-review';
import { bodyOf, checked, mustSay, packs, noticesOf, packText, verifyOverall } from '../bets-overall';

const own = (text: string): Raw => ({ text, d: '2026-11-10', src: 'earnings call', url: 'https://x.test/a', own: true }), now = Date.parse('2026-12-30');
const cat = (t: string, m: 'IN' | 'US' = 'IN') => catOf(own(t), m, 1000, 5000, now);
const QS = ['theme', 'edge', 'growth', 'change', 'trust', 'cash', 'triple', 'trend', 'base', 'break'];
const bet = (t: string, core = 4, co = 'pass') => ({ t, n: `${t} Limited`, ind: 'Pumps', mc: 2094, px: 10, chg: 1, adv: 5, g: 'watch', co, core, yes: 7, stage: null, stageWhy: null, theme: null, read: true, chance: null, plant: null, next: null, ch: { c: 110, ema200: 100, setup: 'NONE', trend: 'yes', buy: 'no', buyWhy: '', base: null, entry: null, toPivot: null, heavyBreak: null }, mult: { same: 4.3, stress: 2.5 },
  cats: [], fig: { sales: 56.3, eps: 71.9, roce: 31, cash: 0.99, debt: 0.03, fsc: 100, pe: 42.7, low: false, g5: 34, g5Src: 'pace' }, qs: QS.map((id) => ({ id, s: 'yes', lines: [{ s: 'yes', t: `${id} line` }] })) }) as unknown as Bet;

test('a group behind the index is never called ahead of it', () => {
  assert.doesNotMatch(flowWords(true, -5.2) ?? '', /beats|ahead/);
  assert.match(String(flowWords(true, 6)), /6/);
});
test('an order book that grows is shown, a prototype order is not a catalyst', () => {
  const b = cat('Backlog increased 61% from a year ago to $4.1 billion, driven by data centers.', 'US'); assert.equal(b?.k, 'BACKLOG'); assert.equal(b?.sum, true);
  assert.equal(cat('We have received a prototype order worth ₹120 crores from a European customer.')?.k ?? null, null);
  assert.doesNotMatch(cat('ASK Fras-Le Friction Private Limited, a Joint Venture of the Company&#39; has received an order worth ₹200 crores')?.t ?? '', /&#39;/);
});
test('the five-year line and the 3x answer say the same', () => {
  assert.deepEqual(fiveYears(bet('A')), { big: '4.3x', small: 'in 5 years at today’s P/E of 43, 2.5x if it falls to 25' });
  assert.equal(fiveYears({ ...bet('A'), mult: null }), null);
});
test('every company goes in alphabetically, failing ones stay out, papers only as numbered sentences', () => {
  const p = packs([bet('ZED'), bet('ABC', 2, 'open'), bet('BAD', 1, 'fail')], { ZED: { raw: [own('We commissioned the new pump plant with 40,000 units a year in October.'), { ...own('An outside report says the new plant is the best in the world today.'), own: false }] } }, 'IN');
  assert.deepEqual(p.map((x) => x.t), ['ABC', 'ZED']); assert.equal(p[1].docs.length, 1);
  assert.match(packText(p), /\[1\] 2026-11-10 earnings call: We commissioned/);
  assert.match(String(bodyOf(p, (s) => `<<${s}>>`).messages[0].content), /^2 companies\.\n<<###/);
});
test('a sentence with a figure that was not in the data is taken out', () => {
  const r = checked('Sales grew 56% in the quarter. Profit will reach ₹900 crore. It has 3 plants.', 'sales +56.3%', 300);
  assert.equal(r.t, 'Sales grew 56% in the quarter. It has 3 plants.'); assert.equal(r.cut, 1);
});
test('the answer is checked: unknown company, invented quote, double name, no risk', () => {
  const bets = [bet('ZED'), bet('ABC')], p = packs(bets, { ZED: { raw: [own('We commissioned the new pump plant with 40,000 units a year in October.')] } }, 'IN');
  const row = (ticker: string, o = {}) => ({ ticker, why: 'The new plant runs and sales grew 56%.', risk: 'One customer may leave.', prove: 'Fill the plant.', breaks: 'The plant stands still.', change: 'A plant for 40,000 units runs since October.', source: 1, quote: 'commissioned the new pump plant', ...o });
  const a = verifyOverall({ best: [row('NOPE'), row('zed'), row('ZED'), row('ABC', { source: 1, change: 'A new pump plant runs.', breaks: '' }), row('ABC', { risk: '' })], out: [{ ticker: 'ZED', why: 'x' }], overall: 'Many are strong.' }, p, bets);
  assert.deepEqual(a.best.map((x) => x.t), ['ZED', 'ABC']);
  assert.equal(a.best[0].quote?.url, 'https://x.test/a'); assert.equal(a.best[1].quote, null, 'a quote of another company does not count');
  assert.equal(a.out.length, 0); assert.equal(a.best[0].breaks, 'The plant stands still.'); assert.ok(a.dropped >= 3);
  assert.deepEqual(verifyOverall(null, p, bets).best, []);
});
test('only shares above the 200-day EMA are compared; without a chart it is not known', () => {
  const low = { ...bet('LOW'), ch: { c: 99, ema200: 100 } } as unknown as Bet, none = { ...bet('NONE'), ch: null } as unknown as Bet;
  assert.equal(above200(low), false); assert.equal(above200(none), false);
  assert.deepEqual(packs([bet('ABC'), low, none], null, 'IN').map((x) => x.t), ['ABC']);
});
test('a good company the answer forgot is named, once', () => {
  const bets = [bet('ZED'), bet('ABC')], p = packs(bets, null, 'IN'), must = mustSay(bets, p, 'IN'); assert.deepEqual(must, ['ZED', 'ABC']);
  assert.match(String(bodyOf(p, (s) => s, must).messages[0].content), /MUST BE NAMED: ZED, ABC/);
  const a = verifyOverall({ best: [], out: [{ ticker: 'ZED', why: 'Growth comes from one order.' }], overall: '' }, p, bets, must);
  assert.deepEqual(a.out.map((x) => x.t), ['ZED', 'ABC']); assert.match(a.out[1].why, /^Not weighed by the AI/);
});
test('buy level and stop come from the chart rules, never without a base', () => {
  assert.deepEqual([levelsOf(bet('A'), 'IN').buy, levelsOf(bet('A'), 'IN').stop], ['No buy level today. Wait for a new base.', null]);
  const f = { ...bet('B'), ch: { ...bet('B').ch, setup: 'FORMING', base: { pivot: 2270.3, name: 'Flat base' }, entry: { from: 2270.3, to: 2338.41, trigger: 2270.3, stop: 2145.7, risk: 5.5, size: 9 } } } as unknown as Bet, l = levelsOf(f, 'IN');
  assert.match(l.buy, /^Close above ₹2,270 .*not higher than ₹2,332$/); assert.equal(l.stop, '₹2,146, 5.5% under the buy level'); assert.match(l.line!, /10% above it/);
});
test('the overall route is for the owner only', async () => {
  const { readFileSync } = await import('node:fs'); assert.match(readFileSync('src/lib/site-auth.ts', 'utf8'), /'\/api\/v1\/bets\/overall'/); assert.ok(BETS_V >= 8);
});

test('a serious notice stays on the card whatever the answer says, and a company with too few must-haves is only a weaker one', () => {
  const raw = [{ ...own('Executive Chairman A. Person passed away on 21.11.2026 after an illness.'), d: '2026-11-21' }, { ...own('Executive Chairman A. Person passed away on 21 Nov 2026.'), d: '2026-11-21' }, { ...own('The CFO resigned from the company last year for personal reasons.'), d: '2025-11-21' }];
  const bets = [bet('ZED'), bet('ABC', 2, 'open')], p = packs(bets, { ZED: { raw } }, 'IN', '2026-12-30');
  assert.deepEqual(noticesOf(raw, '2026-12-30'), ['Executive Chairman A. Person passed away on 21.11.2026 after an illness. (filed 2026-11-21)']);
  assert.deepEqual(noticesOf([{ ...own('Concurrent with his appointment as CFO, he will step down from his Board position.'), d: '2026-12-09' }], '2026-12-30'), []);
  const say = (ticker: string) => ({ ticker, change: 'A new plant runs.', why: 'It has a running plant.', risk: 'Orders may slow.', prove: 'Check the plant.', breaks: 'No orders.', source: 0, quote: '' });
  const v = verifyOverall({ best: [say('ABC'), say('ZED')], out: [], overall: '' }, p, bets);
  assert.deepEqual(v.best.map((x) => [x.t, !!x.doubt]), [['ZED', false], ['ABC', true]]); assert.equal(v.best[0].notice?.length, 1); assert.match(p[0].facts, /WEAKER ONLY/);
});

import {entryRange,riskBlock} from '../bets-risk';
import {signalNow,isClose} from '../bets';
test('The review cannot promote a setup beyond the stop budget, even in a saved scan',()=>{
 for(const [trigger,stop] of [[8447,7713],[3602,2926],[100,91.99]]){
  const b=bet('WATCH');
  b.ch={...b.ch,base:{pivot:trigger},setup:'FORMING',buy:'yes',entry:{trigger,stop,to:trigger*1.03,risk:8}} as unknown as Bet['ch'];
  assert.match(riskBlock(b.ch)??'',/exceeds/);
  assert.equal(signalNow(b),false);assert.equal(isClose(b,'IN'),false);
  assert.match(levelsOf(b,'IN').buy,/No buy level today/);
  assert.equal(levelsOf(b,'IN').stop,null);
 }
 const e={trigger:100,from:100,stop:93,to:103,risk:7,size:7};
 assert.equal(entryRange(e)?.to,101.08);
 assert.equal(entryRange({...e,stop:92})?.to,100);
 assert.equal(entryRange({...e,stop:Infinity}),null);
});
test('Similar filings keep distinct events and exclude future notices',()=>{
 const raw=['Pune','Chennai'].map(t=>own('We have announced commercial production at the new factory in '+t));
 raw.push({...own('The CEO resigned from his position following a board resolution.'),d:'2027-01-10'});
 const [p]=packs([bet('ABC')],{ABC:{raw}},'IN','2026-12-30');
 assert.equal(p.docs.length,2);assert.deepEqual(p.notice,[]);
});

import { glanceOf } from '../bets';
import { mergePlants, utilOf } from '../bets-plants';
test('zzz1506: always eight, the strong ones first, every weaker one with its reason', () => {
  const bets = [...'ABCDEFGHIJ'].map((t, i) => bet(`T${t}`, i < 4 ? 4 : 2, i < 4 ? 'pass' : 'open')), p = packs(bets, null, 'IN');
  const say = (ticker: string, o = {}) => ({ ticker, level: 'strong', short: 'Sales +56%, new plant.', change: 'A new plant runs.', why: 'It has a running plant.', risk: 'Orders may slow.', prove: 'Check the plant.', breaks: 'No orders.', source: 0, quote: '', ...o });
  const v = verifyOverall({ best: [say('TE'), say('TB', { level: 'weaker', doubt: 'Orders are not signed.' }), say('TA')], out: [{ ticker: 'TC', why: 'Growth comes from one order.' }], overall: '' }, p, bets);
  assert.equal(v.best.length, 8); assert.equal(v.best[0].t, 'TA'); assert.equal(v.best[0].doubt, undefined); assert.equal(v.best[0].short, 'Sales +56%, new plant');
  assert.ok(v.best.slice(1).every((x) => x.doubt)); assert.equal(v.best.find((x) => x.t === 'TB')!.doubt, 'Orders are not signed.'); assert.equal(v.best.find((x) => x.t === 'TC')!.doubt, 'Growth comes from one order.');
  assert.ok(v.best.filter((x) => x.filled).length === 5 && !v.out.some((x) => x.t === 'TC'));
});
test('zzz1506: the chart in one word', () => {
  assert.deepEqual(glanceOf(bet('A'), 'IN'), { state: 'wait', word: 'Wait for a setup', buy: null, stop: null, risk: null, ema: 10 });
  const f = { ...bet('B'), ch: { ...bet('B').ch, setup: 'FORMING', base: { pivot: 2270.3, name: 'Flat base' }, entry: { from: 2270.3, to: 2338.41, trigger: 2270.3, stop: 2145.7, risk: 5.5, size: 9 } } } as unknown as Bet, g = glanceOf(f, 'IN');
  assert.deepEqual([g.state, g.buy, g.stop, g.risk], ['level', '₹2,270', '₹2,146', 5.5]);
});
test('zzz1506: the same plant told twice is one project, two named ones stay two', () => {
  const pl = (stage: string, date: string, o = {}) => ({ stage, date, amount: null, size: null, product: null, use: null, due: null, delays: 0, funding: [], url: null, ...o });
  const n = mergePlants([pl('Commissioned', '2026-11-11'), pl('Commissioned', '2026-09-24')]); assert.deepEqual(n.map((x) => x.date), ['2026-09-24']);
  assert.equal(mergePlants([pl('Commissioned', '2026-09-05'), pl('Announced', '2026-11-03')]).length, 2, 'a plan after a finished plant is a new one');
  assert.equal(mergePlants([pl('Announced', '2026-11-02'), pl('Board approved', '2026-12-23', { amount: '₹59 Cr' })])[0].amount, '₹59 Cr');
  assert.equal(mergePlants([pl('Announced', '2026-11-02', { product: 'Pumps' }), pl('Announced', '2026-12-02', { product: 'Valves' })]).length, 2);
  assert.match(utilOf([own('We expect capacity utilization at the recently commissioned new plant to reach 30%-40% over the next two to three quarters.'), own('The effective tax rate is 25% after utilization of the credit.')])!.t, /30%-40%/);
});
import { noHead, oldNews } from '../bets-catalyst';
test('zzz1506: undated news of an old quarter is no event, the file heading is no quote', () => {
  const x = { ...own('The Company booked approximately $1.7 billion of new awards in the second quarter of 2026, which resulted in backlog of $19.9 billion as of June 30, 2026, up slightly compared to backlog as of March 31, 2026.'), d: null }, now = Date.parse('2026-12-30');
  assert.equal(oldNews(x, now), true); assert.equal(catOf(x, 'US', 5000, 4000, now), null); assert.equal(oldNews(x, Date.parse('2026-08-10')), false);
  assert.equal(oldNews({ ...x, text: 'Backlog was $2 billion as of September 30, 2026, against $1 billion as of September 30, 2025.' }, now), false);
  assert.equal(oldNews({ ...x, text: 'Cash decreased to $295.1 million from $469.5 million as of September 30, 2025.' }, now), false);
  assert.equal(noHead('EX-99.1 2 pay-ex99_1.htm EX-99.1 EX-99.1 Paymentus Reports Third Quarter 2026 Financial Results'), 'Paymentus Reports Third Quarter 2026 Financial Results');
});
