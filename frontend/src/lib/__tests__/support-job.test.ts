import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supportJob,ipoMailJob} from '../command-center/support-job';
import {supportEmail} from '../command-center/support-email';
import {readSettings,type Mk} from '../autopilot';
import {ownerMailReady,sendOwnerReport} from '../owner-notify';
import type {ScreenRow} from '../screener/types';

function setup(m:Mk='IN',day='2026-12-03'){
 const storage=new Map<string,any>(),locks=new Set<string>(),sent:any[]=[];
 const settings=readSettings(null);
 const basics={ema50:90,ema200:80,revQYoY:25,'adv$':15,mc:1000,scanAt:day};
 const rows=[{...basics,t:'A',px:101,sma50:100,sma200:80},{...basics,t:'B',px:98,sma50:108,sma200:100}] as ScreenRow[];
 let reads=0;
 const io:NonNullable<Parameters<typeof supportJob>[3]>={
  read:async k=>storage.get(k)??(locks.has(k)?'held':null), write:async(k,v)=>{storage.set(k,v)},
  claim:async k=>{if(locks.has(k))return false;locks.add(k);return true},
  filters:async()=>({}), minimum:()=>1, available:()=>true, ready:()=>true, settings:async()=>settings,
  warm:async()=>({} as any),
  snapshot:async()=>{reads++;return {market:m,builtAt:day+(m==='IN'?'T11:40:00Z':'T23:00:00Z'),rows,meta:{}}},
  send:async msg=>{sent.push(msg);return {state:'sent',usage:{},status:200}},
 };
 const run=(time=day+'T12:18:00Z')=>supportJob({log:()=>{}},m,new Date(time),io);
 return {sent,io,run,rows,settings,storage,unlock:()=>locks.clear(),reads:()=>reads};
}
test('only one grouped email per session across retries, overlap and restarts',async()=>{
 const x=setup();
 await Promise.all([x.run(),x.run()]);
 x.unlock();await x.run('2026-12-03T14:18:00Z');
 assert.equal(x.reads(),1);assert.equal(x.sent.length,1);
 assert.match(x.sent[0].subject,/1 at 50DMA · 1 at 200DMA/);
 assert.match(x.sent[0].text,/A +₹101.00 +50DMA ₹100.00 \(\+1.00%\)/);
 assert.match(x.sent[0].html,/support%3A200/);
});
test('no prior session on a holiday or before the close, no disabled market, missing storage or recipients',async()=>{
 const x=setup();
 await x.run('2026-12-03T08:18:00Z');await x.run('2026-12-06T14:18:00Z');
 x.settings.topics['support-IN']='never';await x.run();assert.equal(x.reads(),0);
 x.unlock();x.settings.topics['support-IN']='now';x.io.available=()=>false;
 assert.equal((await x.run()).ok,false);
 x.io.available=()=>true;x.io.ready=()=>false;assert.equal((await x.run()).ok,false);
 assert.equal(x.sent.length,0);
 const y=setup('US');await y.run('2026-12-25T23:18:00Z');assert.equal(y.reads(),0);
});
test('empty or partial snapshots never send an incorrect report and a later build can recover',async()=>{
 const x=setup();x.rows[0].scanAt='2026-12-02';assert.equal((await x.run()).ok,false);
 assert.equal(x.sent.length,0);x.unlock();x.rows[0].scanAt='2026-12-03';await x.run();
 assert.equal(x.sent.length,1);
 const y=setup();y.rows.forEach(r=>r.px=400);await y.run();assert.equal(y.sent.length,0);
});
test('Friday US close survives quiet hours and waits for Monday in Berlin, with no reread',async()=>{
 const x=setup('US','2026-12-04');
 await x.run('2026-12-04T23:18:00Z');x.unlock();
 await x.run('2026-12-05T07:18:00Z');x.unlock();assert.equal(x.sent.length,0);
 await x.run('2026-12-07T06:18:00Z');
 assert.equal(x.sent.length,1);assert.match(x.sent[0].subject,/US support · 2026-12-04/);
 assert.equal(x.reads(),1);
});
test('transient throttling observes Retry-After, freezes the draft and keeps the provider key',async()=>{
 const x=setup(),send=x.io.send;
 x.io.send=async msg=>{x.sent.push(msg);return {state:'error',status:429,usage:{retryAfter:4000}}};
 await x.run();x.unlock();x.io.send=send;x.rows[0].px=110;
 await x.run('2026-12-03T13:18:00Z');assert.equal(x.sent.length,1);
 await x.run('2026-12-03T14:18:00Z');assert.equal(x.sent.length,2);
 assert.deepEqual(x.sent[0],x.sent[1]);
});
test('permanent errors and quota exhaustion stop repeated sends',async()=>{
 for(const status of [403,429]){
  const x=setup();
  x.io.send=async msg=>{x.sent.push(msg);return {state:'error',status,usage:status===429?{quota:'monthly'}:{}}};
  await x.run();x.unlock();await x.run('2026-12-03T15:18:00Z');assert.equal(x.sent.length,1);
 }
});
test('provider adapter sends to one configured owner only, no Telegram or exposed address',async()=>{
 const orig=process.env,fetch=globalThis.fetch;
 try{
  process.env={NODE_ENV:'test',RESEND_API_KEY:'fake',NOTIFY_EMAIL_TO:'a@example.org,b@example.org'};
  assert.equal(ownerMailReady(),false);
  process.env.NOTIFY_EMAIL_TO='a@example.org';
  globalThis.fetch=async (url,init)=>{
    assert.equal(url,'https://api.resend.com/emails');assert.equal(new Headers(init?.headers).get('idempotency-key'),'same');
    assert.deepEqual(JSON.parse(String(init?.body)).to,['a@example.org']);
    return Response.json({name:'daily_quota_exceeded',message:'a@example.org'},{status:429,headers:{'x-resend-daily-quota':'100','x-resend-monthly-quota':'1021'}});
  };
  const r=await sendOwnerReport({subject:'Support',text:'matches',idempotencyKey:'same'});
  assert.equal(r.usage.dailyUsed,100);assert.equal(r.usage.monthlyUsed,1021);assert.equal(r.usage.quota,'daily');
  assert.equal(r.status,429);assert.doesNotMatch(JSON.stringify(r),/example/);
 }finally{process.env=orig;globalThis.fetch=fetch}
});
test('largest support reports keep every symbol and escape HTML',()=>{
 const fifty=Array.from({length:4300},(_,i)=>({ticker:i?'XYZ'+i:'<b>X</b>',name:'A',price:12,average:12,gapPct:0,score:1}));
 const report=supportEmail({market:'US',session:'2026-12-03',total:4300,fresh:4300,unique:4300,scope:{smallMid:true,liquidOnly:true,salesOnly:true,bothEMA:true,above200:true},fifty,twoHundred:[]});
 assert.ok(Buffer.byteLength(report.html!)<92000);assert.match(report.html!,/XYZ4299/);
 assert.doesNotMatch(report.html!,/<b>X/);assert.match(report.text,/XYZ4299/);
});

