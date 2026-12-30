import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BETS_V, flowWords, type Bet } from '../bets';
import { catOf, type Raw } from '../bets-catalyst';
import { fiveYears } from '../decision-review';
import { bodyOf, checked, packs, packText, verifyOverall } from '../bets-overall';

const own = (text: string): Raw => ({ text, d: '2026-11-10', src: 'earnings call', url: 'https://x.test/a', own: true }), now = Date.parse('2026-12-30');
const cat = (t: string, m: 'IN' | 'US' = 'IN') => catOf(own(t), m, 1000, 5000, now);
const QS = ['theme', 'edge', 'growth', 'change', 'trust', 'cash', 'triple', 'trend', 'base', 'break'];
const bet = (t: string, core = 4, co = 'pass') => ({ t, n: `${t} Limited`, ind: 'Pumps', mc: 2094, px: 10, chg: 1, adv: 5, g: 'watch', co, core, yes: 7, stage: null, stageWhy: null, theme: null, read: true, chance: null, plant: null, next: null, ch: null, mult: { same: 4.3, stress: 2.5 },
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
  const row = (ticker: string, o = {}) => ({ ticker, why: 'The new plant runs and sales grew 56%.', risk: 'One customer may leave.', prove: 'Fill the plant.', source: 1, quote: 'commissioned the new pump plant', ...o });
  const a = verifyOverall({ best: [row('NOPE'), row('zed'), row('ZED'), row('ABC', { source: 1 }), row('ABC', { risk: '' })], out: [{ ticker: 'ZED', why: 'x' }], overall: 'Many are strong.' }, p, bets);
  assert.deepEqual(a.best.map((x) => x.t), ['ZED', 'ABC']);
  assert.equal(a.best[0].quote?.url, 'https://x.test/a'); assert.equal(a.best[1].quote, null, 'a quote of another company does not count');
  assert.equal(a.out.length, 0); assert.ok(a.dropped >= 3);
  assert.deepEqual(verifyOverall(null, p, bets).best, []);
});
test('the overall route is for the owner only', async () => {
  const { readFileSync } = await import('node:fs'); assert.match(readFileSync('src/lib/site-auth.ts', 'utf8'), /'\/api\/v1\/bets\/overall'/); assert.ok(BETS_V >= 8);
});
