import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCall,type Document} from '../call-review';
import {callNumbers,numericGuidance} from '../call-numbers';
import {guidanceText,outlookWording,promiseSummary,trackingRecords} from '../promise-review';
import {reviewedGuidance} from '../reviewed-guidance';
import {reviewedLedger,verifiedCallSources} from '../verified-call-sources';
import {withFilingPrecision} from '../results-filing-precision';
import type {BookRow} from '../results-book';
import targets from '../reviewed-call-targets.json';

const fd='2026-10-28';
const issuer={t:'TEST',q:'Q2 FY27',fd} as BookRow;
const url='https://example.org/call.pdf';
const doc=(quote:string,status='NEW')=>({kind:'TRANSCRIPT',day:'2026-11-03',url,
 rows:[{quote,metric:'REVENUE_GROWTH',period:'FY27',periodKind:'ANNUAL',status,unit:'%',low:12}]} as Document);

test('completed work, analyst questions and retrospective comparisons cannot serve as new forecasts',()=>{
 for(const line of [
  'In the first half of FY \'27, we secured orders worth INR32,000 crores.',
  'Consolidated AUM Growth 20–25% 19%* (Annualised) Approaching',
  'We delivered a consolidated EBIT margin of 16%, above our current guidance of 15.5%.',
  'Future guidance with the strong order book of INR456 crore, almost y-o-y 32% grown by last year to this year.',
  'Your guidance of 30% for FY27 looks conservative.',
  'In the last call you had guided to 15% growth.',
  'What is your guidance for FY27 sales growth at 20%?',
  'We had predicted it will grow around 38% to 40%.',
 ]){
  assert.equal(outlookWording(line),false,line);
  const statement=doc(line,'RAISED');
  assert.deepEqual(numericGuidance([statement]),[],line);
  assert.deepEqual(trackingRecords([{...statement,lines:[line]}],[{day:'2026-07-26',text:'Forecast · 25%',url,quote:line}],fd),[],line);
 }
 assert.equal(outlookWording('We grew 15% and we now expect revenue growth of 20% for FY27.'),true);
});

test('a scored revision needs its own evidence even when the first row contains an unrelated number',()=>{
 const unrelated=doc('Our capacity target is 150 MW by FY27.');
 const revision=doc('We raised our FY27 revenue growth guidance to 22%.','RAISED');
 const result=reviewCall(issuer,'IN',[unrelated,revision]);
 assert.match(callNumbers(result,1).text??'',/22%/);
 assert.equal(guidanceText({...result,guidanceFigures:numericGuidance([unrelated])}),undefined);
 const only=reviewCall({...issuer,gl:'FY27 revenue expected to grow 12%'} as BookRow,'IN',[]);
 assert.equal(promiseSummary(only).category,'New outlook');
 assert.equal(callNumbers(only,4).score,null);
});

test('reviewed revisions use each issuer’s own metric and link to a page of the matched transcript',()=>{
 const cases=[
  ['STLTECH','2026-10-23',/FY29 EBITDA margin.*30%.*27%/,'raised'],
  ['COFORGE','2026-10-23',/FY27 consolidated EBIT margin.*16%.*15.5%/,'raised'],
  ['SATIN',fd,/FY27 consolidated AUM growth.*20%.*25%/,'maintained'],
  ['YASHO',fd,/EBITDA margin.*20%/,'maintained'],
 ] as const;
 for(const [t,date,match,direction] of cases){
  const revision=reviewedGuidance({t,date,market:'IN'})!;
  assert.equal(revision.direction,direction);
  assert.match(revision.line,match);
  const [base,page]=revision.source.split('#page=');
  assert.ok(+page>0);
  assert.ok(verifiedCallSources.some(d=>d.ticker===t&&d.url===base&&d.day>=date));
  assert.equal(reviewedGuidance({t,date,market:'US'}),null);
  assert.equal(reviewedGuidance({t,date:'2027-01-30',market:'IN'}),null);
  const row=withFilingPrecision({...issuer,t,fd:date,gl:'Guidance raised — stale 100% margin',gd:'raised'} as BookRow,'IN');
  const review=reviewCall(row,'IN',[doc('We secured INR32,000 crores of orders.')]);
  assert.match(callNumbers(review,1).text??'',match);
  assert.equal(callNumbers(review,1).score,null);
  assert.equal(callNumbers(review,4).score,null);
 }
});

