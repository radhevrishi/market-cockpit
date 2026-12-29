import test from 'node:test';
import assert from 'node:assert/strict';
import { alertCondition, amountOf, COMMAND_HELP, convert, farOff, parseCommand as p, ruleWords } from '../quick-commands';
const T = (...t: string[]) => t.map((x) => { const [a, b] = x.split(':'); return b ? { t: b, m: a } : { t: a, m: null }; });

test('every command in the help list is understood', () => { for (const [c] of COMMAND_HELP) { const r = p(c); assert.ok(r && r.kind !== 'hint', c); } });
test('alerts', () => {
  assert.deepEqual(p('alert HAL 4500'), { kind: 'alert', tickers: T('HAL'), rule: { by: 'price', value: 4500, dir: null } });
  assert.deepEqual(p('alert hal bel -5%'), { kind: 'alert', tickers: T('HAL', 'BEL'), rule: { by: 'pct', value: -5 } });
  assert.deepEqual(p('alert us:hal above 40.5'), { kind: 'alert', tickers: T('US:HAL'), rule: { by: 'price', value: 40.5, dir: 'above' } });
  assert.deepEqual(p('alert 3MINDIA 200d'), { kind: 'alert', tickers: T('3MINDIA'), rule: { by: 'ma', len: 200 } });
  assert.deepEqual(p('alert HAL when below 4,200'), { kind: 'alert', tickers: T('HAL'), rule: { by: 'price', value: 4200, dir: 'below' } });
  assert.equal(p('alert HAL')?.kind, 'hint'); assert.equal(p('alert')?.kind, 'hint');
  assert.deepEqual(alertCondition({ by: 'price', value: 4500, dir: null }, 4800), { type: 'price_cross_down', value: 4500 });
  assert.equal(alertCondition({ by: 'price', value: 4500, dir: null }, null), null);
  assert.equal(ruleWords({ by: 'price', value: 4500, dir: null }, 'IN', 4100), 'goes above ₹4,500');
  assert.ok(farOff({ by: 'price', value: 45, dir: null }, 4500)); assert.ok(!farOff({ by: 'price', value: 5000, dir: null }, 4500));
});
test('capitals are companies, the rest is the note', () => {
  assert.deepEqual(p('note HAL BEL margin worry'), { kind: 'note', tickers: T('HAL', 'BEL'), text: 'margin worry' });
  assert.deepEqual(p('note hal order book is weak'), { kind: 'note', tickers: T('HAL'), text: 'order book is weak' });
  assert.deepEqual(p('reject HAL Q2 margin fell'), { kind: 'decide', status: 'REJECTED', tickers: T('HAL'), text: 'Q2 margin fell' });
  assert.deepEqual(p('buy HAL'), { kind: 'decide', status: 'BUY', tickers: T('HAL'), text: '' });
});
test('ordinary searches stay searches', () => { for (const s of ['watch', 'watchlist', 'price', 'chart', 'news', 'HAL', 'riskiest', 'next results', 'guidance', 'home', 'my book', 'price alerts', 'watch the news']) assert.equal(p(s), null, s); });
test('numbers and money', () => {
  assert.equal(amountOf('4,500'), 4500); assert.equal(amountOf('1,20,000'), 120000); assert.equal(amountOf('4.500,50'), 4500.5); assert.equal(amountOf('5k'), 5000); assert.equal(amountOf('2l'), 200000); assert.equal(amountOf('abc'), null);
  assert.deepEqual(p('5000 eur in inr'), { kind: 'convert', amount: 5000, from: 'EUR', to: 'INR' }); assert.deepEqual(p('€100'), { kind: 'convert', amount: 100, from: 'EUR', to: null }); assert.equal(p('5000'), null);
  const fx = { eurUsd: 1.1, usdInr: 90 }; assert.ok(Math.abs(convert(100, 'EUR', 'INR', fx) - 9900) < 1e-6); assert.ok(Math.abs(convert(9900, 'INR', 'EUR', fx) - 100) < 1e-6);
  assert.deepEqual(p('size HAL 5000'), { kind: 'size', tickers: T('HAL'), amount: 5000 });
});
