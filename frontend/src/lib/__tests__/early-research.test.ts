import test from 'node:test';
import assert from 'node:assert/strict';
import {earlyChange,type EarlyCompany,type EarlyEvent} from '../screener/early-change';
import {annualContext,attachReview,research,type EarlyFund} from '../screener/early-research';
import {scanEarly,type EarlyScan} from '../screener/early-change-server';
import {earlyMatches,START} from '../command-center/early-view';
import type {SnapshotData} from '../screener/snapshot-cache';
import reviews from '../screener/early-reviewed.json';
import history from './fixtures/early-change-disclosures.json';

const day='2027-01-02';
const annual={headers:['Mar 2025','Mar 2026','TTM'],rows:{Sales:[150,200,600]}};
const cash={headers:['Mar 2025','Mar 2026'],rows:{'Cash from Operating Activity':[8,20]}};
const fund:EarlyFund={t:'TEST',basis:'consolidated',annual,cash,observed:'2026-10-15'};
const accounts=annualContext(fund,day)!;
const site='https://nsearchives.nseindia.in/corporate/';
const event=(text:string,doc='a.pdf',date='2026-12-17'):EarlyEvent=>({text,date,title:'Update',url:site+doc,primary:true,source:'NSE'});
const issuer=(events:EarlyEvent[],patch:Partial<EarlyCompany>={}):EarlyCompany=>({
  t:'TEST',n:'Test Industries',mc:500,mcAt:'2027-01-01',advCr:2,de:.2,plg:0,fsc:70,events,...patch});
const get=(...events:EarlyEvent[])=>earlyChange([issuer(events)],day)[0];
const order='We secured a ₹150 crore order for transformers.';
const plant='Commercial production started at our new manufacturing plant with annual capacity of 50,000 tonnes.';
const heading='Commencement of commercial production/operations';

test('sales, cash and basis align, ignore TTM, reject duplicate, partial, future and mixed evidence',()=>{
  assert.deepEqual(accounts,{sales:200,cfo:20,year:'Mar 2026',basis:'consolidated'});
  for(const headers of [['Mar 2026','Mar 2026','TTM'],['Mar 2025 (S)','Mar 2026','TTM'],['Sep 2025','Mar 2026','TTM']])
    assert.equal(annualContext({...fund,annual:{...annual,headers}},day),undefined);
  assert.equal(annualContext({...fund,annual:{...annual,rows:{Sales:[1,0,1]}}},day),undefined);
  assert.equal(annualContext({...fund,cash:{...cash,headers:['Mar 2024','Mar 2025']}},day)?.cfo,undefined);
  assert.equal(annualContext(fund,'2026-10-14'),undefined);
  assert.equal(annualContext(fund,'2028-09-20'),undefined);
});

test('one award never inherits unrelated values, a prior year or an execution update',()=>{
  for(const s of ['The company won a new order. Revenue grew to ₹148 crore.',
    'We won another order. Our total capex is ₹102 crore.','We won another order and sales grew to ₹150 crore.']){
    const row=get(event(s));
    assert.equal(row.status,'watch');
    assert.equal(row.evidence[0].amountCr,undefined);
  }
  assert.equal(get(event('Previous year, we received a ₹150 crore order.')),undefined);
  assert.equal(get(event(order),event('Execution is underway for the recently received ₹150 crore order.','b.pdf','2026-12-24')).date,'2026-12-17');
  assert.equal(get(event(order.replace('₹','&#8377;'))).evidence[0].amountCr,150);
  assert.equal(get(event(order,'LetterOfIntent_20.pdf')).status,'watch');
});

test('captives, suspended sites, gains on disposal and old equity proceeds are not fresh operating evidence',()=>{
  assert.equal(get(event('We commissioned a 3MW captive solar power plant to supply electricity to our factory')).status,'watch');
  assert.equal(get(event(plant),event('Operations suspended at factory','later.pdf','2026-12-21')),undefined);
  assert.equal(get(event('The company returned to profit. Revenue grew by 20%.')).status,'signal');
  assert.equal(get(event('The company turned profitable. Revenue grew by 20%. Gain on sale of land lifted profits.')).status,'watch');
  for(const s of ['Monitoring agency report for rights issue','Application submitted by investor under Rights Issue','Utilisation of proceeds of rights issue'])
    assert.equal(get(event(s)),undefined);
});

test('review corrections are locked to the issuer, document, disclosure day and availability date',()=>{
  assert.equal(new Set(reviews.map(r=>r.t)).size,20);
  for(const r of reviews){
    const e=event(heading,r.doc,r.date);
    attachReview('WRONG',e,day);
    attachReview(r.t,e,'2027-01-01');
    assert.equal(e.review,undefined);
    attachReview(r.t,e,day);
    assert.equal((e as EarlyEvent).review?.note,r.note);
    const wrong={...e,date:'2026-12-02',review:undefined} as EarlyEvent;
    attachReview(r.t,wrong,day);
    assert.equal(wrong.review,undefined);
    assert.ok(r.source.startsWith('https://')&&r.source.includes('#page='));
  }
});

