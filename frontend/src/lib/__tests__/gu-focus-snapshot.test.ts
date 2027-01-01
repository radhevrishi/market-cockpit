import test from 'node:test';
import assert from 'node:assert/strict';
import {completeFacts,emptyFacts,indiaQuoteFacts} from '../gu-skygold-facts';
import {peerAtCap,peerValue,type PeerModel} from '../gu-peer-value';
import {fairPrice} from '../gu-fair-price';
import {guidanceOfRow,skyGoldScore} from '../gu-skygold-score';
import {sizeOf,type FocusRow} from '../gu-focus';

const now=Date.parse('2027-01-01T18:00:00Z');
const at='2027-01-01T13:00:00Z';
const quote={t:'STEELCAS',px:343.9,mc:3475.4,pe:20,sec:'Industrial',ind:'Castings',ps:2,nmTTM:10,opmTTM:12,revTTMYoY:10};
test('missing company page still yields exact-ticker price and size, without manufacturing financial history',()=>{
  const f=indiaQuoteFacts('STEELCAS',null,quote,at,now)!;
  assert.ok(f.quoteOnly);assert.equal(f.price,343.9);assert.equal(f.mcap,3475.4);
  assert.equal(f.priceDate,'2027-01-01');assert.equal(f.source.includes('snapshot'),true);
  assert.equal(f.salesBase,null);assert.equal(f.quarters,null);assert.equal(f.patFy,null);
  assert.equal(sizeOf('IN','STEELCAS',{caps:{IN:{STEELCAS:f.mcap!}}}).size,'SMALL_MID');
  const same=indiaQuoteFacts('KROSS',null,{t:'KROSS',mc:1100,px:null},at,now)!;
  assert.equal(same.price,null);assert.equal(same.mcap,1100);
});
test('stale, future, unrelated, invalid or mismatched quotes cannot supply an India price or market value',()=>{
  for(const date of [null,'','invalid','2027-01-05','2026-12-10']) assert.equal(indiaQuoteFacts('STEELCAS',null,quote,date,now),null);
  for(const t of ['STEELCA','STEEL-CAS','KROSS',''])assert.equal(indiaQuoteFacts(t,null,quote,at,now),null);
  assert.equal(indiaQuoteFacts('TEST',null,{t:'TEST',mc:-1,px:NaN},at,now),null);
  const foreign=emptyFacts('US','STEELCAS','US');
  assert.equal(indiaQuoteFacts('STEELCAS',foreign,null,at,now),null);
});
test('fresher price and cap update together, changing the model gap without corrupting financial history',()=>{
  const original={...emptyFacts('IN','STEELCAS','issuer'),sector:quote.sec,industry:quote.ind,priceDate:'2026-12-30',price:300,mcap:3000,pe:18,patFy:160,salesBase:1200,
    salesGrowthFy:12,opFy:250,borrowings:0};
  const next=indiaQuoteFacts('STEELCAS',original,quote,at,now)!;
  assert.deepEqual([next.price,next.mcap,next.pe],[343.9,3475.4,20]);
  assert.equal(original.price,300);assert.equal(next.quoteOnly,undefined);
  assert.equal(next.patFy,160);assert.equal(next.source,'issuer');
  const r={company:'Test',market:'IN',growthPct:25,growthMetric:'REVENUE',growthTrust:'verified'} as FocusRow;
  const old=fairPrice(r,original),updated=fairPrice(r,next);
  assert.ok(old.base&&updated.base);assert.ok(updated.base.upsidePct<old.base.upsidePct);
  assert.equal(indiaQuoteFacts('STEELCAS',next,{...quote,px:3,mc:33},'2026-12-31',now)?.price,343.9);
  assert.equal(indiaQuoteFacts('STEELCAS',original,{...quote,mc:null},at,now)?.price,300);
});
test('peer-model prices reuse reported multiples, adjusted for market cap changes',()=>{
  const f=indiaQuoteFacts('STEELCAS',null,quote,at,now)!;
  const model:PeerModel={market:'IN',n:400,r2:0.55,b:[Math.log(3),0,0,0,0],groups:[],med:{g:10,ps:2,nm:10},err:0.1};
  const p=peerValue(model,peerAtCap(quote,f.mcap));
  const result=fairPrice({market:'IN',company:'Test'} as FocusRow,completeFacts(f,quote,p));
  assert.equal(result.basis,'peers');
  assert.equal(result.base?.fair,515.85);
  assert.equal(peerAtCap(quote,quote.mc*1.1)?.ps,2.2);
  assert.equal(peerAtCap(quote,null),null);assert.equal(quote.ps,2);
});
const latest={...quote,pxAt:'2026-12-31',q:'Sep 2026',revQYoY:32,revAYoY:14,roceFY:21,de:0.36};
const guide={growthPct:40,growthTrust:'verified',growthType:'EXPLICIT',growthMetric:'REVENUE',raised:null};
test('financial snapshot supplies dated Sky Gold inputs while the company page loads',()=>{
  const f=indiaQuoteFacts('STEELCAS',null,latest,at,now)!;
  assert.equal(f.priceDate,latest.pxAt);
  assert.deepEqual([f.period,f.salesYoyQ,f.salesGrowthFy,f.roce,f.debtToEquity],[latest.q,32,14,21,0.36]);
  assert.equal(f.quoteOnly,true);assert.equal(f.patYoyQ,null);assert.equal(f.cfoToPat,null);
  const score=skyGoldScore(guidanceOfRow(guide),f);
  assert.equal(score.mustMet,5);assert.equal(score.mustKnown,5);assert.ok(score.score!=null);
  const model=fairPrice({market:'IN',company:'Test'} as FocusRow,f);
  assert.equal(model.priceDate,latest.pxAt);assert.equal(model.priceSource,'screener snapshot');
});
test('rebuilding an old close cannot freshen it and stale reports cannot fill a score',()=>{
  for(const pxAt of ['2026-11-24','2027-01-02','not a date','2026-12-32'])
    assert.equal(indiaQuoteFacts('STEELCAS',null,{...latest,pxAt},at,now),null);
  for(const q of ['Jun 2026','Mar 2027','Sep 2025','']) {
    const f=indiaQuoteFacts('STEELCAS',null,{...latest,q},at,now)!;
    assert.equal(f.price,latest.px);
    assert.deepEqual([f.salesYoyQ,f.salesGrowthFy,f.roce,f.debtToEquity],[null,null,null,null]);
    assert.equal(skyGoldScore(guidanceOfRow(guide),f).score,null);
  }
  const newer={...emptyFacts('IN','STEELCAS','published'),price:351,priceDate:'2027-01-01',period:'Dec 2026',salesYoyQ:3};
  assert.deepEqual(indiaQuoteFacts('STEELCAS',newer,latest,at,now),newer);
  const refreshed=indiaQuoteFacts('STEELCAS',{...newer,priceDate:'2026-12-29'},latest,at,now)!;
  assert.equal(refreshed.price,latest.px);
  assert.equal(refreshed.period,'Dec 2026');assert.equal(refreshed.salesYoyQ,3);assert.equal(refreshed.roce,null);
});
test('only matching periods and metrics support target pace and only explicit EPS supports PEG',()=>{
  const f={...indiaQuoteFacts('STEELCAS',null,latest,at,now)!,salesYoyQ:1,salesCagr3y:42,opGrowthFy:52};
  const check=(id:string,o:Partial<Parameters<typeof guidanceOfRow>[0]>={})=>skyGoldScore(guidanceOfRow({...guide,...o}),f).checks.find(c=>c.id===id)!;
  assert.equal(check('reachable').status,'fail');
  assert.equal(check('growing').status,'fail');
  assert.equal(check('reachable',{growthCohort:'MULTI_YEAR_CAGR'}).status,'pass');
  for(const growthMetric of ['EPS','PAT','EBITDA','FCF']) assert.equal(check('reachable',{growthMetric}).status,'unknown');
  assert.equal(check('valuation').status,'unknown');
  assert.equal(check('valuation',{growthMetric:'EPS'}).status,'pass');
  assert.equal(check('valuation',{growthMetric:'EPS',growthCohort:'MULTI_YEAR_CAGR'}).status,'unknown');
  assert.equal(check('valuation',{growthMetric:'EPS',growthType:'DERIVED'}).status,'unknown');
  for(const growthVerification of ['secondary_only','partly_verified','contradicted','unverified']){
    assert.equal(check('reachable',{growthVerification}).status,'unknown');
    assert.equal(check('valuation',{growthMetric:'EPS',growthVerification}).status,'unknown');
  }
  assert.equal(check('reachable',{growthOpen:true}).status,'unknown');
  assert.equal(check('reachable',{growthVerification:'stale'}).status,'fail');
});
test('an estimated 50% upside means a 33% discount to the model',()=>{
  const peer={gapPct:50,lowPct:25,highPct:75,fairPs:3,ps:2,n:150,r2:0.4,line:'test'};
  const f={...indiaQuoteFacts('STEELCAS',null,latest,at,now)!,peer};
  const s=skyGoldScore(guidanceOfRow(guide),f);
  assert.match(s.checks.find(c=>c.id==='valuation')!.detail,/33% below/);
});
test('a later Command Center report rejects stale quarter scores and never splices financial series',()=>{
  const f={...emptyFacts('IN','MTARTECH','screener.in company page (consolidated)'),period:'Jun 2026',price:415,priceDate:'2027-01-01',mcap:5100,
    salesYoyQ:120,patYoyQ:99,cfoToPat:1.75,roce:35,salesBase:2300};
  const r={...latest,t:'MTARTECH',fundBasis:'standalone' as const};
  const newer=indiaQuoteFacts('MTARTECH',f,r,at,now)!;
  assert.equal(indiaQuoteFacts('MTARTECH',{...f,period:'Jun 2026 (S)'},r,at,now)?.stalePeriod,'Jun 2026 (S)');
  assert.equal(newer.period,'Sep 2026');assert.equal(newer.stalePeriod,'Jun 2026');
  assert.equal(newer.quoteOnly,true);assert.equal(newer.price,415);
  assert.deepEqual([newer.salesYoyQ,newer.roce,newer.patYoyQ,newer.cfoToPat,newer.salesBase],[32,21,null,null,null]);
  assert.match(newer.source,/standalone/);
  assert.equal(indiaQuoteFacts('MTARTECH',f,{...r,q:'Mar 2027'},at,now)?.period,'Jun 2026');
  assert.equal(indiaQuoteFacts('MTARTECH',f,r,'2026-10-15',now)?.period,'Jun 2026');
});
test('sparse issuer figures only gain directly measured values with matching quarter and reporting basis',()=>{
  const f={...emptyFacts('IN','TIERAMET','screener.in company page (consolidated)'),period:'Sep 2026',salesYoyQ:0,roce:22};
  const r={...latest,t:'TIERAMET',fundBasis:'consolidated' as const};
  const merged=indiaQuoteFacts('TIERAMET',f,r,at,now)!;
  assert.deepEqual([merged.salesYoyQ,merged.salesGrowthFy,merged.roce,merged.debtToEquity],[0,14,22,0.36]);
  assert.equal(merged.patYoyQ,null);assert.match(merged.source,/same-period/);
  for(const other of [{...r,fundBasis:'standalone' as const},{...r,fundBasis:undefined},{...r,q:'Jun 2026'}]){
    const unmerged=indiaQuoteFacts('TIERAMET',f,other,at,now)!;
    assert.equal(unmerged.debtToEquity,null);assert.equal(unmerged.salesGrowthFy,null);
  }
});
