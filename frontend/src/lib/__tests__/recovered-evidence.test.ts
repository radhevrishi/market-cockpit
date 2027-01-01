import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CALL_SCAN_VERSION,scanCall} from '../call-brief';
import {verifiedCallSources,verifiedEvidence,isCallNotice} from '../verified-call-sources';
import {isSecondary} from '../call-secondary';
import {reviewCall,type Document} from '../call-review';
import {promiseStatus,promiseSummary,trackingRecords} from '../promise-review';
import {withFilingPrecision} from '../results-filing-precision';
import type {BookRow} from '../results-book';

test('each recovered call is bound to the exact issuer, date and source, including IR copies',()=>{
 for(const item of verifiedCallSources){
  const {ticker,day,url}=item,doc=verifiedEvidence(ticker,day,url);
  assert.ok(doc&&doc.scan.version===CALL_SCAN_VERSION,ticker);
  assert.ok(!isCallNotice(url));
  assert.ok(doc.scan.entries.every(x=>!/^(?:Corporate Office|Registered Office|Classification)$/i.test(x.speaker)),ticker);
  assert.ok(doc.scan.entries.some(x=>/\d/.test(x.text)),ticker);
  assert.ok(doc.scan.entries.every(x=>x.ids.every(i=>i>=0&&i<15)));
  assert.equal(verifiedEvidence(ticker,'2020-01-01',url),undefined);
  assert.equal(verifiedEvidence('OTHER',day,url),undefined);
  assert.equal(verifiedEvidence(ticker,day,url+'?other'),undefined);
  if(isSecondary(url))assert.equal(doc.voice,undefined);
 }
});
test('MENONBE whole-call scan keeps mixed export evidence and no false forecast carryover',()=>{
 const docs:Document[]=verifiedCallSources.filter(x=>x.ticker==='MENONBE').map(x=>{
  const data=verifiedEvidence(x.ticker,x.day,x.url)!;
  return {...x,kind:'TRANSCRIPT',rows:[],voice:data.voice,lines:data.scan.entries.map(e=>e.text)};
 });
 assert.equal(docs.length,3);
 const latest=docs.find(d=>d.day==='2026-11-03')!;
 const scan=verifiedEvidence('MENONBE',latest.day,latest.url)!.scan;
 assert.deepEqual([...new Set(scan.entries.flatMap(x=>x.ids))].sort((a,b)=>a-b),[0,10]);
 assert.ok(scan.entries.some(x=>x.kind==='Risk'&&/34%.*35%.*38%.*40%/.test(x.text)));
 for(const n of ['103.8%','123%','117%','25.69','58.60%'])assert.ok(latest.lines!.some(x=>x.includes(n)),n);
 const row=withFilingPrecision({t:'MENONBE',q:'Q2 FY27',fd:'2026-10-29',sg:55.6,pg:114.3,sq:[100,100,100,100,137.3,155.6]} as BookRow,'IN');
 const a=reviewCall(row,'IN',docs);
 assert.equal(a.prev,36.6);
 assert.equal(a.delta,20.7);
 assert.equal(a.parts[0].points,20);
 assert.ok(a.parts[0].notes.some(x=>x.includes('18.3 → 20.7 pp')));
 assert.equal(a.prior,2);
 assert.equal(a.parts[4].available,0);
 assert.ok(!a.targetsOnFile.some(x=>/we had predicted|if you check our competitors/i.test(x.text)));
 assert.ok(a.targetsOnFile.some(x=>/30%.*FY27/.test(x.text)));
 assert.equal(promiseSummary(a).category,'Earlier target');
});
test('annual targets, operating data and questions do not masquerade as quarterly outcomes',()=>{
 const url='https://example.org/call.pdf',fd='2026-10-29',day='2026-07-22';
 const items=trackingRecords([{kind:'TRANSCRIPT',day,url,rows:[],lines:[
  'In the previous con call, you mentioned that you expect the Zambia business to deliver a revenue of $25 million.',
  'We expect FY27 sales growth of 20%.','We plan to raise capacity by 30%.',
 ]}],[{day,text:'Capacity utilisation · 50%',url}],fd);
 assert.equal(items.length,3);
 assert.deepEqual(items.map(x=>promiseStatus(x,fd).label).sort(),['Annual outlook','Check source','Operating milestone']);
 const row={q:'Q2 FY27',fd,sg:35,salesBasis:'consolidated',url:'https://example.org/result.pdf'} as BookRow;
 const text='Q2 FY27 consolidated revenue growth of 25% YoY';
 const due=reviewCall(row,'IN',[],[],[{day,text,url}]);
 assert.equal(due.parts[4].points,10);
 assert.equal(promiseSummary(due).category,'Compared');
 for(const change of [{period:'FY27'},{quote:'Earlier target withdrawn.'},{quote:'Can you reconfirm the guidance?'}]){
  assert.equal(reviewCall(row,'IN',[],[],[{day,text,url,...change}]).parts[4].available,0);
 }
});

import {reviewedNotes,reviewedSignals} from '../verified-call-sources';
import reviews from '../reviewed-call-notes.json';
import index from '../india-call-index.json';

