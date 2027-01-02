import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GET} from '../../app/api/v1/results-trend/route';
import {adrBatch,adrReading,readAdrBatch,adrSession} from '../screener/adr-snapshot';
import {adrPctOf,closedFigures} from '../screener/tech';
import {adrPct,headerStats} from '../chart-math';
import {adrBand,adrTitle} from '../adr';
import {_setSnapshotReaderForTests} from '../screener/snapshot-cache';
import type {ScreenRow} from '../screener/types';

const us='2026-12-31',day=86400000;
const bars=Array.from({length:20},(_,i)=>({t:Date.parse(us)+(i-19)*day,h:i%2?54:101,l:i%2?50:100,c:51,o:50,v:1000}));
const highs=bars.map(x=>x.h),lows=bars.map(x=>x.l);
const row=(t:string,adrP:number|null,other:Partial<ScreenRow>={})=>({t,adrP,sesD:Date.parse(us)/day,scanAt:us,...other} as ScreenRow);
test('ADR is an equally weighted mean of twenty daily percentages in both engines',()=>{
  const expected=(1+8)/2;
  for(const result of [adrPct(bars),adrPctOf(highs,lows),headerStats(bars,us).adrPct]){
    assert.ok(result!=null&&Math.abs(result-expected)<1e-8);
  }
  assert.equal(adrPctOf(lows,lows),0);
  assert.equal(adrPctOf(highs.slice(1),lows.slice(1)),null);
  assert.equal(adrPctOf(highs,lows.concat(1)),null);
  assert.equal(adrPct(bars.slice(1)),null);
  for(const n of [0,-5,2.1,NaN])assert.equal(adrPctOf(highs,lows,n),null);
  for(const [h,l] of [[100,0],[1,2],[Infinity,1],[1,NaN],[NaN,1],[0,0],[Number.MAX_VALUE,Number.MIN_VALUE]]){
    assert.equal(adrPctOf([h,...highs.slice(1)],[l,...lows.slice(1)]),null);
    assert.equal(adrPct([{...bars[0],h,l},...bars.slice(1)]),null);
  }
  assert.equal(adrPct([bars[1],...bars.slice(1)]),null);
  assert.equal(adrPct([{...bars[0],h:NaN},...bars]),adrPct(bars));
});
test('intraday and quote-only US cc keep the same completed session as the chart header',()=>{
  const live={...bars[19],t:Date.parse('2027-01-04'),c:190,h:195};
  const all=[...bars,live];
  const cc=closedFigures({d:all.map(b=>new Date(b.t).toISOString().slice(0,10)),o:all.map(b=>b.o),l:all.map(b=>b.l),
    h:all.map(b=>b.h),c:all.map(b=>b.c),v:all.map(b=>b.v)});
  const base=row('AAA',18,{cc:cc!,scanAt:'2027-01-04',scanLive:{asOf:'2027-01-04'} as ScreenRow['scanLive']});
  assert.equal(adrReading(base,'US',us).value,4.5);
  assert.equal(adrReading({...base,cc:undefined},'US',us).status,'unknown');
  assert.equal(adrReading(row('AAA',4.5,{cc:{px:102,chg:null}}),'US',us).value,4.5);
  assert.equal(adrReading(row('AAA',4.5,{pxConflict:1}),'US',us).status,'unknown');
  assert.ok(Math.abs(headerStats(all,us).adrPct!-4.5)<1e-8);
  assert.equal(headerStats(all,us).last,190);
  assert.equal(headerStats(bars,'2027-01-04').adrPct,null);
  assert.equal(adrReading(base,'US','2027-01-04').status,'stale');
});
test('compact ADR data rejects a stale or ambiguous listing, missing values, BSE, mismatched market and malformed entries',()=>{
  const session='2027-01-01',at='2027-01-02T01:00:00Z';
  const current=(t:string,n:number|null,fields:Partial<ScreenRow>={})=>row(t,n,{sesD:Date.parse(session)/day,scanAt:session,...fields});
  const data=adrBatch('IN',at,session,[current('AAA',5),current('FLAT',0),current('AAA2',null),row('OLD',3),
    current('BSE',4,{exch:['BSE']}),current('511110',7),current('DUP',3),current('DUP',6),current('INVALID',-1)]);
  assert.deepEqual(data.rows,[['AAA',5],['FLAT',0],['OLD',null,us]]);
  const parsed=readAdrBatch(data,'IN',session);
  assert.equal(parsed?.values.get('FLAT')?.value,0);
  assert.equal(parsed?.values.get('OLD')?.status,'stale');
  assert.equal(parsed?.values.get('OLD')?.value,null);
  assert.equal(readAdrBatch(data,'US',session),null);
  assert.equal(readAdrBatch(data,'IN','2027-01-04'),null);
  assert.equal(readAdrBatch({...data,rows:[['AAA',3],['AAA',5]]},'IN',session),null);
  assert.equal(readAdrBatch({...data,rows:[['OLD',null,session]]},'IN',session),null);
});
test('ADR preference boundaries and unavailable values are explicit',()=>{
  for(const n of [3,5,7])assert.equal(adrBand(n),'Preferred range');
  for(const n of [0,2.99,7.01,10])assert.equal(adrBand(n),'');
  assert.equal(adrBand(10.01),'Elevated');
  assert.match(adrTitle(4.5,us),/2026-12-31/);
  assert.match(adrTitle(null,us,'stale'),/Stale/);
  assert.match(adrTitle(null),/Unavailable/);
  assert.ok(!adrTitle(null).includes('0.00%'));
});
test('thin route reads only the stored market snapshot and returns 204 while unchanged',async()=>{
  const builtAt=new Date().toISOString(),session=adrSession('IN');
  const rows=[row('AAA',4,{sesD:Date.parse(session)/day,scanAt:session})];
  _setSnapshotReaderForTests({builtAt:async()=>builtAt,full:async market=>market==='IN'?{market,builtAt,rows,meta:{}}:null});
  const get=(qs:string)=>GET(new Request('https://localhost/api/v1/results-trend?'+qs));
  try{
    const response=await get('market=IN&adr=1');
    assert.deepEqual(await response.json(),{market:'IN',at:builtAt,session,rows:[['AAA',4]]});
    assert.equal((await get('market=IN&adr=1&since='+builtAt+'&session='+session)).status,204);
    assert.equal((await get('market=US&adr=1')).status,503);
    assert.equal((await get('market=ALL&adr=1')).status,400);
    assert.equal((await get('market=IN&adr=1&levels=1')).status,400);
  }finally{_setSnapshotReaderForTests(null);}
});
