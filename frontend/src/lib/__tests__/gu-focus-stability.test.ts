import test from 'node:test';
import assert from 'node:assert/strict';
import {settleLevels} from '../../components/SnapshotTrendFilter';
import {UniverseStore,universeStatusLine,type GuUniverseExt} from '../../components/guidance-upgrades/useGuUniverse';
import {focusCounts} from '../gu-focus-counts';
import {buildFocusList,type FocusRow} from '../gu-focus';
import {focusHold} from '../gu-focus-evidence';
import {AI_CHECK_STORE_CAP,mergeStore,noDocResult,type AiCheckResult} from '../gu-ai-check';
import {loadSeedRows,buildUniverse,selectHighGrowthGroups} from '../guidance-universe';
import seed from '../../data/growth-guidance-seed.json';
const now=new Date('2027-01-02T03:00:00Z');
const fake=(builtAt:string,servedFrom='live')=>({builtAt,servedFrom,records:[],summary:{india:{},usa:{},all:{}}}) as unknown as GuUniverseExt;
test('a late cached read cannot overwrite a forced update, concurrent retries share one call',async()=>{
  let finish!:(r:{data:GuUniverseExt;ageMs:number})=>void;
  const old=new Promise<{data:GuUniverseExt;ageMs:number}>(yes=>{finish=yes});
  const fresh=fake('2027-01-01');
  const store=new UniverseStore({readCache:()=>old,fetch:async()=>fresh,writeCache:()=>{}});
  const one=store.ensure('one');
  await Promise.all([store.ensure('one',true),store.ensure('one',true)]);
  finish({data:fake('2026-12-01'),ageMs:1});await one;
  assert.equal(store.networkCalls,1);assert.equal(store.get('one').data,fresh);
});
test('a delayed response or seed-only fallback cannot replace a more complete recent reading',async()=>{
  const fresh=fake('2027-01-01');
  const queue=[fresh,fake('2026-12-31'),fake('2027-01-02','seed')];
  let writes=0;
  const store=new UniverseStore({readCache:async()=>null,fetch:async()=>queue.shift()!,writeCache:()=>writes++});
  for(let i=0;i<3;i++){await store.ensure('x',true);assert.equal(store.view('x').data,fresh);}
  assert.equal(writes,1);assert.ok(store.view('x').refreshError);
  const state={...store.view('x'),data:fake('2027-01-01','last_good'),refreshError:null};
  assert.match(universeStatusLine(state,()=> 'earlier')!.text,/last complete.*earlier/);
});
test('market failure retains only that session, including weekends and US holidays',()=>{
  const cache=new Map();
  const response=(market:string,session:string)=>({status:'fulfilled' as const,value:{market:market as 'IN'|'US',at:session,session,levels:[]}});
  const down={status:'rejected' as const,reason:'timeout'};
  assert.equal(settleLevels(['IN','US'],[response('IN','2027-01-01'),response('US','2026-12-31')],cache,now).sets.length,2);
  const saved=settleLevels(['IN','US'],[down,response('US','2026-12-30')],cache,now);
  assert.deepEqual(saved.saved,['IN','US']);assert.equal(saved.sets.length,2);
  const next=settleLevels(['IN','US'],[down,down],cache,new Date('2027-01-04T11:00:00Z'));
  assert.deepEqual(next.failed,['IN']);assert.deepEqual(next.saved,['US']);
});
test('Focus accounts for filters in order and counts one issuer once across tables and markets',()=>{
  const candidates=['A','B','C','D','E','F'].map((key,i)=>({key,market:i===5?'US':'IN',size:i<2?'LARGE':'SMALL_MID'} as FocusRow));
  const result=focusCounts([...candidates,candidates[3]],'IN',r=>r.key!=='A',true,[candidates[3]],[candidates[4]],()=> 'cause');
  assert.deepEqual(result.hidden.map(h=>h.gate),['price','size','list']);
  assert.deepEqual([result.total,result.afterPrice,result.afterSize,result.matching],[5,4,3,2]);
});
const target={market:'IN' as const,ticker:'MTARTECH',company:'MTAR Technologies'};
const record:AiCheckResult={...noDocResult(target,'new',now,''),decision:'ADD',quoteFound:true,
  doc:{filedAt:'2026-11-06',url:'https://nsearchives.nseindia.in/corporate/MTARTECH_06112026175100_Transcript_sw.pdf',title:null,kind:'TRANSCRIPT',via:'stored'},
  metric:'REVENUE',growthLow:80,growthHigh:80,growthHow:'STATED',period:'FY27',quote:'I would like to reiterate our confidence in achieving the guidance given earlier at 80% revenue growth for the current fiscal year with an EBITDA margin of 24% plus-minus 100 basis points'};
test('explicit revenue reiteration survives mixed clauses without promoting margin, aspirations or expired guidance',()=>{
  assert.equal(focusHold(record,now),null);
  for(const quote of ['We would like to reach 80% revenue growth','We target a margin of 80%','Can we expect 80% revenue growth?'])
    assert.ok(focusHold({...record,quote},now));
  assert.ok(focusHold(record,new Date('2027-04-02')));
});
test('failed lookups cannot evict current targets. Confirmed changes can replace them',()=>{
  let saved=mergeStore(null,[record],now);
  const miss=noDocResult(target,'names',now,'timeout');
  const batch=Array.from({length:AI_CHECK_STORE_CAP},(_,i)=>({...miss,key:'x'+i,checkedAt:'2027-01-03'}));
  saved=mergeStore(saved,[miss,...batch],now);
  assert.equal(Object.keys(saved.results).length,AI_CHECK_STORE_CAP);
  assert.equal(saved.results[record.key].decision,'ADD');
  saved=mergeStore(saved,[{...record,decision:'NOT_FOCUS',growthLow:21,growthHigh:21,checkedAt:'2027-01-04'}],now);
  assert.equal(saved.results[record.key].decision,'NOT_FOCUS');
});
test('INDSWFTLAB reiteration is an open FY27 revenue floor, never a raise or an FY30 PAT target',()=>{
  const src=loadSeedRows(seed).rows.filter(r=>r.ticker==='INDSWFTLAB');
  const at=(d:Date)=>buildFocusList(selectHighGrowthGroups(buildUniverse([],[],src,d).records),[],d);
  const rows=at(now);
  assert.equal(rows.length,1);
  assert.equal(rows[0].growthLow,50);assert.equal(rows[0].growthOpen,true);
  assert.equal(rows[0].growthPeriod,'FY27');assert.equal(rows[0].growthMetric,'REVENUE');assert.equal(rows[0].raised,null);
  assert.match(rows[0].growthSourceUrl!,/#page=4$/);
  assert.equal(at(new Date('2026-10-01')).length,0);
  assert.equal(at(new Date('2027-07-01')).length,0);
});
