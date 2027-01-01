import test from 'node:test';
import assert from 'node:assert/strict';
import { affectsBookSync, affectsConvictionBadge } from '../shell-fetch';
import { collectTechCsv } from '../../app/(dashboard)/multibagger/tech-csv';
import { refreshTechRowsIfStale, startTechRefresh } from '../../app/(dashboard)/multibagger/tech-refresh';
import type { USARow } from '../multibagger-usa-scoring';

test('shell ignores cross-tab cache churn and keeps all book and badge inputs', () => {
  for (const key of [null, 'mc:conviction-beats:v1','mc:conviction-beats:since:v1','mc:conviction-beats:bin:v1']) {
    assert.ok(affectsConvictionBadge(key));
    assert.ok(affectsBookSync(key));
  }
  for (const key of ['mc_portfolio_holdings','mc_watchlist_tickers','mc:decisions:v1','mc:book-flags:v1']) {
    assert.ok(!affectsConvictionBadge(key));
    assert.ok(affectsBookSync(key));
  }
  for (const key of ['mb_tech_rows_ind_v1','mc:graded:v11:2026-03-26','mc:chart:prefs','unrelated']) {
    assert.ok(!affectsConvictionBadge(key) && !affectsBookSync(key));
  }
});

const header = 'Symbol,Exchange,Description,Market capitalization,Price to earnings ratio\r\n';
test('the lightweight parser keeps CSV quoting and leading zeroes, routes both markets and rejects non-CSV', async () => {
  const rows: {usa: USARow[]; ind: USARow[]} = {usa:[], ind:[]};
  await collectTechCsv('\uFEFF'+header+'001,NSE,"One, ""Two""",1234567,\r\nA,NASDAQ,Test,99999999,12.5\r\nB,XETRA,Other,10,1',rows);
  assert.deepEqual(rows.ind.map(r=>[r.symbol,r.company,r.marketCapUsd,r.pe]),[['001','One, "Two"',1234567,undefined]]);
  assert.deepEqual(rows.usa.map(r=>[r.symbol,r.pe]),[['A',12.5]]);
  await assert.rejects(collectTechCsv('<html>timeout</html>',rows),/Missing screener columns/);
});

function setBrowser(values:Record<string, unknown>){
  const old=Object.getOwnPropertyDescriptors(globalThis);
  for (const [k,v] of Object.entries(values)) Object.defineProperty(globalThis,k,{configurable:true,value:v});
  return ()=>{for(const k of Object.keys(values)){
    if(old[k])Object.defineProperty(globalThis,k,old[k]);
    else Reflect.deleteProperty(globalThis,k);
  }};
}

test('global tech refresh caps work at two reads, preserves file precedence and never publishes partial pulls',async()=>{
  const keys=new Map<string,string>();
  const last='mb_tech_last_pulled_sync_v1',saved='mb_tech_rows_ind_v1',date='2026-01-02T00:00:00Z';
  keys.set(saved,JSON.stringify([{symbol:'USER',_src:'upload'}]));
  let broken=true,ongoing=0,peak=0,calls=0;
  const opts: RequestInit[]=[];
  const restore=setBrowser({window:{},localStorage:{getItem:(k:string)=>keys.get(k),setItem:(k:string,v:string)=>keys.set(k,v)},
    fetch:async(url:string,init:RequestInit)=>{
      opts.push(init);
      calls++;
      if(!url.includes('?')) return Response.json({lastSync:date,files:Array.from({length:6},(_,i)=>({name:i+'.csv',ok:true}))});
      ongoing++;peak=Math.max(peak,ongoing);
      const n=Number(url.split('file=')[1][0]);
      await new Promise(resolve=>setTimeout(resolve,broken&&n===5?40:n%2?1:4));
      ongoing--;
      if(broken&&n===4)return new Response('unavailable',{status:503});
      return new Response(header+'AAA,NSE,Row '+n+',100,99\nB'+n+',NASDAQ,Company,10,5');
    },
  });
  try{
    const before=keys.get(saved);
    assert.equal(await refreshTechRowsIfStale(),'failed');
    assert.equal(ongoing,0,'a sibling download must settle before the failed refresh releases its lock');
    assert.equal(keys.get(saved),before);
    assert.equal(keys.has(last),false);
    keys.delete('mb_tech_last_check_v1');broken=false;
    assert.equal(await refreshTechRowsIfStale(),'pulled');
    assert.equal(peak,2);
    assert.ok(opts.every(o=>o.priority==='low'&&o.cache==='no-cache'));
    assert.equal(keys.get(last),date);
    const ind=JSON.parse(keys.get(saved)!);
    assert.equal(ind[0].company,'Row 0');
    assert.equal(ind[1].symbol,'USER');
    assert.equal(JSON.parse(keys.get('mb_tech_rows_usa_v1')!).length,6);
    const prev=calls;
    assert.equal(await refreshTechRowsIfStale(),'fresh');
    assert.equal(calls,prev);
  }finally{restore()}
});

test('hidden shell defers startup, catches up once and cancels pending idle work on unmount',()=>{
  let first=()=>{},count=0,cancelled=false;
  const doc=Object.assign(new EventTarget(),{hidden:true});
  const restore=setBrowser({document:doc,window:{
    setTimeout:(f:()=>void)=>{first=f;return 3},clearTimeout:()=>{},
    requestIdleCallback:()=>++count,cancelIdleCallback:()=>{cancelled=true},
  }});
  const stop=startTechRefresh();
  try{
    first();assert.equal(count,0);
    doc.hidden=false;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(count,1);
  }finally{stop();restore()}
  assert.ok(cancelled);
});
