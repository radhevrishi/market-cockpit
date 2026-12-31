import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingURL,loadRank,cachedRank,invalidateRanks,ResultChanged} from '../call-ranking-client';
import {reviewCall} from '../call-review';
import {withFilingPrecision} from '../results-filing-precision';
import type {BookRow} from '../results-book';

test('projections have a stable order and escape exchange symbols without truncation',()=>{
 const url='/api/v1/results-calls?market=IN';
 assert.equal(rankingURL('IN','',[{t:'M&M'},{t:'ACE'},{t:'ACE'}]),url+'&tickers=ACE,M%26M');
 assert.equal(rankingURL('IN','M&M',[]),url+'&ticker=M%26M');
 for(const rows of [[],[{t:'A,B'}],[{t:'X'.repeat(6500)}],Array(1001).fill({t:'x'})])assert.equal(rankingURL('IN','',rows),url);
});
test('deduplicate requests, reject stale revisions, and keep warnings and invalidated replies out of cache',async t=>{
 const url=rankingURL('IN','ACE',[]);
 let version='v1',warnings:string[]=[];
 const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({market:'IN',rows:[],warnings,version}));
 const a=loadRank('IN','v1',url);
 assert.equal(a,loadRank('IN','v1',url));
 assert.equal(await a,cachedRank('v1',url));
 assert.equal(fetch.mock.callCount(),1);
 invalidateRanks('IN');
 assert.equal(cachedRank('v1',url),undefined);
 await assert.rejects(loadRank('IN','v2',url),ResultChanged);
 version='v2';
 const b=loadRank('IN','v2',url);
 invalidateRanks('IN');await b;
 assert.equal(cachedRank('v2',url),undefined);
 warnings=['Partial'];
 await loadRank('IN','v2',url);
 assert.equal(cachedRank('v2',url),undefined);
});
test('MACPOWER grew but decelerated, conflicting guidance earns no revision or delivery points',()=>{
 const r=withFilingPrecision({t:'MACPOWER',fd:'2026-10-26',q:'Q2 FY27',sq:[86,100,95,120],sg:39.5,pg:44.4,gd:'raised'} as BookRow,'IN');
 const a=reviewCall(r,'IN',[]);
 assert.deepEqual([a.prev,a.now,a.delta,a.parts[0].points,a.parts[0].available],[56.1,40.4,-15.7,0,20]);
 assert.deepEqual([a.direction,a.parts[1].available,a.parts[4].available],[0,0,0]);
 assert.match(a.context[1]! ,/conflicting/);
 assert.ok(a.risks.includes('Sales slowing'));
 assert.match(a.prevSalesSource!,/page=3/);
});
test('AUM and margin forecasts are visible without credit for a sales or earnings raise',()=>{
 for(const t of ['STLTECH','SATIN','COFORGE','YASHO']){
  const fd=t==='STLTECH'||t==='COFORGE'?'2026-10-23':'2026-10-28';
  const r=withFilingPrecision({t,fd,q:'Q2 FY27',sq:[]} as unknown as BookRow,'IN');
  const a=reviewCall(r,'IN',[]);
  assert.match(a.context[1]!,/AUM|margin/);assert.match(a.guidanceSource!,/#page=/);
  assert.equal(a.parts[1].available,0);
  assert.equal(a.parts[4].available,0);
 }
});
test('a background refresh is visible immediately and never masks the completed response',async t=>{
 const url=rankingURL('US','',[{t:'TEST'}]);
 let stale=true,now=10000;
 t.mock.method(Date,'now',()=>now);
 t.mock.method(globalThis,'fetch',async()=>Response.json({market:'US',version:'v3',rows:[],warnings:[]},{headers:{'X-Call-Cache':stale?'refreshing':'hit'}}));
 assert.equal((await loadRank('US','v3',url)).refreshing,true);
 assert.equal(cachedRank('v3',url)?.refreshing,true);
 now+=4000;
 assert.equal(cachedRank('v3',url),undefined);
 stale=false;
 assert.equal((await loadRank('US','v3',url)).refreshing,undefined);
 assert.ok(cachedRank('v3',url));
 invalidateRanks('US');
});
