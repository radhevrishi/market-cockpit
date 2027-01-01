import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exchangeCallTiming,forwardedTranscript} from '../exchange-call-proof';
import {inCallWindow} from '../call-window';
import {inResultWindow,manifestCall,distinctCalls} from '../call-discovery';
import {toIndexRow,validateDoc} from '../guidance-docs-store';
import {reviewedNotes,reviewedSignals,verifiedCallSources,verifiedEvidence} from '../verified-call-sources';
import {callTopics} from '../transformation-call-evidence';
import {concallScore} from '../concall-score';
import {reviewCall} from '../call-review';
import type {BookRow} from '../results-book';
import index from '../india-call-index.json';

const day='2026-12-08',fd='2026-11-06',q='Q2 FY27',ticker='NEWCO';
const url='https://nsearchives.nseindia.in/corporate/NEWCO_08122026165707_Transcript.pdf';
const text='NSE Symbol: NEWCO. Transcript of Investor/Analyst Earnings Call held on Wednesday, December 02, 2026. Q2 and H1 FY27 Earnings Conference Call';
const timing={held:'2026-12-02',period:q};

test('a newly ingested transcript carries independently extracted timing into the index',()=>{
 const raw={docId:'c'.repeat(20),market:'IN',ticker,company:'New Company',kind:'TRANSCRIPT',
  title:'Earnings call transcript',filedAt:day+'T03:30:00Z',url,sourceHost:new URL(url).hostname,
  text:text.replace('NEWCO.','NEWCO\n'),timing:{held:'1999-01-01',period:'Q1 FY00'}};
 const parsed=validateDoc(raw,'test');
 assert.ok(parsed.ok);
 const row=toIndexRow(parsed.doc);
 assert.deepEqual(row.timing,timing);
 assert.ok(inResultWindow({...row,ticker},fd,q));
 const bad=validateDoc({...raw,text:'Investor presentation only. '.repeat(4)},'test');
 assert.ok(bad.ok);assert.equal(toIndexRow(bad.doc).timing,undefined);
});

test('reject another exchange symbol, source, calendar date, period, cancellation and invitation',()=>{
 const valid=text.replace('NEWCO.','NEWCO ');
 const proof=(input:string)=>exchangeCallTiming(ticker,day,url,input);
 assert.deepEqual(proof(valid),timing);
 assert.deepEqual(proof(valid.replace('December 02, 2026','2nd December 2026')),timing);
 for(const wrong of [valid.replace('NEWCO','OTHER'),valid.replace('Q2 and ',''),valid+' Q1 FY27',
  valid.replace('held on','scheduled to be held on'),valid+' cancelled',valid.replace('December 02','December 32'),
  valid+' Earnings call held on December 03, 2026.',valid.replace('December 02','November 21')])
  assert.equal(proof(wrong),undefined,wrong);
 assert.equal(exchangeCallTiming(ticker,day,url.replace('NEWCO','OTHER'),valid),undefined);
 assert.equal(exchangeCallTiming(ticker,day,url.replace('nseindia.in','example.com'),valid),undefined);
 assert.equal(exchangeCallTiming(ticker,'2026-12-07',url,valid),undefined);
});

test('only an on-time event with the exact quarter may cross the 30 day publication boundary',()=>{
 assert.ok(inCallWindow('2026-12-06',fd,q));
 assert.equal(inCallWindow('2026-12-07',fd,q),false);
 assert.ok(inCallWindow(day,fd,'FY2027 Q2',timing));
 for(const period of ['Q1 FY27','Q2 FY28','Q2 CY27','H1 FY27',null,undefined])
  assert.equal(inCallWindow(day,fd,period,timing),false);
 for(const held of ['2026-11-05','2026-11-30','2026-12-07','2026-12-09','2026-12','2026-11-31'])
  assert.equal(inCallWindow(day,fd,q,{...timing,held}),false,held);
});

