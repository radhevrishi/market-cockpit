import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDoc} from '../guidance-docs-store';
import {generateBrief,storedBrief,currentBrief,autoKey, type AutoBrief} from '../call-auto';
import {selectedExchanges} from '../call-auto-generate';
import {readerTopics,readerLead} from '../call-reader-topics';
import {scanCall,type BriefSource} from '../call-brief';
import index from '../india-call-index.json';

const body=[
 'CEO: Our revenue grew 26% year on year to $125 million. Our EBITDA margin expanded to 21%.',
 'CFO: Our confirmed order book stood at $340 million. We commissioned a new plant with capacity of 150 tonnes.',
 'Analyst: What level of capital spending have you budgeted for this year?',
 'CEO: We have budgeted $18 million, subject to the final permits.',
].join('\n');
test('new companies in both markets retain a usable brief when guidance passages are shortened',()=>{
 for(const market of ['IN','US'] as const){
  const url=market==='IN'?'https://nsearchives.nseindia.in/corporate/AUTO.pdf':'https://www.sec.gov/Archives/edgar/data/1122/report.htm';
  const raw={docId:'7'.repeat(20),market,ticker:'BRANDNEW',company:'Unlisted fixture',kind:'TRANSCRIPT',
   title:'Earnings call transcript',filedAt:'2026-03-04T00:00:00Z',url,sourceHost:new URL(url).hostname,
   text:'Cover letter. '.repeat(3050)+'\f\n'+body};
  const valid=validateDoc(raw,'test');
  assert.ok(valid.ok);
  const {callBrief,callScan,text}=valid.doc;
  assert.ok(text&&text.length<raw.text.length);
  assert.ok(currentBrief(callBrief)&&callScan);
  assert.equal(callBrief.questions.length,1);
  assert.equal(callBrief.questions[0].answerPage,2);
  assert.match(callBrief.questions[0].answer,/subject to the final permits/);
  const d:BriefSource={day:'2026-03-04',url,kind:raw.kind,excerptOnly:false,canRead:false,automated:callBrief,scan:callScan};
  const labels=readerTopics(d).map(p=>p.label);
  for(const name of ['Growth','Margins','Capacity','Order book'])assert.ok(labels.includes(name),name);
  assert.equal(storedBrief(market,raw),undefined);
  assert.notEqual(autoKey(market,raw),autoKey(market,{...raw,url:url+'?revised'}));
  assert.deepEqual(callScan,scanCall(raw.text));
  const other=validateDoc({...raw,kind:'PRESENTATION'},'test');
  assert.ok(other.ok&&!other.doc.callBrief);
 }
});
test('reviewed figures and headlines are preserved when other topics are supplemented',()=>{
 const scan=scanCall(body);
 const automated=generateBrief(body,scan);
 const d:BriefSource={day:'2026-03-04',url:'https://example.test/a',kind:'TRANSCRIPT',excerptOnly:false,canRead:false,scan,automated,
  notes:{lead:['Revenue rose.','Orders increased.'],watch:'Check utilisation.',points:[{title:'Growth',body:'Revenue rose 26%.',page:4}]}};
 const rows=readerTopics(d);
 assert.deepEqual(rows.filter(x=>x.label==='Growth'),[{...d.notes!.points[0],label:'Growth'}]);
 assert.ok(rows.some(x=>x.label==='Margins'&&x.automatic));
 assert.deepEqual(readerLead(d),d.notes!.lead);
 assert.equal(generateBrief(body.replace('CEO: We','[…]\nCEO: We'),scan).questions.length,0);
 assert.equal(currentBrief({...automated,version:0}),false);
});
test('a later cash conversion exchange is not buried behind repeated sales questions',()=>{
 const pairs:AutoBrief['questions']=Array.from({length:7},(_,i)=>({question:'What is growth in area '+i+'?',answer:'Revenue rose 20%.'}));
 pairs.push({question:'What happened to working capital?',answer:'Cash conversion improved.'});
 const selected=selectedExchanges(pairs);
 assert.equal(selected.length,6);
 assert.deepEqual(selected.at(-1),pairs.at(-1));
});
test('historical extracts bind to their own issuer, exact filing day, document and market',()=>{
 let qa=0;
 for(const x of index.sources){
  const d={...x,docId:'archive:'+x.pdfSha256,kind:'TRANSCRIPT',filedAt:x.day};
  const a=storedBrief('IN',d);
  if(a?.questions.length)qa++;
  assert.equal(storedBrief('US',d),undefined);
  assert.equal(storedBrief('IN',{...d,ticker:'NO_SUCH_COMPANY'}),undefined);
  assert.equal(storedBrief('IN',{...d,filedAt:'2012-01-01'}),undefined);
  assert.equal(storedBrief('IN',{...d,url:d.url+'?revision=2'}),undefined);
  for(const q of a?.questions??[]){
   assert.ok(q.question.trim()&&q.answer.trim());
   if('startAt' in x)assert.ok(!q.page&&!q.answerPage);
  }
  if(['ACE','MENONBE','MACPOWER','KMEW','ASKAUTOLTD'].includes(x.ticker)&&x.day>='2026-10-01')assert.ok(a?.questions.length,x.ticker);
 }
 assert.ok(qa>index.sources.length*.85);
});
