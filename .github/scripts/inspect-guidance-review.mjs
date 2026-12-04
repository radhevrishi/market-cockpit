// Read-only inspection of rejected PUBLIC filings. Uses the identical pure
// validator used by the ingestion API, not guessed rejection reasons.
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {validateIngestBody} from '../../frontend/src/lib/guidance-docs-store.ts';
import {createGuidanceDelivery} from './lib/guidance-delivery.mjs';

function sourceOrigin(value){
 try {
  const url = new URL(value);
  if ((url.protocol==='http:' || url.protocol==='https:') && /^[a-z0-9.-]+$/.test(url.hostname)) return url.protocol+'//'+url.hostname;
 } catch { /* malformed URL */ }
 return '(missing or invalid)';
}

export async function inspectGuidanceReview({fetcher=globalThis.fetch,env=process.env,log=console.log}={}){
 const endpoint=env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/,'');
 const token=env.UPSTASH_REDIS_REST_TOKEN;
 if(!endpoint||!token)throw Error('Review journal credentials unavailable.');
 const queue='collector-delivery:v1:IN:review';
 async function read(args){
  const res=await fetcher(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!res.ok)throw Error('Review journal HTTP '+res.status);
  const j=await res.json();
  if(!j||j.error||!Object.hasOwn(j,'result'))throw Error('Review journal response invalid.');
  return j.result;
 }
 const ids=await read(['SMEMBERS',queue]);
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))throw Error('Review journal index invalid.');
 let inspected=0,invalid=0,valid=0,missing=0;
 for(const id of ids.slice(0,5)){
  // Never delete expired entries or replay rejected data in this inspection.
  const text=await read(['GET',queue+':item:'+id]);
  if(text==null){missing++;continue}
  try {
   if(typeof text!=='string'||text.length>900000)throw Error('invalid payload');
   const body=JSON.parse(gunzipSync(Buffer.from(text,'base64'),{maxOutputLength:6*1024*1024}).toString('utf8'));
   if(body.market!=='IN'||!Array.isArray(body.docs))throw Error('invalid envelope');
   const result=validateIngestBody(body);
   inspected++;
   if(!result.ok){invalid+=body.docs.length;log('::warning::Review batch envelope invalid: '+result.error);continue}
   invalid+=result.rejected.length;valid+=result.body.docs.length;
   for(const row of result.rejected){
    const doc=body.docs[row.i];
    const docId=doc?.docId;
    log('::warning::Review document '+(typeof docId==='string'&&/^[a-f0-9]{20}$/.test(docId)?docId:'(invalid ID)')+': '+row.reason);
    if(row.reason==='url host not allowed')log('Review origins: document '+sourceOrigin(doc?.url)+', exchange '+sourceOrigin(doc?.exchangeUrl));
   }
  }catch{missing++;log('::warning::Review batch unreadable; retain for source reconciliation.')}
 }
 const summary={batches:ids.length,inspected,valid,invalid,missing,uninspected:Math.max(0,ids.length-5)};
 log('Guidance review inspection (read-only): '+JSON.stringify(summary));
 if(ids.length)log('::warning::Guidance review backlog remains. No rejected documents were removed or marked delivered.');
 return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if (process.argv.includes('--recover')) {
  const delivery = createGuidanceDelivery({fetch: globalThis.fetch});
  delivery.recoverReview('IN', body => {
   const result = validateIngestBody(body);
   return result.ok && result.rejected.length === 0;
  }).then(summary => {
   console.log('Guidance review recovery: '+JSON.stringify(summary));
   if (summary.pending) {
    console.error('::error::Some review entries remain pending; no unacknowledged entries were removed.');
    process.exitCode = 1;
   }
  }).catch(() => {
   console.error('::error::Guidance review recovery stopped; inspect the queue for remaining entries.');
   process.exitCode = 1;
  });
 } else {
  inspectGuidanceReview().catch(()=>{console.error('::error::Guidance review inspection failed; no queue changes made.');process.exitCode=1});
 }
}
