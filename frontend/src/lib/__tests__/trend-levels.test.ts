import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completedLevels, levelCoverage, matchLevel } from '../screener/trend-levels';
import { buildIpoCross } from '../screener/ipo-cross-build';
import { ipoCrossScan, previousIpoSession } from '../screener/ipo-cross';
import { applyUsTransitions } from '../screener/us-ipo-transitions';
import { lastCompletedSession } from '../exchange-calendar';
import { _setSnapshotReaderForTests } from '../screener/snapshot-cache';
import { GET } from '../../app/api/v1/results-trend/route';
import { rowsJson, type ScreenRow } from '../screener/types';
import { assembleInRow, type BhavDay } from '../screener/in-build';

const day = (s: string) => Date.parse(s) / 86400000;
const india = '2027-01-01', usa = '2026-12-31';
const dates = (n: number, session = usa) => {
  const d=[session];
  while (d.length<n) d.unshift(previousIpoSession('US',d[0]));
  return d;
};
const row = (date: string, anchor: string, n: number, close: number): ScreenRow => ({
  t:'TEST', px:1, scanAt:date, scanPx:close, sesD:day(date), sesC:close,
  scan:{asOf:date,n,px:close,st:'no-pattern',session:'completed',v:11},
  scanM:{tf:'M',from:anchor,st:'insufficient-history',v:11},
  ema50:95,ema200:n>=200?98:null,ipoD:day(anchor),avwapIpoD:day(anchor),avwapIpo:105,avwapIpoSt:'ipo',
  ipoCross:{session:date,state:'checked'},
} as ScreenRow);
test('KARAMTARA uses the audited IPO line including Muhurat and a full daily EMA, not a missing 200-day price',()=>{
  const anchor='2026-09-17';
  const r=row(india,anchor,72,385.90);
  r.t='KARAMTARA'; r.ema50=369.822306872;r.avwapIpo=369.475057346;
  r.ipoCross={session:india,state:'checked',hit:{
    day:india,anchor,close:385.9,vwap:369.481571080639,previous:'2026-12-31',previousClose:351.15,
    previousVwap:369.44310867767314,lastClose:385.9,lastVwap:369.481571080639,crossings:1,source:'Yahoo daily + NSE',
  }};
  assert.deepEqual(completedLevels([r],'IN',india)[0],['KARAMTARA',385.9,null,null,369.481571080639]);
  r.ipoCross.shortEMA={n:73,ema50:369.89720284335107};
  const [a] = completedLevels([r],'IN',india);
  assert.deepEqual(a,['KARAMTARA',385.9,null,369.89720284335107,369.481571080639]);
  assert.deepEqual(matchLevel(a),{ema200:false,ema50:true,ipo:true,pass:true});
  delete r.ipoCross.shortEMA;
  assert.equal(completedLevels([{...r,scan:{...r.scan!,n:71}}],'IN',india)[0][3],null);
  const old=row('2026-12-31',anchor,71,351.15);
  old.ema50=369.24;old.ipoCross!.latest={anchor,close:351.15,vwap:369.4431};
  assert.equal(matchLevel(completedLevels([old],'IN','2026-12-31')[0]).pass,false);
});
test('3BBLACKBIO August chart start is not the April NSE listing. Missing directory also withholds both warm levels.',()=>{
  const r=row(india,'2026-08-18',93,1281.10);r.t='3BBLACKBIO';
  for(const directory of [undefined,{'3BBLACKBIO':'2026-04-20'}]) {
    assert.deepEqual(completedLevels([r],'IN',india,directory)[0],[r.t,1281.1,null,null,null]);
  }
  // With the full audit, a different start can still support an IPO level, never the truncated EMA.
  r.ipoCross!.latest={anchor:'2026-04-20',close:1281.10,vwap:1300};
  assert.deepEqual(completedLevels([r],'IN',india)[0],[r.t,1281.1,null,null,1300]);
});
test('warm Indian data requires an exact NSE listing and excludes a chart missing special sessions from VWAP',()=>{
  const r=row(india,'2026-09-17',72,100);
  const [a]=completedLevels([r],'IN',india,{TEST:'2026-09-17'});
  assert.deepEqual(a,['TEST',100,null,null,null]);
  r.scan!.n=73;
  assert.equal(completedLevels([r],'IN',india,{TEST:'2026-09-17'})[0][4],105);
  r.ipoCross!.levelGap=1;
  assert.deepEqual(completedLevels([r],'IN',india,{TEST:'2026-09-17'})[0],['TEST',100,null,null,null]);
});
test('EMA50 fallback boundaries use actual listing sessions and history coverage, never just a null EMA200',()=>{
  for(const n of [49,50,51,199,200,201,450]){
    const r=row(usa,dates(n)[0],n,100);
    const [a]=completedLevels([r],'US',usa);
    assert.equal(a[3],n>=50&&n<200?95:null);
    assert.equal(a[2],n>=200?98:null);
    if(n>=200){
      r.ema200=null;
      assert.equal(matchLevel(completedLevels([r],'US',usa)[0]).pass,false);
    }
  }
  const short=row(usa,dates(92)[0],92,100);
  for(const change of [{scan:{...short.scan!,n:91}},{scan:{...short.scan!,rep:1}},{scanM:undefined},
    {ipoD:day('1999-01-04')},{ipoCross:undefined},{ema200:110},{scanM:{...short.scanM!,from:'1999-01-04'}}]){
    assert.equal(completedLevels([{...short,...change}],'US',usa)[0][3],null);
  }
  assert.equal(matchLevel(['BAD',100,110,80,105]).pass,false);
});
test('strict OR comparison excludes equality, missing, zero, non-finite and stale values',()=>{
  assert.equal(matchLevel(['X',100,100,null,100]).pass,false);
  assert.equal(matchLevel(['X',100,0,85,NaN]).pass,false);
  assert.equal(matchLevel(['X',Infinity,80,null,99]).pass,false);
  assert.deepEqual(matchLevel(['X',100,110,null,99]),{ema200:false,ema50:false,ipo:true,pass:true});
  const r=row(usa,'2000-01-03',500,100);
  assert.equal(matchLevel(completedLevels([r],'US',usa)[0]).ema200,true);
  assert.equal(matchLevel(completedLevels([r],'US','2027-01-04')[0]).pass,false);
  assert.equal(matchLevel(completedLevels([{...r,pxConflict:1}],'US',usa)[0]).pass,false);
  assert.equal(matchLevel(completedLevels([{...r,scan:{...r.scan!,session:'provisional'}}],'US',usa)[0]).pass,false);
});
test('open session uses completed prices and cc studies. A live IPO VWAP cannot be used.',()=>{
  const r=row(usa,'2020-01-02',400,100);
  r.scanAt='2027-01-04';r.scanPx=130;r.ema200=85;r.avwapIpo=80;
  r.scanLive={session:'open',st:'ready',v:11,at:'2027-01-04T15:00:00Z',asOf:r.scanAt};
  r.cc={ema200:105};
  const [a]=completedLevels([r],'US',usa);
  assert.deepEqual(a,['TEST',100,105,null,null]);assert.equal(matchLevel(a).pass,false);
  r.ipoCross!.latest={anchor:'2020-01-02',close:100,vwap:97};
  assert.equal(matchLevel(completedLevels([r],'US',usa)[0]).ipo,true);
  r.ipoCross!.latest.close=120;
  assert.equal(matchLevel(completedLevels([r],'US',usa)[0]).pass,false);
});
test('above IPO while no recent cross stays out of Winners. Gaps older than its window withhold latest only.',()=>{
  const d=dates(90),c=d.map(()=>100);
  const read=(days:string[])=>buildIpoCross({d:days,c:c.slice(0,days.length),o:c,h:c,l:d.map(()=>94),v:d.map(()=>1000)},'US',usa,d[0]).ipoCross!;
  const checked=read(d);
  assert.equal(checked.hit,undefined);assert.equal(checked.latest?.vwap,98);
  const rows=[{t:'TEST',ipoCross:checked}];
  assert.equal(matchLevel(completedLevels(rows,'US',usa)[0]).ipo,true);
  assert.equal(ipoCrossScan(rows,'US',new Date('2027-01-01T10:00:00Z')).matched.length,0);
  const gap=read(d.filter((_,i)=>i!==4));
  assert.equal(gap.state,'checked');assert.equal(gap.levelGap,1);
  assert.equal(matchLevel(completedLevels([{t:'GAP',ipoCross:gap}],'US',usa)[0]).pass,false);
  applyUsTransitions(rows,new Map([['TEST',2074973]]));
  assert.equal(matchLevel(completedLevels(rows,'US',usa)[0]).pass,false);
});
test('route returns every ticker and coverage on request; legacy response shape remains intact',async()=>{
  const date=lastCompletedSession('US',new Date()),r=row(date,'1999-01-04',400,105);
  const stale={...row('1990-01-04','1980-01-02',400,100),t:'STALE'};
  const at=new Date().toISOString();
  _setSnapshotReaderForTests({builtAt:async()=>at,full:async market=>({market,builtAt:at,rows:[r,stale],meta:{}})});
  try{
    const get=async(query:string)=>(await GET(new Request('https://localhost/api/v1/results-trend?market=US'+query))).json();
    const legacy=await get('');assert.deepEqual(legacy.rows,[['TEST',1,98],['STALE',1,98]]);assert.equal(legacy.levels,undefined);
    const fresh=await get('&levels=1');
    assert.equal(fresh.market,'US');assert.equal(fresh.session,date);
    assert.equal(fresh.levels.length,2);assert.equal(fresh.levels[1][1],null);
    assert.equal(fresh.coverage.ema200,1);assert.equal(fresh.coverage.unavailable,1);
    assert.deepEqual(fresh.coverage,levelCoverage(fresh.levels));
    const retry = (session: string) => GET(new Request('https://localhost/api/v1/results-trend?market=US&levels=1&since='+at+'&session='+session));
    assert.equal((await retry(date)).status,204);
    assert.equal((await retry('2000-01-03')).status,200);
  }finally{_setSnapshotReaderForTests(null)}
});

