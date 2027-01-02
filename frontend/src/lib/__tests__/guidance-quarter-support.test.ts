import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchFor} from '../guidance-board/research';
import {independentSecondaryReview,reviewUsTargets} from '../guidance-board/us-targets';
import {quarterSupport,attachUsQuarterEvidence,type SecFrame} from '../guidance-board/us-quarter-server';
import checks from '../guidance-board/us-filing-checks.json';
import type {GbRecord,GbRow,GbChange} from '../guidance-board/types';
import type {ScreenRow} from '../screener/types';
const today='2027-01-01',base='https://www.sec.gov/Archives/edgar/data/';
const sale:GbChange={m:'REVENUE',name:'Sales',per:'FY26',pct:false,scope:'consolidated',basis:'REPORTED',cur:'$',u:'M',a:[1150,1250],b:[900,1100],d:20,e:20,quote:'Consolidated revenue guidance'};
const row:GbRow={n:'Company',first:'',why:'',also:[],sec:null,ind:null,mc:null,stage:null,rs:null,ext50:null,fsc:null,
  bc:null,gap:null,sc:null,exp:null,tide:null,newer:null,stop:[],id:'abc',m:'US',t:'TEST',d:'2026-11-02',k:'RAISE',head:0,fl:[],ch:[sale],src:{n:'SEC',u:base+'1876543/000187654326000017/release.htm',ty:'8-K'},cred:{raised:0,cut:0,repeated:0,p:0.5,lo:0,hi:1,guidesLow:false,label:'Thin record'},
  px:{pre:100,last:104,lastD:today,react:2,reactA:null,n:3,beta:1,run:null,since:null,sinceA:null,f:[null,null,null,null]}};
const stock={t:'TEST',epsQYoY:25,revQYoY:20,q:'Q3 2026'} as ScreenRow;
const issuer=1876543;
const side=(q:string,x:number,op:number,eps:number,pat:number):SecFrame[]=>{
  const y=q.slice(2,6),dates=q.endsWith('3')?[y+'-07-01',y+'-09-30']:[y+'-04-01',y+'-06-30'];
  return Object.entries({Revenues:x,OperatingIncomeLoss:op,EarningsPerShareDiluted:eps,NetIncomeLoss:pat}).map(([tag,v])=>({
    key:'us-gaap/'+tag+'/'+(tag==='EarningsPerShareDiluted'?'USD-per-shares':'USD')+'/'+q,
    cell:[v,...dates],issuer:String(issuer),asof:'2026-12-30'}));
};
const rows=[...side('CY2026Q3',120,12,2,6),...side('CY2025Q3',100,9,-1,-3),
  ...side('CY2026Q2',96,10,1,3),...side('CY2025Q2',102,8,-2,-6)];
