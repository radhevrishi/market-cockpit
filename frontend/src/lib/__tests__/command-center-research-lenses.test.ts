import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchSnapshot,runResearchLens,lensMatches,supportEvidence} from '../command-center/research-lenses';
import {matchesPreset} from '../rs-scanner/core';
import {cheatSetup} from '../cheat-entry-setup';
import type {ScreenRow} from '../screener/types';
import type {CcCtx} from '../command-center/screens';
const ctx:CcCtx={market:'US',now:new Date('2026-12-03T22:00:00Z'),smallMid:false,liquidOnly:false,sessionDone:1};
const row=(p:Partial<ScreenRow>)=>p as ScreenRow;
const rows=Array.from({length:30},(_,i)=>row({t:'T'+i,ind:'Tech',px:101,sma50:100,sma200:80,twSt:2,hi52:110,rslD:1,rslG:-1,perf3M:i,perf6M:i,perf1Y:i,rsS5:i,rsS20:i,avgVol10:2e6}));
test('integrated RS lens uses the same market ranks and preset rules as the standalone scanner',()=>{
 const r=researchSnapshot(rows,'US','2026-12-03T22:00:00Z');
 const expected=r.scan.rows.filter(x=>matchesPreset(x,'rs80-high-s2')).map(x=>x.t);
 assert.deepEqual(runResearchLens(rows,'rs:rs80-high-s2',ctx,r).map(x=>x.t),expected);
 assert.equal(r.byTicker.get('T29')?.rs,99);
});
test('support lens shares support calculation and excludes broken trend or extended price',()=>{
 const x=rows[0];assert.deepEqual(supportEvidence(x),cheatSetup(x.px,x.sma50,x.sma200));
 assert.equal(lensMatches(x,'support:50',ctx),true);
 assert.equal(lensMatches({...x,px:80},'support:200',ctx),true);
 assert.equal(lensMatches({...x,px:120},'support:50',ctx),false);
 assert.equal(lensMatches({...x,twSt:4},'support:50',ctx),false);
});
test('RS history only accepted for matching market and snapshot',()=>{
 const r=researchSnapshot(rows,'US','2026-12-03T22:00:00Z');
 const other={...r.scan,market:'IN' as const,rows:[]};
 assert.equal(researchSnapshot(rows,'US',r.scan.builtAt,other).scan.rows.length,30);
});

test('missing or invalid RS-line high evidence cannot qualify as a new high',()=>{
 const sample=row({t:'MISSING',px:90,hi52:100,perf3M:20,perf6M:30,rslD:1,rslG:null,twSt:2});
 const r=researchSnapshot([sample],'US',null).scan.rows[0];
 assert.equal(r.rslLead,null);assert.equal(matchesPreset(r,'rsl-lead'),false);assert.equal(matchesPreset(r,'rsl-new'),false);
 const invalid=researchSnapshot([{...sample,rslD:-1,rslG:0}],'US',null).scan.rows[0];
 assert.equal(matchesPreset(invalid,'rsl-new'),false);
 const valid=researchSnapshot([{...sample,rslG:-1}],'US',null).scan.rows[0];
 assert.equal(matchesPreset(valid,'rsl-new'),true);assert.equal(matchesPreset(valid,'rsl-lead'),true);
});
test('200DMA evaluates the selected line independently across the full support band',()=>{
 const base={...rows[0],sma200:100};
 for(const px of [96.99,97,98,100,101,104,105,105.01]){
  for(const sma50 of [80,98,100,102,120]){
   const r={...base,px,sma50};
   const old=cheatSetup(px,sma50,100);
   assert.equal(lensMatches(r,'support:50',ctx),old?.setup==='AT_50');
   const expected=px>=97&&px<=105;
   assert.equal(lensMatches(r,'support:200',ctx),expected);
   if(expected){
    const evidence=supportEvidence(r,'support:200')!;
    assert.equal(evidence.stopMa,'200DMA');assert.equal(evidence.pivotD,px-100);
    assert.equal(evidence.riskPct,Math.max(0.3,(px-98)/px*100));
   }
  }
 }
 for(const bad of [{pxConflict:1},{twSt:3},{stage:4},{distWarn:1},{sma200:null},{sma200:NaN}]){
  assert.equal(lensMatches({...base,...bad} as ScreenRow,'support:200',ctx),false);
 }
});
test('fractional prices at inclusive 200DMA limits survive floating point rounding',()=>{
 for (const [px,sma200,gap] of [[106.26,101.20,5],[97.97,101,-3]]) {
  const x={...rows[0],px,sma200};
  assert.equal(supportEvidence(x,'support:200')?.pivotD,gap);
  assert.equal(lensMatches({...x,px:px+Math.sign(gap)*0.00001},'support:200',ctx),false);
 }
});
