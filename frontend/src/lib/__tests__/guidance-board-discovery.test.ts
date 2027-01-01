import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boardCsv, boardQuery, boardSummary, columns, filterRows, GB_DEFAULT, parseBoard, SCREENS, sortBoard,
  startView, type GbFilter, type Screen,
} from '../guidance-board/view';
import type { GbRow } from '../guidance-board/types';

const ctx={now:'2027-01-01T12:00:00Z',held:new Set(['IN:A']),watch:new Set(['US:A']),seenAt:'2026-12-29T10:00:00Z'};
const row=(t:string,extra:Partial<GbRow>={}):GbRow=>({
  id:t,t,n:'Acme '+t,k:'RAISE',d:'2026-12-31',first:'2026-12-31T12:00:00Z',m:'IN',head:0,mc:1200,sec:'Energy',
  ch:[{name:'Sales',per:'FY27',m:'REVENUE',b:[900,1100],a:[1150,1250],d:20,pct:false,cur:'₹',u:'Cr'}],
  px:{pre:100,last:98},delivery:{n:4,periods:4,score:75},research:{cash:1.2,stalePrice:false,growth:50,revision:20,marginBps:10,score:66,known:75,confidence:'Moderate',
    dual:true,limited:true,afterCut:true,momentum:true,reasonable:true,streak:2,pe:13,reaction:0},
  src:{u:'https://example.test/filing'},...extra,
} as GbRow);
const patch=(t:string,research:Partial<NonNullable<GbRow['research']>>)=>row(t,{research:{...row(t).research!,...research}});
const select=(a:GbRow[],x:Partial<GbFilter>)=>filterRows(a,{...GB_DEFAULT,...x},ctx);

test('search intersects market, sector, date, personal and size filters and excludes future disclosures',()=>{
  const a=[row('A'),row('A',{m:'US'}),row('C',{d:'2027-01-02'}),row('Z',{mc:40000}),row('O',{d:'2026-01-01'})];
  const q='aCme';
  assert.equal(select(a,{q}).length,3);
  assert.equal(select(a,{q,market:'US',mine:true}).length,0);
  assert.deepEqual(select(a,{q,mine:true}).map(r=>r.m),['IN']);
  assert.deepEqual(select(a,{q,watch:true}).map(r=>r.m),['US']);
  assert.equal(select(a,{q,sector:'Retail'}).length,0);
  assert.equal(select(a,{q,cap:'SMALL'}).length,2);
  assert.equal(select(a,{q,watch:true,sector:'Energy',size:10,min:65}).length,1);
  assert.equal(select(a,{q,min:75}).length,0);
  assert.equal(filterRows(a,{...GB_DEFAULT,safe:true},{...ctx,danger:r=>r.m==='IN'}).length,1);
});
test('date windows include precisely 7, 30, 90 or 120 calendar days across a year boundary',()=>{
  const rows=Array.from({length:121},(_,i)=>row('X'+i,{d:new Date(Date.parse(ctx.now)-86400000*i).toISOString().slice(0,10)}));
  for (const days of [7,30,90,120] as const)assert.equal(select(rows,{days}).length,days);
});
test('upgrade totals, median revision and dual flags ignore superseded, duplicate, first or expired rows and separate rates',()=>{
  const rate=row('C',{ch:[{...row('C').ch[0],pct:true,m:'REVENUE_GROWTH',d:5}]});
  const all=[row('A'),row('A'),patch('B',{revision:10}),rate,patch('E',{expired:true}),row('F',{k:'INITIATE'}),row('Z',{newer:'2026-12-31'})];
  const scope=select(all,{kind:'ALL'}),s=boardSummary(scope,ctx.now);
  assert.equal(scope.length,6);assert.equal(s.total,3);assert.equal(s.n,2);assert.equal(s.median,15);assert.equal(s.dual,3);
  assert.equal(select(all,{size:5}).length,2);
  assert.equal(select(all,{kind:'REST'}).length,1);
  assert.equal(select(all,{kind:'RAISE'}).length,3);
});
test('all screen predicates combine, small samples cannot pass high credibility',()=>{
  const all=(Object.keys(SCREENS) as Screen[]),a=[row('A'),row('B',{delivery:{...row('B').delivery!,n:1,score:100}}),patch('C',{limited:false})];
  assert.deepEqual(select(a,{screens:all}).map(r=>r.t),['A']);
  for(const key of all)assert.equal(select([a[0]],{screens:[key]}).length,1);
  assert.equal(select(a,{screens:['limited']}).length,2);
  assert.equal(select(a,{screens:['trusted']}).length,2);
  assert.equal(select([row('thin',{delivery:{...a[0].delivery!,periods:1}})],{screens:['trusted']}).length,0);
});
test('null values sort last in both directions and ties are deterministic',()=>{
  const a=[patch('A',{score:null}),patch('B',{score:0}),patch('C',{score:88})];
  for(const dir of [true,false]){
    assert.deepEqual(sortBoard(a,'score',dir,new Map()).map(r=>r.t),dir?['B','C','A']:['C','B','A']);
    for(const k of columns)assert.deepEqual(sortBoard(a,k,dir,new Map()),sortBoard([...a].reverse(),k,dir,new Map()));
  }
});
test('share links survive special characters and discard invalid settings',()=>{
  const view={...startView,asc:true,by:'date' as const,visible:columns,f:{...GB_DEFAULT,watch:true,days:90 as const,q:'M&M',sector:'A + B',screens:['streak','dual'] as Screen[]}};
  assert.deepEqual(parseBoard(new URLSearchParams(boardQuery(view))),view);
  assert.deepEqual(parseBoard(new URLSearchParams('min=1000&by=constructor&kind=__proto__&screens=bogus&days=-1')),startView);
  const csv=boardCsv([row('A',{n:' =HYPERLINK("test")'})],{eurUsd:null,usdInr:null});
  assert.match(csv,/Revision %,Rate change pp,Guided YoY %/);assert.match(csv,/,20,,50,10,75,4,66,/);
  assert.match(csv,/' =HYPERLINK/);
});

test('India and US use their own announcement day across midnight UTC',()=>{
  const now='2027-01-01T22:00:00Z';
  const records=['IN','US'].flatMap(m=>['2026-12-26','2027-01-02'].map(d=>row(m+d,{m:m as 'IN'|'US',d})));
  const selected=filterRows(records,{...GB_DEFAULT,days:7},{...ctx,now});
  assert.deepEqual(selected.map(r=>r.t),['IN2027-01-02','US2026-12-26']);
  assert.equal(boardSummary(records,now).recent,2);
});
test('The muted-reaction screen uses a revenue amount and current closes with strict boundaries',()=>{
  const a=row('A');
  assert.equal(select([a],{screens:['overlooked']}).length,1);
  assert.equal(select([row('A',{px:{...a.px!,last:105}})],{screens:['overlooked']}).length,0);
  assert.equal(select([patch('A',{stalePrice:true})],{screens:['declined']}).length,0);
  for(const c of [{d:10},{pct:true},{review:'Unmatched period'}]){
    assert.equal(select([row('A',{ch:[{...a.ch[0],...c}]})],{screens:['overlooked']}).length,0);
  }
});
