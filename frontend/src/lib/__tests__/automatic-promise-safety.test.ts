import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticPromises} from '../automatic-promises';
import {recoveryQueue} from '../call-backfill';
import type {BookRow,BookAnswer} from '../results-book';
import type {Document,Commitment} from '../call-review';
import type {CallSource} from '../call-discovery';
import type {ExtractedGuidance as Guidance} from '../guidance-docs-types';

const root='https://nsearchives.nseindia.in/corporate/';
const row={t:'NEWCO',q:'Q3 FY28',fd:'2028-01-26',reportedSales:180,sg:25,
 salesBasis:'consolidated',url:root+'result.pdf'} as BookRow;
const growth='We expect Q3 FY28 consolidated revenue growth of 25% YoY.';
const record=(text=growth,day='2027-10-28'):Commitment=>({day,url:root+day+'.pdf',text});
const guide=(changes:Partial<Guidance>={}):Guidance=>({
 metric:'REVENUE_GROWTH',metricLabel:'Revenue growth',basis:'REPORTED',status:'NEW',unit:'%',low:25,high:null,currency:'INR',
 period:'Q3 FY28',periodKind:'QUARTER',quote:growth,confidence:1,...changes,
});
const prior=(g:Guidance,day='2027-10-28'):Document=>({day,url:root+day+'.pdf',kind:'TRANSCRIPT',rows:[g]});
const score=(records:Commitment[]=[],docs:Document[]=[],r=row)=>automaticPromises(r,'IN',docs,[],records,r.sg);
test('a later quarter and a previously unseen company can match a precise target once across sources',()=>{
 const x=score([record(),record(growth,'2027-07-26')],[prior(guide())]);
 assert.equal(x.comparisons.length,1);
 assert.equal(x.comparisons[0].met,true);
 assert.equal(x.comparisons[0].actualUrl,row.url);
 assert.equal(x.comparisons[0].day,'2027-10-28');
 assert.equal(x.pending.length,0);
});
test('a conflicting target on the same day is unscored and a newer clear revision replaces an older target',()=>{
 const changed=growth.replace('25%','30%');
 const ambiguous=score([record(changed),record()]);
 assert.equal(ambiguous.comparisons.length,0);
 assert.equal(ambiguous.pending.length,1);
 const x=score([record(changed),record(growth,'2027-07-26')]);
 assert.equal(x.comparisons.length,1);
 assert.equal(x.comparisons[0].met,false);
});
test('company-wide growth cannot be inferred from analyst assumptions, exports or another period',()=>{
 for(const t of ['You expect','We expect export','If funding closes, we expect','We had predicted']){
  const text=growth.replace('We expect',t);
  assert.equal(score([record(text)]).comparisons.length,0,text);
 }
 for(const p of ['Q3 CY28','Q3 FY27','Q2 FY28','H1 FY28','Q3 and Q4 FY28','FY28','Q3 FY28 and Q3 FY29']){
  assert.equal(score([record(growth.replace('Q3 FY28',p))]).comparisons.length,0,p);
 }
 assert.equal(score([record(growth,row.fd)]).comparisons.length,0);
 assert.equal(score([record(growth,'2028-01-27')]).comparisons.length,0);
});
test('standalone growth guidance cannot be credited against consolidated or unidentified results',()=>{
 const target=record(growth.replace('consolidated','standalone'));
 for(const salesBasis of ['consolidated',undefined] as const){
  assert.equal(score([target],[],{...row,salesBasis}).comparisons.length,0);
 }
});
test('a target increase by an amount is not a forecast of the revenue level',()=>{
 const delta='We expect consolidated revenue to increase by INR 100 crore in Q3 FY28.';
 const level=delta.replace('increase by','increase to');
 assert.equal(score([record(level)]).comparisons[0]?.met,true);
 assert.equal(score([record(delta)]).comparisons.length,0);
});
test('later withdrawal of revenue guidance invalidates prior revenue growth guidance',()=>{
 const cancellation='We withdrew our Q3 FY28 consolidated revenue guidance.';
 assert.equal(score([record(growth,'2027-07-26'),record(cancellation)]).comparisons.length,0);
});
test('a later cut without an exact replacement must not leave the old target in force',()=>{
 const lower='We lowered our Q3 FY28 consolidated revenue growth guidance to around 12% YoY.';
 assert.equal(score([record(growth,'2027-07-26'),record(lower)]).comparisons.length,0);
});
test('extracted low or unit cannot contradict the source quote',()=>{
 for(const g of [guide({low:5}),guide({low:25,high:35}),guide({metric:'REVENUE',low:180,unit:'crore',quote:'We expect Q3 FY28 consolidated revenue of USD 180 million.'})]){
  assert.equal(score([],[prior(g)]).comparisons.length,0,g.quote);
 }
});
test('a quarter-only quote cannot be promoted to annual guidance by extraction metadata',()=>{
 const bad=guide({periodKind:'ANNUAL',period:'FY28',quote:growth.replace('Q3 FY28','Q3')});
 assert.equal(score([],[prior(bad)]).pending.length,0);
});
test('quarterly actuals cannot settle an annual target even on the last quarter',()=>{
 const x=score([record(growth.replace('Q3 FY28','FY28'))],[],{...row,q:'Q4 FY28',fd:'2028-04-25'});
 assert.equal(x.comparisons.length,0);
 assert.equal(x.pending.length,1);
});
test('recovery alternates current and prior calls, skipping other issuers, unsafe URLs and mismatched periods',()=>{
 const book={rows:[row],market:'IN'} as BookAnswer;
 const source=(filedAt:string,more:Partial<CallSource>={}):CallSource=>({filedAt,ticker:row.t,docId:'archive:'+filedAt,kind:'TRANSCRIPT',url:root+filedAt+'.pdf',...more});
 const a=source('2028-01-30'),b=source('2027-10-27'),c=source('2028-01-29'),d=source('2027-01-28');
 const invalid=[source('2028-02-01',{ticker:'OTHER'}),source('2028-02-02',{url:'https://example.org/fake.pdf'}),
  source('2028-01-27',{label:'Transcript Q2 FY28'}),source('2027-10-30',{kind:'PRESENTATION'}),source('2026-01-01')];
 assert.deepEqual(recoveryQueue(book,[...invalid,a,c,b,d]),[a,b,c,d]);
});
test('a later reference to the old guidance cannot settle a year, but an attributed, explicit full-year outcome can',()=>{
 const year={...row,q:'Q4 FY28',fd:'2028-04-25'};
 const promise=record('We expect FY28 consolidated revenue of INR 150 crore.');
 function close(text:string,speaker='Finance Director'){
  const current:Document={day:'2028-04-30',kind:'TRANSCRIPT',url:root+'fourth.pdf',rows:[],
   statements:[{speaker,text,topic:'Sales',kind:'Reported',ids:[],stages:[]}]};
  return automaticPromises(year,'IN',[],[current],[promise],row.sg);
 }
 const actual='FY28 consolidated revenue was INR 162 crore.';
 const x=close(actual);
 assert.equal(x.comparisons[0]?.met,true);
 assert.equal(x.pending.length,0);
 assert.equal(x.comparisons[0].actualUrl,root+'fourth.pdf');
 for(const t of ['FY28 consolidated revenue guidance was INR 150 crore.',
   'FY28 consolidated revenue target was INR 150 crore.',
   'Q4 FY28 consolidated revenue was INR 162 crore.',
   'FY28 standalone revenue was INR 162 crore.']){
  assert.equal(close(t).comparisons.length,0,t);
 }
 assert.equal(close(actual,'').comparisons.length,0);
});
test('a raised target is a point revision, not a range from the prior value',()=>{
 const revised='We raised our Q3 FY28 consolidated revenue growth guidance from 20% to 30% YoY.';
 const result=score([record(revised)]);
 assert.equal(result.comparisons.some(c=>c.met),false);
});
test('reported levels for a different business measure cannot count as revenue',()=>{
 for(const t of ['We expect Q3 FY28 consolidated revenue per employee of INR 1 crore.',
    'We expect Q3 FY28 consolidated revenue from our automotive business of INR 100 crore.',
    'We expect Q3 FY28 consolidated recurring revenue of INR 100 crore.']){
  assert.equal(score([record(t)]).comparisons.length,0,t);
 }
});
test('a manually verified growth target suppresses duplicate automated credit, but a volume target in tons does not',()=>{
 const citation={day:'2027-10-28',url:root+'old.pdf',anchor:growth,page:1,pdfSha256:'a'.repeat(64)};
 const check={ticker:'NEWCO',fd:row.fd,period:row.q!,metric:'Consolidated revenue growth YoY',unit:'%',target:25,
  op:'>=',upper:null,actual:25,before:citation,after:{...citation,day:row.fd,url:row.url!},
  note:'Met',met:true,goal:'≥25%',reported:'25%',verdict:'Met'};
 const auto=(metric:string,unit:string)=>automaticPromises(row,'IN',[],[],[record()],row.sg,{
  checks:[{...check,metric,unit}],pending:[],
 });
 assert.equal(auto('Consolidated revenue growth YoY','%').comparisons.length,0);
 assert.equal(auto('Sales volume','tons').comparisons.length,1);
});
