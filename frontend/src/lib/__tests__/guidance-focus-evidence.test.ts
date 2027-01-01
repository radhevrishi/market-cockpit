import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUniverse, itemsFromExtracted, selectHighGrowth, selectHighGrowthGroups } from '../guidance-universe';
import { ambiguousGrowthWording } from '../guidance-prior-match';
import { reviewedAnnualIssue } from '../guidance-source-corrections';
import { extractGrowthPoints } from '../growth-guidance';
import type { ExtractedGuidance, GuidanceExtractResult } from '../guidance-docs-types';

const now=new Date('2027-01-01T10:00:00Z');
const lmw='if you see the growth pattern as of now, I think it is closer to a 50% growth for the current year.';
const racl='So we have a very clear guidance that we will be growing reasonably, anything between 50 to 20 percent of growth year-on-year basis.';
const cnl='FY29 REVENUE TARGET                       FY26 to FY29\n  ~ INR 6000Cr                   30% CAGR';
const bbox='Profit after tax, we are expecting between INR300 crores to INR 325 crores (inadvertently stated - INR325 crores to INR350 crores: to be ignored), a growth of 38% to 50%.';
const archive='https://www.bseindia.com/xml-data/corpfiling/AttachHis/';
const filing=(ticker:string,date:string,id:string,quote:string,low:number,high:number,extra:Partial<ExtractedGuidance>={}):GuidanceExtractResult=>({
  ticker,market:'IN',company:ticker+' Limited',docId:id,docUrl:archive+id+'.pdf',docKind:'TRANSCRIPT',
  filedAt:date,extractedAt:date,model:null,status:'ok',dropped:0,
  rows:[{metric:'REVENUE_GROWTH',metricLabel:'Revenue growth',period:'FY27',periodKind:'ANNUAL',
    basis:'UNSTATED',currency:null,unit:'%',low,high,growthPctLow:low,growthPctHigh:high,
    status:'NEW',quote,confidence:1,...extra}],
});
const a=filing('LMW','2026-10-26','aaae2e4f-9384-4291-b81e-f4e66b35b0b6',lmw,50,50);
const b=filing('RACLGEAR','2026-09-01','3423165f-e6fa-4574-a23f-38df49002ac6',racl,20,50);
const c=filing('CNL','2026-10-28','1bfd4ff2-6210-415d-890f-c35ebff19f25',cnl,30,30,{period:'FY26-29',periodKind:'MULTI_YEAR'});
const d=filing('BBOX','2026-09-22','dbc40c9d-b8a6-4d3a-867b-4c92cb3b2a57',bbox,38,50,
  {metric:'PAT',metricLabel:'Profit after tax',unit:'crore',currency:'INR',low:300,high:325});

test('verified snippets are rechecked on ingestion and when reloading saved guidance',()=>{
  const results=[a,b,c,d];
  const before=JSON.stringify(results);
  const x=buildUniverse([],[],[],now,{extracted:{results}});
  assert.equal(JSON.stringify(results),before);
  assert.deepEqual(x.reviewQueue.map(r=>r.record.ticker).sort(),['LMW','RACLGEAR']);
  const groups=selectHighGrowthGroups(x.defaultRecords);
  assert.deepEqual(groups.cohorts.ANNUAL.map(r=>[r.ticker,r.headline.metric,r.headline.compareValue]),[['BBOX','PAT',44]]);
  assert.deepEqual(groups.cohorts.MULTI_YEAR_CAGR.map(r=>[r.ticker,r.headline.compareValue]),[['CNL',30]]);
  assert.deepEqual(selectHighGrowth(x.records).map(r=>r.ticker).sort(),['BBOX','CNL']);
  const saved=itemsFromExtracted(results,null,now).map(it=>({...it,key:it.company,slot:it.company,display:it.company,origin:'LEDGER' as const,needsReview:null}));
  const y=buildUniverse([],[],[],now,{stored:saved});
  assert.deepEqual(y.reviewQueue.map(r=>r.record.ticker).sort(),['LMW','RACLGEAR']);
});

