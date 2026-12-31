import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingVersion,requestedSymbols,selectRanking} from '../call-ranking-cache';
import {indexedText} from '../verified-call-sources';
import {scanStoredText} from '../call-retained';
import {scanCall} from '../call-brief';
import {readVoice} from '../call-evidence';
import index from '../india-call-index.json';
import evidence from '../india-call-evidence.json';
import type {BookAnswer} from '../results-book';

test('price refreshes reuse the market ranking but changed score inputs and sources invalidate it',()=>{
 const rows=[{t:'ACE',sg:20,fd:'2026-11-12',q:'Q2 FY27',url:'https://example.com/ace.pdf'},{t:'MENONBE'}] as unknown as BookAnswer['rows'];
 const base={market:'IN',v:'v1',rows} as BookAnswer;
 const key=rankingVersion(base);
 const edited=(field:string,value:unknown)=>rankingVersion({...base,v:'v2',rows:rows.map(r=>({...r,[field]:value}))});
 assert.equal(key,edited('px',12));
 assert.notEqual(key,rankingVersion({...base,market:'US'}));
 assert.notEqual(key,rankingVersion({...base,rows:[...rows].reverse()}));
 for(const field of ['t','fd','q','sg','sq','gd','gl','guidanceSource','url','callPrint','reportedSales','filingPrecision','prevSalesYoy','prevSalesSource','salesBasis','salesEvidence']){
  assert.notEqual(key,edited(field,'changed'),field);
 }
});

test('requested ticker subsets preserve market order, data and cache, even with aliases or reserved characters',()=>{
 const rows=[{t:'ACE'},{t:'M&M'},{t:'MENONBE'}];
 const query=new URLSearchParams('tickers=M%26M%2CNSE%3Aace%2CACE.NS%2CUNKNOWN');
 assert.deepEqual(selectRanking(rows,requestedSymbols(query.get('tickers'))),rows.slice(0,2));
 assert.deepEqual(selectRanking(rows,requestedSymbols('')),[]);
 assert.equal(selectRanking(rows,requestedSymbols(null)),rows);
 assert.equal(rows.length,3);
 assert.equal(requestedSymbols(Array.from({length:1000},(_,i)=>'T'+i).join(','))?.size,1000);
 assert.throws(()=>requestedSymbols('X,'.repeat(1000)+'X'),RangeError);
});

test('precomputed evidence requires the same issuer, day, source URL and exact text',()=>{
 const d=index.sources.find(d=>d.ticker==='ACE')!;
 const saved=(evidence as Record<string,{scanTextSha256?:string}>)[d.pdfSha256];
 const digest=saved.scanTextSha256!;
 assert.match(digest,/^[0-9a-f]{64}$/);
 assert.equal(indexedText(d.ticker,d.day,d.url,digest),saved);
 assert.equal(indexedText('OTHER',d.day,d.url,digest),undefined);
 assert.equal(indexedText(d.ticker,'2026-01-01',d.url,digest),undefined);
 assert.equal(indexedText(d.ticker,d.day,d.url+'?revision=2',digest),undefined);
 assert.equal(indexedText(d.ticker,d.day,d.url,'0'.repeat(64)),undefined);
 for(const pct of [12,22,12]){
  const text='Moderator: Welcome to the call.\n                Mr. Arun Kumar – CFO: Sales increased by '+pct+'% in the quarter. Our EBITDA margin improved by 2 percentage points.';
  const stored=scanStoredText('IN',d.ticker,d.day,d.url,text);
  assert.deepEqual(stored.scan,scanCall(text));
  assert.deepEqual(stored.voice,readVoice(text));
  assert.ok(stored.scan.entries.some(e=>e.text.includes(pct+'%')&&e.text.startsWith('Arun Kumar:')));
 }
});
