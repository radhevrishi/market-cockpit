import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isClose,signalNow,waitFor,type Bet,type Plant} from '../bets';
import {lane,projectStats,distance,annualHurdleGap,catalystStatus} from '../decision-review';
function sample(chart:Record<string,unknown>,co='open'){
  return {ch:{trend:'yes',base:{},setup:'FORMING',toPivot:-2.3,buy:'part',baseState:'yes',...chart},co,chance:{p20:16}} as unknown as Bet;
}
test('A failed breakout cannot rank as close on historical frequency',()=>{
  const failed=sample({setup:'FAILED',baseState:'no',buy:'no'});
  assert.equal(isClose(failed,'IN'),false);
  assert.equal(lane(failed,'IN'),'reset');
  assert.match(waitFor(failed),/Failed breakout/);
  for(const setup of ['MISSED','REJECTED','LATE','FAILED']){
    const b=sample({setup,buy:'yes'});
    assert.equal(signalNow(b),false);
    assert.equal(lane(b,'US'),'reset');
  }
  assert.equal(lane(sample({heavyBreak:'2026-12-29'}),'IN'),'reset');
  assert.equal(isClose(sample({toPivot:null}),'IN'),false);
});
test('A chart signal alone cannot pass the core or the base',()=>{
  const b=sample({setup:'BREAKOUT',buy:'yes',dry:null,baseState:'?'});
  assert.equal(lane(b,'IN'),'signal');
  assert.match(waitFor(b),/missing/);
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'yes'},'pass'),'IN'),'ready');
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'yes'},'fail'),'IN'),'avoid');
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'part',sig:{score:60,ok:false}}),'IN'),'near');
});
test('Project coverage retains a reported zero and later project delays',()=>{
  const b=sample({});
  b.plant={use:null,delays:0} as Plant;
  assert.equal(projectStats(b).utilisation,'—');
  b.projects=[b.plant,{use:0,delays:1} as Plant,{use:78,delays:0} as Plant];
  assert.deepEqual(projectStats(b),{count:3,known:2,delayed:1,utilisation:'0% / 78%'});
});
test('Cumulative orders, future capacity and unknown valuation are distinct',()=>{
  const b=sample({});
  b.cats=[{sum:true,done:true}] as Bet['cats'];
  assert.equal(catalystStatus(b),'Total of a period');
  b.cats=[{done:false}] as Bet['cats'];
  assert.equal(catalystStatus(b),'Still to come');
  b.fig={pe:null,g5:25} as Bet['fig'];
  assert.equal(annualHurdleGap(b),null);
  b.fig.pe=50;
  assert.equal(annualHurdleGap(b)?.toFixed(1),'-18.1');
  assert.equal(distance(100,0),null);
  assert.equal(distance(98,100)?.toFixed(1),'-2.0');
});
import {summary,partition} from '../decision-review';
test('Summary totals match selectable lanes, including an empty ready group',()=>{
  const rows=[sample({setup:'FAILED'}),sample({setup:'BREAKOUT',buy:'yes',baseState:'part'}),sample({})];
  rows.forEach((b,i)=>{b.cats=i===1?[{done:true}] as Bet['cats']:[]});
  assert.deepEqual(summary(rows,'IN'),{ready:0,close:2,signals:1,cat:1});
  assert.equal(Object.values(partition(rows,'IN')).flat().length,3);
  assert.equal(partition(rows,'IN').reset.length,1);
  assert.equal(distance(98,100),-2);
  assert.equal(distance(102,100),2);
});

