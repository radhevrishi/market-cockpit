import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectionAnswer,validReferences,scopedSearch} from '../ask-selection';

test('restrict before retrieval for 101 companies and preserve later batches', async()=>{
 const tickers=Array.from({length:101},(_,i)=>'TEST'+i);
 const index=Array.from({length:80},()=> 'OTHER').concat('TEST100');
 const seen:string[]=[];
 const result=await scopedSearch(tickers,async ids=>{
   assert.ok(ids.length<=100);seen.push(...ids);
   return {ok:true,results:index.filter(t=>ids.includes(t)).slice(0,80)};
 },new AbortController().signal);
 assert.deepEqual(result,{ok:true,results:['TEST100']});
 assert.deepEqual(seen,tickers);
 assert.equal(selectionAnswer('How many companies in this selection?',tickers),'101 distinct symbols');
 assert.equal(selectionAnswer('Is TEST100 in this list?',tickers),'TEST100 is included');
 assert.equal(selectionAnswer('Which are the best?',tickers),'');
 assert.match(selectionAnswer('Why are 15 beats shown but only 12 listed?',tickers.slice(0,12),{Rejected:2,Criteria:1}),/12 visible.*Rejected 2.*Criteria 1/);
});
test('failed and aborted retrieval, revoked sources and fabricated quotations',async()=>{
 const ctl=new AbortController();
 assert.deepEqual(await scopedSearch(['A'],async()=>{throw Error('offline')},ctl.signal),{ok:false,results:[]});
 ctl.abort();
 await assert.rejects(scopedSearch(['A'],async()=>({ok:true,results:[]}),ctl.signal));
 const docs=[{id:'D1',excerpt:'We expect 15% growth.'}];
 assert.equal(validReferences('“15% growth” [D1]',docs),true);
 assert.equal(validReferences('“15% growth” [D2]',docs),false);
 assert.equal(validReferences('“15% growth” [D1]',[]),false);
 assert.equal(validReferences('"20% growth" [D1]',docs),false);
});