test('every page-reviewed comparison shows its actual, target and metric, including a zero score',()=>{
 for(const r of targets.comparisons){
  const ledger=reviewedLedger(r.ticker,r.fd,r.period);
  const a=reviewCall({...issuer,t:r.ticker,fd:r.fd},'IN',[],[],[],ledger);
  const cell=callNumbers(a,4);
  assert.ok(cell.score);
  for(const c of ledger.checks){
   for(const phrase of [c.metric,c.goal,c.reported])assert.ok(cell.text?.includes(phrase),phrase);
  }
  if(r.ticker==='LUMAXIND')assert.equal(cell.score,'0 / 10');
 }
});

test('all reviewed pending records remain earlier targets, even when the summary is written in the past tense',()=>{
 for(const r of targets.open){
  const ledger=reviewedLedger(r.ticker,r.fd,'Q2 FY27');
  const a=reviewCall({...issuer,t:r.ticker,fd:r.fd},'IN',[],[],[],{checks:[],pending:ledger.pending});
  const cell=callNumbers(a,4);
  assert.equal(promiseSummary(a).category,'Earlier target',r.ticker);
  assert.equal(cell.score,null);
  assert.ok(ledger.pending.some(d=>cell.text===d.text&&cell.detail?.includes(d.period)),r.ticker);
  assert.doesNotMatch(cell.detail??'',/0 prior|0 calls|Check source/);
 }
});

test('MACPOWER conflicts are visible in Beat & guide and separate from earlier annual targets',()=>{
 const row=withFilingPrecision({...issuer,t:'MACPOWER',fd:'2026-10-26',sg:39.5,pg:44.4},'IN');
 const a=reviewCall(row,'IN',[doc('We expect growth of 35% in FY27.')],[],[],reviewedLedger(row.t,row.fd,row.q));
 const beat=callNumbers(a,1);
 assert.equal(beat.score,null);
 assert.match(beat.text??'',/35%.*30%/);
 assert.match(beat.detail,/Conflicting/);
 assert.equal(callNumbers(a,4).score,null);
 assert.match(callNumbers(a,4).detail,/FY27/);
 assert.equal(promiseSummary(a).category,'Earlier target');
});

test('negations and analyst assumptions are not promises, conditional targets remain unscored',()=>{
 for(const phrase of [
  'We are not targeting sales growth of 24% YoY for Q2 FY27.',
  'At least 24% YoY growth is not our target.',
  'You expect our sales growth to be 24% YoY.',
  "We don't give any guidance for sales growth of 24% YoY.",
  'We have no formal target of 24% YoY.',
  'We expect sales growth of 24% YoY for Q2 FY27, if orders are confirmed.',
  'We expect sales growth of 24% YoY for Q2 FY27, if demand recovers.',
 ]){
  const current=doc(phrase,'RAISED');
  Object.assign(current.rows[0],{period:'Q2 FY27',periodKind:'QUARTER',low:24,basis:'REPORTED'});
  const row=reviewCall({...issuer,sg:30},'IN',[current,{...current,day:'2026-07-26'}]);
  assert.equal(row.parts[1].available,0,phrase);
  assert.equal(row.parts[4].available,0,phrase);
  if(phrase.includes('if '))assert.equal(promiseSummary(row).label,'Conditional outlook',phrase);
  else assert.equal(row.targetsOnFile.length,0,phrase);
 }
});

test('wrong quarter metadata never labels a source with a conflicting period',()=>{
 const line='We expect sales growth of 24% YoY for Q1.';
 const prior=doc(line,'RAISED');
 prior.day='2026-07-26';
 Object.assign(prior.rows[0],{period:'Q2 FY27',periodKind:'QUARTER',low:24,basis:'REPORTED'});
 const row=reviewCall({...issuer,sg:30},'IN',[prior]);
 assert.equal(callNumbers(row,4).score,null);
 assert.equal(promiseSummary(row).label,'Check period');
 assert.doesNotMatch(callNumbers(row,4).detail,/Q2/);
 assert.equal(callNumbers(row,4).text,line);
 assert.deepEqual(numericGuidance([prior]),[]);
});