test('confirmed SEC changes are reproducible, source specific, reversible and idempotent',()=>{
  for(const f of checks){
    const original:GbRecord={...row,t:f.t,d:f.date,src:{...row.src,u:base+f.path},
      ch:[{...sale,m:f.metric as GbChange['m'],per:f.period,a:f.readA as [number,number],b:f.readB as [number,number]}]};
    const repaired=reviewUsTargets(original);
    assert.deepEqual(repaired.ch[0].a,f.a);
    assert.deepEqual(repaired.ch[0].b,f.b);
    assert.equal(repaired.k,f.block?'UNSURE':'RAISE');
    assert.equal(repaired.ch[0].quote,f.quote);
    assert.deepEqual(reviewUsTargets(repaired),repaired);
    assert.equal(repaired.src.u,f.source);
    assert.equal(repaired.d,f.sourceDate);
    if(f.block)assert.equal(repaired.ch[0].d,null);
    else assert.equal(repaired.ch[0].d,({SKIL:5.36,SGHT:2.78,BAX:1} as Record<string,number>)[f.t]);
    if(f.t==='BAX')assert.equal(repaired.px,undefined);
    assert.deepEqual(original.ch[0].a,f.readA);
    const wrong={...original,t:'OTHER'};
    assert.equal(reviewUsTargets(wrong),wrong);
  }
});
test('unseen peer multiple, segment and two-column comparisons cannot become company raises',()=>{
  for(const c of [{...sale,m:'EBITDA' as const,b:[13,13] as [number,number],quote:'The enterprise value implies a median peer multiple of 13x.'},
    {...sale,quote:'International sales outlook is €1 million.'},
    {...sale,m:'PRODUCTION' as const,quote:'Low High Low High Production 8 9 10 11',b:[10,10] as [number,number],a:[11,11] as [number,number]}]){
    assert.equal(reviewUsTargets({...row,ch:[c]}).k,'UNSURE');
    assert.equal(reviewUsTargets({...row,m:'IN',ch:[c]}).k,'RAISE');
  }
  assert.equal(reviewUsTargets(row),row);
});
test('a different KPI leaves the valid sales raise eligible and keeps a visible warning',()=>{
  const review='One-sided target has no comparable midpoint';
  const c:GbChange={...sale,m:'OTHER',name:'Other measure',quote:'Operating loss improvement of at least 50%',review};
  const r={...row,ch:[sale,c],review:['Other measure · '+review]};
  const a=researchFor(r,{...stock,pe:20},today,{pe:22,group:'test',n:10});
  assert.ok(a.score!=null&&a.risks.includes(review));
  assert.equal(independentSecondaryReview({...r,ch:[sale,{...c,quote:'Operating loss improvement and revised sales'}]},sale),false);
  assert.equal(independentSecondaryReview({...r,review:['Unverified primary source']},sale),false);
});
test('SEC revenue reconciliation, time, source, scope, accounting and issuer checks fail closed',()=>{
  const at=(s=stock,f=rows,x=row,id=issuer)=>quarterSupport(x,s,today,id,f);
  assert.deepEqual(at()?.margin,{now:10,prior:9});
  for(const s of [{...stock,t:'OTHER'},{...stock,q:'Q4 2026'},{...stock,revQYoY:2},{...stock,ind:'Insurance'}])assert.equal(at(s),undefined);
  assert.equal(at(stock,rows,row,5),undefined);
  for(const x of [{...row,fl:['deal'] as const},{...row,d:'2026-09-20'},{...row,ch:[{...sale,scope:'segment' as const}]}])
    assert.equal(at(stock,rows,x as GbRow),undefined);
  for(const patch of [{cell:[120,'2026-01-01','2026-09-30']},{cell:[120,'2026-07-01','2026-09-29']},{asof:'2027-01-02'},{asof:'2026-11-11'},{issuer:'9000'}])
    assert.equal(at(stock,[{...rows[0],...patch},...rows.slice(1)]),undefined);
});
test('two consecutive GAAP turnarounds are required, not one, and are never EPS percentages',()=>{
  const s={...stock,epsQYoY:null};
  const q=quarterSupport(row,s,today,issuer,rows);
  assert.match(q!.turn!,/two consecutive/);
  const a=researchFor(row,s,today,null,today,q);
  assert.equal(a.eps,null);
  assert.equal(a.parts.find(x=>x.name==='Earnings')!.points,5);
  for(const f of [rows.slice(0,8),rows.slice(0,-1),[...rows.slice(0,12),...side('CY2025Q2',100,9,-1,50)]])
    assert.equal(quarterSupport(row,s,today,issuer,f)?.turn,undefined);
});
test('a single batch adds contemporary coverage without leaking to the historical ledger',async()=>{
  const item={...row,research:researchFor(row,stock,today,null)};
  const snap=new Map([[row.t,stock]]);
  let n=0;
  assert.equal(item.research.known,45);
  const ok=await attachUsQuarterEvidence([item],snap,today,today,async(keys,ids)=>{n++;assert.equal(keys.length,28);assert.deepEqual(ids,['1876543']);return rows;},async()=>issuer);
  assert.ok(ok&&item.research.score!=null);
  assert.equal(item.research.known,50);
  assert.equal(n,1);
  assert.equal(item.research.marginBps,null);
  assert.equal(item.research.dual,false);
  assert.equal(item.usEvidence,undefined);
  assert.equal(item.research.quarterSupport?.url,'https://data.sec.gov/api/xbrl/companyfacts/CIK0001876543.json');
});

import filings from '../guidance-board/us-prior-filings.json';
import {retainUsPriors} from '../guidance-board/us-targets';

