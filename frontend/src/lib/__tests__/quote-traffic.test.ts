import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {quoteResponse} from '../quote-response';
import {quoteHeaders} from '../quote-validation';
import {createClientFetch} from '../client-fetch';
import {sharedFetchJson,_resetSharedFetch} from '../tab-shared-fetch';
import {fetchQuotesShared,_clearQuotesSharedCache} from '../hooks/useMarketQuotes';
import {moverFields,sameMovers} from '../mover-quotes';
import {projectQuotePayload,parseQuotesListOptions,shapeQuotesPayload} from '../lean-view';
import {APP_JOBS} from '../app-scheduler';

const url='/api/market/quotes?market=india';
const req=(u:string,init:RequestInit={})=>new Request('https://portal.example'+u,init);
const row=(i:number)=>({ticker:'SYM'+i,company:'Company '+i,sector:'Materials',price:i+5.25,change:1.75,changePercent:6.12,
  volume:i*55,marketCap:i*1000,previousClose:i+3.5,indexGroup:'Small',cap:'Small',staleEOD:i%4===0,quoteTime:'2026-12-30',
  priceSource:'Exchange',week52High:i+40,week52Low:i-4,avgVolume:null,peRatio:i/3,industry:'Chemicals',high:i+12,low:i-2});
const stocks=Array.from({length:2000},(_,i)=>row(i));
const payload={stocks,gainers:stocks.slice(0,30),losers:stocks.slice(-30),summary:{total:stocks.length},updatedAt:'2026-12-30T12:15:00Z'};

test('refresh jobs still force both markets, returning a small summary after a complete build',async()=>{
  const requests:string[]=[];
  const job=APP_JOBS.find(x=>x.name==='refresh-movers')!;
  const result=await job.run({call:async (u:string)=>{requests.push(u);return {status:200,ok:true};}} as any);
  assert.ok(result.ok);
  const qs=requests.map(url=>new URL(url,'https://portal.example').searchParams);
  assert.deepEqual(qs.map(q=>q.get('market')),['india','us']);
  for(const q of qs){
    assert.equal(q.get('refresh'),'1');
    const lean=projectQuotePayload(shapeQuotesPayload(payload,parseQuotesListOptions(q)),new Set(q.get('fields')!.split(',')),Number(q.get('limit')));
    assert.equal(lean.stocks,undefined);
    assert.deepEqual(lean.summary,{total:2000});
    assert.deepEqual(lean.gainers,[{ticker:'SYM0'}]);
    assert.ok(JSON.stringify(lean).length<300);
  }
  assert.equal(payload.stocks.length,2000);
});

test('mover projection preserves every row, and changes after row fifty and volume changes trigger updates',()=>{
  const result=projectQuotePayload(payload,new Set(moverFields.split(',')),null);
  assert.equal(result.stocks.length,stocks.length);
  for(const [i,x] of stocks.entries())for(const [field,value] of Object.entries(x)){
    if(moverFields.split(',').includes(field))assert.equal(result.stocks[i][field],value);
  }
  assert.ok(sameMovers(stocks,stocks.slice()));
  for(const patch of [{price:1000},{volume:600},{cap:'Mid'},{sector:'Other'},{previousClose:14}]){
    const changed=[...stocks.slice(0,-1),{...stocks.at(-1)!,...patch}];
    assert.equal(sameMovers(stocks,changed),false);
  }
  const bytes=(x:unknown)=>gzipSync(JSON.stringify(x)).length;
  assert.ok(bytes(result)<bytes(payload));
  console.log('2,000-row fixture gzip bytes',bytes(payload),bytes(result));
});

