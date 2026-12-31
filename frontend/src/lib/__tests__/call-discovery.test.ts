import test from 'node:test';
import assert from 'node:assert/strict';
import {callIssuer,archiveSymbols,archivedCall,manifestCall,activeLedger,ledgerCalls,inResultWindow,recoveryKeys,pdfAliases,distinctCalls} from '../call-discovery';
import {documentQuality,matchingChunks,retainedText,usefulScan} from '../call-retained';
import {CALL_SCAN_VERSION} from '../call-brief';
import type {StoredDoc} from '../guidance-docs-store';
import type {CompanyLedger} from '../thesis/evidence-ledger';

const url='https://www.bseindia.com/xml-data/corpfiling/AttachHis/aaaa.pdf';
const raw={ticker:'ACME-BE',title:'Earnings call transcript',date:'12-Nov-2026 10:45:00',url};
const today='2026-11-13';
const call=archivedCall('IN',raw,today)!;
test('Discovery resolves curated exchange aliases only within market',()=>{
 assert.equal(callIssuer('IN','ACME-BE'),'ACME');
 assert.equal(callIssuer('US','ACME-BE'),'ACME-BE');
 assert.equal(callIssuer('IN','526612'),'BLUEDART');
 assert.equal(callIssuer('US','NSE:ACME'),'');
 assert.ok(archiveSymbols('IN',['BLUEDART']).includes('526612'));
});
test('Disclosure subject or body can identify a dated call, excluding notices and unsafe links',()=>{
 assert.equal(call?.filedAt,'2026-11-12');
 assert.ok(archivedCall('IN',{...raw,title:'Investor update',detail:'Transcript of earnings call Q2 FY27',url:'https://nsearchives.nseindia.in/corporate/ACME.pdf'},today));
 for(const detail of ['Transcript will be available','Annual General Meeting','Invitation to conference call'])assert.equal(archivedCall('IN',{...raw,detail},today),null);
 assert.equal(archivedCall('IN',{...raw,url:'https://other.example/a.pdf'},today),null);
 assert.equal(archivedCall('US',raw,today),null);
 assert.equal(archivedCall('IN',raw,'2026-11-11'),null);
});
test('A dated filing in the post-print window must not override its explicit quarter',()=>{
 assert.ok(inResultWindow(call,'2026-11-01','Q2 FY27'));
 assert.ok(!inResultWindow({...call,label:"Q1 FY'27 earnings transcript"},'2026-11-01','Q2 FY27'));
 const month=archivedCall('IN',{...raw,monthOnly:true},today)!;
 assert.equal(month.filedAt,'2026-11');
 assert.ok(!inResultWindow(month,'2026-11-01','Q2 FY27'));
 assert.deepEqual(distinctCalls('IN',[month,call]).map(d=>d.filedAt),['2026-11-12']);
});
test('Archive recovery checks live and historic URLs while retaining identity',()=>{
 const keys=recoveryKeys('IN',call);
 const live=archivedCall('IN',{...raw,url:pdfAliases(url)[1]},today)!;
 assert.equal(keys[1],recoveryKeys('IN',live)[0]);
 assert.ok(keys[2].startsWith('call:source:v1:archive:ACME:'));
 assert.ok(!keys.includes(recoveryKeys('IN',{...live,ticker:'OTHER'})[0]));
 assert.ok(!recoveryKeys('IN',{...call,docId:'index'}).some(k=>k.includes(':v1:')));
 assert.deepEqual(distinctCalls('IN',[call,{...live,docId:'index'}]).map(d=>d.docId),['index']);
});
test('Ledger calls and excerpts stay with their own issuer, day and document',()=>{
 const ledger={market:'IN',ticker:'ACME',periods:{q:{documents:[{id:'a',kind:'TRANSCRIPT',label:'Earnings call transcript',date_iso:'2026-11-12',url}],facts:['ACME','WRONG'].map(ticker=>({ticker,source_document_id:'a',source_date:'2026-11-12',source_url:url,source_quote:ticker}))}}} as unknown as CompanyLedger;
 assert.deepEqual(ledgerCalls('IN','ACME',ledger,today)[0]?.excerpts,['ACME']);
 assert.deepEqual(ledgerCalls('IN','WRONG',ledger,today),[]);
});
test('Only current, nonempty scans suppress retries, only verified text can replace them',()=>{
 const doc={ticker:'ACME',kind:'TRANSCRIPT',url,docId:'a',collectedAt:'2026-11-12',filedAt:'2026-11-12'} as StoredDoc;
 const chunk={ticker:'ACME',url,id:'a',day:'2026-11-12',indexed:'2026-11-13',parts:['one','two']};
 assert.equal(matchingChunks(doc,chunk),'one\n\ntwo');
 assert.equal(matchingChunks(doc,{...chunk,parts:['Reported profit rose 12%.','Reported profit rose 12%.\nSales rose 8%.']}),'Reported profit rose 12%.\n\nSales rose 8%.');
 assert.equal(matchingChunks(doc,{...chunk,parts:['First.','']}),undefined);
 for(const patch of [{ticker:'OTHER'},{id:'b'},{indexed:'2026-11-11'},{day:'2026-11-09'},{url:'https://wrong'}])assert.equal(matchingChunks(doc,{...chunk,...patch}),undefined);
 assert.equal(retainedText({...doc,originalChars:1000},'one'),undefined);
 const scan={version:CALL_SCAN_VERSION,limited:false,entries:[],lines:0};
 assert.ok(!usefulScan(scan));
 const entry={text:'real',topic:'sales',kind:'Excerpt' as const,speaker:'',ids:[],stages:[]};
 assert.ok(!usefulScan({...scan,entries:[entry],version:CALL_SCAN_VERSION-1}));
 assert.ok(usefulScan({...scan,entries:[entry]}));
});
test('Issuer-hosted links must come from the server manifest and keep their original day precision',()=>{
 const row={ticker:'ACME',day:'2026-07',url:'https://example.test/issuer.pdf'};
 assert.equal(manifestCall(row,today)?.filedAt,'2026-07');
 assert.equal(archivedCall('IN',{...raw,url:row.url},today),null);
 assert.equal(manifestCall({...row,day:'2026-02-31'},today),undefined);
 assert.equal(manifestCall({...row,day:'2027-01-01'},today),undefined);
 assert.equal(manifestCall({...row,url:'javascript:alert()'},today),undefined);
});
test('Superseded and foreign-issuer ledger statements cannot enter the promises list',()=>{
 const facts=[{ticker:'ACME-BE'},{ticker:'OTHER'},{ticker:'ACME',record_status:'SUPERSEDED'}];
 const ledger={market:'IN',ticker:'ACME',periods:{q:{facts}}} as unknown as CompanyLedger;
 assert.deepEqual(activeLedger(ledger).periods.q.facts,[facts[0]]);
 assert.equal(ledger.periods.q.facts.length,3);
});
test('Every pinned public transcript resolves by exact company, date and source URL',async()=>{
 const {verifiedCallSources,isCallNotice,verifiedEvidence}=await import('../verified-call-sources');
 assert.ok(verifiedCallSources.length);
 for(const item of verifiedCallSources){
  const source=manifestCall(item,'2099-12-31');
  assert.ok(source);
  const t=callIssuer('IN',source.ticker);
  const key=t+' '+source.filedAt;
  assert.ok(!isCallNotice(source.url),key);
  assert.ok(usefulScan(verifiedEvidence(t,source.filedAt,source.url)?.scan),key);
  assert.equal(verifiedEvidence('WRONG',source.filedAt,source.url),undefined);
  assert.equal(verifiedEvidence(t,'1990-01-01',source.url),undefined);
  assert.equal(verifiedEvidence(t,source.filedAt,source.url+'#wrong'),undefined);
 }
});
test('a blank archive pointer never outranks a full scan or legacy speaker evidence',()=>{
 const blank={kind:'TRANSCRIPT',day:'2026-10-12',url,rows:[]};
 const full={...blank,recovered:true,lines:['Profit grew 29%.']};
 const legacy={...blank,voice:{management:{facts:1,confidence:0,risks:0,quote:'Profit grew 29%.'}}};
 assert.equal(documentQuality(blank),0);
 for(const rows of [[blank,legacy,full],[full,legacy,blank],[legacy,blank,full]]){
  assert.deepEqual(rows.sort((a,b)=>documentQuality(b)-documentQuality(a)),[full,legacy,blank]);
 }
});
