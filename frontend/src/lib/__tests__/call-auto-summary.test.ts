import test from 'node:test';
import assert from 'node:assert/strict';
import type {CallScan} from '../call-brief';
import {autoSummary,normalizeSpeakerLabels} from '../call-auto-summary';

type Entry=CallScan['entries'][number];
const scan=(...entries:Entry[]):CallScan=>({lines:entries.length,limited:true,entries});
const entry=(text:string,speaker='CFO',kind:Entry['kind']='Reported'):Entry=>({text,kind,speaker,topic:'Execution',ids:[],stages:[]});

test('one quote per topic, retaining scope, comparison, qualifiers, attribution and actual PDF pages',()=>{
 const text=`Exchange filing\fPage 1 of 5
CFO: Consolidated Q2 FY27 revenue grew 29.5% YoY to Rs. 185.4 crore.
EBITDA margin stood at 11.8%, down 20 bps sequentially.
Growth was driven by new product launches.
\fCEO: Our order book stood at INR 240 crore. That is only with one customer.
We expect new capacity of 50 MW by June, subject to approval.`;
 const result=autoSummary(text,scan());
 assert.deepEqual(result.points.map(p=>p.title),['Growth','Margins','Growth drivers','Order book','Capacity']);
 assert.deepEqual(result.points.map(p=>p.page),[2,2,2,3,3]);
 assert.equal(result.points[0].body,'Consolidated Q2 FY27 revenue grew 29.5% YoY to Rs. 185.4 crore.');
 assert.equal(result.points[1].body,'EBITDA margin stood at 11.8%, down 20 bps sequentially.');
 assert.match(result.points[3].body,/only with one customer/);
 assert.equal(result.points[4].speaker,'CEO');
 assert.equal(result.points[4].kind,'Outlook');
 assert.match(result.points[4].body,/subject to approval/);
 assert.match(result.watch!,/order book/);
});

test('analyst claims, conditional estimates and earlier guidance cannot replace results',()=>{
 const text=`Moderator: The next question is from the line of Sam Ellis from Delta.
Sam Ellis: Our order book stood at ₹999 crore.
CEO: EBITDA margin at 11.8%. We had guided for margins of 18%.
Analyst 1: One last question on the margin guidance. Margins increased by 500 bps to 19%.
CEO: If we adjust for input prices, margins will come to 13.5% or a little more.
Moderator: Industry sales rose 99% last year.
CFO: This quarter net revenue grew 12%. We expect revenue growth of 35% next year.`;
 for(const raw of [text,text.replace(/\n/g,' ')]){
  const summary=autoSummary(raw,scan(entry('Our order book stood at ₹999 crore.','Sam Ellis')));
  assert.deepEqual(summary.points.map(x=>x.title),['Growth','Margins']);
  assert.match(summary.points[1].body,/11\.8%/);
  assert.ok(summary.points.every(p=>p.page===undefined));
  assert.doesNotMatch(JSON.stringify(summary),/999|500 bps|13\.5|18%|35%|99%/);
 }
});

test('retain page-free measured management excerpts when no text survives',()=>{
 const result=autoSummary('',scan(
  entry('Our order book reached $25 million.'),entry('Sales rose by 11% YoY.','Ari Bose'),
  entry('Revenue grew 96%.','Analyst'),entry('Revenue grew 75%.','','Excerpt'),
  entry('The EBITDA margin was 27%.','Executive','Excerpt'),entry('Our expansion could deliver 45 MW of capacity.','CEO','Outlook'),
  entry('Capacity was 600 MW but'),entry('Page 4 of 9 sales increased 60%.'),
 ));
 assert.deepEqual(result.points.map(p=>[p.title,p.kind,p.speaker]),[['Growth','Reported','Ari Bose'],['Order book','Reported','CFO'],['Capacity','Outlook','CEO']]);
 assert.ok(result.points.every(p=>!('page' in p)));
});

test('does not infer risk from a denial, bookings from tenders or operating capacity from borrowing',()=>{
 const text=`CEO: We don't see any substantial risk in terms of delay in dredging contracts.
None of our contracts are facing any delay penalties.
We have no confirmed orders worth $15 million.
We have submitted bids in a tender pipeline of INR 80 crore.
Borrowing capacity was INR 60 crore. Our competitors grew sales by 40%.
We used to project EBITDA margins between 35% and 40%.`;
 assert.deepEqual(autoSummary(text,scan()),{points:[],lead:[]});
});

test('standalone speaker labels and page breaks are preserved in column layouts',()=>{
 const raw=`Moderator\n\nWelcome to the call.\n\nRobin Mills – Chief Financial Officer\n\nNet revenue rose 12% YoY.\fEBITDA margin was 17%.\nAnalyst   Sales grew 90% year on year.`;
 assert.equal(normalizeSpeakerLabels(raw).split('\f').length,2);
 const x=autoSummary(raw,scan());
 assert.deepEqual(x.points.map(p=>[p.page,p.speaker]),[[1,'Robin Mills'],[2,'Robin Mills']]);
 assert.doesNotMatch(JSON.stringify(x),/90%/);
});

test('lead uses at most two other complete reported statements, not unanchored answers or forecasts',()=>{
 const result=autoSummary('',scan(
  entry('Q2 consolidated revenue grew 12% year on year.'),entry('Net profit grew 7% year on year.'),
  entry('Operating margin improved by 110 bps.'),entry('Gross margin was 24%.'),
  entry('We expect net profit growth of 55%.'),entry('It grew by 80% in the quarter.'),
 ));
 assert.equal(result.lead.length,2);
 assert.ok(result.lead.every(line=>!result.points.some(p=>p.body===line)));
 assert.doesNotMatch(result.lead.join(' '),/55%|80%/);
});

test('keep the real speaker across classification footers, even with contaminated scan data',()=>{
 const raw='CFO: Sales rose 12% YoY.\nClassification: Public\nClassification: Internal\fOperating margin stood at 18%.';
 const x=autoSummary(raw,scan(entry('Capacity was 500 MW.','Classification')));
 assert.deepEqual(x.points.map(p=>[p.title,p.page,p.speaker]),[['Growth',1,'CFO'],['Margins',2,'CFO']]);
});

test('a change in input prices is not sales growth and falling segment volumes are not a growth driver',()=>{
 const raw='CEO: Total revenue for the quarter stood at INR1,007 crores, up 67.5% year-on-year, driven by capacity additions. '+
  'Our copper prices have gone up 50%, affecting EBITDA per kg. Export volumes declined 22%. Each segment has its own growth drivers.';
 const x=autoSummary(raw,scan());
 assert.deepEqual(x.points.map(p=>p.title),['Growth']);
 assert.match(x.points[0].body,/67\.5%/);
 assert.doesNotMatch(JSON.stringify(x),/50%/);
});
