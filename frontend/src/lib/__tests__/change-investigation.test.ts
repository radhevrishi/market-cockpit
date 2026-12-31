import test from 'node:test';
import assert from 'node:assert/strict';
import { leadershipRead, selectCompanies, eventHistory, evidenceLabel } from '../change-investigation';
import type { TgItem } from '../transformational/core';
import { estimate } from '../rotation-engine/groups';

test('a small negative relative return must not round up to Leading', () => {
  assert.equal(estimate(2, -0.01)?.quad, 'Improving');
  assert.equal(estimate(-2, -0.01)?.quad, 'Lagging');
});
test('one heavyweight can mask weak monthly breadth, ties resolved by ticker', () => {
  const values = [20, -4, -2, null].map((x1, i) => ({t:'DCBA'[i], x1, eps:i===2?null:7}));
  const read = leadershipRead(values);
  assert.deepEqual(read, { count:3, ahead:1, top:'D', average:14/3, without:-3, epsKnown:3, epsUp:3 });
  assert.equal(leadershipRead([{...values[0], t:'Z'},values[0]]).top,'D');
  assert.equal(leadershipRead([values[3]]).average,null);
  assert.equal(leadershipRead([values[0]]).without,null);
});
test('selection excludes identical US symbols and does not widen empty results', () => {
  const input = [{market:'IN',ticker:'B'},{market:'US',ticker:'A'},{market:'IN',ticker:'A'}];
  assert.deepEqual(selectCompanies(input,{market:'IN',symbols:['A','B']}),[input[2],input[0]]);
  assert.deepEqual(selectCompanies(input,{market:'US',symbols:['B']}),[]);
  assert.deepEqual(selectCompanies(input,{market:'IN',symbols:[]}),[]);
});
test('same-day duplicate reports retain all sources, revisions and cancellations stay distinct', () => {
  const sample = { market:'IN',ticker:'A',kind:'ORDERS',eventDate:'2026-04-04',sessionDate:'2026-04-05',headline:'₹50 Cr power order',quote:'Contract awarded',evidence:'official' } as TgItem;
  const repeated = [1,2,3].map(n=>({...sample,id:String(n),sourceUrl:'https://example.org/'+n}));
  const revision = {...sample,id:'4',quote:'Contract reduced to ₹25 Cr'};
  const partial = {...sample,id:'5',quote:'Order partially cancelled'};
  const items = [partial, ...repeated,revision];
  const history=eventHistory(items);
  assert.equal(history.length,3);
  assert.equal(history.find(h=>h.items.length===3)?.items[0].sourceUrl,repeated[0].sourceUrl);
  assert.match(evidenceLabel(partial),/cancellation/i);
  assert.match(evidenceLabel({...sample,headline:'Proposed plant',quote:null,kind:'CAPACITY'}),/proposal/i);
  assert.match(evidenceLabel({...sample,headline:'Shares jumped',quote:null,evidence:'press'}),/press/i);
  assert.equal(eventHistory([{...sample,id:'one',eventDate:null},{...sample,id:'two',eventDate:null}]).length,2);
});

import { rankChanges } from '../change-investigation';
test('ties use name and missing ranks do not suggest group deterioration',()=>{
  const rank=(name:string,rs:number|null,rs1:number|null)=>({id:name,name,rs,rs1});
  const result=rankChanges([rank('B',65,60),rank('A',75,70),rank('C',null,90),rank('D',40,45)]);
  assert.equal(result.covered,3);
  assert.equal(result.rising?.name,'A');
  assert.equal(result.falling?.name,'D');
  assert.equal(rankChanges([rank('T',75,75)]).falling,null);
});

import { alignedReturns, radarSelection } from '../change-investigation';
import type { StockRow } from '../rotation-engine/types';
test('leadership excludes stale stocks, mismatched benchmarks and undated cached payloads',()=>{
  const date='2026-04-04', prior='2026-04-03';
  const stock={t:'A',priceDate:date,chg:2,x1:15,x3:25,x6:35,x12:45,s:85} as StockRow;
  const old=alignedReturns({...stock,priceDate:prior},date,date);
  assert.equal(old.chg,null);
  assert.equal(old.s,85);
  assert.equal(alignedReturns(stock,date,prior).chg,2);
  for(const row of [old,alignedReturns(stock,date,prior),alignedReturns(stock,date),alignedReturns({...stock,priceDate:undefined},date,date)]){
    assert.deepEqual([row.x1,row.x3,row.x6,row.x12],[null,null,null,null]);
    assert.equal(leadershipRead([row]).count,0);
  }
  assert.equal(leadershipRead([old,alignedReturns(stock,date,date)]).count,1);
  assert.equal(stock.x1,15);
});
test('folded quiet industries and hidden large companies are excluded from visible and Ask selections',()=>{
  const groups=[{id:'one',signals:[1],companies:[{ticker:'A',large:false},{ticker:'B',large:true}]},
    {id:'two',signals:[],companies:[{ticker:'C',large:false}]}];
  assert.deepEqual(radarSelection(groups,true,false,null).visible,['A']);
  assert.deepEqual(radarSelection(groups,true,true,'two').mapped,['C']);
  assert.deepEqual(radarSelection(groups,false,false,'two').mapped,['A','B']);
  assert.deepEqual(radarSelection(groups,false,true,'one').visible,['A','B','C']);
  assert.deepEqual(radarSelection(groups.slice(1),false,false,null).mapped,[]);
});
