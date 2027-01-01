import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCall,type Document} from '../call-review';
import {withManagementGuides} from '../call-management-guides';
import {secondaryCalls} from '../call-secondary';
import type {BookRow} from '../results-book';

const row={t:'NEWCOMPANY',q:'Q2 FY27',fd:'2026-10-25',sg:15,salesBasis:'consolidated',reportedSales:115,sq:[100,100,100,100,115]} as BookRow;
const doc=(...text:string[]):Document=>({day:'2026-11-02',url:'https://example.test/issuer.pdf',kind:'TRANSCRIPT',rows:[],
 statements:text.map(text=>({text,kind:'Outlook',speaker:'Chief Executive',topic:'Sales',stages:[],ids:[]}))});
const held='So accordingly, we reiterate our FY27 revenue growth guidance of 10% to 12%.';
const raised='Moving to our outlook, given our strong H1 performance and healthy order book, we are raising our FY27 revenue growth guidance to around 30%, from 26 to 30% earlier.';
const q3='We expect consolidated revenue growth of 18% to 22% YoY in Q3 FY27.';
const guides=(d:Document,r=row)=>withManagementGuides([d],'IN',r)[0].rows;

test('management raises, reiterates or cuts an open annual estimate without a quarterly comparison',()=>{
 for(const [text,status,low,high,points] of [
  [held,'REITERATED',10,12,6],
  [raised,'RAISED',30,null,9],
  ['and API, we are raising our FY27 consolidated revenue growth guidance to about 20% to 25% from the mid-teens indicated last quarter.','RAISED',20,25,9],
  ['Before I conclude, I would also like to revise our revenue growth guidance for current year from 25% to around 30%.','RAISED',30,null,9],
  ['Also, on the top line, we are revising our guidance from earlier 20% plus to 25% plus for the full year.','RAISED',25,null,9],
  ['The Q2 PPM revenue growth has been 20% but we are still maintaining the revenue guidance of 10% to 12% for the full year.','REITERATED',10,12,6],
  ['We revise FY27 sales growth guidance from 25% to 20%.','LOWERED',20,null,0],
  ['We anticipate achieving 18%-20% revenue growth in FY27, supported by sustained operating performance.','NEW',18,20,0],
 ] as const){
  const d=doc(text),g=guides(d)[0];
  assert.ok(g,text);
  assert.deepEqual([g.period,g.status,g.low,g.high,g.speaker,g.quote],['FY27',status,low,high,'Chief Executive',text]);
  const a=reviewCall(row,'IN',[d]);
  assert.equal(a.parts[1].available,status==='NEW'?0:13,text);
  assert.equal(a.parts[1].points,points,text);
  assert.equal(a.parts[4].available,0);
  assert.equal(a.next,null);
  assert.equal(a.guidanceFigures[0]?.url,d.url);
  assert.equal(d.rows.length,0);
 }
});
test('a new quarter target needs a consolidated scope, period, compatible currency and units',()=>{
 assert.equal(reviewCall(row,'IN',[doc(q3)]).next,20);
 const us={...row,q:'Q2 CY26'};
 for(const [value,next] of [['$120 million',20],['USD 0.12 billion',20],['INR 120 crore',null],['120 million',null]] as const){
  const a=reviewCall(us,'US',[doc('We expect Q3 CY26 consolidated revenue of '+value+'.')]);
  assert.equal(a.next==null?null:Math.round(a.next),next,value);
 }
 const usHeld=reviewCall(us,'US',[doc('We reaffirm our CY26 consolidated revenue guidance of $125 million to $130 million.')]);
 assert.equal(usHeld.parts[1].points,6);
 assert.equal(usHeld.next,null);
 assert.equal(reviewCall(us,'US',[doc(held)]).parts[1].available,0);
});
test('no points from a secondary source, weak attribution, conflicting or stale disclosures',()=>{
 const d=doc(held),e=d.statements![0];
 for(const x of [
   {...d,kind:'PRESENTATION'},{...d,url:secondaryCalls[0].url},{...d,guidanceUrl:'https://example.test/different.pdf'},
   {...d,day:'2026-09-10'},{...d,day:'2026-11-30'},
   ...['','Speaker unverified','Analyst'].map(speaker=>({...d,statements:[{...e,speaker}]})),
   doc(held,raised),doc(held,'We withdraw FY27 revenue guidance.')
 ])assert.deepEqual(guides(x),[]);
 const existing={...guides(d)[0],status:'WITHDRAWN' as const};
 assert.deepEqual(guides({...d,rows:[existing]}),[existing]);
 assert.deepEqual(guides(doc(held),{...row,q:'Q4 FY27'}),[]);
 assert.deepEqual(guides(doc(q3),{...row,salesBasis:'standalone'}),[]);
});
test('rejects period ambiguity, unrelated scopes, changes by a percentage and nonbinding language',()=>{
 for(const text of [
  ...['constant currency','export','adjusted','industry','subsidiary','standalone','incremental','segment','pre-sales','organic','EBITDA margin'].map(x=>held.replace('revenue',x+' revenue')),
  ...['Q2 FY27','Q4 FY27','Q3 CY27','Q3','Q3 FY27 and FY28','Q3 FY27 and Q4'].map(x=>q3.replace('Q3 FY27',x)),
  ...['QoQ','sequentially',''].map(x=>q3.replace('YoY',x)),
  q3.replace('consolidated ',''),q3.replace('18%','24%'),held+' If demand improves.',held+'?',
  'We previously raised our FY27 sales target to 12%.','We are raising our FY27 revenue target by 10%.',
  'We are raising our FY27 revenue growth guidance to 10% from 15%.',
  'We are revising FY27 revenue growth guidance to 10%.','We may reaffirm our FY27 sales guidance of 10%.',
  'We expect sales of 25% of revenue in FY27.','We expect FY27 sales growth of -10%.'
 ])assert.deepEqual(guides(doc(text)),[],text);
});
test('a late disclosure needs an on-time meeting and fiscal period proof',()=>{
 const d={...doc(held),day:'2026-11-26',timing:{held:'2026-11-22',period:'Q2 FY27'}};
 assert.equal(reviewCall(row,'IN',[d]).parts[1].points,6);
 assert.equal(guides({...d,timing:{...d.timing,period:'Q1 FY27'}}).length,0);
 assert.equal(guides(doc('Last quarter we raised our FY27 revenue guidance to 35%.')).length,0);
});
