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

test('broker browser API requires an active owner session and keeps credentials private',async()=>{
 const {NextRequest}=await import('next/server');
 const {GET,POST}=await import('../../app/api/portfolio/zerodha/route');
 const {POST:login}=await import('../../app/api/auth/login/route');
 const {POST:logout}=await import('../../app/api/auth/logout/route');
 const {ownerCredentialFingerprint,SITE_COOKIE}=await import('../site-auth');
 const {MIGRATIONS}=await import('../db-migrate');
 const oldPassword=process.env.MC_SITE_PASSWORD, oldDatabaseUrl=process.env.DATABASE_URL;
 const globals=globalThis as typeof globalThis & {__MC_PG_POOL__?:unknown};
 const oldPool=globals.__MC_PG_POOL__;
 const sessions=new Map<string,{owner:string;expires:number}>();
 const migrationClient={
  query:async(sql:string)=>({rows:sql==='SELECT id FROM schema_migrations'?MIGRATIONS.map(({id})=>({id})):[]}),
  release() {},
 };
 globals.__MC_PG_POOL__={
  connect:async()=>migrationClient,
  query:async(sql:string,[hash,owner,ttl,replaced]:[string,string?,number?,string?]=[''])=>{
   if(sql.includes('INSERT INTO owner_site_session')){
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.equal(ttl,30*24*3600);
    if(replaced) sessions.delete(replaced);
    sessions.set(hash,{owner:owner!,expires:Date.now()+ttl!*1000});
   }else if(sql.includes('SELECT 1 FROM owner_site_session')){
    const active=sessions.get(hash);
    return {rows:active&&active.owner===owner&&active.expires>Date.now()?[{active:true}]:[]};
   }else if(sql.startsWith('DELETE FROM owner_site_session')) sessions.delete(hash);
   return {rows:[]};
  },
 };
 process.env.DATABASE_URL='postgres://disposable.invalid/test';
 process.env.MC_SITE_PASSWORD='synthetic-owner-password';
 try{
  const endpoint=KITE_ORIGIN+'/api/portfolio/zerodha';
  const make=(origin:string,cookie?:string)=>new NextRequest(endpoint,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{}),'x-mc-key':'synthetic-service-only'},body:JSON.stringify({action:'start',...creds})});
  const noOwner=await POST(make(KITE_ORIGIN));assert.equal(noOwner.status,403);
  const legacy=await POST(make(KITE_ORIGIN,SITE_COOKIE+'='+await ownerCredentialFingerprint()));
  assert.equal(legacy.status,403);
  const signIn=async()=>{
   const response=await login(new NextRequest(KITE_ORIGIN+'/api/auth/login',{
    method:'POST',body:JSON.stringify({password:process.env.MC_SITE_PASSWORD}),
   }));
   assert.equal(response.status,200);
   assert.match(response.headers.get('set-cookie')??'',/HttpOnly/i);
   assert.match(response.headers.get('cache-control')??'',/no-store/);
   const cookie=response.cookies.get(SITE_COOKIE);
   assert.match(cookie?.value??'',/^[A-Za-z0-9_-]{43}$/);
   return SITE_COOKIE+'='+cookie!.value;
  };
  const first=await signIn(),second=await signIn();
  assert.notEqual(first,second);
  assert.equal(new Set([...sessions.values()].map(session=>session.owner)).size,2);
  const badOrigin=await POST(make('https://foreign.test',first));assert.equal(badOrigin.status,403);
  const invalid=await GET(new NextRequest(endpoint+'?status=success&request_token=synthetic-request',{headers:{cookie:first}}));
  assert.equal(invalid.status,303);assert.equal(invalid.headers.get('location'),KITE_ORIGIN+'/portfolio?zerodha=failed');
  assert.match(invalid.headers.get('cache-control')||'',/no-store/);
  const result=await POST(make(KITE_ORIGIN,first));
  assert.equal(result.status,200);
  const body=await result.json();
  assert.ok(body.loginUrl);assert.ok(!JSON.stringify(body).includes(creds.apiSecret));
  const cookie=result.headers.get('set-cookie')||'';
  assert.match(cookie,/HttpOnly/i);assert.match(cookie,/Secure/i);assert.match(cookie,/SameSite=lax/i);
  const signedOut=await logout(new NextRequest(KITE_ORIGIN+'/api/auth/logout',{method:'POST',headers:{cookie:first}}));
  assert.equal(signedOut.status,200);
  assert.match(signedOut.headers.get('set-cookie')??'',/Max-Age=0/i);
  assert.equal((await POST(make(KITE_ORIGIN,first))).status,403);
  assert.equal((await POST(make(KITE_ORIGIN,second))).status,200);
  process.env.MC_SITE_PASSWORD='synthetic-rotated-password';
  assert.equal((await POST(make(KITE_ORIGIN,second))).status,403);
  for(const session of sessions.values()) session.expires=0;
  process.env.MC_SITE_PASSWORD='synthetic-owner-password';
  assert.equal((await POST(make(KITE_ORIGIN,second))).status,403);
 }finally{
  if(oldPassword===undefined)delete process.env.MC_SITE_PASSWORD;else process.env.MC_SITE_PASSWORD=oldPassword;
  if(oldDatabaseUrl===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=oldDatabaseUrl;
  globals.__MC_PG_POOL__=oldPool;
 }
});