test('audited full history can restore EMA50 even if chart data is truncated. Prefix sums cannot.',()=>{
  const d=dates(90),c=d.map((_,i)=>100+i);
  const bars={d,c,o:c,h:c,l:c,v:d.map(()=>100)};
  const full=buildIpoCross(bars,'US',usa,d[0]);
  assert.equal(full.ipoCross?.shortEMA?.n,90);
  assert.ok(Math.abs(full.ipoCross!.shortEMA!.ema50-164.5)<1e-8);
  const short=row(usa,d[32],58,189);
  short.ipoCross=full.ipoCross;
  const [a]=completedLevels([short],'US',usa);
  assert.equal(a[3],full.ipoCross!.shortEMA!.ema50);
  const prefix={anchor:d[0],through:d[25],pv:100*c.slice(0,26).reduce((a,b)=>a+b),volume:2600,c:c[25],h:c[25],l:c[25],v:100};
  const tail={d:d.slice(25),c:c.slice(25),o:c.slice(25),h:c.slice(25),l:c.slice(25),v:d.slice(25).map(()=>100)};
  const resumed=buildIpoCross(tail,'US',usa,d[0],{ipoPrefix:prefix});
  assert.equal(resumed.ipoCross!.shortEMA,undefined);
  assert.equal(resumed.ipoCross!.latest?.vwap,full.ipoCross!.latest?.vwap);
  assert.equal(completedLevels([{...short,ipoCross:resumed.ipoCross}],'US',usa)[0][3],null);
});