test('INDOBORAX late publication stays on Dec 8 for ranking, score and verified transformation evidence',()=>{
 const item=index.sources.find(d=>d.ticker==='INDOBORAX'&&d.day===day)!;
 assert.equal(manifestCall(item,'2026-12-07'),undefined);
 assert.equal(manifestCall({...item,pdfSha256:'wrong'},day)?.timing,undefined);
 const source=manifestCall(item,day)!;
 const [d]=distinctCalls('IN',[source,{...source,docId:'indexed',timing:undefined}]);
 assert.equal(d.docId,'indexed');
 assert.deepEqual(d.timing,timing);
 assert.ok(inResultWindow(d,fd,q));
 assert.equal(inResultWindow({...d,kind:'PRESENTATION'},fd,q),false);
 assert.equal(inResultWindow({...d,label:'Q1 FY27'},fd,q),false);
 const r={t:item.ticker,fd,q,sg:1.9,prevSalesYoy:2} as BookRow;
 const doc={day,url:d.url,kind:d.kind,timing:d.timing,rows:[],voice:verifiedEvidence(item.ticker,day,d.url)?.voice};
 const row=reviewCall(r,'IN',[doc]);
 assert.equal(row.call,day);
 assert.ok(concallScore(row,r,doc));
 assert.equal(concallScore(row,{...r,q:'Q3 FY27'},doc),undefined);
 assert.equal(reviewCall(r,'IN',[{...doc,timing:undefined}]).call,null);
 assert.equal(callTopics('IN',item.ticker,fd,q,[],Date.parse(day)-1).length,0);
 assert.ok(callTopics('IN',item.ticker,fd,q,[],Date.parse(day)).length);
});

test('a forwarded subsidiary call never supplies the filing parent’s score, notes or signals',()=>{
 const item=index.sources.find(d=>d.ticker==='BHAGYANGR'&&d.day==='2026-11-25')!;
 assert.ok(forwardedTranscript('Based on information received from Tieramet Limited, we attach the transcript of Tieramet Limited Earnings Conference call.'));
 assert.equal(forwardedTranscript('The transcript of our earnings conference call is attached.'),false);
 assert.ok(!verifiedCallSources.some(d=>d.url===item.url));
 assert.equal(manifestCall(item,day),undefined);
 assert.equal(verifiedEvidence(item.ticker,item.day,item.url),undefined);
 assert.equal(reviewedNotes(item.ticker,item.day,item.url),undefined);
 assert.equal(reviewedSignals(item.ticker,item.day,item.url),undefined);
});

import {attachCovers,probeLateCover,recordCover,type CoverIndex} from '../call-cover-index';
import {recoveryQueue} from '../call-backfill';
import type {BookAnswer} from '../results-book';

test('background recovery probes only plausible late filings and requires matching PDF before grading',()=>{
 const source={ticker,url,filedAt:day,docId:'archive:1',kind:'TRANSCRIPT'};
 const book={rows:[{t:ticker,fd,q}],market:'IN'} as BookAnswer;
 assert.ok(probeLateCover(source,fd,q));
 assert.deepEqual(recoveryQueue(book,[source,{...source,label:'Q1 FY27'},{...source,filedAt:'2026-12-15'}]),[source]);
 assert.equal(inResultWindow(source,fd,q),false);
 const covers:CoverIndex={};
 recordCover(covers,source,text.replace('NEWCO.','NEWCO '));
 assert.ok(inResultWindow(attachCovers([source],covers)[0],fd,q));
 for(const doc of [{...source,ticker:'OTHER'},{...source,filedAt:'2026-12-09'},{...source,url:url+'?v=2'}])
  assert.equal(attachCovers([doc],covers)[0].timing,undefined);
 recordCover(covers,source,'Information received from Target Limited. Transcript of Target Limited earnings call.');
 const blocked=new Set<string>();
 assert.deepEqual(attachCovers([source],covers,blocked),[]);
 assert.ok(blocked.has(url));
});

import {excludeForwarded} from '../call-cover-index';
import {isCallNotice} from '../verified-call-sources';
import {archivedCall, type CallSource} from '../call-discovery';