test('quote validator depends on every selected value and metadata, preserves cache headers and bypasses force',async()=>{
  const metadata={'x-mc-cache-age':'14','Cache-Control':'private'};
  const fetch=(h?:HeadersInit,data:unknown=payload,force=false)=>quoteResponse(req(url,{headers:h}),data,metadata,force);
  const first=fetch(quoteHeaders(url));
  const tag=first.headers.get('etag')!;
  assert.ok(tag);
  assert.equal(first.headers.get('cache-control'),'private, no-store');
  const headers=quoteHeaders(url,tag);
  const unchanged=fetch(headers);
  assert.equal(unchanged.status,304);
  assert.equal(await unchanged.text(),'');
  assert.equal(unchanged.headers.get('x-mc-cache-age'),'14');
  assert.equal(fetch(headers,{...payload,updatedAt:'changed'}).status,200);
  assert.equal(fetch(headers,{...payload,stocks:[...stocks.slice(0,-1),{...stocks.at(-1),staleEOD:true}]}).status,200);
  assert.equal(fetch(headers,payload,true).status,200);
  assert.equal(fetch(undefined).headers.get('cache-control'),'private');
  assert.equal(quoteHeaders('/api/v1/user-state?x=1',tag),undefined);
  assert.equal(quoteHeaders(url+'&refresh=1',tag),undefined);
});

test('client revalidates the exact URL only and never serves cached data on authorization errors',async()=>{
  const status:number[]=[];
  let allow=true;
  const client=createClientFetch({fetchImpl:async (u,init)=>{
    const r=allow?quoteResponse(req(u,init),{stocks:[row(1)]},{},false):new Response(null,{status:401});
    status.push(r.status);return r;
  }});
  for(const u of [url,url,url+'&index=nifty50'])assert.ok((await client.fetchJson(u,{ttlMs:0})).data);
  await client.fetchJson(url,{force:true});
  allow=false;
  assert.equal((await client.fetchJson(url,{ttlMs:0})).data,null);
  assert.deepEqual(status,[200,304,200,200,401]);
});

test('tab polling keeps the latest exact representation, accepts 304 and rejects failure',async()=>{
  _resetSharedFetch();
  const saved=global.fetch;
  const status:number[]=[];
  try{
    global.fetch=async (u,init)=>{
      const r=status.length===3?new Response(null,{status:403}):quoteResponse(req(String(u),init),{stocks:[row(status.length>=2?2:1)]},{},false);
      status.push(r.status);return r;
    };
    for(const i of [1,1,2])assert.deepEqual(await sharedFetchJson(url,0),{stocks:[row(i)]});
    assert.equal(await sharedFetchJson(url,0),null);
    assert.deepEqual(status,[200,304,200,403]);
  }finally{global.fetch=saved;_resetSharedFetch();}
});

test('an older pending poll cannot undo a forced quote refresh, and unmounts cannot abort other consumers',async()=>{
  _clearQuotesSharedCache();_resetSharedFetch();
  const saved=global.fetch;
  try{
    const urls:string[]=[];
    let release!:()=>void;
    const slow=new Promise<void>(res=>{release=res;});
    global.fetch=async u=>{
      const s=String(u);
      urls.push(s);
      if(!s.includes('refresh=1')){await slow;return Response.json({stocks:[row(1)]});}
      return Response.json({stocks:[row(2)]});
    };
    const opts={grid:true};
    const ctl=new AbortController();
    const gone=fetchQuotesShared({...opts,signal:ctl.signal});
    const old=fetchQuotesShared(opts);
    ctl.abort();
    await assert.rejects(gone,{name:'AbortError'});
    const fresh=await Promise.all([fetchQuotesShared({...opts,force:true}),fetchQuotesShared({...opts,force:true})]);
    release();
    for(const x of [await old,...fresh,await fetchQuotesShared(opts)])assert.equal(x.stocks![0].ticker,'SYM2');
    assert.equal(urls.length,2);
    assert.equal(new URL(urls[0],'https://portal.example').searchParams.get('fields'),moverFields);
  }finally{global.fetch=saved;_clearQuotesSharedCache();_resetSharedFetch();}
});