import {verifyReview} from '../bet-review';
import {catFull,catOf,catsOf} from '../bets-catalyst';
import {hurdle} from '../review-tools';
import {growthFor} from '../bets';
import {stopBefore} from '../bets-chart';
import {reviewGet} from '../review-fetch';
const filing={text:'We signed two developmental contracts with the Indian Navy',src:'exchange filing',own:true,url:'javascript:bad',d:'2026-10-30'};
test('Signed developmental contracts are leads, not automatic large wins',()=>{
 const now=Date.parse('2026-12-29');
 const v=catOf(filing,'IN',100,null,now);
 assert.ok(v);assert.equal(v.k,'CONTRACT');assert.equal(catFull(v,now),false);
 assert.equal(catOf({...filing,text:'We have not signed two developmental contracts with the Indian Navy'},'IN',100,null,now),null);
 assert.deepEqual(catsOf([{...v,d:'2027-01-01'}],now),[]);
});
test('AI findings require the cited source and a matching excerpt',()=>{
 const f={topic:'Missed catalyst',source:1,quote:'two developmental contracts',analysis:'Check delivery.'};
 assert.equal(verifyReview([f],[filing])[0].citation?.url,null);
 assert.equal(verifyReview([f],[filing])[0].citation?.quote,f.quote);
 for(const bad of [{...f,source:2},{...f,quote:'confirmed 100 crore order'},null])assert.equal(verifyReview([bad],[filing])[0].citation,null);
 assert.throws(()=>verifyReview(null,[]));
});
test('Undefined stops and non-finite scenarios stay unknown',()=>{
 assert.equal(stopBefore([],0),null);
 assert.equal(hurdle(Number.MAX_VALUE,3,5,25),null);
 assert.equal(growthFor({guide:null},Infinity,12),null);
});
test('Cancelled reads never start and long rate limits never retry early',async()=>{
 const original=globalThis.fetch;let calls=0;
 try{
   globalThis.fetch=async()=>{calls++;return new Response(null,{status:429,headers:{'Retry-After':'60'}})};
   await assert.rejects(reviewGet('/read',AbortSignal.abort()));
   assert.equal((await reviewGet('/read',new AbortController().signal)).status,429);
   assert.equal(calls,1);
 }finally{globalThis.fetch=original}
});
import {disclosed,recover} from '../bets-filings';
test('Archived evidence expires, cannot leak forward and never upgrades the quantitative score',()=>{
 const now=Date.parse('2026-12-29');
 const b={t:'DIFFNKG',qs:[{}, {id:'edge',s:'?'}],yes:2,cats:[]} as unknown as Bet;
 const result=recover(b,now);
 assert.equal(result.qs[1].s,'part');assert.equal(result.yes,2);assert.equal(result.cats.length,2);
 assert.equal(recover(result,now),result);
 assert.equal(disclosed('DIFFNKG',Date.parse('2026-06-21')).length,0);
 assert.equal(disclosed('SCPL',Date.parse('2027-03-01')).length,0);
 for(const t of ['KRISHNADEF','DIFFNKG','SCPL','RATEGAIN','ANTELOPUS']){
   assert.ok(disclosed(t,now).length);
   for(const c of disclosed(t,now))assert.equal(catFull(c,now),false);
 }
});

import {batchFindings,evidenceFor,remaining,phaseOf,type Reviewed,type Batch} from '../bet-review';
test('All-company review deduplicates companies and resumes only unprocessed or failed names',()=>{
 const rows:Reviewed[]=(['checked','cached','missing','failed'] as const).map(state=>({ticker:state,state,date:'',findings:[]}));
 assert.deepEqual(remaining(['new','checked','cached','missing','failed','new'],rows),['new','failed']);
 const batch:Batch={id:'a',phase:'running',updated:1000,results:rows,total:8,note:''};
 assert.equal(phaseOf(batch,2000),'running');
 assert.equal(phaseOf(batch,160000),'paused');
});
test('Company evidence is isolated by ticker, official source and exact local quote',()=>{
 const docs=evidenceFor([filing,filing,{...filing,own:false,text:'Rumoured launch this week'}]);
 assert.equal(docs.length,1);
 const item={ticker:'ABC',findings:[{topic:'Missed catalyst',source:1,quote:'two developmental contracts',analysis:'Check delivery.'}]};
 assert.equal(batchFindings('ABC',[item],docs)?.length,1);
 assert.equal(batchFindings('XYZ',[item],docs),null);
 assert.equal(batchFindings('ABC',[item,item],docs),null);
 assert.equal(batchFindings('ABC',[item],[{...filing,text:'No supporting evidence'}]),null);
 assert.deepEqual(batchFindings('ABC',[{ticker:'ABC',findings:[]}],docs),[]);
});
