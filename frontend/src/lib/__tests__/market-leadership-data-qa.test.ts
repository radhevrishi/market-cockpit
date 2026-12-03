import {test} from 'node:test';
import assert from 'node:assert/strict';
import {breadthOf,emergingNames,pickLeaders,runUpOf,type Row} from '../market-leadership/core';
const row=(p:Partial<Row>={}):Row=>({t:'TEST',px:95,mc:20000,avgVol30:2e6,hi52:100,lo52:40,perf1Y:50,perf1M:12,sma21:90,sma50:85,sma200:70,sma50P:84,chg:2,twSt:2,...p});
test('emerging candidates require actual weekly stage 2 and observed relative outperformance',()=>{
 const rs=new Map([['TEST',90]]);
 assert.equal(emergingNames([row()], 'US',rs,new Set(),5).length,1);
 for(const r of [row({twSt:undefined}),row({twSt:1}),row({perf1M:undefined}),row({perf1M:5}),row({hi52:80})])assert.equal(emergingNames([r],'US',rs,new Set(),5).length,0);
 assert.equal(emergingNames([row()],'US',rs,new Set(),null).length,0);
 assert.equal(emergingNames([row()],'US',rs,new Set(['TEST']),5).length,0);
});
test('breadth excludes zero averages and invalid weekly stages from denominators',()=>{
 const b=breadthOf([row(),row({t:'B',sma50:0,sma200:0,twSt:0})],'US');
 assert.equal(b.a50,100);assert.equal(b.a200,100);assert.equal(b.n200,1);assert.equal(b.nStage,1);assert.equal(b.stage2,100);
});
test('extreme run-up requires corroborating 52 week range, but a real large rise is retained',()=>{
 assert.equal(runUpOf(row({px:240,hi52:280.8,lo52:undefined,perf1Y:900})),null);
 assert.equal(runUpOf(row({px:240,hi52:280.8,lo52:30,perf1Y:900})),null);
 assert.ok((runUpOf(row({px:240,hi52:280.8,lo52:23.93,perf1Y:900}))??0)>1000);
 assert.equal(runUpOf(row({px:95,hi52:100,lo52:101})),null);
});
test('leader ranking excludes missing 50 day average rather than classifying an unknown trend',()=>{
 const {leaders}=pickLeaders([row({t:'MISSING',sma50:undefined,perf1Y:100}),row({t:'VALID',perf1Y:100})],'US',new Map(),5);
 assert.deepEqual(leaders.map(l=>l.t),['VALID']);
});
