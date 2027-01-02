import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer, get} from 'node:http';
import {gunzipSync,brotliDecompressSync} from 'node:zlib';
import {serverTiming} from '../server-timing';
import {sendSnapshot,_resetRouteCacheForTests,_compressedCacheSize} from '../server-memo';
import {createRequire} from 'node:module';
const local=createRequire(__filename);
const {createMeter}=local('../../../resource-meter');
const {attachCompression}=local('../../../compress-policy');

test('only encoded copies retained, revalidation before serialisation, market and encoding separation',async()=>{
  _resetRouteCacheForTests();
  let n=0;
  const read=(market:string,enc:string,version:string,validator='')=>{
    const req=new Request('https://example.test',{headers:{'accept-encoding':enc,'if-none-match':validator}});
    return sendSnapshot(req,market,'"'+version+'"',()=>{n++;return JSON.stringify([market,version])},serverTiming());
  };
  const decode=async (res:Response,fn:typeof gunzipSync)=>JSON.parse(fn(Buffer.from(await res.arrayBuffer())).toString());
  assert.deepEqual(await decode(read('IN','gzip','a'),gunzipSync),['IN','a']);
  assert.deepEqual(await decode(read('IN','gzip','a'),gunzipSync),['IN','a']);
  assert.equal(read('IN','gzip','a','"a"').status,304);
  assert.equal(n,1);
  assert.deepEqual(await decode(read('IN','br','a'),brotliDecompressSync),['IN','a']);
  assert.deepEqual(await decode(read('US','br','b'),brotliDecompressSync),['US','b']);
  assert.deepEqual(await decode(read('IN','br','c','"a"'),brotliDecompressSync),['IN','c']);
  assert.equal(_compressedCacheSize(),3);
  assert.deepEqual(await read('IN','identity','d').json(),['IN','d']);
  assert.equal(_compressedCacheSize(),3);
});

test('resource counts equal transmitted bytes after real compression and never retain user paths or values',async()=>{
  const meter=createMeter();
  const data=JSON.stringify({name:'secret'.repeat(10000)});
  const server=createServer((req,res)=>{
    meter.observe(req,res);attachCompression(req,res,{compress:true});
    if(req.url?.includes('list')){res.writeHead(304);res.end();return}
    res.setHeader('content-type','application/json');res.write(data.slice(0,2000));res.end(data.slice(2000));
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const read=(path:string)=>new Promise<Buffer>((resolve,reject)=>{
      get({hostname:'127.0.0.1',port:addr.port,path,headers:{'accept-encoding':'gzip'}},r=>{
        const parts:Buffer[]=[];r.on('data',d=>parts.push(d));r.on('end',()=>resolve(Buffer.concat(parts)));r.on('error',reject);
      }).on('error',reject);
    });
    const body=await read('/api/v1/user-state?key=secret');
    assert.equal(gunzipSync(body).toString(),data);
    await read('/api/v1/user-state?list=1');await read('/api/private/secret');
    const snap=meter.snapshot();
    assert.doesNotMatch(JSON.stringify(snap),/secret|private/);
    const find=(name:string)=>snap.rows.find((x:{name:string})=>x.name===name);
    assert.equal(find('Sync values').bytes,body.length);
    assert.equal(find('Sync directory').validated,1);
    assert.equal(find('Sync directory').bytes,0);
    assert.equal(find('Other APIs').requests,1);
  }finally{server.closeAllConnections();server.close()}
});

test('concurrent manifest and CSV reads share a paged build and a save invalidates the cache',async()=>{
  const {join}=await import('node:path');
  const file=join(__dirname,'../screener/screenerin-server.ts');
  const ts=local('typescript'),req=createRequire(file);
  const out:{exports:any}={exports:{}};
  const source=local('node:fs').readFileSync(file,'utf8');
  let pages=0,reads=0;
  const fake=(name:string)=>{
    if(name==='./snapshot-cache')return {getSnapshot:async()=>({rows:[],builtAt:'2026-12-30'})};
    if(name==='./store-paged')return {pagedStoreRows:async()=>{pages++;return []}};
    if(name==='../kv')return {kvGet:async()=>{reads++;return {}},kvSetDurable:async()=>true};
    if(name==='../user-state-store')return {getUserState:async()=>null};
    if(name==='../db')return {dbQuery:async()=>[]};
    return req(name);
  };
  new Function('require','module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(fake,out,out.exports);
  const {buildScreenerInFiles,screenerInManifest,saveQuery}=out.exports;
  await Promise.all([screenerInManifest(),screenerInManifest(),buildScreenerInFiles()]);
  assert.deepEqual([pages,reads],[1,1]);
  await screenerInManifest();
  assert.deepEqual([pages,reads],[1,2]);
  await saveQuery('demo',null);
  await screenerInManifest();
  assert.deepEqual([pages,reads],[2,4]);
});
