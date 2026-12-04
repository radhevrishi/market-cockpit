import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeKiteHoldings,fetchKiteSnapshot} from '../zerodha-holdings';
import {parseIndiaSnapshot,previewBrokerSnapshot} from '../broker-snapshot';
const now=Date.parse('2026-12-04T10:00:00Z');
const h={tradingsymbol:'SYNTH',exchange:'NSE',product:'CNC',quantity:12,realised_quantity:12,t1_quantity:0,used_quantity:0,collateral_quantity:0,discrepancy:false,average_price:125.25};
test('Kite settled holding maps exactly into existing preview contract',()=>{
 const csv=normalizeKiteHoldings([h],now);
 const parsed=parseIndiaSnapshot(csv,now);
 if(!parsed.ok)assert.fail(parsed.error);
 assert.equal(parsed.ok,true);
 assert.deepEqual(parsed.positions,[{symbol:'SYNTH',exchange:'NSE',quantity:12,entryPrice:125.25}]);
 const p=previewBrokerSnapshot([{symbol:'OTHER',quantity:2,entryPrice:8,weight:1,addedAt:'2026-01-01'}],csv,'synthetic',1,null,now);
 assert.deepEqual(p.absent,['OTHER']);assert.equal(p.holdings.length,2);
});
test('ambiguous holdings fail closed instead of exporting partial account',()=>{
 for(const bad of [{exchange:'BSE'},{t1_quantity:1},{used_quantity:1},{quantity:0},{realised_quantity:11},{discrepancy:true},{collateral_quantity:1},{mtf:{quantity:1}},{average_price:0},{product:'MTF'},{tradingsymbol:'SYNTH,INJECT'}]){
  assert.throws(()=>normalizeKiteHoldings([h,{...h,...bad}],now));
 }
 assert.throws(()=>normalizeKiteHoldings([h,h],now));
 assert.throws(()=>normalizeKiteHoldings([],now));
});
test('connector only reads profile and holdings, verifies account before reading positions',async()=>{
 const creds={apiKey:'synthetic-key',accessToken:'synthetic-token',expectedUserId:'SYNTH'};
 const calls:string[]=[];
 const fake:typeof fetch=async(input,init)=>{
  const path=String(input);calls.push(path);
  assert.equal(init?.method,'GET');assert.equal(init?.redirect,'error');
  assert.equal(new Headers(init?.headers).get('Authorization'),'token synthetic-key:synthetic-token');
  assert.equal(new Headers(init?.headers).get('X-Kite-Version'),'3');
  return Response.json({status:'success',data:path.endsWith('/user/profile')?{user_id:'SYNTH',broker:'ZERODHA'}:[h]});
 };
 assert.match(await fetchKiteSnapshot(creds,fake,()=>now),/SYNTH,NSE,12,125\.25/);
 assert.deepEqual(calls,['https://api.kite.trade/user/profile','https://api.kite.trade/portfolio/holdings']);
 calls.length=0;
 await assert.rejects(fetchKiteSnapshot({...creds,expectedUserId:'OTHER'},fake,()=>now),/account mismatch/);
 assert.equal(calls.length,1);
 await assert.rejects(fetchKiteSnapshot(creds,async()=>new Response('',{status:403}),()=>now),/HTTP 403/);
});
