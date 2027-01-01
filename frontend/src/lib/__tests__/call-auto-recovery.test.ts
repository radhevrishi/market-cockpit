import {test} from 'node:test';
import assert from 'node:assert/strict';
import {briefIssuers,briefQueue,recoverBrief,readArchiveBriefs} from '../call-backfill';
import {createHash} from 'node:crypto';
import {autoKey} from '../call-auto';
import {encodeText} from '../guidance-docs-store';
import {callPdfText,readCallPdf} from '../call-auto-pdf';
import {secondaryCalls} from '../call-secondary';
import {manifestCall,type CallSource} from '../call-discovery';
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

const attachment='https://www.bseindia.com/xml-data/corpfiling/AttachHis/12345678-1234-1234-1234-123456789abc.pdf';
const live=attachment.replace('AttachHis','AttachLive');
const id=createHash('sha1').update(live).digest('hex').slice(0,20);
const day='2025-03-08';
const pointer=manifestCall({day,ticker:'FAKE',url:attachment},'2025-04-30')!;
const indexed={
 market:'IN' as const,ticker:'FAKE',docId:id,url:live,kind:'TRANSCRIPT' as const,filedAt:day,chars:text.length,
 indexed:'2025-04-01',parts:text.split('\n'),complete:true,
};
const document={...indexed,collectedAt:'2025-03-09',originalChars:text.length} as unknown as GuidanceDoc;

test('one archive batch recovers expired documents from full search text by exact alias, day or filing month',async()=>{
 const month={...pointer,filedAt:'2025-03'};
 let batches=0;
 const reader={docs:async()=>[],indexed:async(ids:string[])=>{
  batches++;
  assert.equal(ids.length,2);
  assert.ok(ids.includes(id));
  return [indexed];
 }};
 const briefs=await readArchiveBriefs('IN',[pointer,month,{...pointer,filedAt:'2025-03-09'},{...pointer,filedAt:'2025-04'}],reader);
 assert.equal(batches,1);
 assert.equal(briefs.size,2);
 for(const d of [pointer,month]){
  const q=briefs.get(autoKey('IN',d))?.questions[0];
  assert.equal(q?.answer,'We signed contracts worth INR 500 crore in the quarter.');
  assert.equal(q?.answerPage,undefined);
 }
});

test('archive recovery never joins a different filing, issuer, market, partial or outdated index',async()=>{
 for(const invalid of [{market:'US' as const},{ticker:'OTHER'},{kind:'PRESENTATION' as const},{docId:'0'.repeat(20)},
   {url:attachment},{filedAt:'2025-04-01'},{complete:false},{parts:[text,'[…]']},{parts:['',text]},
   {indexed:'2025-03-07'},{chars:5}]){
  const got=await readArchiveBriefs('IN',[pointer],{
   docs:async ids=>ids.map(x=>x===id?document:null),indexed:async()=>[{...indexed,...invalid}],
  });
  assert.equal(got.size,0,JSON.stringify(invalid));
 }
 let calls=0;
 const reader={docs:async()=>{calls++;return []},indexed:async()=>{calls++;return []}};
 await readArchiveBriefs('US',[pointer],reader);
 await readArchiveBriefs('IN',[{...pointer,docId:'archive:wrong'},{...pointer,kind:'PRESENTATION'},
  {...pointer,ticker:'OTHER'},{...pointer,url:live},{...pointer,docId:id}],reader);
 assert.equal(calls,0);
});

test('compressed archive text avoids downloads, attributed scans yield to actual PDF questions',async()=>{
 const full=await readArchiveBriefs('IN',[pointer],{
  docs:async ids=>ids.map(x=>x===id?{...document,textGz:encodeText(text),textEnc:'gz64' as const}:null),
  indexed:noRead,
 });
 assert.equal((await recoverBrief('IN',pointer,{doc:noRead,indexed:noRead,pdf:noRead,archive:async()=>full}))?.questions.length,1);
 const callScan=scanCall('');
 callScan.entries=[{kind:'Reported',speaker:'CFO',topic:'Sales',ids:[],stages:[],text:'Consolidated revenue grew 25% YoY to INR 500 crore.'}];
 const excerpts=await readArchiveBriefs('IN',[pointer],{
  docs:async ids=>ids.map(x=>x===id?{...document,callScan}:null),indexed:async()=>[],
 });
 const read={doc:noRead,indexed:noRead,archive:async()=>excerpts};
 const fallback=await recoverBrief('IN',pointer,{...read,pdf:async()=>undefined});
 assert.equal(fallback?.questions.length,0);
 assert.match(fallback!.points[0].body,/25%/);
 const fresh=await recoverBrief('IN',pointer,{...read,pdf:async()=>text});
 assert.equal(fresh?.questions.length,1);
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
