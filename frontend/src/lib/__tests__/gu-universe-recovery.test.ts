import test from 'node:test';
import assert from 'node:assert/strict';
import { getUniverseBundle, type GuServiceDeps } from '../guidance-universe-service';
import { buildUniverse, mergeStored, type GuSeedRow, type GuStoredPoint, type GuStoredDoc } from '../guidance-universe';
import { validGuStored } from '../growth-guidance-ledger';
import { UNIVERSE_LASTGOOD_KEY } from '../guidance-config';

const now = new Date('2027-01-02T03:30:00Z'); // Saturday following the US New Year holiday
const seed: GuSeedRow = {
  company: 'ZZ Recovery Ltd', ticker: 'ZZREC', market: 'IN', metric: 'REVENUE',
  growthLow: 40, growthHigh: 40, growthOrigin: 'STATED', absoluteTarget: null,
  period: 'FY27', periodKind: 'FY', kind: 'MANAGEMENT_GUIDANCE', organic: 'ORGANIC',
  statement: 'Management guides revenue growth of 40% for FY27.', driver: null, mechanisms: [],
  sourceName: 'Q2 call', sourceType: 'Concall', sourceUrl: 'https://example.com/q2', sourceDate: '2026-11-18',
  sourceRank: 7, verification: 'VERIFIED', priorGuidance: [], supersededBy: null, notes: '', ownerListText: null,
};
const stored: GuStoredPoint = {
  market:'US', ticker:'ZZKEEP', company:'ZZ Keep Inc', slot:'US|ZZKEEP|REVENUE|FY26', key:'key',
  metric:'REVENUE', low:42, high:42, open:false, gOrigin:'STATED', abs:null, period:'FY26', pkind:'FY',
  kind:'MANAGEMENT_GUIDANCE', organic:'ORGANIC', verification:'VERIFIED', statement:'We guide FY26 revenue growth of 42%.',
  src:{name:'Company filing',type:'SEC',date:'2026-11-22',url:'https://example.com/file',rank:9},
  priors:[], origin:'LEDGER', display:'+42%',
};
const healthy: NonNullable<GuServiceDeps['getLive']> = async () => ({all:[],ledger:null,scan:{complete:true,note:'ok',sources:[],lastScanAt:now.toISOString()}});
function service(){
  const store = new Map<string, unknown>();
  const writes:string[] = [];
  const deps:GuServiceDeps = {
    now:()=>now,seed:{rows:[seed]},getLive:healthy,useMemory:false,
    readStored:async m=>m==='US'?mergeStored(null,[stored],now).doc:null,
    writeStored:async m=>{writes.push(m);return true;},
    kvGet:async k=>store.get(k)??null,
    kvSet:async(k,v)=>{writes.push(k);store.set(k,structuredClone(v));},
  };
  return {store,writes,run:(partial:GuServiceDeps={})=>getUniverseBundle(0,true,{...deps,...partial})};
}

test('the first confirmed read may create a ledger and a later successful read resumes writes',async()=>{
  const {run,writes}=service();
  const first=await run({readStored:async()=>null});
  assert.equal(first.servedFrom,'live');assert.deepEqual(writes,['IN','US',UNIVERSE_LASTGOOD_KEY]);
  writes.length=0;
  const bad=await run({readStored:async()=>{throw new Error('unavailable');}});
  assert.equal(bad.servedFrom,'last_good');assert.deepEqual(writes,[]);
  assert.equal((await run()).servedFrom,'live');assert.deepEqual(writes,['IN','US',UNIVERSE_LASTGOOD_KEY]);
});

test('one timed-out market cannot erase another market or the last complete bundle',async()=>{
  const {run,writes,store}=service();
  const first=await run();
  assert.ok(first.build.records.some(r=>r.record.ticker==='ZZKEEP'));
  const before=store.get(UNIVERSE_LASTGOOD_KEY);writes.length=0;
  const b=await run({readStored:async m=>m==='IN'?null:new Promise<null>(()=>{})});
  assert.equal(b.servedFrom,'last_good');
  assert.match(b.liveError||'',/US saved guidance unavailable/);
  assert.deepEqual(b.build.records,first.build.records);
  assert.equal(store.get(UNIVERSE_LASTGOOD_KEY),before);assert.deepEqual(writes,[]);
});

