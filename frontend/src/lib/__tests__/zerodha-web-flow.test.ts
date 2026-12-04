import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createKiteFlowStore,kiteCallbackValid,kiteCredentials,kiteLoginUrl,kiteSameOrigin,exchangeAndReadKite,KITE_ORIGIN,KITE_FLOW_TTL} from '../zerodha-web-flow';
const creds={apiKey:'synthetic-key',apiSecret:'synthetic-secret',expectedUserId:'SYNTH'};
test('Kite flow binds a random state to owner, expires, and consumes credentials and result once',()=>{
 let time=1000;const flow=createKiteFlowStore(()=>time);
 const id=flow.start('owner-a',creds);
 assert.match(id,/^[a-f0-9]{64}$/);
 assert.equal(flow.takeCredentials(id,'owner-b'),null);
 assert.deepEqual(flow.takeCredentials(id,'owner-a'),creds);
 assert.equal(flow.takeCredentials(id,'owner-a'),null);
 flow.complete(id,'owner-a',{csv:'synthetic'});
 assert.equal(flow.takeResult(id,'owner-b'),null);
 assert.deepEqual(flow.takeResult(id,'owner-a'),{csv:'synthetic'});
 assert.equal(flow.takeResult(id,'owner-a'),null);
 const expired=flow.start('owner-a',creds);time+=KITE_FLOW_TTL;
 assert.equal(flow.takeCredentials(expired,'owner-a'),null);
});
test('Kite login redirect state and origin are exact; secret is not in login URL',()=>{
 const state='a'.repeat(64),u=new URL(kiteLoginUrl(creds.apiKey,state));
 assert.equal(u.origin,'https://kite.zerodha.com');
 assert.equal(new URLSearchParams(u.searchParams.get('redirect_params')!).get('mc_state'),state);
 assert.ok(!u.toString().includes(creds.apiSecret));
 assert.ok(kiteCallbackValid(state,state,'success','synthetic-request'));
 assert.ok(!kiteCallbackValid('b'.repeat(64),state,'success','synthetic-request'));
 assert.ok(!kiteCallbackValid(state,undefined,'success','synthetic-request'));
 assert.ok(!kiteCallbackValid(state,state,'failed','synthetic-request'));
 assert.ok(kiteSameOrigin(KITE_ORIGIN));assert.ok(!kiteSameOrigin(KITE_ORIGIN+'.evil.test'));assert.ok(!kiteSameOrigin(null));
 assert.throws(()=>kiteCredentials({...creds,apiSecret:'bad\nsecret'}));
});
test('Kite exchange sends checksum only; verifies account and reads holdings without trading',async()=>{
 const calls:string[]=[];
 const fetcher:typeof fetch=async(input,init)=>{
  const url=String(input);calls.push(url);
  assert.equal(init?.redirect,'error');
  if(url.endsWith('/session/token')){
   assert.equal(init?.method,'POST');
   const body=new URLSearchParams(String(init?.body));
   assert.equal(body.get('checksum'),createHash('sha256').update(creds.apiKey+'request'+creds.apiSecret).digest('hex'));
   assert.ok(!String(init?.body).includes(creds.apiSecret));
   return Response.json({status:'success',data:{user_id:'SYNTH',api_key:creds.apiKey,broker:'ZERODHA',access_token:'synthetic-access'}});
  }
  assert.equal(init?.method,'GET');
  assert.equal(new Headers(init?.headers).get('Authorization'),'token synthetic-key:synthetic-access');
  return Response.json({status:'success',data:url.endsWith('/user/profile')?{user_id:'SYNTH',broker:'ZERODHA'}:[{tradingsymbol:'SYNTH',exchange:'NSE',product:'CNC',quantity:2,realised_quantity:2,t1_quantity:0,used_quantity:0,discrepancy:false,average_price:100}]});
 };
 const csv=await exchangeAndReadKite(creds,'request',fetcher);
 assert.match(csv,/SYNTH,NSE,2,100/);assert.ok(!csv.includes('synthetic-access'));
 assert.deepEqual(calls,['https://api.kite.trade/session/token','https://api.kite.trade/user/profile','https://api.kite.trade/portfolio/holdings']);
 calls.length=0;await assert.rejects(()=>exchangeAndReadKite({...creds,expectedUserId:'OTHER'},'request',fetcher),/could not be verified/);assert.equal(calls.length,1);
});
