import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyKiteHoldings, cncDayFlows } from '../zerodha-holdings';

const NOW = Date.parse('2026-12-17T08:00:00Z');   // 13:30 IST
const trade = (sym: string, side: 'BUY' | 'SELL', qty: number, px: number, product = 'CNC', day = '2026-12-17') =>
  ({ tradingsymbol: sym, exchange: 'NSE', product, transaction_type: side, quantity: qty, average_price: px, fill_timestamp: `${day} 10:15:00`, trade_id: 'T' + sym + qty, order_id: 'O' + sym });
const hold = (sym: string, quantity: number, avg: number, extra: Record<string, unknown> = {}) =>
  ({ tradingsymbol: sym, exchange: 'NSE', product: 'CNC', quantity, t1_quantity: 0, used_quantity: 0, collateral_quantity: 0, average_price: avg, discrepancy: false, ...extra });
const rows = (csv: string | null) => Object.fromEntries((csv ?? '').trim().split('\n').slice(1).map((l) => { const [s, , q, a] = l.split(','); return [s, [Number(q), Number(a)]]; }));

test("today's CNC buy of a new company is added (Kite holds it only from tomorrow)", () => {
  const flows = cncDayFlows([trade('TALBROAUTO', 'BUY', 286, 418.42), trade('IDEA', 'BUY', 100, 10, 'MIS')], NOW);
  const r = rows(classifyKiteHoldings([hold('RBA', 1274, 90.28)], NOW, flows).csv);
  assert.deepEqual(r.TALBROAUTO, [286, 418.42]);
  assert.equal(r.IDEA, undefined, 'intraday (MIS) trades never reach the book');
  assert.deepEqual(r.RBA, [1274, 90.28]);
});

test('a top-up today raises the quantity and averages the cost', () => {
  const flows = cncDayFlows([trade('RBA', 'BUY', 75, 93.3)], NOW);
  const [q, a] = rows(classifyKiteHoldings([hold('RBA', 1274, 90.28)], NOW, flows).csv).RBA;
  assert.equal(q, 1349);
  assert.ok(Math.abs(a - (1274 * 90.28 + 75 * 93.3) / 1349) < 0.01);
});

test('sells of settled shares are not counted twice; selling today\'s buy reduces it', () => {
  const sold = cncDayFlows([trade('KAJARIACER', 'SELL', 105, 1100)], NOW);
  assert.equal(rows(classifyKiteHoldings([hold('KAJARIACER', 105, 1113, { used_quantity: 105 }), hold('RBA', 1, 90)], NOW, sold).csv).KAJARIACER, undefined);
  const roundTrip = cncDayFlows([trade('OMPOWER', 'BUY', 800, 146), trade('OMPOWER', 'SELL', 12, 150)], NOW);
  assert.deepEqual(rows(classifyKiteHoldings([hold('RBA', 1, 90)], NOW, roundTrip).csv).OMPOWER, [788, 146]);
});

test('yesterday\'s trades and BSE trades are ignored; no double count once Kite lists the buy', () => {
  const flows = cncDayFlows([trade('EIHOTEL', 'BUY', 317, 374.8, 'CNC', '2026-12-16'), { ...trade('SME1', 'BUY', 10, 50), exchange: 'BSE' }], NOW);
  assert.equal(flows.size, 0);
  assert.deepEqual(rows(classifyKiteHoldings([hold('EIHOTEL', 0, 374.8, { t1_quantity: 317 })], NOW, flows).csv).EIHOTEL, [317, 374.8]);
});