test('an incomplete universe or missing moving averages cannot produce an empty success',async()=>{
 const x=setup();x.io.minimum=()=>10;
 assert.equal((await x.run()).ok,false);
 x.unlock();x.io.minimum=()=>1;x.rows.forEach(r=>r.sma50=null);
 assert.equal((await x.run()).ok,false);assert.equal(x.sent.length,0);
});
test('a provider hold beyond the idempotency window cannot turn into an immediate retry',async()=>{
 const x=setup();
 x.io.send=async msg=>{x.sent.push(msg);return {state:'error',status:429,usage:{retryAfter:86400}}};
 await x.run();x.unlock();await x.run('2026-12-03T15:18:00Z');assert.equal(x.sent.length,1);
});

test('an accepted legacy full-market report gets one correction, with one line per stock',async()=>{
 const x=setup();
 x.storage.set('support-mail:v1:IN:2026-12-03',{state:'accepted'});
 x.storage.set('support-mail:v1:IN:2026-12-03:draft',{fifty:[{ticker:'STALE'}]});
 x.rows[0].sma200=98;
 x.rows[1].revQYoY=19;
 await x.run();x.unlock();await x.run('2026-12-03T14:18:00Z');
 assert.equal(x.sent.length,1);
 const r=x.sent[0];
 assert.match(r.subject,/Correction .*1 stock .*1 at 50DMA .*1 at 200DMA .*1 at both/);
 assert.equal(r.text.split('\n').filter((s:string)=>s.startsWith('A   ')).length,1);
 assert.match(r.text,/50DMA ₹100.00 .*200DMA ₹98.00/);
 assert.doesNotMatch(r.html,/STALE|symbol=B/);
 assert.equal(r.idempotencyKey,'support-mail:v2:IN:2026-12-03');
});
test('failed preference reads never fall back to a full-market email',async()=>{
 const x=setup();x.io.filters=async()=>{throw Error('offline')};
 await assert.rejects(x.run(),/offline/);
 assert.equal(x.sent.length,0);
});
test('missing filter inputs defer the report until the closing snapshot recovers',async()=>{
 for(const key of ['ema200','ema50','revQYoY','mc'] as const){
  const x=setup();
  const valid=x.rows[0][key];assert.ok(valid!=null);
  x.rows.forEach(r=>r[key]=null);
  assert.equal((await x.run()).ok,false);
  assert.equal(x.sent.length,0);
  x.unlock();x.rows.forEach(r=>r[key]=valid);
  await x.run('2026-12-03T14:18:00Z');assert.equal(x.sent.length,1);
 }
});

