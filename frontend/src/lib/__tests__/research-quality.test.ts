import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answer,atClose,stressedMultiple} from '../bets';
import {catOf} from '../bets-catalyst';
import {qualityOf} from '../bets-quality';
import {backsKind,evidenceGap,multibaggerOf,orderValue,reviewItem,type TgItem} from '../transformational/core';
import {developments,facilityRead,orderRead} from '../transformational/investigation';
import {companyChanges,holdingChanges,materiality,ratingChange,sinceSummary,validDay} from '../transformational/company-changes';

const day='2026-10-22';
const b=(r:Record<string,unknown>)=>answer({m:'IN',chart:null,book:null,theme:null,raise:null,guide:null,ladder:null,plant:null,cyclical:false,cats:[],looked:[],read:false,
  r:{t:'TEST',roeTTM:17,roceTTM:19,cp3:1.04,prom:42,plg:0,'adv$':8,de:0.6,revTTMYoY:20,epsTTMYoY:25,pe:20,...r}});
const event=(quote:string):TgItem=>{
  const x={ market:'IN',ticker:'TEST',company:'Test',id:'1',kind:'ORDERS',eventDate:day,sessionDate:day,headline:'Contract award',quote,
    sourceUrl:'https://example.test/a',evidence:'official',marketCap:1500,durationYears:false,orderToRevenuePct:20,
    strength:'TRANSFORMATIONAL',theme:'Other',signals:['Order / contract win'],returns:{w1:null,m1:null,m3:null},
    facts:{revenueYoY:null,patYoY:null,marginNow:null,marginPrior:null,cfoToPat:null,guidance:null}} as TgItem;
  x.mb=multibaggerOf(x);
  return x;
};
test('BC1 · compound INR and international units survive both display and server analysis',()=>{
  assert.equal(orderValue('INR 1.5 lakh crore','IN'),150000);
  const c=catOf({text:'Company has secured an order worth ₹1.5 lakh crore from Power Grid for transformers',d:day,src:'exchange filing',url:null,own:true},'IN',500000,600000,Date.parse(day));
  assert.equal(c?.pct,30);
  assert.equal(orderRead(event('We won an order of ₹1.5 lakh crore.')).amount,'₹150000 Cr');
  assert.equal(orderValue('Rs 10 lacs','IN'),.1);
  assert.equal(orderValue('Rs 2.5 billion','IN'),250);
  assert.equal(orderValue('₹100','IN'),null);
  assert.equal(orderValue('₹10,00,000','IN'),.1);
});
test('BC2 and BC6 · reject non-commercial, hypothetical and mixed currency ratios',()=>{
  for(const s of ['Court order to pay ₹200 crore','An order for ₹10 crore was not received','We expect to win an order of ₹100 crore','Bid for a ₹100 crore contract','Contract of ₹100 crore subject to approval','Won a $150 million order']){
    assert.equal(orderRead(event(s)).amount,null,s);
    assert.equal(reviewItem(event(s),{ps:1})?.orderToRevenuePct??null,null,s);
  }
  for(const s of ['We did not receive any order worth ₹100 crore','We expect to win a contract worth ₹100 crore','The contract worth ₹100 crore was cancelled']){
    assert.equal(backsKind(s,'ORDERS'),false);
    assert.ok(evidenceGap(event(s)));
  }
  assert.equal(orderRead(event('We won a contract worth ₹100 crore in May 2026')).amount,'₹100 Cr');
  assert.equal(backsKind('The order book grew to ₹100 crore in May 2026','ORDERS'),true);
  assert.equal(orderRead(event('The order book grew to ₹100 crore in May 2026')).amount,null);
  assert.equal(reviewItem(event('We won an order of ₹150 crore'),{ps:1})?.orderToRevenuePct,10);
});
test('BC3 · separate in-progress work and expected commissioning from operational facilities',()=>{
  for(const s of ['We expect to commission 500 MW','A 100 MW plant is being commissioned']){
    assert.equal(facilityRead(s).commissioned,undefined);
    assert.equal(backsKind(s,'CAPACITY'),false);
    assert.equal(facilityRead(s).proposed,s);
  }
  assert.equal(facilityRead('Our 100 MW plant has been commissioned').commissioned,'Our 100 MW plant has been commissioned');
});
test('BC4 · cohort statistics average the two middle observations and skip same-session returns',()=>{
  const move=(pct:number,sessions=2)=>({pct,sessions,baseDate:day,lastDate:day,base:100,last:100+pct});
  assert.deepEqual(sinceSummary([move(-10),move(20),move(10,0),null,move(NaN)]),{n:2,avg:5,median:5,up:1,best:20,worst:-10});
  assert.equal(sinceSummary([move(-10)])?.median,-10);
  assert.equal(sinceSummary([]),null);
});
test('BC5 · impossible calendar dates rejected before conversion to ISO',()=>{
  for(const day of [undefined,{},'2024-2-2','2026-02-29','2026-13-01'])assert.equal(validDay(day),false);
  assert.equal(validDay('2024-02-29'),true);
});
test('Shareholding changes use adjacent reported quarters and never bridge nulls',()=>{
  const q={h:['Jun 2026','Sep 2026'],prom:[65.3,64.1],fii:[null,5.1],dii:[2]};
  assert.deepEqual(holdingChanges(q)?.values.map(x=>x.delta),[-1.2,null,null]);
  assert.equal(holdingChanges({...q,h:['Mar 2026','Sep 2026']})?.values[0].delta,null);
  assert.equal(holdingChanges(null),null);
});
test('Materiality counts each signal once, preserves adverse changes and skips stale or unsupported cases',()=>{
  const rating=ratingChange(day,'ICRA downgraded the credit rating to BBB','javascript:alert()');
  assert.equal(rating?.url,null);
  assert.equal(ratingChange(day,'Credit rating may be upgraded by ICRA',null),null);
  assert.equal(ratingChange(day,'Analyst rating upgraded',null),null);
  const x=event('Order of ₹300 crore');
  x.facts.marginPrior=20.1;x.facts.marginNow=18.1;
  const changes=companyChanges(day,null,rating,[],[{date:'2027-01-01',text:'',headline:'Future capex',stage:null,capRatio:null}]);
  assert.equal(changes.capex,null);
  const events=developments([x,{...x,id:'2'}]);
  assert.deepEqual(materiality(events,changes,day),['Order ≥ 10% of annual sales','Margin moved ≥ 2 pp','Credit downgrade']);
  assert.deepEqual(materiality(events,changes,'2027-10-22'),[]);
});
test('MB1 and MB2 · guard nonpositive earnings and use exact growth for stress threshold',()=>{
  assert.equal(b({epsTTMYoY:-200}).mult,null);
  assert.equal(b({epsTTMYoY:-100}).qs[6].s,'no');
  assert.equal(b({pe:-2}).mult,null);
  assert.ok(b({epsTTMYoY:24.2}).mult!.stress<3);
  assert.ok(stressedMultiple(b({epsTTMYoY:24.2}))!<3);
  assert.ok(stressedMultiple(b({epsTTMYoY:25}))!>3);
  assert.ok(stressedMultiple(b({epsTTMYoY:25,pe:30}))!<3);
});
test('MB3 and MB4 · cash sign, invalid leverage, and repricing with a missing denominator',()=>{
  assert.match(b({cp3:-15}).qs[5].lines[0].t,/−15/);
  for(const de of [-1,99]){
    const x=b({de});
    assert.equal(x.fig.debt,null);assert.equal(x.qs[5].s,'no');
    assert.equal(qualityOf(x,'IN').core,false);
  }
  assert.equal(atClose({px:100,chg:20},105,null).chg,null);
  assert.equal(atClose({px:100,chg:20},105,100).chg,5);
});
test('Quality checks preserve unknowns, withhold optical PEGs, and apply ownership only in India',()=>{
  assert.equal(qualityOf(b({}),'IN').pass,true);
  assert.equal(qualityOf(b({}),'IN').peg,.8);
  assert.equal(qualityOf(b({plg:null}),'IN').pass,false);
  assert.equal(qualityOf(b({plg:null}),'US').pass,true);
  for(const epsTTMYoY of [0,null,-1,200])assert.equal(qualityOf(b({epsTTMYoY}),'IN').peg,null);
  assert.equal(qualityOf(b({plg:2,'adv$':.25}),'IN').failed.length,2);
});
