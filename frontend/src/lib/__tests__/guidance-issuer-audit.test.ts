import {test} from 'node:test';
import assert from 'node:assert/strict';
import {issuerAudit,auditCsv} from '../guidance-board/issuer-audit';
import {retainTargets,archivedPriors} from '../guidance-board/prior-targets';
import {checkTranscript,replayIndia} from '../guidance-board/india-recheck';
import {indiaRevisionQuotes} from '../guidance-board/sector-revisions';
import {tidy,fromFirst} from '../guidance-board/normalise';
import type {GbRecord,GbRow} from '../guidance-board/types';
import type {GuReviewItem} from '../guidance-upgrades-types';
import type {GuidanceDocIndexRow,GuidanceDoc} from '../guidance-docs-types';
const today='2027-01-02',cutoff='2026-09-05';
function first(d:string,n:number,t='FIRM'){
  const url='https://issuer.example/'+t+d+'.pdf';
  const raw='We '+(n>1000?'are raising our':'expect')+' FY27 consolidated revenue guidance '+(n>1000?'to':'of')+' ₹'+n+' crore.';
  return fromFirst({id:t+d,market:'IN',ticker:t,announcement_date:d,status:'first_guidance',figures:[raw],
    primarySourceUrl:url,primarySourceState:'read_numbers_found',sources:[{tier:'PRIMARY',name:t,date:d,url}],
    firstPoints:[{raw,metric:'REVENUE',low:n,high:n,period:'FY27',midpoint:n,isGrowthRate:false,currency:'INR',unit:'Cr'}]} as GuReviewItem,today)!;
}
const old=first('2026-08-03',1000),latest=first('2026-11-02',1200);
test('a first target survives the reporting window as a comparator only',()=>{
  const aug=retainTargets([], [old], '2026-06-01', '2026-09-01');
  const current=retainTargets(aug,[latest],cutoff,today);
  const bind=()=>tidy([latest],archivedPriors(current,cutoff)).rows;
  assert.equal(current.length,2);
  assert.deepEqual(bind().map(r=>[r.t,r.k,r.ch[0].d,r.ch[0].priorSource?.d]),[['FIRM','RAISE',20,old.d]]);
  assert.deepEqual(retainTargets(current,[latest],cutoff,today),current);
  assert.equal(latest.ch[0].b,null);
  assert.equal(retainTargets(current,[],'2027-06-01','2027-09-01').length,0);
  assert.equal(retainTargets([latest],[],cutoff,today).length,0);
});
test('hidden history never bypasses conflict, recency, issuer, source or reporting scope',()=>{
  const cases:GbRecord[][]=[[old,first(old.d,900)],[{...old,k:'UNSURE'}],[first('2026-05-01',1000)],
    [{...old,t:'OTHER'}],[{...old,src:{...old.src,primary:false}}],[{...old,src:latest.src}],
    [{...old,ch:old.ch.map(c=>({...c,scope:'standalone'}))}]];
  for(const rows of cases)assert.equal(tidy([latest],archivedPriors(rows,cutoff)).rows[0].k,'INITIATE');
  const intervening={...first('2026-10-01',1100),k:'UNSURE' as const};
  assert.equal(tidy([intervening,latest],archivedPriors([old],cutoff)).rows.at(-1)?.k,'INITIATE');
});
test('one issuer per market, multiple active events, unscored and superseded outcomes stay separate',()=>{
  const row=(t:string,m:string,k:string,score:number|null=null,newer:string|null=null)=>({...latest,t,id:t+k+score,m,k,newer,head:0,research:{score}} as GbRow);
  const a=issuerAudit([row('A','US','RAISE',44),row('A','US','RAISE'),row('A','IN','RAISE'),
    row('B','IN','RAISE',80,today),row('B','IN','INITIATE'),row('C','IN','UNSURE'),row('=D','IN','INITIATE')]);
  assert.deepEqual([a.events,a.scored,a.raised,a.companies.length],[3,1,2,5]);
  assert.deepEqual(a.counts,[1,1,1,1,0,0,1,0]);
  assert.match(auditCsv(a.companies),/"'=D"/);
  assert.equal(auditCsv(a.companies).split('\r\n').length,6);
  assert.equal(issuerAudit([]).raised,0);
});
const quote='We are raising our FY27 consolidated revenue guidance from INR 1000 crore to INR 1200 crore.';
const call='MANAGEMENT: MR. ANIL SHAH - CEO. Moderator: Welcome. Anil Shah: '+('We launched production. '.repeat(84))+quote+
  ' Moderator: Thank you. Anil Shah: We see more opportunities ahead. Moderator: Closing.';