test('independently sourced earlier disclosures count once for consistency, never for delivery',()=>{
  for(const f of filings){
    const pct=f.unit==='%';
    const c:GbChange={...sale,quote:f.statement??sale.quote,m:f.m as GbChange['m'],per:f.period,a:f.a as [number,number],b:f.b as [number,number],u:f.unit,pct,cur:pct?'':'$'};
    const original={...row,t:f.t,d:f.date,src:{...row.src,u:base+f.path},ch:[c]};
    const repaired=reviewUsTargets(original);
    assert.deepEqual(repaired.ch[0].usPrior,f.prior);
    assert.deepEqual(reviewUsTargets(repaired),repaired);
    const a=researchFor({...row,...repaired},stock,today,null);
    assert.equal(a.parts.find(x=>x.name==='Consistency')!.points,f.prior.action==='raise'?10:5);
    assert.equal(a.parts.find(x=>x.name==='Delivery')!.points,null);
    assert.equal(reviewUsTargets({...original,ch:[{...c,a:[400,600]}]}).ch[0].usPrior,undefined);
    assert.equal(reviewUsTargets({...original,ch:[{...c,scope:'segment'}]}).ch[0].usPrior,undefined);
  }
});
test('rolling prior archive handles unseen issuers, conflicting evidence and changes in basis',()=>{
  const past={...row,d:'2026-08-03',src:{...row.src,u:base+'1876543/000187654326000016/release.htm'},
    ch:[{...sale,a:sale.b!,b:[800,900] as [number,number]}]};
  const priors=retainUsPriors([], [past,row], '2026-09-04',today);
  assert.equal(priors.length,1);
  assert.equal(priors[0].px,undefined);
  assert.equal(reviewUsTargets(row,priors).ch[0].usPrior?.d,past.d);
  assert.equal(retainUsPriors(priors,[], '2026-12-30',today).length,0);
  for(const patch of [{basis:'NON_GAAP'},{u:'B'},{per:'FY27'},{quote:''},{a:[870,1000]},{review:'Unclear basis'}])
    assert.equal(reviewUsTargets(row,[{...past,ch:[{...past.ch[0],...patch} as GbChange]}]).ch[0].usPrior,undefined);
  assert.equal(reviewUsTargets(row,[past,{...past,k:'UNSURE'}]).ch[0].usPrior,undefined);
  assert.equal(reviewUsTargets({...row,t:'DIFF'},priors).ch[0].usPrior,undefined);
});
test('operating loss narrowing earns no margin points',()=>{
  const a=researchFor(row,stock,today,null,today,{end:'2026-09-30',priorEnd:'2025-09-30',url:'',margin:{now:-120,prior:-880}});
  assert.equal(a.parts.find(x=>x.name==='Margin')!.points,0);
  assert.ok(a.risks.some(x=>x.includes('loss-making')));
});

test('BSEM and SLG live extracts recover a dated earlier revision only on the exact statement',()=>{
  for(const t of ['SLG','BSEM']){
    const f=filings.find(x=>x.t===t)!;
    const c:GbChange={...sale,m:f.m as GbChange['m'],name:t==='SLG'?'EPS':'Sales',scope:'unspecified',basis:'UNSTATED',u:f.unit,
      per:f.period,a:f.a as [number,number],b:f.b as [number,number],cur:t==='SLG'?'':'$',quote:f.statement};
    const input={...row,t,d:f.date,src:{...row.src,primary:true,u:base+f.path},ch:[c]};
    const updated=reviewUsTargets(input);
    assert.deepEqual(reviewUsTargets(updated),updated);
    assert.deepEqual(updated.ch[0].usPrior,f.prior);
    assert.equal(updated.ch[0].cur,'$');
    const before=researchFor(input,stock,today,null);
    const after=researchFor({...input,...updated},stock,today,null);
    assert.equal(before.known,45);
    assert.equal(after.known,55);
    assert.equal(after.streak,2);
    assert.equal(after.parts.find(x=>x.name==='Delivery')?.points,null);
    for(const patch of [{quote:'An amended statement'},{cur:'€'},{u:'B'},{per:'FY27'},{scope:'segment'},{b:[0.1,0.5]}])
      assert.equal(reviewUsTargets({...input,ch:[{...c,...patch} as GbChange]}).ch[0].usPrior,undefined);
    assert.equal(reviewUsTargets({...input,src:{...input.src,u:row.src.u}}).ch[0].usPrior,undefined);
  }
});
test('unseen issuer needs four dollar amounts in a single year on matching EPS, never FFO',()=>{
  const text='Increasing its 2026 net income guidance range from $1.00–$2.00 per share to $1.50–$2.25 per share.';
  const c:GbChange={...sale,m:'EPS',name:'EPS',u:'',cur:'',b:[1,2],a:[1.5,2.25],quote:text};
  const get=(patch:Partial<GbChange>,primary=true)=>reviewUsTargets({...row,src:{...row.src,primary},ch:[{...c,...patch}]}).ch[0];
  assert.equal(get({}).cur,'$');
  assert.equal(get({}).usPrior,undefined);
  for(const quote of [text.replace('net income','FFO'),text.replace('2026','2027'),text.replace('$2.25','C$2.25'),text.replace('$1.00','$1.25')])
    assert.equal(get({quote}).cur,'');
  assert.equal(get({},false).cur,'');
  assert.equal(get({basis:'NON_GAAP'}).cur,'');
});
