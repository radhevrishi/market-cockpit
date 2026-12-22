import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUsTrades, parseUsTrades, tradesFitPrices } from '../us-book/trades';
import { parseUsBookImport } from '../us-book/import';
import { buildLedger, dayMs } from '../tradebook/core';
import { euroCosts } from '../tradebook/behaviour';

const HEAD = 'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code';
const row = (s: string) => `Trades,Data,${s}`;
const A = ['Statement,Header,Field Name,Field Value', HEAD,
  row('Order,Stocks,USD,AAA,"2026-03-04, 10:31:12","1,000",10.5,10.6,-10500,-1,10501,0,100,O'),
  row('Trade,Stocks,USD,AAA,"2026-03-04, 10:31:12",400,10.5,10.6,-4200,-1,4201,0,40,O'),
  row('Order,Stocks,USD,MOG A,"2026-03-05, 11:00:00",2.5,300,301,-750,-1,751,0,2,O'),
  row('Order,Stocks,USD,AAA,"2026-04-06, 12:00:00",-250,12,12,3000,-1,-2625,374,0,C'),
  row('ClosedLot,Stocks,USD,AAA,"2026-03-04, 10:31:12",250,10.5,,,,2625,374,,LT'),
  'Trades,SubTotal,,Stocks,USD,AAA,,750,,,-7500,-2,7876,374,100,',
  row('Order,Stocks,EUR,0ZQ,"2026-03-05, 11:00:00",20,26,26,-520,-1,521,0,0,O'),
  row('Order,Equity and Index Options,USD,AAA 18DEC26 10 C,"2026-03-05, 11:00:00",1,2,2,-200,-1,201,0,0,O'),
  row('Order,Stocks,USD,BBB,not a date,5,1,1,-5,0,5,0,0,O'),
  'Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price', 'Open Positions,Data,Summary,Stocks,USD,AAA,750,1,10.501'].join('\r\n');

test('orders only: fills, closed lots, totals, options and other currencies are never counted as trades', () => {
  const r = parseUsTrades(A);
  assert.deepEqual(r.trades.map((t) => [t.symbol, t.date, t.side, t.qty, t.price]), [['AAA', '2026-03-04', 'buy', 1000, 10.5], ['MOG-A', '2026-03-05', 'buy', 2.5, 300], ['AAA', '2026-04-06', 'sell', 250, 12]]);
  assert.equal(r.other, 2); assert.equal(r.unread, 1); assert.equal(r.from, '2026-03-04');
  assert.equal(parseUsBookImport(A).holdings.length, 1);           // the positions import is unchanged
  assert.equal(parseUsTrades('ticker,quantity\nAAA,5').trades.length, 0);
});
test('overlapping statements add up without counting a trade twice', () => {
  const a = parseUsTrades(A).trades, m = mergeUsTrades(a.slice(0, 2), a);
  assert.equal(m.trades.length, 3); assert.equal(m.added, 1); assert.equal(mergeUsTrades(a, a).added, 0);
});
test('fractions of a share stay, and lots cost the euro rate of their own day', () => {
  const t = parseUsTrades(A).trades, l = buildLedger(t, undefined, undefined, true);
  assert.equal(l.positions.find((p) => p.symbol === 'MOG-A')!.qty, 2.5); assert.equal(buildLedger(t).positions.find((p) => p.symbol === 'MOG-A')!.qty, 2);
  const lots = l.positions.flatMap((p) => p.lots.map((x) => ({ symbol: p.symbol, date: x.date, qty: x.qty, px: x.px })));
  const e = euroCosts(lots, () => 1.05, 1.2); assert.ok(Math.abs(e.by.AAA.costEur - 750 * 10.5 / 1.05) < 1e-9); assert.ok(Math.abs(e.by.AAA.costEurToday - 750 * 10.5 / 1.2) < 1e-9);
});
test('a split Yahoo knows fits, an unknown one is refused', () => {
  const t = parseUsTrades(A).trades.filter((x) => x.symbol === 'AAA'), c = (d: string) => (d === '2026-03-04' ? 5.3 : 6);
  assert.equal(tradesFitPrices(t, c, [{ t: dayMs('2026-06-01'), ratio: 2 }]), true); assert.equal(tradesFitPrices(t, c, undefined), false); assert.equal(tradesFitPrices(t, () => null, undefined), false);
});
