import {test} from 'node:test';
import assert from 'node:assert/strict';
import {impliedEps,impliedCell,opportunityScore,requiredRemaining,statedRange,streetView} from '../gu-opportunity';
import {fairPrice} from '../gu-fair-price';
import {fvGrowthOf,fvTooltip} from '../gu-fair-value';
import {guideGrowth,valuationFacts,guidedYear} from '../gu-guide-growth';
import {emptyFacts,type SkyFacts} from '../gu-skygold-facts';
import type {FocusRow,RaiseDetail} from '../gu-focus';

const row=(x:Partial<FocusRow>={}):FocusRow=>({
  key:'IN:TEST',market:'IN',ticker:'TEST',company:'Test',raised:null,raisePct:null,raiseDate:null,eventId:null,
  growth:'Revenue +50%',growthMetric:'REVENUE',growthType:'EXPLICIT',growthPeriod:'FY27',growthCohort:'ANNUAL',
  growthTrust:'verified',growthPct:50,growthDate:'2026-10-26',score:0,capText:null,size:null,why:'',verdict:'HIGH GROWTH',...x,
});
const facts=():SkyFacts=>({
  ...emptyFacts('IN','TEST','synthetic'),mcap:2000,price:100,period:'Sep 2026',borrowings:0,salesBase:1000,patFy:100,opFy:140,
  years:{labels:['Mar 2026'],sales:[1000],pat:[100],op:[140]},
  quarters:{labels:['Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],
    sales:[210,240,280,270,240,300],pat:[16,24,30,30,20,30],op:[20,34,40,46,22,32]},
});
const d:RaiseDetail={metric:'REVENUE',period:'FY27',beforeMid:1100,afterMid:1250,isGrowthRate:false,currency:'INR',unit:'Cr',periodKind:'FY',periodYears:1};

// Reproduce the six report shapes on synthetic statements. These are
// calculation fixtures, not a verification of any particular issuer's claims.
test('a sales outlook is a flat-margin EPS scenario, and a multi-year pace has no annual completion test',()=>{
  const annual=impliedEps(row(),facts());
  assert.equal(annual.source,'sales-scenario');assert.equal(annual.pct,50);
  assert.match(annual.basis,/constant net margin.*unchanged share count/);
  for(const [growthPct,growthPeriod] of [[30,'FY26-29'],[42.2,'3 years']] as const){
    const multi=row({growthPct,growthPeriod,growthCohort:'MULTI_YEAR_CAGR',growthType:'DERIVED',growthTrust:'derived'});
    const eps=impliedEps(multi,facts());
    assert.equal(eps.perYear,true);assert.match(eps.basis,/Calculated.*per year/);
    assert.equal(requiredRemaining(multi,facts()).computed,false);
    assert.equal(streetView({...multi,market:'US'},eps,{...facts(),market:'US',streetEpsGrowthPct:10,streetEpsEndYear:2029}).available,false);
  }
});
test('revenue and PAT ranges retain both endpoints and use the respective actuals',()=>{
  const revenue=row({growth:'Revenue +20–50%',growthPct:35});
  const profit=row({growth:'PAT +38–50%',growthPct:44,growthMetric:'PAT',growthLow:38,growthHigh:50});
  const a=requiredRemaining(revenue,facts()),p=requiredRemaining(profit,facts());
  assert.deepEqual([a.metric,a.ytd,a.targetLow,a.targetHigh,a.needLowPct,a.needHighPct],['sales',540,1200,1500,20,74.5]);
  assert.equal(p.metric,'pat');assert.equal(p.target,144);assert.equal(p.remaining,94);
  assert.deepEqual([p.ytd,p.needLowPct,p.needHighPct],[50,46.7,66.7]);
  const eps=impliedEps(profit,facts());
  assert.deepEqual([eps.source,eps.low,eps.pct,eps.high],['profit-scenario',38,44,50]);
  assert.match(eps.basis,/midpoint.*unchanged share count/);
  assert.equal(statedRange(profit,42),null);
  const calculated=impliedEps(row({growthMetric:'PAT',growthPct:34.2,growthTrust:'derived'}),facts());
  assert.equal(calculated.source,'profit-scenario');assert.match(calculated.basis,/Calculated/);
});
test('annual completion uses the uncapped company target and rejects unlike or incomplete histories',()=>{
  const pat=row({growthMetric:'PAT',growthPct:180});
  assert.equal(requiredRemaining(pat,facts()).target,280);assert.equal(impliedEps(pat,facts()).pct,100);
  assert.equal(impliedEps(row({growthMetric:'EPS'}),facts()).source,'eps-guidance');
  for(const growthMetric of ['EPS','ADJ_EPS','EBITDA','EBIT','ORGANIC_GROWTH'])assert.equal(requiredRemaining(row({growthMetric}),facts()).computed,false);
  for(const change of [{growthPeriod:'Q2FY27'},{growthPeriod:'FY27–FY28'},{growthOpen:true}])assert.equal(requiredRemaining(row(change),facts()).computed,false);
  const dup=facts();dup.quarters!.labels[0]='Jun 2026';
  const dupY=facts();dupY.years!.labels.push('Mar 2026');
  for(const bad of [dup,dupY,{...facts(),period:'Dec 2026'}])assert.equal(requiredRemaining(row(),bad).computed,false);
});
test('a segment, missing profit, wrong currency or partial year cannot create company EPS or annual projections',()=>{
  for(const changes of [{part:true},{period:'H1FY27'},{period:'Q2 FY27'},{period:'FY27',periodKind:'QUARTER'}]){
    const r=row({growthPct:null,growthPeriod:null,raiseDetail:{...d,...changes}});
    assert.equal(guideGrowth(r,facts()),null);
    assert.equal(fvGrowthOf(r)?.guidedRevenue,undefined);
    assert.equal(impliedEps({...r,raiseDetail:{...r.raiseDetail!,isGrowthRate:true}},facts()).pct,null);
  }
  for(const growthMetric of ['PAT','REVENUE','EBITDA'])assert.equal(impliedEps(row({growthMetric}),{...facts(),patFy:-1}).pct,null);
  for(const changes of [{currency:'USD'},{unit:'M'}])assert.equal(guideGrowth(row({growthPct:null,raiseDetail:{...d,...changes}}),facts()),null);
  const f=facts();f.years!.pat=[null];f.years!.op=[null];
  assert.equal(valuationFacts(row(),f)?.patFy,null);assert.equal(valuationFacts(row(),f)?.opFy,null);
  assert.equal(guidedYear('FY 2046-47','IN'),2047);assert.equal(guidedYear('Q1FY47','IN'),null);
});
test('a peer model cannot inherit sector-multiple weights or guided growth from its second opinion',()=>{
  const f=facts();
  f.peer={gapPct:-40,lowPct:-60,highPct:-20,ps:2,fairPs:1.2,n:600,r2:0.36,line:'Peer comparison'};
  const v=fairPrice(row(),f);
  assert.deepEqual([v.basis,v.bear?.fair,v.base?.fair,v.bull?.fair],['peers',40,60,80]);
  assert.equal(v.methods.length,0);assert.equal(v.growth,null);
  assert.match(fvTooltip(v),/Peer model.*reported/);
  assert.doesNotMatch(fvTooltip(v),/next fiscal year|% weight/);
  f.peer.highPct=-50;
  assert.notEqual(fairPrice(row(),f).basis,'peers');
});
test('unverified targets cannot drive a valuation, EPS scenario or annual completion score',()=>{
  for(const growthVerification of ['contradicted','unverified','secondary_only','partly_verified']){
    const r=row({growthVerification,raiseDetail:d});
    assert.equal(impliedEps(r,facts()).pct,null);
    assert.equal(requiredRemaining(r,facts()).computed,false);
    assert.equal(fvGrowthOf(r),null);
    assert.notEqual(fairPrice(r,facts()).basis,'guided');
  }
  for(const growthVerification of ['primary_verified','stale']){
    const r=row({growthVerification,growth:'Revenue +20–50%',growthPct:35,growthLow:20,growthHigh:50});
    assert.equal(impliedCell(opportunityScore(r,facts(),null)).main,'~+20–50%');
  }
});
test('multi-year targets cannot earn feasibility credit for a single growth spike',()=>{
  const r=row({growthPct:30,growthCohort:'MULTI_YEAR_CAGR',growthPeriod:'FY26–29'});
  const recent={...facts(),salesGrowthFy:36,salesYoyQ:66,salesCagr3y:null};
  const get=(f:SkyFacts)=>opportunityScore(r,f,null).parts.find(p=>p.id==='feasibility')!;
  assert.equal(get(recent).status,'unknown');
  const matched=get({...recent,salesCagr3y:10});
  assert.equal(matched.status,'known');assert.ok(matched.points<matched.max);assert.match(matched.detail,/Trailing three-year CAGR.*10%/);
});

test('a loss blocks implied EPS without erasing independently reported annual sales progress',()=>{
  const f={...facts(),patFy:-1,salesYoyQ:31,quarters:null};
  const get=(r:FocusRow)=>opportunityScore(r,f,null);
  assert.equal(get(row({})).implied.pct,null);
  assert.equal(get(row({})).parts.find(p=>p.id==='feasibility')?.status,'known');
  for(const r of [row({growthPeriod:'Q2 FY27'}),row({growthOpen:true}),row({growthMetric:'EPS'})])
    assert.equal(get(r).parts.find(p=>p.id==='feasibility')?.status,'unknown');
});
