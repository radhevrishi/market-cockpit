import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dailyShortlist} from '../daily-shortlist';
import type {IntelRow, IntelEvidence} from '../intelligence/rank';

const date='2026-12-30', at=date+'T22:00:00Z';
const make=(ticker='AAA',market:'IN'|'US'='IN',score=50):IntelRow=>({
  ticker,market,score,key:market+':'+ticker,company:ticker,list:'READY',vetoes:[],warnings:[],held:false,
  families:['EARNINGS','MOMENTUM'],familyCount:2,hubs:[],quality:[],excluded:null,watch:false,isNew:true,
  entry:null,rs:80,mc:900,stage:2,industry:null,px:101,chg:0,resultsOn:null,
  evidence:[{family:'EARNINGS',points:18,line:'STRONG Q2',date,url:null,href:null,tool:'Earnings Ops'},
    {family:'MOMENTUM',points:10,line:'RS above 80',date,url:null,href:null,tool:'RS Scanner'}],
});
function run(rows:IntelRow[],ctx:Partial<Parameters<typeof dailyShortlist>[1]>={},stamp=at) {
  return dailyShortlist({rows,at:stamp,sources:[{id:'snap',state:'ok',count:1,note:null,asOf:date,label:'Prices'}]},{
    scope:'BOTH',held:new Set(),unavailable:false,latest:new Map(),calls:new Map(),now:new Date(date+'T22:30:00Z'),
    tech:new Map(rows.map(r=>[r.key,{px:101,ema21:100}])),partial:false,...ctx,
  });
}
test('ranks the whole universe, capped globally, scoped and stable on a tie',()=>{
  const rows=['DDD','CCC','AAA','BBB'].map(s=>make(s)); rows.push(make('AAA','US',62));
  for (const list of [rows,[...rows].reverse()]) {
    const r=run(list);
    assert.deepEqual(r.picks.map(p=>p.row.key),['US:AAA','IN:AAA','IN:BBB']);
    assert.equal(r.eligible,5);
    assert.equal(run(list,{scope:'US'}).picks.length,1);
  }
  assert.equal(run([make(),make()]).picks.length,1);
  assert.equal(run([make()],{held:new Set(['IN:AAA'])}).picks.length,0);
});
test('a veto cannot be bypassed and a weak revision, extension or fresh poor result stays out',()=>{
  for (const diff of [{held:true},{vetoes:['cut']},{list:'REJECTED' as const},{warnings:['auditor resignation']}]){
    assert.equal(run([make(),{...make(),...diff}]).eligible,0);
  }
  assert.equal(run([make()],{latest:new Map([['AAA',{tier:'WEAK',filing_date:date}]])}).eligible,0);
  assert.equal(run([make()],{tech:new Map([['IN:AAA',{px:110,ema21:100}]])}).eligible,0);
  const a=make();a.evidence[0]={...a.evidence[0],family:'GUIDANCE',points:12,line:'guidance raise'};
  assert.equal(run([a]).eligible,0);
  a.evidence[0]={...a.evidence[0],points:20,line:'verified guidance raise — EBITDA'};
  assert.equal(run([a]).eligible,1);
});
test('one filing, several charts, synthetic score and soft orders do not count as separate catalysts',()=>{
  const a=make();
  for(const family of ['GUIDANCE','EARNINGS','RADAR','EVENT','SCREEN']){
    assert.equal(run([{...a,evidence:[a.evidence[0],{...a.evidence[1],family} as IntelEvidence]}]).eligible,0);
  }
  for(const e of [{family:'RADAR',tool:'Next PGEL'},{family:'SETUP'},{family:'EVENT',line:'MoU signed'},{date:'2027-01-02'},{date:'2026-12-01'},{date:null}]){
    assert.equal(run([{...a,evidence:[{...a.evidence[0],...e} as IntelEvidence,a.evidence[1]]}]).eligible,0);
  }
});
test('outage, stale, pending, missing price, holiday and genuine zero are distinct',()=>{
  assert.equal(run([],{},'2026-12-18T10:00:00Z').status,'stale');
  assert.equal(run([],{},'2026-12-31T22:00:00Z').status,'unavailable');
  assert.equal(run([],{held:null}).status,'loading');
  assert.equal(run([],{unavailable:true}).status,'unavailable');
  assert.equal(run([]).status,'ready');
  assert.equal(run([make()],{tech:new Map()}).missingTech,1);
  assert.equal(run([make('X','US')],{scope:'US',now:new Date('2027-01-03T22:00:00Z')},'2026-12-31T22:00:00Z').eligible,1);
});
test('financial guardrails, per-share hurdle and missing values',()=>{
  const rank=(fields:object)=>run([make()],{tech:new Map([['IN:AAA',{px:101,ema21:100,...fields}]])});
  assert.equal(rank({fsc:38}).eligible,0);
  assert.equal(rank({plg:3}).eligible,0);
  assert.equal(rank({fsc:90,fscH:[date,29,60,null]}).eligible,0);
  assert.match(rank({pe:20}).picks[0].hurdle!,/38.0%/);
  assert.match(rank({fcfmT:-9}).picks[0].risk,/Negative/);
  assert.match(rank({}).picks[0].figures,/P\/E unavailable/);
});
