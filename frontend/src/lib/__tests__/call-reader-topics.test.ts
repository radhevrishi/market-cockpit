import test from 'node:test';
import assert from 'node:assert/strict';
import type {BriefSource,CallNotes} from '../call-brief';
import {readerLead,readerTopics} from '../call-reader-topics';

type Entry=BriefSource['scan']['entries'][number];
function entry(text:string,kind:Entry['kind']='Reported',speaker='Chief executive'):Entry{
 return {text,kind,speaker,ids:[],stages:[],topic:'Business update'};
}
function source(entries:Entry[],notes?:CallNotes):BriefSource{
 return {kind:'TRANSCRIPT',day:'2026-03-01',url:'https://example.test/a',excerptOnly:false,canRead:false,
  scan:{entries,lines:entries.length,limited:false},notes};
}

test('editorial labels win, including duplicate topics and extra page links',()=>{
 const points=[
  {title:'Capacity',body:'The order book depends on the new factory.',page:5,extraPages:[8]},
  {title:'Growth drivers',body:'Margins expanded on stronger overseas demand.',page:7},
  {title:'Growth',body:'Sales grew 10% as the order book recovered.',page:3},
  {title:'Export sales rose',body:'Exports rose 14% in Q2.',page:4},
  {title:'Cash and debt',body:'Net debt fell to ₹10 crore.',page:6},
 ];
 const doc=source([entry('EBITDA margin rose to 99%.')],{points,watch:''});
 const rows=readerTopics(doc);
 assert.deepEqual(rows.map(r=>r.label),['Growth','Growth','Growth drivers','Capacity','Cash and debt']);
 assert.deepEqual(rows.map(({label,...rest})=>rest),[points[2],points[3],points[1],points[0],points[4]]);
 assert.ok(!readerLead(doc).join(' ').includes('99%'));
});

test('scanned takeaways keep full statements, speaker, risk and future status',()=>{
 const entries=[
  entry('Our order book reached Rs. 1,000 crore.'),
  entry('We expect installed capacity to reach 80 MW by June.','Outlook'),
  entry('Our operating margin fell by 90 bps to 12.5%.','Risk','Finance director'),
  entry('Growth was driven by stronger rural demand.'),
  entry('Sales grew year on year.'),
  entry('Consolidated revenue grew 19% YoY to ₹240 crore.'),
 ];
 const rows=readerTopics(source(entries));
 assert.deepEqual(rows.map(r=>r.label),['Growth','Margins','Growth drivers','Order book','Capacity']);
 assert.deepEqual(rows.map(r=>r.body),[5,2,3,0,1].map(i=>entries[i].text));
 assert.equal(rows[1].title,'Risk');
 assert.equal(rows[1].speaker,'Finance director');
 assert.equal(rows[4].title,'Outlook');
 assert.ok(rows.every(r=>r.page===undefined));
});

test('questions, fragments, ambiguous excerpts and unrelated metrics cannot become takeaways',()=>{
 const doc=source([
  entry('Could you confirm if sales grew 50%?'),entry('Revenue rose 10%.','Reported','Analyst'),
  entry('Yes, our order book rose 18%.'),entry('Sales rose 10% but'),entry('Revenue increased 20%.','Excerpt'),
  entry('Page 3 of 10 contributed 80% of sales.'),entry('Industry-wide capacity increased 20%.'),
  entry('Profit was ₹70 crore.'),entry('Fund utilisation exceeded 70%.'),
  entry('Borrowing capacity was ₹10 crore.'),entry('We received a court order yesterday.'),
  entry('Revenue from operations was ₹15 crore.'),entry('The tender pipeline reached $100 million.'),
 ]);
 assert.deepEqual(readerTopics(doc),[]);
 assert.deepEqual(readerLead(source(doc.scan.entries.slice(0,7))),[]);
 assert.deepEqual(readerLead(source([])),[]);
});

test('lead prefers reviewed sentences, preserves decimal amounts and skips repeated bodies',()=>{
 const notes={watch:'',points:[
  {title:'Sales rose in the quarter',body:'Sales grew 20%.',page:1},
  {title:'Margin compressed as costs rose',body:'Gross margin fell 10 bps.',page:2},
 ]};
 assert.deepEqual(readerLead(source([],notes)),['Sales rose in the quarter.','Margin compressed as costs rose.']);
 assert.deepEqual(readerLead(source([],{...notes,lead:['Sales grew 20%.','Sales reached Rs. 10.5 crore. Costs rose.','A third sentence.']})),
  ['Sales reached Rs. 10.5 crore.','Costs rose.']);
});

test('automated lead quotes another measured result from this document only',()=>{
 const sales=entry('Revenue rose 10% YoY.');
 const profit=entry('Net profit grew 7%.','Reported','Finance director');
 assert.deepEqual(readerLead(source([sales,profit])),['Finance director said, “Net profit grew 7%.”']);
 assert.deepEqual(readerLead(source([sales])),[]);
});

test('drive as part of a product name does not assert a growth driver',()=>{
 const rows=readerTopics(source([entry('Four-wheel drive axle volumes grew 18% year on year.')]));
 assert.equal(rows[0]?.label,'Growth');
});
