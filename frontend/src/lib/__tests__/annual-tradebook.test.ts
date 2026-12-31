import test from 'node:test';
import assert from 'node:assert/strict';
import {annualResult} from '../tradebook/annual-returns';
import type {WindowReturn} from '../tradebook/core';

const base:WindowReturn={label:'FY24',from:'2023-04-01',to:'2024-03-31',startValue:100,endValue:165,invested:100,withdrawn:50,dividends:5,gain:20,simple:.16,xirr:.162,bench:{xirr:.08,gain:10,endValue:160},top:[],estimated:0,estimatedSymbols:[],annualised:true};
test('annual gain on gross purchases is distinct from Dietz and XIRR, with a matching benchmark basis',()=>{
 const r=annualResult(base,true);
 assert.equal(r.label,'FY24');
 assert.equal(r.full,true);
 assert.equal(r.simple,.10);
 assert.equal(r.period,.16);
 assert.equal(r.benchmark,.05);
 assert.equal(r.difference,.05);
 assert.equal(annualResult({...base,gain:-20},true).simple,-.10);
});
test('calendar and fiscal years mark partial histories independently of the valuation date label',()=>{
 assert.equal(annualResult({...base,from:'2022-03-30',to:'2022-03-31'},true).partial,'Partial');
 assert.equal(annualResult({...base,from:'2026-01-01',to:'2026-12-30'},false).partial,'To date');
 assert.equal(annualResult({...base,from:'2026-01-01',to:'2026-12-31'},false).full,true);
 assert.equal(annualResult({...base,from:'2022-03-30',to:'2022-03-31'},true).label,'FY22');
 assert.equal(annualResult({...base,from:'2026-04-01',to:'2026-12-30'},true).label,'FY27');
});
test('missing marks or no capital cannot silently create zero annual returns',()=>{
 for(const r of [{...base,gain:null},{...base,estimated:1},{...base,startValue:0,invested:0}]){
  const summary=annualResult(r,true);
  assert.equal(summary.simple,null);
  assert.equal(summary.benchmark,null);
  assert.equal(summary.difference,null);
 }
 assert.equal(annualResult({...base,bench:null},true).simple,.10);
 assert.equal(annualResult({...base,bench:null},true).difference,null);
});
