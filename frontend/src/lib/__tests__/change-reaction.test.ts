import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionWindows, readMove, matchPublication } from '../transformational/reaction';
import { proofUniverse, contrast } from '../ai-screeners/scoped-proof';
import type { AsRow } from '../ai-screeners/core';

test('India holiday, after close, intraday and date-only sessions are distinct',()=>{
  assert.deepEqual(sessionWindows('IN','2026-01-26',null),['2026-01-27']);
  assert.deepEqual(sessionWindows('IN','2026-01-23','2026-01-23T10:00:00Z'),['2026-01-27']);
  assert.deepEqual(sessionWindows('IN','2026-01-23','2026-01-23T09:30:00Z'),['2026-01-23']);
  assert.deepEqual(sessionWindows('IN','2026-01-23',null),['2026-01-23','2026-01-27']);
  assert.deepEqual(sessionWindows('IN','2026-02-31',null),[]);
});
test('NYSE early close, DST and Thanksgiving',()=>{
  assert.deepEqual(sessionWindows('US','2026-11-27','2026-11-27T18:00:00Z'),['2026-11-30']);
  assert.deepEqual(sessionWindows('US','2026-11-26',null),['2026-11-27']);
  assert.deepEqual(sessionWindows('US','2026-07-06','2026-07-06T20:01:00Z'),['2026-07-07']);
});
test('match exact filing source and market date only, never infer from high volume',()=>{
  const report={date:'2026-01-23',url:'https://example.test/a',source:'NSE' as const,at:'2026-01-23T10:30:00Z'};
  const read=(...records:typeof report[])=>matchPublication('IN',report.date,report.url,records);
  assert.equal(read(report),report.at);
  assert.equal(read({...report,url:report.url+'1'}),null);
  assert.equal(read({...report,at:'2026-01-23T20:30:00Z'}),null);
  assert.equal(read(report,{...report,at:'2026-01-23T11:30:00Z'}),null);
});
test('reaction requires completed consecutive sessions, real volume and no quote fill',()=>{
  const bars={t:['2026-01-23','2026-01-27'].map(x=>Date.parse(x)),c:[100,110],v:[100,100]};
  const read=(b=bars,lastBarFromQuote=false,now='2026-01-28')=>readMove('IN','2026-01-27',b,lastBarFromQuote,new Date(now));
  assert.equal(read()?.pct,10);
  assert.equal(read(bars,true),null);
  assert.equal(read({...bars,v:[100,0]}),null);
  assert.equal(read({...bars,t:[Date.parse('2026-01-22'),bars.t[1]]}),null);
  assert.equal(read(bars,false,'2026-01-27T07:30:00Z'),null);
});
test('proof includes the 101st eligible ticker, rejects ambiguous exchange duplicates and explains exclusions',()=>{
  const rows=Array.from({length:101},(_,i)=>({t:'A'+i,mc:1500}));
  const r=proofUniverse('IN',['A100','A0','MISS','BIG'],[...rows,rows[0],{...rows[0],t:'BIG',mc:999999}]);
  assert.deepEqual([...r.included],['A100']);
  assert.deepEqual(r.excluded,{'ambiguous listing':['A0'],'missing from snapshot':['MISS'],'large company':['BIG']});
});
test('compare a strong stage with a real cash contradiction and never treat unknown as failure',()=>{
  const sample=(t:string,state:string,score:number)=>({t,res:{TI:{stage:7,score,checks:[{id:'v-cash',state,why:'cash'}]}}} as unknown as AsRow);
  const a=sample('A','pass',90),b=sample('B','fail',75),c=sample('C','unknown',89);
  assert.equal(contrast([a,b,c])?.counter.t,'B');
  assert.equal(contrast([a,c]),null);
});

import { indexedPassages } from '../ai-screeners/scoped-proof';
test('only current indexed issuer and market can supply a dated call passage',()=>{
  const doc={market:'IN' as const,ticker:'ABC',filedAt:'2026-01-21',url:'https://example.test/a',docId:'x'};
  const e={tool:'Concall / presentation',family:'RADAR',line:'We have received the order.',date:doc.filedAt};
  const run=(docs:Parameters<typeof indexedPassages>[2])=>indexedPassages('IN',new Set(['ABC']),docs,{x:[[e.date,e.line]]},{ABC:[e]});
  assert.equal(run([doc]).lines.ABC[0].url,doc.url);
  assert.equal(run([]).withheld,1);
  assert.equal(run([{...doc,market:'US'},{...doc,ticker:'OTHER'}]).lines.ABC.length,0);
  assert.equal(run([doc,{...doc,url:doc.url+'2'}]).lines.ABC[0].url,undefined);
});
