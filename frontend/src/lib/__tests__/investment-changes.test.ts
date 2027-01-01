import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareBuilds,changeFlags} from '../intelligence/movement';
import {earningsLens} from '../earnings-lens';
import type {IntelRow} from '../intelligence/rank';
const now='2027-01-02T00:00:00Z',then='2027-01-01T00:00:00Z';
const a:Pick<IntelRow,'key'|'score'|'list'|'families'|'vetoes'>={key:'IN:M&M',score:40,list:'READY',families:['SETUP','EARNINGS'],vetoes:[]};
const b:typeof a={...a,list:'WATCH',score:30,families:['SETUP'],vetoes:['Event']};
test('Idea comparisons never infer exits or changes from a missing row or a different listing',()=>{
 assert.equal(compareBuilds([a],now,null),undefined);
 assert.equal(compareBuilds([a],then,{at:now,rows:[b]}),undefined);
 assert.deepEqual(compareBuilds([a],now,{at:then,rows:[{...b,key:'US:M&M'}]}),{at:then,matched:0,moves:{}});
 assert.deepEqual(compareBuilds([a],now,{at:then,rows:[a]}),{at:then,matched:1,moves:{}});
});
test('Changes in either direction preserve family identity and blocks',()=>{
 const up=compareBuilds([a],now,{at:then,rows:[b]})!.moves[a.key];
 assert.equal(up.cleared,true);
 assert.deepEqual(up.gained,['EARNINGS']);
 assert.deepEqual(changeFlags(a,up),{ready:true,broader:true,risk:false,any:true});
 const down=compareBuilds([b],now,{at:then,rows:[a]})!.moves[a.key];
 assert.equal(down.newBlock,true);
 assert.deepEqual(down.lost,['EARNINGS']);
 assert.equal(changeFlags(b,down).risk,true);
});
const good={t:'TEST',sg:15,pg:25,eg:20,cash:1,sx:4};
test('Cash support needs evidence and cannot override falling EPS, a guidance cut or underperformance',()=>{
 assert.equal(earningsLens(good).lane,'supported');
 assert.equal(earningsLens({...good,cash:.99}).lane,'split');
 assert.equal(earningsLens({...good,cash:0,fin:true}).lane,'watch');
 assert.equal(earningsLens({...good,eg:0}).lane,'split');
 assert.equal(earningsLens({...good,gd:'lowered'}).lane,'split');
 assert.equal(earningsLens({...good,sx:-1}).lane,'lagging');
 assert.equal(earningsLens({...good,sg:0}).lane,'split');
});
test('Loss bases and missing observations are never read as normal growth or zero',()=>{
 assert.equal(earningsLens({...good,turn:'profit'}).lane,'recovery');
 assert.deepEqual(earningsLens({...good,turn:'toloss'}).facts.slice(0,2),['Sales 15%','Profit → loss']);
 assert.equal(earningsLens({...good,turn:'loss'}).lane,'watch');
 assert.equal(earningsLens({...good,sg:NaN}).lane,'missing');
 assert.equal(earningsLens({...good,cash:undefined}).lane,'watch');
 assert.deepEqual(earningsLens({t:'x',sg:NaN}).facts,[]);
});
import {comparePrints} from '../earnings-lens';
test('Compare growth in percentage points on matching periods and hold back profit comparisons across losses',()=>{
 const first={...good,q:'Q2 FY27'},second={...first,t:'OTHER',sg:10.1,pg:35,eg:18};
 assert.deepEqual(comparePrints(first,second),{match:true,sales:4.9,pat:-10,eps:2});
 assert.equal(comparePrints(first,{...second,q:'Q1 FY27'}).sales,null);
 assert.equal(comparePrints(first,{...second,turn:'profit'}).pat,null);
 assert.equal(comparePrints(first,{...second,eg:undefined}).eps,null);
});
import {scanPrint} from '../earnings-lens';
test('A smaller loss is not growing profit and a stale or estimated quarter is not confirmation',()=>{
 const scan={symbol:'A',period:'Sep 2026',reportType:'Standalone',grade:'GOOD',revenueYoY:-3,patYoY:50,epsYoY:50,isBanking:false,pe:null,dataQuality:'FULL',
   quarters:[{period:'Sep 2026',pat:-5,eps:-1},{period:'Sep 2025',pat:-10,eps:-2}]} as const;
 const c={...scan,quarters:[...scan.quarters]};
 assert.equal(scanPrint(c).turn,'loss');
 assert.equal(scanPrint(c).pg,undefined);
 assert.equal(earningsLens(scanPrint(c)).lane,'watch');
 assert.equal(scanPrint({...c,quarters:[{...c.quarters[0],pat:4},c.quarters[1]]}).turn,'profit');
 assert.equal(scanPrint({...c,period:''}).q,undefined);
 for(const patch of [{dataAge:'stale'},{dataStatus:'ESTIMATED'},{dataAge:'missing'}] as const)
   assert.equal(earningsLens(scanPrint({...c,...patch})).lane,'missing');
});
test('Stale or failed feeds cannot make an earlier block look cleared',()=>{
 for(const bad of ['stale','failed']){
  const delta=compareBuilds([a],now,{at:then,rows:[b],sources:[{state:'ok'}]},[{state:bad}])!;
  assert.equal(delta.after,1);
  assert.equal(changeFlags(a,delta.moves[a.key]).ready,false);
  assert.equal(delta.moves[a.key].uncertain,true);
 }
});
test('Exclusions and additional blocks remain visible in change history',()=>{
 const rejected={...b,list:'REJECTED' as const,vetoes:[]};
 const m=compareBuilds([rejected],now,{at:then,rows:[b]})!.moves[b.key];
 assert.equal(m.cleared,false);
 assert.equal(changeFlags(rejected,m).risk,true);
 const moved=compareBuilds([{...b,vetoes:['Event','Stage']}],now,{at:then,rows:[b]})!;
 assert.equal(moved.moves[b.key].reason,'Stage');
});
