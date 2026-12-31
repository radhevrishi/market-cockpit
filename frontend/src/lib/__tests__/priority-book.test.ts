import test from 'node:test';
import assert from 'node:assert/strict';
import { chartListStore, parseChartList } from '../command-center/chart-list';
import { priceScenario, bookDrivers } from '../portfolio-health';

const input = { market:'IN', symbols:['ABC', 'A&B', 'ABC'], selected:'A&B', label:'Held', from:'/portfolio?q=A%26B#tab', scroll:2040 };
test('selection preserves source, anchor, row, order and scope', () => {
  const x = parseChartList(input, 23)!;
  assert.deepEqual(x, {...input, symbols:['ABC','A&B'],at:23});
  for(const from of ['//evil.test', '/\\evil.test', '/\tevil.test','https://evil.test']) assert.equal(parseChartList({...input, from}, 23),null);
  assert.equal(parseChartList({...input,selected:'X'},23),null);
  assert.equal(parseChartList({...input,symbols:['A&B','?']},23),null);
});
test('private list fails closed after expiry, account switch or eviction', () => {
  const store = chartListStore(1);
  const x = parseChartList(input,100)!;
  store.put('a','owner1',x);
  assert.equal(store.read('a','owner2',101),null);
  assert.deepEqual(store.read('a','owner1',101),x);
  store.put('b','owner1',x);
  assert.equal(store.read('a','owner1',102),null);
  assert.equal(store.read('b','owner1',3600100),null);
});
const rows = [
  {symbol:'A', sector:'Steel', cmp:50, currentValue:500, dayPnl:-60, weight:50},
  {symbol:'B', sector:'Steel', cmp:25, currentValue:250, dayPnl:30, weight:25},
  {symbol:'C', sector:'Auto', cmp:0, currentValue:900, dayPnl:100, weight:0},
  {symbol:'LIQUIDCASE', sector:'Steel', cmp:1, currentValue:250, dayPnl:null, weight:25},
];
test('day movers reconcile to priced holdings, preserving unknown days and zeros',()=>{
  const d = bookDrivers(rows);
  assert.deepEqual(d.drivers.map(r=>r.symbol),['A','B']);
  assert.equal(d.net,-30);
  assert.equal(d.priced,3);
  assert.equal(bookDrivers([rows[2]]).net,null);
  assert.equal(bookDrivers([{...rows[0],dayPnl:0}]).net,0);
});
test('stress counts each position once despite overlapping selectors, skips cash and unpriced rows',()=>{
  const saved = structuredClone(rows);
  const s = priceScenario(rows,-10,['Steel'],['A','C'])!;
  assert.equal(s.delta,-75);
  assert.deepEqual(s.names,['A','B']);
  assert.deepEqual(rows,saved);
  assert.equal(priceScenario(rows,-110,[],['A']),null);
  assert.equal(priceScenario(rows,5,[],['C']),null);
});

import { patchReview, reviewId } from '../command-center/review';
test('explicit review persists separately from a flag and survives edits on other exchanges',()=>{
  const key=reviewId('IN','ABC'),check={at:'2026-10-12T10:00:00Z',next:'2026-11-12',risk:'margin decline',score:40};
  const old=patchReview({},key,{flag:2,note:'thesis'});
  const next=patchReview(old,key,{check});
  assert.deepEqual(next[key],{flag:2,note:'thesis',check});
  assert.equal(old[key].check,undefined);
  assert.equal(next[reviewId('IN','ABC','BSE')],undefined);
  assert.equal(next[reviewId('US','ABC')],undefined);
  assert.equal(patchReview(next,key,{check:{...check,score:NaN}})[key].check,undefined);
});

import { chartVenues, chartPick, copyChartTicker } from '../command-center/chart-list';
import { cellUrl } from '../multichart';
test('BSE handoff survives deduplication, reorder, copy and chart prefetch',()=>{
 const list=parseChartList({...input,selected:'ABC',exchanges:['BSE','NSE','BSE']},42)!;
 assert.deepEqual(list.symbols,['ABC','A&B']);
 assert.deepEqual(list.exchanges,['BSE','NSE']);
 const venues=chartVenues(list);
 const pick=chartPick(list.market,list.selected,venues);
 assert.deepEqual(pick,{t:'ABC',m:'IN',x:'BSE'});
 assert.match(cellUrl({...pick,tf:'D'}),/exchange=BSE/);
 assert.equal(copyChartTicker(pick),'BSE:ABC');
 assert.equal(copyChartTicker(chartPick('IN','A&B',venues)),'NSE:A&B');
 assert.equal(copyChartTicker(chartPick('US','ABC',venues)),'ABC');
});
test('ambiguous and mismatched exchanges fail closed, legacy numeric India symbols retain BSE',()=>{
 for (const exchanges of [['BSE','NSE','NSE'],['BSE'],['US','NSE','US'],['NSE','NSE',null]])
   assert.equal(parseChartList({...input,exchanges},42),null);
 assert.equal(parseChartList({...input,market:'US',exchanges:['BSE','NSE','BSE']},42),null);
 assert.equal(chartPick('IN','532067',new Map()).x,'BSE');
});