test('a later archival reference cannot restart the age of the same corrected BBOX guidance',()=>{
  const [item]=itemsFromExtracted([d],null,now);
  assert.equal(item.src.date,'2026-08-20');
  assert.match(item.src.url!,/BBOX_20082026205218_SE_Transcript_Q1FY27.pdf#page=7$/);
  assert.equal(item.lastVerified,'2026-08-20');
  assert.deepEqual([item.low,item.high,item.abs?.valueLow,item.abs?.value],[38,50,300,325]);
  for(const other of [{...d,docUrl:d.docUrl.replace('dbc4','aaa4')},{...d,ticker:'OTHER'},
    {...d,rows:[{...d.rows[0],quote:bbox.replace('expecting','forecasting')}]},
    {...d,rows:[{...d.rows[0],period:'FY28'}]}]){
    assert.equal(itemsFromExtracted([other],null,now)[0].src.date,'2026-09-22');
  }
});

test('preserve valid ranges, explicit company wording, and genuine cuts without sorting inverted bounds',()=>{
  assert.match(ambiguousGrowthWording(lmw,'REVENUE')!,/company-wide/);
  assert.match(ambiguousGrowthWording('Going to machine tool division. The aspiration there is closer to 50% growth for the current year.','REVENUE')!,/division/);
  assert.match(ambiguousGrowthWording('You are targeting 30% sales growth this year.','REVENUE')!,/second person/);
  assert.equal(ambiguousGrowthWording('You are targeting 30% sales growth this year? Yes, we confirm 30% for FY27.','REVENUE'),null);
  assert.match(ambiguousGrowthWording('This year to be 20% higher than last year.','REVENUE')!,/company revenue/);
  assert.equal(ambiguousGrowthWording('We expect total sales this year to be 20% higher than last year.','REVENUE'),null);
  assert.match(ambiguousGrowthWording(racl,'REVENUE')!,/descending/);
  assert.equal(ambiguousGrowthWording('We lowered revenue growth guidance from 50% to 20% for FY27.','REVENUE'),null);
  assert.equal(ambiguousGrowthWording('We expect consolidated revenue growth closer to 50% for FY27 as of now.','REVENUE'),null);
  const read=(band:string)=>extractGrowthPoints('We guide revenue growth of '+band+' for FY27.',{now,market:'IN'}).filter(x=>x.growthLow!=null);
  assert.deepEqual(read('50% to 20%'),[]);
  assert.deepEqual(read('20% to 50%').map(x=>[x.growthLow,x.growthHigh]),[[20,50]]);
  assert.equal(ambiguousGrowthWording('We expect revenue growth of 50% and 20% EBITDA margins.','REVENUE'),null);
  assert.equal(ambiguousGrowthWording('We expect sales growth between 20 and 50 percent.','REVENUE'),null);
});

test('FY27 review follows the actual document, metric, statement and date for new and cached claims',()=>{
  const results=[
    filing('KROSS','2026-10-22','4f06fcc5-e797-40ad-bf5d-c519c8c6bad1','Year-on-year, we expect this year to be 45% higher than our previous year.',45,45),
    filing('BEML','2026-12-11','e50aa5ac-57f7-4e58-8270-1a555003669d','Raw material margins have been fairly stable. You are aspiring to 30% to 40% kind of growth this year.',30,40),
    filing('AXISCADES','2026-11-20','44936f02-4f89-4aa7-9026-b10fb97d820d','for the full year, we have targeted about 1,150 crores revenue.',1150,1150,{metric:'REVENUE',metricLabel:'Revenue',unit:'crore',currency:'INR',growthPctLow:null,growthPctHigh:null}),
    {...filing('MACPOWER','2026-08-04','q1','we are - confirm our delivering another year of robust growth and are looking at plus 30%.',30,30),
      docUrl:'https://nsearchives.nseindia.com/corporate/MACPOWER_04082026181859_Q1FY27_Conference_Call_dated_30_07_2026_Transcript.pdf'},
  ];
  for(const r of results) {
    const issue=(period='FY27',metric='REVENUE',url=r.docUrl,quote=r.rows[0].quote,day=now)=>reviewedAnnualIssue(r.ticker,period,metric,url,quote,day);
    assert.ok(issue(),r.ticker!);
    assert.equal(issue('FY28'),null); assert.equal(issue('FY27','PAT'),null);
    assert.equal(issue('FY27','REVENUE',r.docUrl+'2'),null);
    assert.equal(issue('FY27','REVENUE',r.docUrl,'We expect total sales to rise by 45%.'),null);
    assert.equal(issue('FY27','REVENUE',r.docUrl,r.rows[0].quote,new Date('2026-09-10')),null);
  }
  const x=buildUniverse([],[],[],now,{extracted:{results}});
  assert.equal(selectHighGrowth(x.records).length,0);
  const stored=itemsFromExtracted(results,null,now).map(it=>({...it,key:it.company,slot:it.company,display:it.company,origin:'LEDGER' as const,needsReview:null}));
  assert.equal(stored.length,4,stored.map(it=>it.ticker).join(','));
  const y=buildUniverse([],[],[],now,{stored});
  assert.equal(y.reviewQueue.length,4);
  assert.equal(selectHighGrowth(y.records).length,0);
});

test('verified Q2 confirmations stay separate from the dated guidance and never renew different values',()=>{
  const confirmations:[GuidanceExtractResult,string,string][]=[
    [filing('KARAMTARA','2026-10-09','fc1f6092-a094-4012-b638-23e910212888','for FY27, we endeavor to grow our revenues by 60% to 65% over the last year.',60,65),'2026-11-10','2026-10-09'],
    [filing('BLUSPRING','2026-09-26','86166771-2512-4d0d-bc60-636888c2dfa4',"But I'd like to stick to the guidance of crossing almost INR4,700 crores of revenue, which will at least be a 42% year-on-year growth in revenue",42,42),'2026-11-13','2026-08-02'],
    [filing('NPST','2026-09-24','0f41063d-d7a5-4d63-9c31-8c361d8a4966','Well, we gave a guidance of about 60% to 70% growth and that remains unchanged.',60,70),'2026-11-16','2026-08-14'],
    [filing('MTARTECH','2026-09-21','31540446-ebf5-41a7-954a-4a975f0025bd','I would like to reiterate our confidence in achieving the guidance given earlier at 80% revenue growth for the current fiscal year with an EBITDA margin of 24% plus-minus 100 basis points, and we are pretty confident to do better than the guidance given earlier to everyone.',80,80),'2026-11-06','2026-08-06'],
  ];
  for(const [doc,day,primary] of confirmations){
    const read=(r=doc,date=now)=>buildUniverse([],[],[],date,{extracted:{results:[r]}}).records[0];
    const record=read();
    assert.equal(record.lastVerified,day,doc.ticker!);
    assert.ok(record.sources.some(s=>s.url?.includes('#page=')&&s.date===day));
    assert.equal(record.sourceDate,primary);
    assert.equal(read(doc,new Date('2026-10-31')).lastVerified,primary);
    assert.equal(read({...doc,rows:[{...doc.rows[0],growthPctHigh:92,high:92}]}).lastVerified,primary);
  }
});

test('actuals, segment goals, group slides and analyst prompts never create company-wide raises',()=>{
  const results=[
    filing('SANDHAR','2026-11-19','d534182a-d8fc-4c1c-933e-d9c19e1123c1','The overall industry growth was 21%. Sandhar grew at 27%.',27,27),
    filing('PATANJALI','2026-11-20','457fee21-f617-4b45-ad16-e770791bb88a','We expect to close the year at what has been a broad basis, 15% growth in the HPC.',15,15),
    filing('KMEW','2026-11-16','7816b917-1659-4898-b01f-587f7008ef27',"Jenish Karia: First, just to clarify on the guidance, we have been guiding for a top line growth of 80% in FY '27 and 40% for '28 and '29.",80,80),
    filing('CAMS','2026-09-24','6eea256f-e30e-4035-9e58-2533d72b4a3d',"So we believe that for the year, overall blended non-MF revenue will certainly be 20%. If you're lucky, it could come at 22%, 23%.",20,23),
    filing('IKIO','2026-12-23','3545602b-d839-49a2-9b3c-26a9668378d7','In the other business category, we should be able to see 35% to 50%.',35,50),
  ];
  for(const d of results)d.rows[0].status='RAISED';
  const review=buildUniverse([],[],[],now,{extracted:{results}});
  assert.equal(review.defaultRecords.length,0);
  assert.ok(review.reviewQueue.length>=4);
  for(const r of review.reviewQueue){
    assert.notEqual(r.record.revision,'RAISED');
    assert.equal(r.revisionVsPriorGuidance,null);
  }
  assert.match(reviewedAnnualIssue('WELENT','Medium term (no fixed year)','REVENUE',archive+'34e05155-e98e-4108-bd68-bb976ec77422.pdf','Drive 20%+ CAGR in the medium term',now)!,/Welspun Living/);
  assert.equal(ambiguousGrowthWording('Sales grew at 17%. We now expect group revenue growth of 30%.','REVENUE'),null);
});
