import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { reactionForChart, markerLabel, dedupeFeed, type RxBar, type FeedEvent } from '../command-center/event-feed';
import { useEventFeed } from '../../components/command-center/EventsPanel';

const days=['2026-11-25','2026-11-27','2026-11-30','2026-12-01'];
const bars:RxBar[]=days.map((date,i)=>({t:Date.parse(date+'T15:00:00Z'),o:100,h:120,l:90,c:100+i*10,v:1000}));
const filing:FeedEvent={date:days[1],id:'abc',title:'Result',kind:'RESULTS',source:'SEC',importance:3};
test('US early close, before close vs at close and no hindsight on date-only filings',()=>{
 const during=reactionForChart({...filing,at:days[1]+'T17:59:00Z'},bars,'US');
 assert.equal(during.sessionDate,days[1]);
 assert.equal(during.gap,null,'gap before publication is not a reaction');
 const after=reactionForChart({...filing,at:days[1]+'T18:00:00Z'},bars,'US');
 assert.equal(after.sessionDate,days[2]);
 assert.equal(after.day,9.1);
 for(const high of [1,2]){
  const r=reactionForChart(filing,bars.map((b,i)=>({...b,v:i===high?1000000:10})),'US');
  assert.equal(r.sessionDate,days[2]);
  assert.equal(r.timing,'date only');
 }
});
test('NSE close and weekend, missing bars, historical gaps and corrections',()=>{
 const b=['2026-12-04','2026-12-07'].map(d=>({...bars[0],t:Date.parse(d+'T04:30:00Z')}));
 const x={...filing,source:'NSE' as const,date:'2026-12-04'};
 assert.equal(reactionForChart({...x,at:x.date+'T10:00:00Z'},b,'IN').sessionDate,'2026-12-07');
 assert.equal(reactionForChart({...x,date:'2026-12-05'},b,'IN').sessionDate,'2026-12-07');
 assert.equal(reactionForChart({...x,date:'2026-10-01'},b,'IN').s,null);
 assert.equal(reactionForChart(filing,bars.filter((_,i)=>i!==2),'US').s,null);
 assert.equal(reactionForChart({...filing,date:'2026-02-31'},bars,'US').s,null);
 assert.equal(markerLabel({...x,title:'Revised results'}),'Rev');
 assert.equal(markerLabel({...x,kind:'CAPACITY',title:'Plant commissioned'}),'Exec');
 assert.equal(markerLabel({...x,kind:'CAPACITY',title:'Plant not commissioned'}),'C');
 assert.equal(markerLabel({...x,kind:'CAPACITY',title:'Plant to be commissioned'}),'C');
});
test('result grade merge preserves the official timestamp and document',()=>{
 const timed={...filing,at:days[1]+'T15:00:00Z',url:'https://example.test/a'};
 const graded={...filing,source:'graded' as const,id:'b',grade:'STRONG'};
 for(const entries of [[timed,graded],[graded,timed]]){
  const [x]=dedupeFeed(entries);
  assert.equal(x.at,timed.at); assert.equal(x.url,timed.url); assert.equal(x.grade,graded.grade);
 }
});
test('late A and B cannot replace C, and a response for the wrong market is rejected',async()=>{
 const dom=new JSDOM('<div id="app"></div>',{url:'https://example.test/'});
 const saved=new Map(['window','document','fetch','IS_REACT_ACT_ENVIRONMENT'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const complete=new Map<string,(r:Response)=>void>();
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
  fetch:(url:string)=>new Promise<Response>(resolve=>complete.set(new URL(url,'https://example.test/').searchParams.get('ticker')!,resolve))});
 const {createRoot}=await import('react-dom/client');
 const el=document.getElementById('app')!,root=createRoot(el);
 function Panel({ticker}:{ticker:string}){
  const feed=useEventFeed(true,'IN',ticker);
  return React.createElement('span',{},feed?.events[0]?.title || feed?.error || 'waiting');
 }
 try {
  for(const ticker of ['A','B','C']) await act(async()=>root.render(React.createElement(Panel,{ticker})));
  for(const ticker of ['C','A','B']){
   await act(async()=>complete.get(ticker)!(Response.json({ok:true,market:'IN',ticker,events:[{...filing,title:ticker}]})));
   assert.equal(el.textContent,'C');
  }
  await act(async()=>root.render(React.createElement(Panel,{ticker:'D'})));
  await act(async()=>complete.get('D')!(Response.json({ok:true,market:'US',ticker:'D',events:[filing]})));
  assert.match(el.textContent!,/unavailable/);
 } finally {
  await act(async()=>root.unmount());
  dom.window.close();
  for(const [k,v] of saved) if(v) Object.defineProperty(globalThis,k,v); else Reflect.deleteProperty(globalThis,k);
 }
});
