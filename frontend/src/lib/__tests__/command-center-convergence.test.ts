import {test} from 'node:test';
import assert from 'node:assert/strict';
import {entryWindow,qualifies,screenFamily,rankConvergence,collectEvidence,type ScreenHit} from '../command-center/convergence';
import type {ScreenRow} from '../screener/types';
import type {CcCtx} from '../command-center/screens';
const row=(p:Partial<ScreenRow>)=>p as ScreenRow;
const ctx:CcCtx={market:'US',now:new Date('2026-12-03T20:00:00Z'),smallMid:true,liquidOnly:false,sessionDone:1};
const base=row({hi52:104,rslG:-2,sata:8,t:'GOOD',px:105,scanPx:105,sma50:100,sma200:80,ema200:80,atrP:3,adrP:4,mc:1000,avgVol10:2e6,twSt:2,twH:2,twWk:5,ttOk:1,rsR:95,rslD:0,accR:5,ppD:0,wt3:3,sqzF:1,dvx:1,revQYoY:30,epsQYoY:35,opmTTM:20,roceTTM:20,de:0.1});
const hits:ScreenHit[]=[{id:'rs-stage2',name:'RS',family:'Trend'},{id:'trend-template',name:'Trend',family:'Trend'},{id:'pocket-pivot',name:'Pivot',family:'Demand'},{id:'tight',name:'Tight',family:'Setup'}];
test('entry gates use actual price distance and ATR, not stale stored x50A',()=>{
 assert.equal(entryWindow(base)?.ok,true);
 assert.equal(entryWindow(base,109)?.ok,false);
 assert.equal(entryWindow({...base,atrP:1},105)?.ok,false);
 assert.equal(entryWindow({...base,adrP:null}),null);
 assert.equal(entryWindow(base,99)?.ok,false);
 assert.equal(entryWindow({...base,adrP:20,atrP:20},113)?.ok,false);
});
test('strict stage, liquidity, negative distribution and conflict gates',()=>{
 assert.equal(qualifies(base,ctx,hits),true);
 const failures: Partial<ScreenRow>[]=[{twSt:null},{twSt:3},{twH:0},{distWarn:1},{pxConflict:1},{avgVol10:10}];
 for(const p of failures)assert.equal(qualifies({...base,...p},ctx,hits),false);
 const ipo={...base,ema200:null,sma200:null,twSt:null,ipoD:Math.floor(ctx.now.getTime()/86400000)-100};
 assert.equal(qualifies(ipo,ctx,hits),false);
 assert.equal(qualifies(ipo,ctx,[...hits,{id:'ipo-leaders',name:'IPO',family:'IPO'}]),true);
});
test('screen families prevent clones and short/blank screens from inflating votes',()=>{
 assert.equal(screenFamily('us-super-scalers-full'),screenFamily('us-super-scalers'));
 assert.equal(screenFamily('in-liquidity-leaders'),'Trend');
 assert.equal(screenFamily('us-stage-short'),null);
 assert.equal(screenFamily('in-reject'),null);
 assert.equal(screenFamily('us-overall'),null);
 const ev=collectEvidence([base],ctx,[{id:'empty',name:'empty',market:'US',filters:[]}],ctx.now.toISOString());
 assert.ok(!ev.hits.get(base.t)?.some(h=>h.id==='ss:empty'));
});
test('fresh quote outside entry band removes candidate; duplicate family does not increase score',()=>{
 const ev={hits:new Map([[base.t,hits]]),scanned:40};
 const a=rankConvergence([base],ctx,ev);
 assert.equal(a.length,1);
 assert.equal(a[0].families.length,3);
 const extra={...ev,hits:new Map([[base.t,[...hits,{id:'duplicate',name:'Clone',family:'Trend' as const}]]])};
 assert.equal(rankConvergence([base],ctx,extra)[0].score,a[0].score);
 assert.equal(rankConvergence([base],ctx,ev,{'US:GOOD':{last:125,chgPct:20}}).length,0);
});
