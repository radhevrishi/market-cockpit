import {test} from 'node:test';
import assert from 'node:assert/strict';
import {valuationMarketKey,valuationUpside,valuationsFor} from '../valuation-records';
import type {SavedValuation} from '../valuation-calculators';
test('saved valuation lookup isolates same ticker in India and US and rejects invalid price',()=>{
 const row:SavedValuation={id:'a',ticker:'ABC',savedAt:'2026-12-03',calcKind:'PE',baseSummary:'legacy',inputs:{currency:'₹'}};
 const rows=[row,{...row,id:'b',inputs:{currency:'$'}}];
 assert.deepEqual(valuationsFor(rows,'IN','NSE:ABC').map(x=>x.v.id),['a']);
 assert.deepEqual(valuationsFor(rows,'US','ABC').map(x=>x.v.id),['b']);
 assert.notEqual(valuationMarketKey('US','ABC'),valuationMarketKey('IN','ABC'));
 assert.equal(valuationUpside(120,100),19.999999999999996);assert.equal(valuationUpside(100,0),null);
});
