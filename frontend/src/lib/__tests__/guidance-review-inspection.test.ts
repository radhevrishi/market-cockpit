import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {inspectGuidanceReview} from '../../../../.github/scripts/inspect-guidance-review.mjs';
test('review inspection uses actual ingest validation and only read commands, retaining all original documents',async()=>{
 const id='a'.repeat(64),docId='b'.repeat(20);
 const valid={docId,market:'IN',ticker:'SYNTH',company:'Synthetic company',kind:'TRANSCRIPT',title:'Earnings call',url:'https://www.bseindia.com/xml-data/corpfiling/AttachLive/synthetic.pdf',sourceHost:'bseindia.com',filedAt:'2026-12-04T10:00:00Z',text:'Synthetic guidance revenue growth of 20 percent. '.repeat(5)};
 const body={market:'IN',collector:'synthetic',docs:[valid,{...valid,docId:'c'.repeat(20),ticker:'invalid ticker'}]};
 const encoded=gzipSync(JSON.stringify(body)).toString('base64');
 const commands:string[][]=[],lines:string[]=[];
 const fetcher:typeof fetch=async(_url,init)=>{
  const args=JSON.parse(String(init?.body));commands.push(args);
  return Response.json({result:args[0]==='SMEMBERS'?[id]:encoded});
 };
 const result=await inspectGuidanceReview({fetcher,env:{UPSTASH_REDIS_REST_URL:'https://synthetic.invalid',UPSTASH_REDIS_REST_TOKEN:'synthetic-secret'} as NodeJS.ProcessEnv,log:(s:string)=>lines.push(s)});
 assert.deepEqual(result,{batches:1,inspected:1,valid:1,invalid:1,missing:0,uninspected:0});
 assert.deepEqual(commands.map(x=>x[0]),['SMEMBERS','GET']);
 assert.ok(lines.some(x=>x.includes('ticker invalid')));
 assert.ok(lines.every(x=>!x.includes(valid.text)&&!x.includes('synthetic-secret')));
});
