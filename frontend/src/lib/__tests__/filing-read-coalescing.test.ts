import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFilingReadCoalescer,type CachedRead} from '../ai-gainers/announcement-reader';

test('identical concurrent filing analysis shares one run, returns independent results and preserves budget accounting',async()=>{
 const share=createFilingReadCoalescer();
 const filing={symbol:'SYNTH',attachment_url:'https://example.invalid/synthetic.pdf',subject:'Order',filing_date:'2026-12-04'};
 let calls=0;
 let release!:()=>void;
 const gate=new Promise<void>(r=>{release=r});
 const expected:CachedRead={read:null,cached:false};
 const run=async()=>{calls++;await gate;return expected};
 const requests=Array.from({length:10},()=>share(filing,'india-pdf',run));
 await Promise.resolve();
 assert.equal(calls,1);
 release();
 const results=await Promise.all(requests);
 for(const result of results)assert.deepEqual(result,expected);
 assert.notStrictEqual(results[0],results[1]);
 results[0].cached=true;
 assert.equal(results[1].cached,false);
 await share(filing,'india-pdf',run);
 assert.equal(calls,2,'settled read is not retained by single-flight');
});

test('different extractor, symbol, subject and date do not share pending analysis',async()=>{
 const share=createFilingReadCoalescer();
 const a={symbol:'SYNTH',attachment_url:'https://example.invalid/synthetic.pdf',subject:'Order',filing_date:'2026-12-04'};
 let calls=0;let release!:()=>void;
 const gate=new Promise<void>(r=>{release=r});
 const run=async():Promise<CachedRead>=>{calls++;await gate;return {read:null,cached:false}};
 const ps=[share(a,'india-pdf',run),share(a,'us-edgar',run),share({...a,symbol:'OTHER'},'india-pdf',run),share({...a,subject:'Other'},'india-pdf',run),share({...a,filing_date:'2026-12-03'},'india-pdf',run),share(a,undefined,run)];
 await Promise.resolve();assert.equal(calls,6);release();await Promise.all(ps);
});

test('failed shared read is released so a subsequent attempt can recover',async()=>{
 const share=createFilingReadCoalescer();
 const a={symbol:'SYNTH',attachment_url:'https://example.invalid/synthetic.pdf'};
 await assert.rejects(share(a,'india-pdf',async()=>{throw Error('synthetic failure')}),/synthetic failure/);
 const result=await share(a,'india-pdf',async()=>({read:null,cached:false}));
 assert.deepEqual(result,{read:null,cached:false});
});