test('saved NSE prefix resumes once after overlap. Special session enters the EMA and survives snapshot publication.',()=>{
  const d=[india];
  while(d[0]>'2026-09-17') d.unshift(previousIpoSession('IN',d[0]));
  assert.equal(d.length,73);
  const c:number[]=d.map(x=>x==='2026-11-08'?111:100);
  const b={d,c,o:c,h:c,l:c,v:c.map(()=>1)};
  const full=buildIpoCross(b,'IN',india,d[0]).ipoCross!;
  assert.equal(full.shortEMA?.n,73);
  assert.ok(full.shortEMA!.ema50>100);
  const i=28, through=d[i], pv=c.slice(0,i+1).reduce((a,b)=>a+b);
  const prefix={anchor:d[0],isin:'INE123A01019',through,volume:i+1,pv,observed:i+1,ema50:pv/(i+1),c:100,h:100,l:100,v:1};
  const bhav:BhavDay[]=d.map((date,j):BhavDay=>({date,px:{TEST:[c[j],c[j-1]??100,1,c[j],c[j],c[j]]}})).slice(i).reverse();
  const r=assembleInRow('TEST','Test',bhav[0],bhav,undefined,undefined,undefined,undefined,new Date('2027-01-01T14:00:00Z'),d[0],bhav,prefix);
  const [persisted]=JSON.parse(rowsJson([r]));
  assert.deepEqual(persisted.ipoCross.shortEMA,full.shortEMA);
  assert.equal(completedLevels([persisted],'IN',india)[0][3],full.shortEMA!.ema50);
  persisted.ipoCross.levelGap=1;
  assert.equal(completedLevels(JSON.parse(rowsJson([persisted])),'IN',india)[0][3],null);
});
