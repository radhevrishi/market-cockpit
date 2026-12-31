import test from 'node:test';
import assert from 'node:assert/strict';
import {holdingQueue,saveHoldingReview,readHoldingReview,reviewState,libraryPath,resolvePassage,readHandoff,passHolding} from '../holding-review';
import type {LibEntry,LibLine} from '../company-library';
const line={move:'LOWERED',text:'15%',before:'20%',metric:'REVENUE',period:'FY27',date:'2026-10-10',url:'https://example.test/a',quote:'We now expect sales growth of 15% for FY27.'} as LibLine;
const row={symbol:'ABC',cmp:100,weight:4,quantity:10,currentValue:1000};
const today='2026-10-15',at=Date.parse(today);
const queue=(m:'IN'|'US'='IN',l=line,r=row)=>holdingQueue(m,[r],new Map(),new Map([['ABC',{t:'ABC',lines:[l]} as LibEntry]]),today)[0];
const memory=()=>{const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}}};
test('cut with prior amount outranks exposure even outside discovery, one row per holding',()=>{
 const rows=holdingQueue('IN',[{...row,symbol:'B',weight:30},{...row,symbol:'ABC-BE',weight:25}],new Map(),new Map([['ABC',{t:'ABC',lines:[line]} as LibEntry]]),today);
 assert.deepEqual(rows.map(x=>x.symbol),['ABC-BE','B']);
 assert.match(rows[0].why,/20% → 15%/);
 assert.equal(queue('US',{...line,check:'segment'}),undefined);
 assert.equal(queue('US',{...line,date:'2027-01-01'}),undefined);
 assert.equal(queue('US',{...line,url:'javascript:alert(1)'}),undefined);
});
test('review stays closed through quote noise, reopens on revision, quantity change and due date, isolated by market',()=>{
 const store=memory(),x=queue();
 assert.equal(saveHoldingReview(store,x,null,'2026-11-01',at),true);
 const prior=readHoldingReview(store,x.key,at)!;
 assert.equal(readHoldingReview(store,queue('US').key,at),null);
 assert.equal(reviewState(queue('IN',line,{...row,cmp:101}),prior,today),'reviewed');
 assert.equal(reviewState(queue('IN',{...line,text:'12%'}),prior,today),'changed');
 assert.equal(reviewState(queue('IN',line,{...row,quantity:8}),prior,today),'changed');
 assert.equal(reviewState(x,prior,'2026-11-01'),'due');
 assert.equal(saveHoldingReview(store,x,null,'2026-11-02',at+1),false);
 assert.equal(saveHoldingReview(store,x,prior,null,at+2),true);
 assert.equal(readHoldingReview(store,x.key,at+2),null);
});
test('blocked, corrupt and future records fail open',()=>{
 const store=memory(),x=queue();
 store.setItem(x.key,'{');
 assert.equal(readHoldingReview(store,x.key,at),null);
 assert.equal(saveHoldingReview(store,x,null,today,at),false);
 assert.equal(store.getItem(x.key),'{');
 assert.equal(saveHoldingReview({...memory(),setItem:()=>{throw Error()}},x,null,today,at),false);
});
test('only an unambiguous exact passage is linked',()=>{
 const path=libraryPath('US','ABC'),r={url:line.url!,date:line.date!,metric:'Revenue',quote:line.quote,period:line.period,version:'v2',index:0,doc:'a'};
 const data={market:'US',entry:{t:'ABC',lines:[line]},history:{rows:[r]}};
 assert.match(resolvePassage(path,line,data),/doc=a&version=v2&period=FY27&passage=0/);
 for(const rows of [[r,r],[{...r,date:today}],[{...r,quote:'Other'}],[{...r,period:'Q1 FY27'}]])assert.equal(resolvePassage(path,line,{...data,history:{rows}}),path);
 assert.equal(resolvePassage(path,line,{...data,market:'IN'}),path);
});
test('chart handoff requires same market, selected listing, source and recent context',()=>{
 const store=memory(),x=queue(),from=libraryPath('IN','ABC'),selection={market:'IN' as const,selected:'ABC',from,at:at+10};
 passHolding(store,x,null,from,at);
 assert.equal(readHandoff(store,selection,at+100)?.version,x.version);
 for(const s of [{...selection,market:'US' as const},{...selection,selected:'B'},{...selection,from:'/other'}]) assert.equal(readHandoff(store,s,at+100),null);
 assert.equal(readHandoff(store,selection,at+3600000),null);
});
