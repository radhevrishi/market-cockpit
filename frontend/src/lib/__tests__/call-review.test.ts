import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewCall,revision,quarter,type Document} from '../call-review';
import {printEvidence,readVoice} from '../call-evidence';
import type {BookRow} from '../results-book';
import type {ExtractedGuidance} from '../guidance-docs-types';
const row={t:'TEST',url:'https://example.test/filing.pdf',salesBasis:'consolidated',q:'Q2 FY27',fd:'2026-10-25',sq:[100,100,100,110,110,130],sg:30,reportedSales:130} as BookRow;
const guide=(period:string,n:number)=>({metric:'REVENUE',low:n,period,periodKind:'QUARTER',unit:'crore',currency:'INR',status:'NEW',basis:'REPORTED',quote:period+' consolidated sales target INR '+n+' crore'} as ExtractedGuidance);
const doc=(day:string,g:ExtractedGuidance):Document=>({kind:'TRANSCRIPT',rows:[g],day,url:'https://example.org'});
test('earned and available are distinct and never extrapolate from missing call data',()=>{
 const a=reviewCall(row,'IN',[]);
 assert.equal(a.coverage,20);assert.equal(a.delta,20);assert.equal(a.earned,20);assert.equal(a.call,null);
 assert.equal(reviewCall({...row,sq:[0,0,0,0,0,0]},'IN',[]).coverage,0);
 assert.equal(reviewCall({...row,sq:[]},'US',[]).coverage,0);
});
test('match the latest revised promise and next guidance without cross-year, currency or adjusted comparisons',()=>{
 const a=reviewCall(row,'IN',[doc('2026-04-30',guide('Q2 FY27',120)),doc('2026-07-29',guide('Q2 FY27',150)),doc('2026-10-30',guide('Q3 FY27',145))]);
 assert.equal(a.parts[4].points,0);assert.equal(a.comparisons.length,1);assert.equal(a.comparisons[0].goal,"≥150 crore");assert.ok(a.risks.includes('Below guide'));assert.equal(Math.round(a.next!),45);
 for(const g of [guide('Q2 FY26',10),guide('Q2 CY27',20),{...guide('Q2 FY27',20),currency:'USD'}, {...guide('Q2 FY27',20),basis:'ADJUSTED' as const}]){
  assert.equal(reviewCall(row,'IN',[doc('2026-07-23',g)]).parts[4].available,0);
 }
 assert.equal(quarter('FY27'),null);
});
test('US dollar series convert to millions only when reconciled to reported sales',()=>{
 const us={...row,sq:row.sq.map(x=>x!*1e6)};
 const d=doc('2026-10-29',{...guide('Q3 FY27',140),currency:'USD',unit:'million'});
 assert.equal(Math.round(reviewCall(us,'US',[d]).next!),40);
 assert.equal(reviewCall({...us,reportedSales:13},'US',[d]).next,null);
});
test('ignore incompatible or low-base EPS and unsupported text',()=>{
 for(const n of [0,.08,-2,NaN,Infinity])assert.equal(printEvidence({eps_estimate:n,eps_surprise_pct:20}),undefined);
 assert.equal(printEvidence({eps_estimate:2,eps_surprise_pct:20,eps_basis_note:'mixed'}),undefined);
 assert.equal(readVoice('Management expects great growth.'),undefined);
});
test('analyst estimate revision pairs same fiscal end around filing only',()=>{
 const x={end:'2027-12-31',day:'2026-10-20',eps:2,revenue:100},y={...x,day:'2026-10-27',eps:3,revenue:125};
 assert.equal(revision([x,y],row.fd)?.eps,50);assert.equal(revision([x,y],row.fd)?.sales,25);
 assert.equal(revision([x,{...y,end:'2028-12-31'}],row.fd),undefined);
 assert.equal(revision([x,{...y,day:row.fd}],row.fd),undefined);
});
test('a release cannot stand in for transcript speakers or promises',()=>{
 const d={...doc('2026-10-27',guide('Q3 FY27',142)),kind:'RESULTS_RELEASE',voice:{analysts:{praise:7,concern:0,quote:'Impressive'}}};
 const a=reviewCall(row,'IN',[d]);
 assert.equal(a.parts[2].available,0);assert.equal(a.call,null);
});
test('speaker separation, target follow-up, and management factual claims',()=>{
 const body='John Smith: Revenue grew 20%. We expect the phase 3 trial to finish in 2027. '+ 'We are growing our customer network across the region. '.repeat(38)+' Mark Jones: Are you concerned about margin pressure? John Smith: We are confident. Mark Jones: Can you explain demand weakness?';
 const v=readVoice(body);
 assert.ok(v?.management?.facts);assert.ok(v?.analysts?.concern);assert.match(v?.milestone??'',/trial/);
});
import {evidenceLabel,rankable} from '../call-review';
import {exchangePdf,transcriptLines} from '../call-evidence';
test('KMEW data shape: a transcript date and slowing sales do not represent a scored call',()=>{
 const a=reviewCall({...row,sg:-10},'IN',[{kind:'TRANSCRIPT',day:'2026-11-16',url:'',rows:[]}]);
 assert.equal(a.parts[0].points,0);
 assert.equal(a.coverage,20);
 assert.equal(rankable(a),false);
 assert.equal(evidenceLabel(a),'Sales trend only');
 assert.equal(a.hasVoice,false);
 assert.equal(rankable({...a,excerpts:['An unscored excerpt']}),true);
 assert.equal(rankable(reviewCall({...row,sq:[]},'US',[])),false);
});
test('source recovery only accepts exchange PDFs and keeps unassigned figures out of scores',()=>{
 assert.ok(exchangePdf('https://www.bseindia.com/attach/x.pdf'));
 for(const url of ['http://www.bseindia.com/x.pdf','https://www.bseindia.com.evil.test/x.pdf','https://www.bseindia.com/a.html','example'])assert.equal(exchangePdf(url),false);
 const lines=transcriptLines('Can margins rise to 45% over the next year? Our order book stood at 250 crore at quarter end.');
 assert.deepEqual(lines,['Our order book stood at 250 crore at quarter end.']);
});
import {filingPdf} from '../call-evidence';
test('BSE viewer opens only verified exchange PDF paths',()=>{
 const name='94248125-0875-4d70-98c7-9d80d586709a.pdf',base='https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname=';
 assert.equal(filingPdf(base+name),'https://www.bseindia.com/xml-data/corpfiling/AttachHis/'+name);
 for(const url of [base+'../'+name,base+'https://example.org/'+name,base.replace('.com','.com.evil')+name])assert.equal(filingPdf(url),null);
});
test('a guidance placeholder cannot contradict a recovered transcript',()=>{
 const docs=['2026-11-03','2026-07-23','2026-05-20'].map(day=>({kind:'TRANSCRIPT',day,url:'https://www.bseindia.com/a.pdf',rows:[]}));
 const a=reviewCall({...row,gl:'No guidance yet — no call or presentation'},'IN',docs);
 assert.equal(a.guide,null);assert.equal(a.call,'2026-11-03');assert.equal(a.prior,2);assert.equal(a.parts[4].available,0);
 assert.equal(transcriptLines('Capital expenditure on capacity reached Rs. 25 crore this quarter.').length,1);
});
test('a reiterated annual growth target is guidance but never proves quarterly delivery',()=>{
 const x=doc('2026-10-28',{...guide('FY27',20),metric:'REVENUE_GROWTH',unit:'%',periodKind:'ANNUAL',status:'REITERATED'});
 const a=reviewCall(row,'IN',[x]);
 assert.equal(a.parts[1].points,6);assert.equal(a.parts[4].available,0);assert.equal(a.next,null);
 assert.equal(reviewCall({...row,gl:'Guidance raised — FY27 sales'},'IN',[]).parts[1].points,9);
 assert.equal(reviewCall({...row,gl:'Guidance lowered — FY27 sales'},'IN',[]).parts[1].points,0);
});
test('ledger comparisons require an explicit comparable company target',()=>{
 const entry={day:'2026-07-22',url:'https://example.org/a.pdf',text:'Q2 FY27 consolidated revenue growth of 25% YoY'};
 const a=reviewCall(row,'IN',[],[],[entry]);
 assert.equal(a.parts[4].points,10);
 for(const text of ['FY27 revenue growth 25%','Q2 FY27 exports 25% YoY',entry.text.replace('Q2','Q1')]){
 const b=reviewCall(row,'IN',[],[],[{...entry,text}]);
 assert.equal(b.parts[4].available,0);assert.equal(b.context[4],text);
 }
 assert.equal(reviewCall(row,'IN',[],[],[{...entry,day:'2027-01-21'}]).targetsOnFile.length,0);
 assert.deepEqual(quarter('FY2027 Q2'),quarter('Q2 FY27'));
});
test('a plausible extraction label cannot make contrary transcript wording score',()=>{
 for(const quote of ['We achieved sales growth of 24% YoY.', 'You expect our sales growth to be 24% YoY.', 'We expect sales growth of 24% YoY for Q1.', 'We expect sales growth of 24% YoY for Q2 FY27, if demand recovers.', 'We expect sales growth of 24% YoY for Q2 FY27 on a constant-currency basis.', 'We are not targeting sales growth of 24% YoY for Q2 FY27.', 'We had predicted sales growth of 24% YoY.', 'At least 24% YoY growth is not our target.']){
  const g={...guide('Q2 FY27',24),quote,metric:'REVENUE_GROWTH',unit:'%',status:'RAISED'} as ExtractedGuidance;
  const r={quote,day:'2026-07-26',text:'Q2 FY27 consolidated sales growth of 24% YoY',url:'https://example.org'};
  const a=reviewCall(row,'IN',[doc(r.day,g),doc('2026-10-28',g)],[],[r]);
  assert.equal(a.parts[1].available,0,quote);
  assert.equal(a.parts[4].available,0,quote);
 }
});
