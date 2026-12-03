import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeHistory,captureDay,type ScoreDay} from '../command-center/score-history';
import {isTradingDay,addDays} from '../exchange-calendar';
import type {ScreenRow} from '../screener/types';
const dates:string[]=[];for(let d='2026-09-01';dates.length<65;d=addDays(d,1))if(isTradingDay('US',d))dates.push(d);
const data:ScoreDay[]=dates.map((date,i)=>({date,observedAt:date+'T22:00:00Z',universe:i?1:2,points:i?[['A',80,1.01]]:[['A',80,null],['DELISTED',80,null]]}));
const now=new Date(dates.at(-1)!+'T23:00:00Z');
test('mature outcomes require every exchange session, missing and delisted cohorts retained',()=>{
 const r=summarizeHistory('US',data,now),a=r.outcomes.find(x=>x.grade==='A'&&x.horizon===60)!;
 assert.equal(a.matured,6);assert.equal(a.known,5);assert.equal(a.missing,1);assert.equal(a.pending,60);
 assert.ok(Math.abs(a.mean!-(Math.pow(1.01,60)-1)*100)<1e-8);
 const g=summarizeHistory('US',data.filter((_,i)=>i!==3),now).outcomes.find(x=>x.grade==='A'&&x.horizon===60)!;
 assert.equal(g.missing,4);assert.equal(g.known,1);
});
test('capture requires actual same-session completed price; no historical reconstruction',()=>{
 const date='2026-11-30',r={t:'TEST',px:105,scanPx:105,scanAt:date,scan:{session:'completed',asOf:date},sma50:100,sma200:80,rsR:90} as ScreenRow;
 const previous=()=>({prevD:'2026-11-27',prevClose:100});
 assert.equal(captureDay('US',[r],previous,new Date(date+'T15:00:00Z')),null);
 assert.equal(captureDay('US',[r],previous,new Date('2026-12-01T22:00:00Z')),null);
 const day=captureDay('US',[r],previous,new Date(date+'T22:00:00Z'));
 assert.equal(day?.date,date);assert.equal(day?.points[0][2],1.05);
 assert.equal(captureDay('US',[r],()=>({prevD:'2026-11-25',prevClose:100}),new Date(date+'T22:00:00Z'))?.points[0][2],null);
});
