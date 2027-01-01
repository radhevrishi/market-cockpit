import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fromFirst,fromEvent,tidy,supersedes} from '../guidance-board/normalise';
import {makeChange} from '../guidance-upgrades';
import type {GuGuidancePoint as Point,GuReviewItem,GuidanceEvent} from '../guidance-upgrades-types';

const point=(raw:string,x:number,extra:Partial<Point>={}):Point=>({
  metric:'REVENUE',low:x,high:x,period:'FY27',midpoint:x,isGrowthRate:false,currency:'INR',unit:'Cr',raw,...extra,
});
const first=(date:string,p:Point,extra:Partial<GuReviewItem>={})=>{
  const url='https://issuer.example/'+date+'.pdf';
  return fromFirst({id:date,ticker:'ISSUER',market:'IN',company:'Issuer',status:'first_guidance',figures:[p.raw!],firstPoints:[p],
    sources:[{name:'Issuer',tier:'PRIMARY',date,url}],primarySourceUrl:url,primarySourceState:'read_numbers_not_found',
    taxonomy:'first_guidance',reason:'',announcement_date:date,...extra},'2027-01-03')!;
};
const earlier=first('2026-08-03',point('Our FY27 consolidated revenue guidance is ₹1,000 crore.',1000));
const wording='We are raising our FY27 consolidated revenue guidance to ₹1,200 crore.';
const later=first('2026-11-02',point(wording,1200));
test('separate dated company statements can supply an exact prior without overwriting original quotes or dates',()=>{
  const data=tidy([later,earlier]);
  assert.equal(data.fixed,1);
  assert.deepEqual(data.rows.map(r=>r.k),['INITIATE','RAISE']);
  const c=data.rows[1].ch[0];
  assert.deepEqual(c.priorSource,{u:earlier.src.u,d:earlier.d});
  assert.equal(c.priorQuote,earlier.ch[0].quote);
  assert.equal(c.quote,wording);
  assert.equal(c.d,20);assert.equal(c.absolute,200);assert.equal(c.e,20);
  assert.equal(c.streak,1);
  assert.equal(later.k,'INITIATE');assert.equal(later.ch[0].b,null);
  assert.equal(tidy(data.rows).rows[1].k,'RAISE');
});
test('new guidance stays separate for unrelated periods, scopes, commentary, anonymous numbers and one-sided targets',()=>{
  for(const raw of [
    wording.replace('FY27','FY28'),wording.replace('FY27','Q1 FY27'),wording.replace('FY27',''),
    wording.replace('consolidated','standalone'),wording.replace('consolidated',''),
    wording.replace('raising','maintaining'),wording.replace('are raising','might raise'),
    wording.replace('raising','not raising'),wording.replace('raising','announcing'),
    wording.replace('1,200','1,250'),wording.replace('1,200','1,200+'),wording.replace('revenue','profit'),
    wording.replace('to','to at least'),wording.replace('to','to around'),wording+' EBITDA growth of 25%.',
    wording.replace('We are','Are you').replace('.','?'),
  ]){
    const row=first(later.d,point(raw,1200));
    assert.equal(tidy([earlier,row]).rows[1].k,'INITIATE',raw);
  }
  for(const r of [
    {...later,src:earlier.src},{...later,src:{...later.src,primary:false}},
    {...later,d:'2026-12-29'},{...later,t:'OTHER'},
    {...later,ch:[{...later.ch[0],basis:'NON_GAAP'}]},
    {...later,ch:[{...later.ch[0],cur:'$'}]},
  ])assert.ok(!tidy([earlier,r]).rows.some(v=>v.k==='RAISE'));
  assert.equal(tidy([earlier,{...earlier,k:'UNSURE',d:'2026-09-11'},later]).rows[2].k,'INITIATE');
});
test('a later unchanged statement leaves the original upgrade active, a cut or different target replaces it',()=>{
  const target=tidy([earlier,later]).rows[1].ch[0];
  assert.equal(supersedes({...target,b:target.a,d:0},target,'REAFFIRM'),false);
  assert.equal(supersedes({...target,a:[1050,1050]},target,'CUT'),true);
  assert.equal(supersedes({...target,a:[1050,1050]},target,'REAFFIRM'),true);
  assert.equal(supersedes({...target,scope:'standalone'},target,'RAISE'),false);
  assert.equal(supersedes({...target,per:'FY28'},target,'RAISE'),false);
});
test('India call evidence distinguishes LUMAXIND floors, JSWINFRA business unit and KMEW conditional wording',()=>{
  for(const [raw,m,old,now,issue] of [
    ['Also, on the top line, we are revising our guidance from earlier 20% plus to 25% plus for the full year.','REVENUE_GROWTH',20,25,/One-sided/],
    ['We have revised the FY27 logistics EBITDA margin guidance to 28% from 24%.','OP_MARGIN',24,28,/Business unit/],
    ['With the current order inflow and the expected inflow, we can look to revise it upwards to 80%.','REVENUE_GROWTH',60,80,/Conditional/],
  ] as const){
    const change=(x:number)=>point(raw,x,{metric:m,isGrowthRate:true,currency:'',unit:'%'});
    const event=fromEvent({ticker:'ISSUER',market:'IN',verification:'VERIFIED',classification:'RAISE',announcement_date:'2026-11-03',changes:[makeChange(change(old),change(now))]} as GuidanceEvent,'2027-01-03');
    assert.equal(event?.k,'UNSURE');assert.match(event?.ch[0].review??'',issue);
  }
});

