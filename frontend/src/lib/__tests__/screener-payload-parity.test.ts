import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import ts from 'typescript';
import { deIndex } from '../cb-metric-view';
import { stageIndex } from '../cb-stage2';
import { extrasIndex } from '../cb-extras';
import { readForensic } from '../forensic-risk';
import { entryStatus } from '../entry-status';
import { rewardedIndexOf } from '../use-rewarded';
import { indexAverages, pctFrom } from '../watchlist-averages';

// Keep the real route, ranking, guards and compression. Isolate the shared
// snapshot and the India extra-accounts lookup (which can enqueue a refresh).
function fixture() {
  const snapshot = {
    builtAt: '2027-01-02T03:04:05.100Z', meta: { checkedAt: '2027-01-02T03:04:06Z', notes: ['initial'] },
    rows: [
      { t:'TOP', n:'Example', sec:'Tools', ind:'Precision', de:0, deFY:1, px:102, mc:3000,
        sma50:100, sma200:85, scanPx:101, scanAt:'2027-01-01', stage:3, twSt:2, twH:1, twWk:7,
        ema21:101, atrP:2, gpQYoY:25, gpAYoY:10, revQYoY:35, fcfmTTM:8, fcfmAt:'2026',
        fcfmT:11, fcfmTAt:'2026-09', roceFY:32, roceP:29, flt:30, prom:73, plg:0, avgVol30:45000,
        perf3M:29, perf6M:53, perf1Y:32, fsc:85, fscK:'7/8', fscAt:'2026', fscH:['Sep',78,31,9],
        fscW:[['accrual',15,3]], fscQ:[], fscM:['cash'], avwapIpo:72, pe:14, ps:1, reclaimClose:101, reclaimSeed:99 },
      { t:'YEAR', deFY:0.4, stage:1, gpQYoY:0, revQYoY:99999, r40:99999, fcfmTTM:0, plg:7,
        scanPx:140, avgVol10:84000, perf3M:0, perf6M:-50, fscN:'old', fscAt:'2021' },
      { t:'EMPTY', sma50:null, de:null },
      ...Array.from({ length: 25 }, (_,i) => ({t:'PEER'+i, perf3M:i, perf6M:i, perf1Y:i})),
    ],
  };
  const file = join(__dirname, '../../app/api/v1/stock-screener/route.ts');
  const req = createRequire(file);
  const local = (id: string) => {
    if (id === '@/lib/screener/snapshot-cache') return { ...req(join(__dirname,'../screener/snapshot-cache')), getSnapshot: async () => ({ ...snapshot }) };
    if (id === '@/lib/screener/in-extra') return { extraForensic: async (missing:string[]) => missing.map(t => ({t,fsc:70})) };
    if (id === '@/lib/screener/run') return { kickBuild: () => false };
    return req(id.startsWith('@/') ? join(__dirname, '../../', id.slice(2)) : id);
  };
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const out = { exports: {} as { GET(r: Request): Promise<Response> } };
  new Function('require','module','exports',js)(local,out,out.exports);
  return { snapshot, read: (query:string,headers?:HeadersInit) =>
    out.exports.GET(new Request('https://fixture.invalid/api/v1/stock-screener?' + query,{headers})) };
}

test('India and US projections preserve the values used by cards, reward checks and watchlists',async()=>{
  const { read } = fixture();
  for (const market of ['IN','US'] as const) {
    const query = 'market='+market+'&tickers='+(market==='IN'?'NSE:TOP,year.NS':'NASDAQ:TOP,year')+',EMPTY,OUTSIDE,TOP';
    const load = async (view:string) => (await read(query+'&view='+view)).json();
    const [full, cb, strength, avg] = await Promise.all(['','conviction','strength','averages'].map(load));
    const cards = (rows:any[]) => ({
      debt:deIndex(rows), stage:stageIndex(rows), extras:extrasIndex(rows,market),
      details:rows.map(r=>[r.t, r.plg, entryStatus(r), readForensic(r,market)]),
    });
    assert.deepEqual(cards(cb.rows),cards(full.rows));
    assert.equal(cards(cb.rows).extras.TOP.r40,market==='US'?46:43);
    assert.deepEqual(cb.forensicOnly,market==='IN'?[{t:'OUTSIDE',fsc:70}]:undefined);
    assert.equal(strength.forensicOnly,undefined);
    assert.equal(avg.forensicOnly,undefined);
    const rewards = rewardedIndexOf(strength.rows);
    assert.deepEqual(rewards,rewardedIndexOf(full.rows));
    assert.equal(rewards.TOP.rs,99,'rank against the entire market, before filtering');
    assert.equal(rewards.EMPTY.rs,null);
    const averages = (rows:any[]) => Object.values(indexAverages(rows)).map(r=>[r.t,r.scanAt,pctFrom(102,r.sma50),pctFrom(102,r.sma200)]);
    assert.deepEqual(averages(avg.rows),averages(full.rows));
    assert.deepEqual(averages(avg.rows)[0],['TOP','2027-01-01',2,20]);
    for (const answer of [cb, strength, avg]) {
      assert.deepEqual(answer.rows.map((r:{t:string})=>r.t),['TOP','YEAR','EMPTY']);
      assert.ok(JSON.stringify(answer).length < JSON.stringify(full).length);
    }
    assert.deepEqual(await load('unknown'),full);
    assert.deepEqual((await (await read('market='+market+'&tickers=')).json()).rows,[]);
  }
});

test('rows, full and stamp stay consistent without exposing internal EMA fields or stale metadata',async()=>{
  const { read, snapshot }=fixture();
  const url='market=IN&view=rows';
  const full=await read('market=IN'), first=await read(url), tag=first.headers.get('etag')!;
  const rows=await first.json();
  assert.ok(tag);
  assert.notEqual(tag,full.headers.get('etag'));
  assert.deepEqual(rows.rows,(await full.json()).rows);
  assert.equal(rows.rows[1].r40,null);
  assert.ok(!('reclaimSeed' in rows.rows[0])&&!('reclaimClose' in rows.rows[0]));
  assert.equal(rows.notes,undefined);
  assert.deepEqual(await (await read('market=IN&view=stamp')).json(),{ok:true,market:'IN',builtAt:snapshot.builtAt});
  for(const encoding of ['br','gzip']){
    const r=await read(url,{'accept-encoding':encoding});
    assert.equal(r.headers.get('content-encoding'),encoding);
    const inflate=encoding==='br'?brotliDecompressSync:gunzipSync;
    assert.deepEqual(JSON.parse(inflate(Buffer.from(await r.arrayBuffer())).toString()),rows);
  }
  snapshot.meta.notes=['updated'];
  assert.equal((await read(url,{'if-none-match':tag})).status,304);
  assert.deepEqual((await (await read('market=IN',{'if-none-match':full.headers.get('etag')!})).json()).notes,['updated']);
  assert.equal((await read('market=US&view=rows',{'if-none-match':tag})).status,200);
  snapshot.builtAt='2027-01-02T03:05:00Z';
  assert.equal((await read(url,{'if-none-match':tag})).status,200);
});