test('two generic starts may refer to different plant projects, but repeating one PDF never renews it',()=>{
  const [a,b]=reviews.filter(r=>r.t==='NITINSPIN').map(r=>{
    const e=event(heading,r.doc,r.date);
    attachReview(r.t,e,day);
    return e;
  });
  assert.equal(get(a).status,'watch');
  const r=get(a,b,{...b,date:'2027-01-01'});
  assert.equal(r.date,'2026-12-31');
  assert.match(r.evidence[0].review!.note,/22,000 tonnes/);
  assert.equal(r.evidence.length,1);
  assert.equal(research(get(event(heading)),issuer([]),{},accounts,day).status,'watch');
});

test('a later sale, credit or executive clue survives without implying transformation',()=>{
  const raw=history.filter(x=>['2020-09-10','2026-01-23','2026-12-30','2024-02-15'].includes(x.asOf));
  assert.equal(raw.length,4);
  for(const {company,asOf} of raw){
    const [row]=earlyChange([company],asOf);
    const r=research(row,company,undefined,undefined,asOf).research!;
    assert.equal(r.priority,false);
    assert.equal(r.clue,asOf!=='2026-12-30');
    if(company.t==='517467')assert.match(r.headline,/verify scale/);
  }
});

test('priority needs two economic changes plus recent, liquid, risk-screened, cash-positive evidence',()=>{
  const events=[event(order),event(plant,'b.pdf')];
  for(const patch of [{},{mc:1001},{de:3},{advCr:.2},{plg:20},{plg:null},{fsc:30}]){
    const c=issuer(events,patch);
    const row=earlyChange([c],day)[0];
    assert.equal(research(row,c,{},accounts,day).research?.priority,!Object.keys(patch).length);
  }
  const c=issuer(events);
  for(const a of [undefined,{...accounts,cfo:0},{...accounts,cfo:-5}])
    assert.equal(research(get(...events),c,{},a,day).research?.priority,false);
  const only=research(get(event(order)),c,{q:'Sep 2026',revQYoY:20,epsQYoY:25},accounts,day);
  assert.equal(only.research?.clue,true);
  assert.equal(only.research?.priority,false);
  assert.equal(research(get(event(order)),c,{q:'Jun 2027',revQYoY:20,epsQYoY:25},accounts,day).research?.clue,false);
  const top=research(get(...events),c,{},accounts,day);
  const data={asOf:day,rows:[top,{...only,t:'SECOND'}]} as unknown as EarlyScan;
  for(const [status,n] of [['priority',1],['clue',1],['all',2],['signal',2],['watch',0]] as const)
    assert.equal(earlyMatches(data,{...START,status}).matches.length,n);
});

test('one batch can recover a sale missed on market cap, withhold a small award and survive a read failure',async()=>{
  const snapshot={market:'IN',builtAt:day+'T05:00:00Z',rows:[{...issuer([]),pxAt:'2027-01-01','adv$':2}]} as unknown as SnapshotData;
  const items=[{...event('We won an order worth ₹25 Cr.'),day:'2026-12-17',ticker:'TEST',url:site+'a.pdf',official:true}];
  const run=(reader:(names:string[])=>Promise<EarlyFund[]>)=>scanEarly(snapshot,new Date(day+'T08:00:00Z'),{archive:async()=>({items})},[],undefined,reader);
  let calls=0;
  const a=await run(async names=>{calls++;assert.deepEqual(names,['TEST']);return [fund]});
  assert.equal(calls,1);
  assert.equal(a.rows[0].status,'signal');
  assert.match(a.rows[0].why,/12.5% of annual sales/);
  for(const list of [[fund,fund],[{...fund,annual:{...annual,rows:{Sales:[500,500,700]}}}]])
    assert.equal((await run(async()=>list)).rows[0].status,'watch');
  const fail=await run(async()=>{throw Error()});
  assert.equal(fail.rows[0].status,'watch');
  assert.match(fail.notes.join(' '),/accounts unavailable/);
});

test('ambiguous funding, restricted awards and routine work never establish two qualifying changes',()=>{
  function review(...text:string[]){
    const c=issuer(text.map((t,i)=>event(t,i+'.pdf')));
    const row=earlyChange([c],day)[0];
    return row?research(row,c,{},accounts,day):undefined;
  }
  for(const records of [
    ['We secured an order of ₹80 crore and received funds on preferential allotment.'],
    [plant,'We secured a contract, with a bank guarantee of ₹80 crore.'],
    [plant,'Our wholly owned subsidiaries have secured a new order of ₹80 crore.'],
    [order,'Our plant resumed production after maintenance.'],
    [order,'We commissioned a manufacturing facility in a joint venture.'],
    [order,'We sold our assets and raised ₹150 crore under a preferential issue.'],
    [order,'Our new production line was commissioned in March 2023.'],
    [order,'A customer commissioned our company to construct a plant.'],
    [order,'We received ₹40 crore from the bank for a new plant. Preferential allotment was approved.'],
    [order,plant,'Production at our factory has been discontinued.'],
    [order,plant,'Resignation of our statutory auditor with immediate effect.'],
    [order,plant,'The promoter pledged 40% of its stake.'],
    ...['We have defaulted on repayment of debt.', 'Disclosure defaults on repayment of Principal Amount and Interest',
      'Default on payment of interest/repayment of principal amount on loans'].map(t=>[order,plant,t]),
  ])assert.ok(!review(...records)?.research?.priority,records.join(' '));
  assert.equal(review(order,plant,'No defaults on repayment of principal.')?.research?.priority,true);
  assert.equal(review(order,'Our manufacturing facility resumed production.')?.research?.clue,true);
});