test('INDHOTEL Oct 21 primary release compares the consolidated figures before the hotel segment',()=>{
  const text='IHCL is upgrading its Consolidated Revenue guidance from 12-14% to 15-17% growth for FY2027 led by 17-19% hotel segment revenue with seasonally strong quarters ahead';
  const url='https://www.bseindia.com/xml-data/corpfiling/AttachHis/a204c49e-e4c7-4dc6-9faf-47e83720ab13.pdf';
  function record(raw:string,f='2026-10-21'){
    const p=point(raw,18,{low:17,high:19,metric:'REVENUE_GROWTH',unit:'%',currency:'',isGrowthRate:true});
    return fromEvent({ticker:'INDHOTEL',market:'IN',verification:'VERIFIED',classification:'REITERATION',announcement_date:f,
      changes:[makeChange(p,p)],sources:[{url,tier:'PRIMARY',date:'2026-10-21',name:'Issuer',type:'release'}]} as GuidanceEvent,'2027-01-03')!;
  }
  const r=record(text);
  assert.equal(r.k,'RAISE');assert.equal(r.ch[0].scope,'consolidated');
  assert.deepEqual(r.ch[0].b,[12,14]);assert.deepEqual(r.ch[0].a,[15,17]);assert.equal(r.ch[0].d,3);
  assert.equal(r.ch[0].quote,text.split(' led by')[0]);
  assert.notEqual(record(text,'2026-10-12').k,'RAISE');
  for(const raw of [text.replace('FY2027','FY2028'),text.replace('IHCL is','IHCL is not'),text.replace('Consolidated','Standalone'),text.replace('upgrading','reiterating')]){
    assert.notEqual(record(raw).k,'RAISE');
  }
});
test('a same-day initial extraction cannot duplicate the paired revision or replace it by sort order',()=>{
  const direct=tidy([earlier,later]).rows[1];
  const duplicate={...later,id:'000'};
  const data=tidy([duplicate,direct,earlier]);
  assert.equal(data.repeats,1);
  assert.deepEqual(data.rows.map(r=>r.k),['INITIATE','RAISE']);
  const distinct={...duplicate,ch:[{...duplicate.ch[0],scope:'standalone' as const}]};
  assert.equal(tidy([direct,distinct]).rows.length,2);
});
test('FSL guidance table places constant currency revenue growth before the EBIT margin, which cannot replace sales',()=>{
  const text='All rights reserved. 12 Our FY27 guidance 10.5-13% Constant currency revenue growth 12.25-12.75% EBIT margin Copyright © 2026';
  const p=(a:number,b:number,raw:string)=>point(raw,(a+b)/2,{low:a,high:b,metric:'REVENUE_GROWTH',unit:'%',currency:'',isGrowthRate:true});
  const old=p(10,13,'FY27 constant currency revenue growth guidance 10-13%');
  const r=fromEvent({ticker:'FSL',market:'IN',verification:'VERIFIED',classification:'RAISE',announcement_date:'2026-10-29',
    changes:[makeChange(old,p(12.25,12.75,text))]} as GuidanceEvent,'2027-01-03')!;
  assert.equal(r.k,'UNSURE');
  assert.match(r.review![0],/Adjacent margin/);
  assert.deepEqual(r.ch[0].a,[10.5,13]);assert.deepEqual(r.ch[0].b,[10,13]);assert.equal(r.ch[0].d,null);
  assert.equal(r.ch[0].basis,'CONSTANT_CURRENCY');
  const call='We are raising the lower end of our FY27 revenue guidance. We now expect constant currency revenue growth of 10.5% to 13%, compared with 10% to 13% earlier.';
  const signed=fromEvent({ticker:'FSL',market:'IN',verification:'VERIFIED',classification:'RAISE',announcement_date:'2026-10-29',
    changes:[makeChange(old,p(10.5,13,call))]} as GuidanceEvent,'2027-01-03')!;
  assert.equal(signed.k,'RAISE');assert.equal(signed.ch[0].d,0.25);
  assert.equal(tidy([r,signed]).rows[0].k,'RAISE');
});