function doc(i:number):GuidanceDocIndexRow{
  return {docId:i.toString(16).padStart(20,'0'),market:'IN',kind:'TRANSCRIPT',filedAt:'2026-10-29',ticker:'S'+i,
    textChars:call.length,company:'Company '+i,url:'https://example.test/'+i+'.pdf'};
}
const get=(x:GuidanceDocIndexRow,text=call)=>({...x,text,originalChars:text.length} as GuidanceDoc);
test('transcript attribution, unrelated issuers, gaps and forwarded documents',()=>{
  const d=doc(1);
  assert.deepEqual(checkTranscript(get(d),d,indiaRevisionQuotes),[quote]);
  assert.deepEqual(checkTranscript(get(doc(2)),d,indiaRevisionQuotes),[]);
  assert.deepEqual(checkTranscript({...get(d),forwarded:true},d,indiaRevisionQuotes),[]);
  for(const changed of ['[…] '+quote,'Moderator: '+quote])
    assert.deepEqual(checkTranscript(get(d,call.replace(quote,changed)),d,()=>[quote]),[]);
});
test('backfill stops at its read limit, resumes and keeps retryable omissions distinct',async()=>{
  const docs=Array.from({length:25},(_,i)=>doc(i));
  let n=0;
  const read=async(id:string)=>{n++;return id===doc(1).docId?null:get(docs.find(d=>d.docId===id)!)};
  const scan=(prior?:Awaited<ReturnType<typeof replayIndia>>['state'])=>replayIndia(docs,prior,today,cutoff,new Set(['S24']),read,indiaRevisionQuotes);
  const a=await scan();
  assert.equal(n,20);assert.equal(a.counts.pending,5);assert.equal(a.counts.missing,1);
  assert.equal(a.index.at(-1)?.revisionQuotes?.[0],quote);
  const b=await scan(a.state);assert.equal(b.counts.pending,0);assert.equal(b.counts.matched,24);
  const c=await scan(b.state);assert.equal(n,25);assert.deepEqual(c.index,b.index);
  assert.ok(docs.every(d=>!d.revisionQuotes));
});

import {indiaScope} from '../guidance-board/india-scope';
test('TD Power order inflow is not sales. Scope stays under review and cannot be scored',()=>{
  const r=first('2026-11-19',2900,'TDPOWERSYS');
  r.src.u='https://www.bseindia.com/xml-data/corpfiling/AttachLive/dab07915-b382-4b02-bbe8-f8b5724cb3c4.pdf';
  r.ch[0].a=[2900,3000];
  r.ch[0].quote='We revised our final guidance for FY27, our final guidance to INR2,900 crores-INR3,000 crores.';
  const x=indiaScope(r);
  assert.equal(x.k,'UNSURE');
  assert.equal(x.ch[0].d,null);
  assert.equal(x.ch[0].priorSource?.d,'2026-08-12');
  assert.deepEqual(x.ch[0].b,[2600,2600]);
  assert.equal(indiaScope(x),x);
  assert.equal(indiaScope({...r,t:'NEW'}).k,'INITIATE');
  assert.equal(indiaScope({...r,d:'2026-11-20'}).k,'INITIATE');
  assert.equal(indiaScope({...r,src:{...r.src,u:r.src.u+'x'}}).k,'INITIATE');
});
test('do not publish a pre-tax target as net profit growth',()=>{
  const r=first('2026-11-20',4,'TVSSCS');
  const c={...r.ch[0],m:'NET_PROFIT' as const,pct:true,name:'Net profit growth',quote:'We are committed to 4% PBT that we had earlier mentioned.'};
  const fixed=indiaScope({...r,ch:[c]});
  assert.equal(fixed.ch[0].name,'Profit before tax');
  assert.equal(fixed.ch[0].yoy,false);
  assert.equal(indiaScope({...r,ch:[{...c,b:[3,3]}]}).k,'UNSURE');
  assert.equal(indiaScope({...r,ch:[{...c,quote:'We expect 4% PAT growth.'}]}).ch[0].m,'NET_PROFIT');
});
test('the revision must refer to the target, with matching acquisition scope and a management statement',()=>{
  for(const quote of ['We are raising funds and expect FY27 consolidated revenue of ₹1200 crore.',
    'We increased prices and expect FY27 consolidated revenue of ₹1200 crore.',
    'We raised our FY27 consolidated revenue target to ₹1200 crore including acquired businesses.',
    'They raised the FY27 consolidated revenue guidance to ₹1200 crore.']){
    const r={...latest,ch:[{...latest.ch[0],quote}]};
    assert.equal(tidy([old,r]).rows.at(-1)?.k,'INITIATE',quote);
    assert.equal(tidy([r],archivedPriors([old],cutoff)).rows[0].k,'INITIATE',quote);
  }
});
test('source changes replace stale quotes and new ingestion suppresses replay',async()=>{
  const d=doc(1);
  const a=await replayIndia([d],undefined,today,cutoff,new Set(),async()=>get(d),indiaRevisionQuotes);
  const moved={...d,url:'https://example.test/alternate.pdf'};
  const b=await replayIndia([moved],a.state,today,cutoff,new Set(),async()=>get(moved,call.replace('1200','1300')),indiaRevisionQuotes);
  assert.match(b.index[0].revisionQuotes![0],/1300/);
  assert.equal((await replayIndia([{...d,revisionParser:1}],a.state,today,cutoff,new Set(),async()=>{throw Error('must not fetch')},indiaRevisionQuotes)).counts.eligible,0);
});