test('partial issuer, malformed stored and unavailable event reads never become a last-good replacement',async()=>{
  const failures:GuServiceDeps[]=[
    {getExtracted:async()=>{throw Error('issuer read failed');}},
    {getEventStatuses:async()=>{throw Error('events unavailable');}},
    {readStored:async()=>({v:2,rows:[]} as unknown as GuStoredDoc)},
    {readStored:async()=>mergeStored(null,[stored],now).doc}, // wrong market for IN
  ];
  for (const failure of failures) {
    const {run,writes,store}=service();await run();writes.length=0;
    const before=store.get(UNIVERSE_LASTGOOD_KEY);
    const recovered=await run(failure);
    assert.equal(recovered.servedFrom,'last_good');assert.ok(recovered.liveError);
    assert.equal(store.get(UNIVERSE_LASTGOOD_KEY),before);assert.deepEqual(writes,[]);
    const degraded=await run({...failure,kvGet:async()=>{throw Error('fallback unavailable');}});
    assert.ok(degraded.build.records.length>0);assert.ok(degraded.liveError);
    assert.deepEqual(degraded.persisted,{IN:false,US:false});assert.deepEqual(writes,[]);
    const empty=await run({...failure,kvGet:async()=>null});
    assert.ok(empty.liveError);assert.deepEqual(writes,[]);
  }
});

test('an incomplete news scan cannot replace complete market or fallback data',async()=>{
  const {run,writes,store}=service();await run();writes.length=0;
  const before=store.get(UNIVERSE_LASTGOOD_KEY);
  await run({getLive:async()=>{throw Error('news cache offline');}});
  await run({getLive:async()=>({all:[],ledger:null,scan:{complete:false,note:'partial',sources:[],lastScanAt:now.toISOString()}})});
  assert.equal(store.get(UNIVERSE_LASTGOOD_KEY),before);assert.deepEqual(writes,[]);
});

test('market-specific stored rows keep reporting lag and respect a company-stated fiscal end',()=>{
  const doc=mergeStored(null,[stored],new Date('2026-12-30')).doc;
  assert.ok(validGuStored(doc,'US'));
  assert.ok(!validGuStored(doc,'IN'));
  assert.equal(mergeStored(doc,[],now).doc.rows.length,1);
  assert.equal(mergeStored(doc,[],new Date('2027-05-01')).doc.rows.length,0);
  const old={...stored,statement:'For the fiscal year ending June 25, 2026.'};
  assert.equal(mergeStored(null,[old],now).doc.rows.length,0);
  const next={...stored,statement:'For the fiscal year ending January 31, 2027.'};
  assert.equal(mergeStored(null,[next],now).doc.rows.length,1);
  const q={...stored,market:'IN' as const,period:'Q3 FY27',pkind:'QUARTER' as const};
  const quarter=mergeStored(null,[q],new Date('2026-12-29')).doc;
  assert.equal(mergeStored(quarter,[],now).doc.rows.length,1);
  assert.equal(mergeStored(quarter,[],new Date('2027-03-01')).doc.rows.length,0);
});

test('future statements cannot replace a known guide before publication in each market',()=>{
  const existing={...seed,sourceDate:'2026-10-01',growthLow:31,growthHigh:31,statement:'Management guides revenue growth of 31% for FY27.'};
  const dated={...stored,primarySourceRead:true,src:{...stored.src,rank:1,date:seed.sourceDate}};
  const at=(d:string)=>buildUniverse([],null,[existing,seed],new Date(d),{stored:[dated]}).defaultRecords??[];
  const previous=at('2026-11-17T17:00:00Z');
  assert.equal(previous.length,1);
  assert.equal(previous[0].points[0].low,31);
  const india=at('2026-11-17T19:00:00Z');
  assert.equal(india.length,1);
  assert.equal(india[0].points[0].low,40);
  assert.equal(at('2026-11-18T16:00:00Z').length,2);
});

test('event reconciliation and the company list share a single extract even when documents arrive later',async()=>{
  const {run,writes}=service();
  const results:import('../guidance-docs-types').GuidanceExtractResult[]=[];
  let reads=0,seen:unknown;
  const bundle=await run({
    getExtracted:async()=>{
      reads++;
      await new Promise(resolve=>setTimeout(resolve,30));
      return {results,actuals:new Map(),coverage:{docs:0,extracted:0,rows:0,lastExtractAt:null}};
    },
    getEventStatuses:async(_date,shared)=>{
      seen=(await shared).results;
      return {statuses:[],source:'shared'};
    },
  });
  assert.equal(reads,1);
  assert.equal(seen,results);
  assert.equal(bundle.servedFrom,'live');
  assert.deepEqual(writes,['IN','US',UNIVERSE_LASTGOOD_KEY]);
  writes.length=0;
  const retry=await run({
    getExtracted:async()=>{throw Error('upstream unavailable')},
    getEventStatuses:async(_date,shared)=>{await shared;return {statuses:[],source:'empty'}},
  });
  assert.equal(retry.servedFrom,'last_good');
  assert.deepEqual(writes,[]);
});
