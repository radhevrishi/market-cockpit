import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GET} from '../../app/api/v1/results-trend/route';
import {stageWeek,weeklyStages,stageSymbol,parseStageBatch} from '../screener/stage-two';
import {_setSnapshotReaderForTests} from '../screener/snapshot-cache';
import type {ScreenRow} from '../screener/types';

const at='2027-01-02T03:30:00Z',now=Date.parse(at),sesD=Date.parse('2027-01-01')/86400000;
const row=(t:string,twSt?:number,patch:Partial<ScreenRow>={})=>({t,twSt,sesD,...patch} as ScreenRow);
test('weekly Stage 2 includes newly confirmed names without price tests, excludes legacy and provisional Stage 2A',()=>{
  const batch=weeklyStages('IN',at,[
    row('NEW',2,{twWk:1,stage:4,px:10,ema200:20}),row('OLD',2,{twWk:30}),row('BASE',1,{stage:2,sesC:120,sma50:100}),
    row('TOP',3),row('FALLING',4),row('NA',undefined,{stage:2}),row('BAD',5),row('BSE',2,{exch:['BSE']}),
    row('DUP',2),row('dup',2),row('STALLED',2,{sesD:sesD-1}),row('FUTURE',2,{sesD:sesD+5}),
  ],now)!;
  assert.deepEqual(batch.rows,[['NEW',2],['OLD',2],['BASE',1],['TOP',3],['FALLING',4]]);
  assert.equal(batch.unknown,7);
  const parsed=parseStageBatch(batch,'IN',now)!;
  assert.deepEqual([...parsed.map.values()],['pass','pass','other','other','other']);
  assert.equal(parseStageBatch(batch,'US',now),null);
  assert.equal(parseStageBatch({...batch,rows:[...batch.rows,['NEW',1]]},'IN',now),null);
  assert.equal(parseStageBatch({...batch,rows:[['ZERO',0]]},'IN',now),null);
  assert.equal(parseStageBatch(batch,'IN',now+7*86400000),null);
});
test('exchange week freshness handles US holiday, India intraday and stale snapshots',()=>{
  assert.equal(stageWeek('US',now).week,'2026-12-31');
  assert.equal(stageWeek('IN',now).week,'2027-01-01');
  assert.equal(stageWeek('IN',Date.parse('2027-01-08T09:30:00Z')).week,'2027-01-01');
  assert.equal(stageWeek('IN',Date.parse('2027-01-08T10:01:00Z')).week,'2027-01-08');
  assert.equal(weeklyStages('IN',at,[row('AAA',2)],now+7*86400000),null);
  assert.equal(weeklyStages('IN',at,[row('AAA')],now),null);
  assert.equal(weeklyStages('IN',at,[row('AAA',1)],now)?.rows.length,1);
});
test('ticker matching cannot cross markets, exchanges or share classes',()=>{
  assert.equal(stageSymbol(' nse:abc.ns ','IN'),'ABC');
  assert.equal(stageSymbol('NASDAQ:abc','US'),'ABC');
  assert.equal(stageSymbol('BRK.B','US'),'BRK.B');
  for(const s of ['BSE:ABC','ABC.BO','NASDAQ:ABC','512345'])assert.equal(stageSymbol(s,'IN'),'');
  assert.equal(stageSymbol('ABC','IN','BSE'),'');
  assert.equal(stageSymbol('ABC.NS','US'),'');
});
test('stage API reads only the stored weekly stage and handles unchanged and unavailable snapshots',async()=>{
  const builtAt=new Date().toISOString(),week=stageWeek('IN',Date.now()).week;
  const rows=[row('AAA',2,{sesD:Date.parse(week)/86400000})];
  _setSnapshotReaderForTests({builtAt:async()=>builtAt,full:async market=>market==='IN'?{market,builtAt,rows,meta:{}}:null});
  const get=(qs:string)=>GET(new Request('https://localhost/api/v1/results-trend?'+qs));
  try {
    const response=await get('market=IN&stage=2');
    assert.deepEqual(await response.json(),{market:'IN',at:builtAt,week,rows:[['AAA',2]],unknown:0});
    assert.equal((await get('market=IN&stage=2&since='+builtAt+'&week='+week)).status,204);
    assert.equal((await get('market=US&stage=2')).status,503);
    assert.equal((await get('market=ALL&stage=2')).status,400);
    assert.equal((await get('market=IN&stage=1')).status,400);
  } finally { _setSnapshotReaderForTests(null); }
});
