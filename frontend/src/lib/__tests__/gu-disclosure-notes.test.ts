import test from 'node:test';
import assert from 'node:assert/strict';
import {disclosureNotes} from '../gu-disclosure-notes';
import {loadSeedRows,buildUniverse,selectHighGrowthGroups,itemsFromExtracted,type GuSeedRow} from '../guidance-universe';
import {buildFocusList} from '../gu-focus';
import {ambiguousGrowthWording} from '../guidance-prior-match';
import type {ExtractedGuidance, GuidanceExtractResult} from '../guidance-docs-types';
import seed from '../../data/growth-guidance-seed.json';
const now=new Date('2027-01-02T03:00:00Z');
const symbols=new Set(['MACPOWER','MARKOLINES','TIERAMET','SKYGOLD','BEML','KROSS','LMW','RACLGEAR','AXISCADES']);
const checked=loadSeedRows(seed).rows.filter(r=>['MACPOWER','MARKOLINES','TIERAMET'].includes(r.ticker??''));
const lookup=(d:Date,rows=checked)=>buildUniverse([],[],rows,d);
test('three issuer statements. Only the explicit full-year sales target clears Focus',()=>{
  const results=lookup(now);
  const rows=buildFocusList(selectHighGrowthGroups(results.records),[],now);
  assert.equal(checked.length,3);
  assert.deepEqual(rows.map(r=>[r.ticker,r.growthLow,r.growthPeriod,r.raised]),[['MACPOWER',35,'FY27',null]]);
  assert.match(rows[0].growthSourceUrl!,/MACPOWER_27102026.*#page=10/);
  const revised=results.records.find(r=>r.tickers.includes('MARKOLINES'))!.points[0];
  assert.deepEqual([revised.low,revised.high,revised.period],[25,30,'Next 3 years']);
  const tier=results.records.find(r=>r.tickers.includes('TIERAMET'))!.points[0];
  assert.match(tier.display,/4-yr revenue CAGR .*20.5%.*5,000.*FY30.*FY26.*2,372/);
  assert.equal(lookup(new Date('2026-10-25')).records.length,0);
  assert.ok(!lookup(new Date('2027-07-01')).records.some(x=>x.tickers.includes('MACPOWER')));
});
test('multi-year comparisons require positive comparable fiscal amounts, matching periods, primary evidence and exact arithmetic',()=>{
  const f=checked.find(r=>r.ticker==='TIERAMET')!;
  const bad:Partial<GuSeedRow>[]=[{period:'FY25-30'},{growthHigh:49.5},{growthLow:49.5},{baseSourcePage:undefined},{primarySourceRead:false},
    {impliedBase:{...f.impliedBase!,value:0}},{impliedBase:{...f.impliedBase!,kind:'PRIOR_GUIDANCE'}},
    {impliedBase:{...f.impliedBase!,unit:'₹ mn'}},{absoluteTarget:{...f.absoluteTarget!,value:2372}}];
  for(const patch of bad)assert.equal(lookup(now,[{...f,...patch}]).records.some(r=>r.points.some(p=>p.growthType==='DERIVED')),false);
});
test('dated reviews are available on request, separate from the current candidates, other markets and unrelated names',()=>{
  const r=disclosureNotes('IN','',symbols,+now);
  assert.equal(r.length,symbols.size);
  assert.deepEqual(new Set(r.map(x=>x.ticker)),symbols);
  for(const row of r) {
    assert.ok(row.links.length&&row.links.every(([,url])=>url.startsWith('https://')));
    assert.equal(disclosureNotes('US',row.ticker,symbols,+now).length,0);
    assert.equal(disclosureNotes('ALL',row.ticker,symbols,Date.parse(row.date)-86400000).length,0);
  }
  assert.equal(disclosureNotes('IN','',symbols,Date.parse('2029-01-01')).length,0);
  assert.equal(disclosureNotes('IN','',new Set(),+now).length,0);
  assert.equal(disclosureNotes('IN','NEWCO',symbols,+now).length,0);
  assert.equal(disclosureNotes('ALL','Sky gold',new Set(),+now).length,1);
});
const doc=(date:string,patch:Partial<ExtractedGuidance>):GuidanceExtractResult=>({
  docId:date,market:'IN',ticker:'NEWCO',company:'Newco Ltd',docUrl:'https://example.test/disclosures/'+date,docKind:'TRANSCRIPT',
  filedAt:date,extractedAt:date+'T12:00:00Z',model:'test',status:'ok',dropped:0,
  rows:[{metric:'REVENUE_GROWTH',metricLabel:'Revenue growth',period:'FY27',periodKind:'ANNUAL',basis:'REPORTED',
    currency:null,unit:'%',low:35,high:35,status:'REITERATED',quote:'We reaffirm FY27 company revenue growth of 35%.',confidence:1,...patch}]
});
const initial=doc('2026-09-10',{status:'NEW',quote:'We guide FY27 company revenue growth of 35%.'});
const repeat=(patch:Partial<ExtractedGuidance>)=>itemsFromExtracted([initial,doc('2026-11-18',patch)],null,now)[0];
test('a later rate cannot silently reconfirm a different target',()=>{
  const identical=repeat({});
  assert.equal(identical.lastVerified,'2026-11-18');
  assert.equal(identical.confirmedBy?.length,1);
  assert.equal(identical.extRevision,'MAINTAINED');
  const variants:Partial<ExtractedGuidance>[]=[
    {low:20,high:20,quote:'We reiterate FY27 revenue growth of 20%.'},
    {low:30,high:40,quote:'We reaffirm FY27 revenue growth between 30% and 40%.'},
    {quote:'We expect FY27 sales growth of at least 35%.'},
    {basis:'GAAP'}];
  for(const v of variants){
    const changed=repeat(v);
    assert.ok(changed.needsReview);
    assert.equal(changed.extRevision,'NONE');
    assert.equal(changed.confirmedBy?.length,0);
    const u=buildUniverse([],[],[],now,{extracted:{results:[initial,doc('2026-11-18',v)]}});
    assert.equal(buildFocusList(selectHighGrowthGroups(u.defaultRecords??[]),[],now).length,0);
  }
});
test('a later question, volume quote or aspiration cannot re-date the company sales target',()=>{
  for(const quote of ['You are targeting 35% revenue growth this year?',
    'We can deliver 2,300 to 2,400 machines this year. Guidance for the year is 35%.',
    'Our ambition is to achieve 35% growth over this period.']) {
    const saved=repeat({quote});
    assert.equal(saved.src.date,'2026-09-10');
    assert.equal(saved.lastVerified,'2026-09-10');
    assert.equal(saved.confirmedBy?.length,0);
  }
  assert.equal(ambiguousGrowthWording('We plan to ship 200 units and guide for 35% revenue growth.','REVENUE'),null);
});