test('BHAGYANGR rejects Tieramet transcript and presentation across exchange aliases, preserves its own results and historical call',()=>{
 const t='BHAGYANGR';
 const copy=(url:string,day:string,kind='TRANSCRIPT'):CallSource=>({kind,url,docId:'index-'+url,ticker:t,filedAt:day});
 const bad:CallSource[]=[];
 for(const [uuid,day,kind,nse,ss] of [
  ['204f5ec0-8062-40c8-9838-f80fc6cc0845','2026-11-25','TRANSCRIPT','BHAGYANGR_25112026131852_BIL_SE_Tieramet_Transcript_Investors_Meeting_Q2FY27','60x0as328est6cqye3doq2zg'],
  ['9d98d6c7-b068-4967-b2d4-4faa2f3bd5ed','2026-11-18','PRESENTATION','BHAGYANGR_18112026162542_Tieramet_PPT_Q2FY27','m2twaswmdgwlswtjzkvhdiei'],
 ]){
  for(const url of [
   'https://www.bseindia.com/xml-data/corpfiling/AttachLive/'+uuid+'.pdf',
   'https://www.bseindia.com/xml-data/corpfiling/AttachHis/'+uuid.toUpperCase()+'.pdf#page=2',
   'https://www.bseindia.com/stockinfo/AnnPdfOpen.aspx?Pname='+uuid+'.pdf',
   'https://nsearchives.nseindia.in/corporate/'+nse+'.pdf',
   'https://archives.nseindia.com/corporate/'+nse+'.pdf?version=1',
   'https://assets.stockscans.in/docs/'+ss+'.pdf#page=1'
  ]){
   assert.ok(isCallNotice(url),url);
   assert.equal(archivedCall('IN',{ticker:t,title:'Earnings Call Transcript',url,date:day},day),null);
   bad.push(copy(url,day,kind),copy(url,day.slice(0,7),kind));
  }
  bad.push(copy('https://issuer.example/'+kind+'.pdf',day,kind));
 }
 const historical=verifiedCallSources.find(x=>x.ticker===t&&x.day==='2026-07-30')!;
 const prior=copy(historical.url,historical.day);
 const own=copy('https://nsearchives.nseindia.in/corporate/BHAGYANGR_13112026180620_BIL_OutcomeofBoardmeeting.pdf','2026-11-13','RESULTS_RELEASE');
 const other={...copy('https://issuer.example/other.pdf','2026-11-25'),ticker:'OTHER'};
 const blocked=new Set<string>();
 assert.deepEqual(excludeForwarded([...bad,own,other,prior],null,blocked),[own,other,prior]);
 assert.ok(bad.every(x=>blocked.has(x.url)));
 const r={t,fd:'2026-11-13',q:'Q2 FY27',sg:15,prevSalesYoy:12} as BookRow;
 const document={day:prior.filedAt,kind:prior.kind,url:prior.url,rows:[],voice:verifiedEvidence(t,prior.filedAt,prior.url)?.voice};
 const score=reviewCall(r,'IN',[document]);
 assert.equal(score.call,null);assert.equal(score.prior,1);
 assert.equal(concallScore(score,r,document),undefined);
});

test('new forwarded presentations also quarantine a second unattributed same-day mirror',()=>{
 const url='https://nsearchives.nseindia.in/corporate/NEWCO_18112026162542_PPT.pdf';
 const raw={docId:'b'.repeat(20),market:'IN',ticker,company:'New Company',kind:'PRESENTATION',
  title:'Presentation',filedAt:'2026-11-18T03:30:00Z',url,sourceHost:new URL(url).hostname,
  text:'Investor Presentation of Example Limited. On the basis of information received from Example Limited, please find enclosed the attached presentation.'};
 const parsed=validateDoc(raw,'test');
 assert.ok(parsed.ok);
 const row=toIndexRow(parsed.doc);
 assert.ok(row.forwarded);
 const mirror={...row,ticker,url:'https://example.test/mirror.pdf'};
 const prior={...mirror,filedAt:'2026-08-03',url:'https://example.test/prior.pdf'};
 assert.deepEqual(excludeForwarded([mirror,{...row,ticker},prior],null,new Set([url])),[prior]);
 assert.equal(forwardedTranscript('We recently acquired Example Limited. This is the transcript of our earnings call.'),false);
});