test('page notes never cross issuers, filing dates, revisions or source URLs',()=>{
 assert.ok(reviews.length>=30);
 const seen=new Set<string>();
 for(const review of reviews){
  const {ticker,day,pdfSha256,points,watch}=review;
  const item=index.sources.find(d=>d.ticker===ticker&&d.day===day&&d.pdfSha256===pdfSha256);
  assert.ok(item,ticker);
  assert.ok(!seen.has(pdfSha256));seen.add(pdfSha256);
  const {url}=item;
  assert.ok(points.length>=3&&watch.length>=20);
  assert.equal(new Set(points.map(p=>p.title)).size,points.length);
  for(const p of points){
   assert.ok(p.title&&p.body&&p.anchor.trim()&&Number.isInteger(p.page)&&p.page>0);
  }
  if(isCallNotice(url)){
   // A parent may forward a different issuer's call. A legacy review does
   // not make those figures attributable to the exchange filer.
   assert.equal(reviewedNotes(ticker,day,url),undefined);
   assert.equal(verifiedEvidence(ticker,day,url),undefined);
   continue;
  }
  const {callDay,lead,questions}=review;
  assert.deepEqual(reviewedNotes(ticker,day,url),{
   points:points.map(p=>({title:p.title,body:p.body,page:p.page,...('extraPages' in p&&{extraPages:p.extraPages})})),watch,
   ...(callDay&&{callDay}),...(lead&&{lead}),
   ...(questions&&{questions:questions.map(({question,answer,page})=>({question,answer,page}))}),
  });
  assert.equal(reviewedNotes(ticker,day,url+'?changed'),undefined);
  assert.equal(reviewedNotes(ticker,'2020-01-01',url),undefined);
  assert.equal(reviewedNotes('OTHER',day,url),undefined);
 }
});

test('ASK Automotive Q2 FY27 ties the call date, guidance and paraphrased Q&A to the November filing',()=>{
 const item=index.sources.find(d=>d.ticker==='ASKAUTOLTD'&&d.day==='2026-11-09')!;
 const {ticker,day,url}=item;
 const notes=reviewedNotes(ticker,day,url)!;
 assert.equal(notes.callDay,'2026-11-04');
 assert.equal(reviewedNotes(ticker,notes.callDay,url),undefined);
 assert.equal(notes.lead?.length,2);
 assert.match(notes.lead![0],/29\.5%.*16\.5%/);
 assert.match(notes.lead![1],/high-teens net revenue growth for FY27/);
 assert.deepEqual(notes.points.map(p=>p.title),['Growth','Margins','Growth drivers','Order book','Capacity']);
 assert.match(notes.points[1].body,/11\.8%.*13\.5%/);
 assert.deepEqual(notes.points[1].extraPages,[7]);
 assert.match(notes.points[3].body,/₹80 crore.*FY27.*₹240 crore.*FY28/);
 assert.deepEqual(notes.questions?.map(q=>q.page),[5,7,9]);
 assert.ok(!JSON.stringify(notes).includes('anchor'));
 const signals=reviewedSignals(ticker,day,url)!;
 assert.deepEqual(signals.filter(x=>x.id===4).map(x=>[x.state,x.page]),[['reported',6],['plan',6]]);
 assert.ok(signals.some(x=>x.id===5&&x.state==='reported'&&x.page===6&&x.why.includes('₹240 crore')));
 assert.equal(new Set(signals.map(x=>x.id)).size,4);
 const doc=verifiedEvidence(ticker,day,url)!;
 assert.ok(doc.scan.entries.every(e=>e.speaker==='Kuldip Singh Rathee'));
});

test('die casting process names and analyst prompts do not become risks or guidance',()=>{
 const scan=scanCall('Regular supply of high pressure diecasted alloy wheels began in August. One last question on your margin guidance of 13% to 14%. Pricing pressure hurt margins.',false);
 assert.deepEqual(scan.entries.map(e=>[e.kind,e.text]),[['Risk','Pricing pressure hurt margins.']]);
});

test('automated summaries alone can never establish speaker tone, promises or delivered targets',()=>{
 const secondary=verifiedCallSources.filter(x=>isSecondary(x.url));
 assert.ok(secondary.some(x=>x.ticker==='APOLLOHOSP'));
 for(const item of secondary){
  const {ticker,day,url}=item;
  const data=verifiedEvidence(ticker,day,url)!;
  const row=reviewCall({t:ticker,fd:day,q:'Q2 FY27'} as BookRow,'IN',[
   {day,url,kind:'TRANSCRIPT',voice:data.voice,rows:[],lines:data.scan.entries.map(x=>x.text)}
  ]);
  assert.equal(row.call,day);
  assert.equal(row.hasVoice,false);
  assert.deepEqual(row.targetsOnFile,[]);
  assert.equal(row.parts[4].available,0);
  assert.equal(row.parts[3].available,0);
  assert.equal(row.parts[2].available,0);
  assert.ok(row.excerpts.length,ticker);
 }
});
