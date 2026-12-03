import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankIndustries,snapshotBreadth} from '../command-center/market-context';
import type {ScreenRow} from '../screener/types';
const row=(p:Partial<ScreenRow>)=>p as ScreenRow;
test('industry rankings use medians, sufficient coverage and normalized names',()=>{
 const rows=[...Array.from({length:5},(_,i)=>row({ind:i===0?' TECH ':'Tech',perf3M:i===4?1000:10,perf6M:20})),...Array.from({length:5},()=>row({ind:'Energy',perf3M:20,perf6M:30})),row({ind:'Tiny',perf3M:1000,perf6M:1000})];
 const g=rankIndustries(rows);assert.equal(g.get('energy')?.rank,1);assert.equal(g.get('tech')?.rank,2);assert.equal(g.get('tech')?.median3m,10);assert.equal(g.has('tiny'),false);
});
test('breadth uses real moving averages and excludes missing/invalid data from denominators',()=>{
 const r=snapshotBreadth([row({px:100,sma50:90,sma200:110}),row({px:100,sma50:110,sma200:null}),row({px:0,sma50:10,sma200:10})]);
 assert.deepEqual(r.sma50,{known:2,above:1,pct:50});assert.deepEqual(r.sma200,{known:1,above:0,pct:0});
 assert.equal(snapshotBreadth([]).sma200.pct,null);
});
