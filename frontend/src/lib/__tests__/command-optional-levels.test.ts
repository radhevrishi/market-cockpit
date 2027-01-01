import {test} from 'node:test';
import assert from 'node:assert/strict';
import {type CcCtx,type CcScreen,poolForLive,runCc} from '../command-center/screens';
import {ccSteps} from '../command-center/why-cc';
import {matchLevel,type LevelRow} from '../screener/trend-levels';
import {boardQuery,parseBoard} from '../guidance-board/view';
import type {ScreenRow} from '../screener/types';

test('alternative allows a recent IPO and a stock above VWAP below 200 in the source pool and final results',()=>{
 const level:LevelRow[]=[['SHORT',101,null,100,105],['BELOW',90,110,null,89],['LONG',103,102,null,null],
   ['MISSING',20,null,null,null],['EQUAL',100,100,null,100],['WEAK',30,29,null,null]];
 const rows=level.map(([t,px,ema200,ema50])=>({t,px,ema200,ema50}) as ScreenRow);
 const ctx:CcCtx={market:'IN',sessionDone:1,smallMid:false,liquidOnly:false,now:new Date()};
 const screen:CcScreen={id:'test',live:true,num:'1',sortKey:'px',name:'test',plain:'Price check',test:r=>r.px!>40};
 const pass=new Set(level.filter(row=>matchLevel(row).pass).map(r=>r[0]));
 const alt={...ctx,pricePass:(t:string)=>pass.has(t)};
 const symbols=(items:ScreenRow[])=>items.map(r=>r.t).sort();
 assert.deepEqual(symbols(runCc(rows,screen,ctx)),['LONG']);
 for(const run of [runCc,poolForLive])assert.deepEqual(symbols(run(rows,screen,alt)),['BELOW','LONG','SHORT']);
 assert.ok(!ccSteps(rows[1],screen,alt).some(x=>x.label.includes('200-day line')));
});
test('shared Guidance views round-trip the price filter and keep old links unchanged',()=>{
 const a=parseBoard(new URLSearchParams('market=IN&kind=RAISE'));
 assert.ok(!a.f.levels);assert.ok(!boardQuery(a).includes('levels'));
 const b={...a,f:{...a.f,levels:true}};
 assert.deepEqual(parseBoard(new URLSearchParams(boardQuery(b))),b);
 const off={...a,f:{...a.f,levels:false}};
 assert.deepEqual(parseBoard(new URLSearchParams(boardQuery(off))),off);
 assert.equal(parseBoard(new URLSearchParams('levels=mistyped')).f.levels,undefined);
});
