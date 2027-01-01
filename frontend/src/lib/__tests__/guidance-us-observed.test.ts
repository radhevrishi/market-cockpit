import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchFor} from '../guidance-board/research';
import {joinGraded,mergeRecords} from '../guidance-board/server';
import {readUsObserved} from '../guidance-board/us-observed';
import type {GbChange,GbRow} from '../guidance-board/types';
import type {ScreenRow} from '../screener/types';

const today='2026-11-15',date='2026-11-10';
const release='https://www.sec.gov/Archives/edgar/data/1745678/000174567826000017/ex99-1.htm';
const sale:GbChange={m:'REVENUE',name:'Revenue',per:'FY27',pct:false,scope:'consolidated',basis:'UNSTATED',cur:'$',u:'M',a:[1150,1250],b:[900,1100],d:20,e:20};
const row:GbRow={n:'Company',first:'',why:'',also:[],sec:null,ind:null,mc:null,stage:null,rs:null,ext50:null,fsc:null,
  bc:null,gap:null,sc:null,exp:null,tide:null,newer:null,stop:[],id:'us-x',m:'US',t:'CO',d:date,k:'RAISE',head:0,fl:[],ch:[sale],src:{n:'SEC',u:release,ty:'8-K'},cred:{raised:0,cut:0,repeated:0,p:0.5,lo:0,hi:1,guidesLow:false,label:'Thin record'},
  px:{pre:100,last:104,lastD:today,react:2,reactA:null,n:3,beta:1,run:null,since:null,sinceA:null,f:[null,null,null,null]}};
const stock={t:'CO',epsQYoY:30,q:'Q3 2026'} as ScreenRow;
const graded={ticker:'CO',filing_date:date,period_end:'2026-09-30',quarter:'Q3 FY26',filing_url:release.replace('ex99-1','index'),
  revenue_curr_musd:200,revenue_prev_musd:150,operating_income_curr_musd:22,operating_income_prev_musd:15,
  opm_pct:11,opm_prev_pct:10,opm_basis:'reported',eps_curr:1.2,eps_prev:1,eps_gaap_yoy_pct:20};
const joined=(x:Record<string,unknown>={})=>joinGraded(row,{...graded,...x}) as GbRow;
const score=(r:GbRow,s=stock)=>researchFor(r,s,today,null);
const margin=(r:GbRow,s=stock)=>score(r,s).parts.find(p=>p.name==='Margin')!;

test('a same-filing YoY operating margin comparison can complete a 45-point record, without implying an upgrade',()=>{
  assert.equal(score(row).known,45);
  assert.equal(score(row).score,null);
  const x=joined();
  assert.equal(x.jv,5);
  assert.equal(score(x).known,50);
  assert.equal(score(x).confidence,'Low');
  assert.equal(margin(x).points,5);
  assert.match(margin(x).why,/Reported operating margin YoY 10% → 11%/);
  assert.equal(score(x).marginBps,null);
  assert.equal(score(x).dual,false);
  assert.equal(score(x).eps,30);
  assert.equal(score(x).parts.find(p=>p.name==='Delivery')?.points,null);
  const down=joined({operating_income_curr_musd:18,opm_pct:9});
  assert.equal(margin(down).points,0);
  assert.equal(score(down).score!,score(x).score!-5);
  assert.equal(margin(joined({operating_income_curr_musd:21,opm_pct:10.5})).points,3);
  assert.equal(score(joined({opm_basis:'derived'})).score,null);
});
test('a comparable forward margin revision takes precedence and is never double counted',()=>{
  const guide:GbChange={...sale,m:'OP_MARGIN',pct:true,cur:'',u:'%',a:[8,10],b:[9,11],d:-1};
  const x={...joined(),ch:[sale,guide]};
  assert.equal(score(x).known,50);
  assert.equal(margin(x).points,0);
  assert.match(margin(x).why,/Margin revision -100 bp/);
});
test('exclude another issuer, filing, basis, currency, dates and invalid quarterly comparisons',()=>{
  for(const patch of [{ticker:'OTHER'},{filing_url:release.replace('1745678','9999999')},{filing_url:release.replace('0017/','0019/')},
    {period_end:'2026-04-30'},{period_end:date},{period_end:'2026-11-31'},{filing_date:'2026-11-11'},{period_end_prev:'2025-06-30'},
    {quarter:'FY26'},{currency_prev:'EUR'},{non_comparable:true},{is_financial:true},{opm_basis:'pretax'},{opm_basis:'derived'},
    {opm_pct:15},{revenue_prev_musd:0},{operating_income_curr_musd:null},{prelim:true}]){
    assert.equal(margin(joined(patch)).points,null,JSON.stringify(patch));
  }
  assert.equal(margin({...joined(),fl:['deal']}).points,null);
  assert.equal(margin({...joined(),ch:[{...sale,scope:'segment'}]}).points,null);
  assert.equal(margin(joined(),{...stock,q:'Q4 2026'}).points,null);
  assert.equal(margin({...joined(),m:'IN'}).points,null);
  assert.equal(researchFor(joined(),stock,'2027-03-01',null).parts.find(p=>p.name==='Margin')?.points,null);
  assert.equal(readUsObserved(row,null),undefined);
});
test('preliminary EX-99 rows need independently validated revenue and operating income',()=>{
  const x={prelim:true,release_url:release,opm_basis:undefined};
  assert.equal(margin(joined({...x,prelim_matched:['revenue']})).points,null);
  assert.equal(margin(joined({...x,prelim_matched:['revenue','operating_income']})).points,5);
});
test('recover only directly comparable GAAP EPS into absent earnings data',()=>{
  const s={...stock,epsQYoY:null};
  assert.equal(score(joined(),s).eps,20);
  assert.match(score(joined(),s).earningsBasis!,/GAAP EPS/);
  assert.equal(score({...joined(),usEvidence:undefined},s).known,35);
  for(const patch of [{eps_gaap_yoy_pct:undefined,eps_yoy_pct:20},{eps_gaap_yoy_pct:24},{eps_prev:-1},{eps_prev:0},{eps_derived:true},
    {eps_compare_blocked:true},{eps_prev_currency:'CAD'},{shares_curr:110,shares_prev:100},{vs_guide:{split_factor:2}}]){
    assert.equal(score(joined(patch),s).eps,null,JSON.stringify(patch));
    assert.equal(score(joined(patch),s).score,null);
  }
});
test('retain the exact public pair across warm refreshes, rejoin when a source changes',()=>{
  const stored=joined();
  assert.deepEqual(mergeRecords([stored],[row],today)[0].usEvidence,stored.usEvidence);
  const r={...row,src:{...row.src,u:release.replace('0017/','0019/')}};
  const changed=mergeRecords([stored],[r],today)[0];
  assert.equal(changed.usEvidence,undefined);
  assert.equal(changed.jv,undefined);
});
