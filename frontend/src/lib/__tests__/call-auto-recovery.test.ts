import {test} from 'node:test';
import assert from 'node:assert/strict';
import {briefIssuers,briefQueue,recoverBrief} from '../call-backfill';
import {callPdfText,readCallPdf} from '../call-auto-pdf';
import {secondaryCalls} from '../call-secondary';
import type {CallSource} from '../call-discovery';
import type {GuidanceDoc} from '../guidance-docs-types';
import {scanCall} from '../call-brief';

const url='https://nsearchives.nseindia.in/corporate/FAKE.pdf';
const text='Analyst: What happened to order growth this quarter?\nCEO: We signed contracts worth INR 500 crore in the quarter.';
const source:CallSource={docId:'1'.repeat(20),filedAt:'2027-01-03',ticker:'FAKE',url,kind:'TRANSCRIPT'};
const noRead=async():Promise<never>=>{throw Error('unexpected read')};

test('recovery resumes within an issuer, interleaves new filings, and never needs a graded company',()=>{
 const batch=briefIssuers(['B','A','A','C','D'],'A',2);
 assert.deepEqual(batch,['B','C']);
 assert.deepEqual(briefIssuers(['A','B'],'B'),['A','B']);
 const backlog=Array.from({length:36},(_,id)=>({...source,ticker:'B',docId:String(id)}));
 const live={...source,ticker:'NEW'};
 const rows=[live,...backlog,{...source,ticker:'C'},{...source,url:secondaryCalls[0].url},{...source,kind:'RESULTS_RELEASE'}];
 const queue=briefQueue('IN',rows,batch,{last:'A'});
 assert.equal(queue.length,38);
 assert.deepEqual(queue.slice(0,3).map(x=>x.d.ticker),['B','NEW','B']);
 const cursor=queue[23].cursor!;
 assert.equal(cursor.last,'A');
 const resume=briefQueue('IN',rows,batch,cursor);
 assert.deepEqual(resume.filter(x=>x.cursor).map(x=>x.d),queue.slice(24).map(x=>x.d));
});

test('a useful old scan still receives new Q&A from indexed full text in both markets',async()=>{
 for(const market of ['IN','US'] as const){
  const d=market==='US'?{...source,url:'https://www.sec.gov/Archives/edgar/data/1/ex99.htm'}:source;
  const doc={...d,market,callScan:scanCall(text),text:'Opening\n[…]\nClosing',originalChars:text.length} as GuidanceDoc;
  const result=await recoverBrief(market,d,{doc:async()=>doc,indexed:async()=>text,pdf:noRead});
  assert.equal(result?.questions[0]?.answer,'We signed contracts worth INR 500 crore in the quarter.');
  const stored=await recoverBrief(market,d,{doc:async()=>({...doc,callBrief:result}),indexed:noRead,pdf:noRead});
  assert.deepEqual(stored,result);
  const mismatch=await recoverBrief(market,d,{doc:async()=>({...doc,ticker:'OTHER',callBrief:result}),indexed:noRead,pdf:noRead});
  assert.equal(mismatch,undefined);
 }
});

test('only eligible exchange PDFs are fetched for archive-only calls, including BSE aliases',async()=>{
 const bse='https://www.bseindia.com/xml-data/corpfiling/AttachHis/report.pdf';
 const d={...source,docId:'archive:same-day',url:bse};
 const seen:string[]=[];
 const read={doc:noRead,indexed:noRead,pdf:async(u:string)=>{seen.push(u);return u===bse?undefined:text}};
 const result=await recoverBrief('IN',d,read);
 assert.equal(result?.questions.length,1);
 for(const other of ['https://example.test/a.pdf','https://www.sec.gov/Archives/a.pdf',secondaryCalls[0].url]){
  assert.equal(await recoverBrief('IN',{...d,url:other},read),undefined);
 }
 assert.deepEqual(seen,[bse,bse.replace('AttachHis','AttachLive')]);
});

test('page boundaries are preserved only when unambiguous and late questions survive the 80k excerpt limit',()=>{
 const intro='Opening remarks. '.repeat(5100);
 const raw='\n\n'+intro+'\n\n'+text;
 assert.equal(callPdfText(raw,2),intro+'\f'+text);
 assert.equal(callPdfText(raw,1),raw);
 assert.equal(callPdfText('x'.repeat(500001)+text,1),undefined);
});

test('PDF transport rejects unsafe targets, redirects, short non-PDF payloads and oversized bodies',async t=>{
 const oldFetch=globalThis.fetch;
 t.after(()=>{globalThis.fetch=oldFetch});
 const requests:RequestInit[]=[];
 globalThis.fetch=async(_,options)=>{
  requests.push(options!);
  if(requests.length===1)return new Response('bad',{status:302,headers:{Location:'https://unrelated.test/doc.pdf'}});
  if(requests.length===2)return new Response('Not a PDF');
  return new Response('x',{headers:{'content-length':'10000001'}});
 };
 for(const invalid of ['http://nsearchives.nseindia.in/a.pdf','https://user@www.bseindia.com/a.pdf','https://example.org/a.pdf'])
  assert.equal(await readCallPdf(invalid),undefined);
 assert.equal(requests.length,0);
 for(let i=0;i<3;i++)assert.equal(await readCallPdf(url),undefined);
 assert.equal(requests.length,3);
 assert.ok(requests.every(o=>o.redirect==='error'&&o.signal));
});