function cross(day='2026-12-03',close=104.44,previous='2026-12-02'){
 return {session:day,state:'checked',hit:{
   anchor:'2025-01-03',previous,previousClose:99,previousVwap:100,day,
   close,vwap:100,lastClose:close,lastVwap:100,crossings:1,source:'Yahoo daily',
 }} as const;
}

test('IPO mail takes only new Command Center crosses, sorts by VWAP distance and runs independently of DMA',async()=>{
 const x=setup();
 x.rows[0].ipoCross=cross('2026-12-03',101.05);
 x.rows[1].ipoCross=cross();
 x.rows[1].ema200=200;x.rows[1].revQYoY=-10;
 const day=new Date('2026-12-03T12:24:00Z');
 const run=()=>ipoMailJob({log:()=>{}},'IN',day,x.io);
 await x.run();await Promise.all([run(),run()]);x.unlock();await run();
 assert.equal(x.sent.length,2);
 const r=x.sent[1];
 assert.equal(r.idempotencyKey,'ipo-vwap-mail:v1:IN:2026-12-03');
 assert.match(r.text,/B \+4.44%\nA \+1.05%/);assert.match(r.html,/screen=ipo-vwap-cross&amp;symbol=B/);
 assert.match(r.subject,/2 new reclaims/);
});
test('IPO scan waits for a complete session and never re-sends older winners or stocks that lost VWAP',async()=>{
 const x=setup();
 const run=()=>ipoMailJob({log:()=>{}},'IN',new Date('2026-12-03T12:24:00Z'),x.io);
 x.rows[0].ipoCross={...cross('2026-12-02',103,'2026-12-01'),session:'2026-12-03'};
 x.rows[1].ipoCross=cross('2026-12-02');
 assert.equal((await run()).ok,false);
 x.unlock();x.rows[1].ipoCross=cross('2026-12-03',99);
 assert.equal((await run()).ok,true);assert.equal(x.sent.length,0);
 assert.equal(x.storage.get('ipo-vwap-mail:v1:IN:2026-12-03').state,'empty');
});
test('US IPO quiet hours preserve the dated report, market switches are independent',async()=>{
 const x=setup('US');
 x.rows[0].ipoCross=cross();x.rows[1].ipoCross={session:'2026-12-03',state:'noAnchor'};
 const run=(time:string)=>ipoMailJob({log:()=>{}},'US',new Date(time),x.io);
 x.settings.topics['ipo-US']='never';
 await run('2026-12-03T23:24:00Z');assert.equal(x.reads(),0);
 x.unlock();x.settings.topics['ipo-US']='now';
 await run('2026-12-03T23:24:00Z');assert.equal(x.sent.length,0);
 x.unlock();await run('2026-12-04T06:24:00Z');
 assert.equal(x.sent.length,1);assert.match(x.sent[0].subject,/US IPO VWAP .*1 new reclaim · 2026-12-03/);
});
