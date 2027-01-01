import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchFor,growthOf,peerValues} from '../guidance-board/research';
import {sectorReturn,priceRead} from '../guidance-board/reaction';
import {joinGraded,assemble,mergeRecords} from '../guidance-board/server';
import type {GbChange,GbRow} from '../guidance-board/types';
import type {ScreenRow} from '../screener/types';

const now='2026-11-15',date=new Date(now+'T15:00:00Z');
const sale:GbChange={m:'REVENUE',name:'Revenue',per:'FY27',pct:false,scope:'consolidated',basis:'UNSTATED',cur:'₹',u:'Cr',a:[1150,1250],b:[900,1100],d:20,e:20};
const margin:GbChange={...sale,m:'OP_MARGIN',pct:true,name:'EBITDA margin',a:[12,14],b:[11,13],cur:'',u:'%',d:1,e:null};
const stock={pe:15,epsQYoY:30,revQYoY:20,cpY:0.4,opmTTM:10,ind:'Machinery'} as ScreenRow;
const peer={pe:30,n:5,group:'Machinery'};
const row=(changes:Partial<GbRow>={})=>({id:'id',m:'IN',t:'CO',d:'2026-11-10',k:'RAISE',head:0,fl:[],ch:[sale,margin],src:{u:'https://example.org/report'},cred:{raised:2,cut:0,repeated:0},px:{pre:100,last:104,lastD:now,react:2,f:[null,null,null,null]},...changes} as GbRow);
const card=(x:Partial<GbRow>={})=>researchFor(row(x),stock,now,peer);
test('Revenue guidance revision and guided growth use different denominators',()=>{
  const delivery={bases:{'id:0':{value:800}}} as unknown as GbRow['delivery'];
  const a=card({delivery});
  assert.equal(a.revision,20);assert.equal(a.growth,50);
  assert.equal(card().growth,null);
  assert.equal(card({ch:[{...sale,b:null}]}).revision,null);
  assert.equal(growthOf(sale,0),null);assert.equal(growthOf({...sale,review:'disputed'},800),null);
  assert.equal(a.dual,true);assert.equal(a.marginBps,100);
  assert.equal(card({ch:[margin]}).revision,null);
  assert.equal(growthOf(margin,11),null);
  assert.equal(growthOf({...margin,m:'REVENUE_GROWTH',yoy:true}),13);
  assert.equal(growthOf({...margin,m:'REVENUE_GROWTH'}),null);
});
test('Suppress invalid rankings and distinguish unknown factors from a zero score',()=>{
  const a=card();
  assert.ok(a.score&&a.score<=100);assert.equal(a.parts.reduce((s,p)=>s+p.max,0),100);
  assert.equal(a.parts.find(x=>x.name==='Delivery')?.points,null);
  for(const x of [{k:'INITIATE'},{k:'REAFFIRM'},{k:'MIXED'},{k:'UNSURE'},{newer:now},{review:['conflict']},{d:'2026-11-16'},{ch:[{...sale,per:'Q2 FY27'}]}] as Partial<GbRow>[])assert.equal(card(x).score,null);
  assert.equal(researchFor(row({px:null,ch:[sale]}),undefined,now,null).score,null);
  assert.equal(card({ch:[{...sale,per:'Q3 FY27'}]}).expired,false);
  assert.equal(card({ch:[{...sale,per:'FY26'}],m:'US'}).expired,false);
  assert.equal(card({ch:[{...sale,per:'FY26'}]}).expired,true);
});
test('Limited reaction requires current prices and a limited total gain',()=>{
  assert.equal(card().limited,true);
  for(const x of [{lastD:'2026-11-01'},{lastD:'2026-11-16'},{react:-9},{last:130},{react:null}])assert.equal(card({px:{...row().px!,...x}}).limited,false);
  assert.equal(card().momentum,true);assert.equal(card().reasonable,true);
  assert.ok(card().risks.some(x=>x.includes('cash flow')));
  const a=card({k:'MIXED',ch:[sale,{...margin,d:-2}]});
  assert.equal(a.dual,false);assert.ok(a.risks.some(x=>x.includes('200 bp')));
});
test('PE median excludes the issuer, conflicts and losses, minimum five observations',()=>{
  const all=new Map<string,ScreenRow>([1,2,-1,3,4,50,5].map((pe,i)=>[String(i),{...stock,pe,pxConflict:pe===50?1:undefined}]));
  all.set('self',stock);assert.equal(peerValues(all)(stock)?.pe,3);
  all.delete('0');assert.equal(peerValues(all)(stock),null);
  assert.equal(researchFor(row(),{...stock,pe:-2},now,peer).pe,null);
  assert.equal(researchFor(row(),stock,now,peer,'2026-10-12').pe,null);
});
test('Price sensitivity uses full year EPS and matching currency only',()=>{
  const eps:GbChange={...sale,m:'EPS',name:'EPS',u:'',a:[4,6],b:[3,4]};
  assert.deepEqual(card({ch:[eps]}).scenarios?.multiples,[26,20.8,104/6]);
  assert.deepEqual(card({ch:[eps]}).scenarios?.prices,[96,150,216]);
  for(const x of [{cur:'$'},{per:'Q4 FY27'},{a:[-1,2]},{name:'FFO per share'}])assert.equal(card({ch:[{...eps,...x} as GbChange]}).scenarios,null);
  assert.deepEqual(card({ch:[{...eps,m:'ADJ_EPS'}]}).scenarios?.prices,[]);
});
test('Both sector and share returns use the first close and identical dates',()=>{
  const d=Array.from({length:28},(_,i)=>'2026-10-'+String(i+1).padStart(2,'0'));
  const series=new Map(Array.from({length:6},(_,i)=>[String(i),{d,c:d.map((_,j)=>j===27?100+i:100)}]));
  const s=series.get('4')!,b=series.get('2')!,a=priceRead(s,b,d[24]);
  assert.equal(a?.announcement,100);assert.equal(a?.returnSince,4);assert.equal(a?.indexSince,2);
  assert.deepEqual(sectorReturn(series,'0',d[24],d[27]),{n:5,median:3});
  series.delete('4');assert.equal(sectorReturn(series,'0',d[24],d[27]),null);
});
test('Do not overwrite a different scope or year, or import invalid dates',()=>{
  const original=row(),next=row({d:'2026-11-12',id:'later',ch:[{...sale,scope:'standalone'}]});
  const data=(change:GbChange)=>assemble('IN',[original,{...next,ch:[change]}],{snap:new Map(),led:new Map()},date);
  assert.equal(data(next.ch[0]).rows[0].newer,null);
  assert.equal(data({...sale,per:'FY28'}).rows[0].newer,null);
  assert.equal(data(sale).rows[0].newer,next.d);
  assert.equal(mergeRecords([row({d:'2026-09-31'})],[row({d:'2026-11-20'})],now).length,0);
});
test('Adjusted EPS consensus requires matching fiscal period and accounting basis',()=>{
  const eps:GbChange={...sale,m:'ADJ_EPS',basis:'NON_GAAP',name:'Adjusted EPS',u:'',cur:'$'};
  const compare=(basis:string,period_label:string)=>joinGraded(row({ch:[eps],m:'US'}),{guidance_figures:[{metric:'eps',basis,period_label,est:3}]}).ch[0].est;
  assert.equal(compare('adjusted','FY2027'),3);
  assert.equal(compare('gaap','FY2027'),undefined);
  assert.equal(compare('adjusted','Q4 FY27'),undefined);
  assert.equal(compare('adjusted',''),undefined);
});

import {operatingHistory} from '../guidance-board/delivery';
test('Quarterly trajectory uses reported operating profit, excludes future quarters and retains missing margins',()=>{
  const h=operatingHistory({ticker:'CO',market:'IN',scope:'standalone',url:null,source:'Disclosure',fyEndMonth:3,years:null,asOf:now,
    quarters:{labels:['Jun 2026','Sep 2026','Dec 2026'],sales:[120,150,180],op:[18,null,24],pat:[5,9,10]}},now);
  assert.deepEqual(h?.rows.map(r=>[r.rev,r.margin]),[[120,15],[150,null]]);
});

import {reviewedRates} from '../guidance-board/filing-checks';
import filings from '../guidance-board/filing-checks.json';
test('All 16 India checks retain a dated primary page. Only explicit comparable annual pairs enter active rankings',()=>{
  const results=reviewedRates([],'2027-01-01','');
  assert.equal(new Set(filings.map(x=>x.t)).size,16);
  for(const x of filings){
    assert.match(x.url,/^https:.*#page=[1-9]/);assert.ok(x.quote.length>25);
    assert.ok(x.old&&x.new&&x.metric&&x.note);
  }
  for(const t of ['ACMESOLAR','BANKBARODA','AGARWALEYE','FEDFINA','GODREJPROP','GPPL','JSFB','MHRIL','MUTHOOTFIN','KISSHT','SANATHAN'])
    assert.ok(filings.some(x=>x.t===t));
  assert.deepEqual(results.map(x=>x.t),['BANKBARODA','GPPL','JSFB']);
  assert.deepEqual(results.flatMap(r=>r.ch.map(c=>c.bps)),[100,100,200,2000]);
  assert.equal(reviewedRates(results,'2027-01-01','').length,0);
  assert.equal(reviewedRates([],'2026-10-25','').length,0);
});

import {comparisonIssue} from '../guidance-board/comparison';
import type {GuChange} from '../guidance-upgrades-types';
test('Questions and conditions cannot become numerical upgrades',()=>{
  for(const raw of ['Are you increasing guidance to 20%?','We could raise guidance to 20% if the acquisition closes.']){
    const c={metric:'REVENUE_GROWTH',after:{metric:'REVENUE_GROWTH',period:'FY27',raw,isGrowthRate:true}} as GuChange;
    assert.match(comparisonIssue(c,[15,15],[20,20],'IN','2026-10-12')??'',/Question|Conditional/);
  }
});

import {withReviewedRates} from '../guidance-board/filing-checks';
test('Unrelated lines cannot hide a verified measure and conflicting results remain unranked',()=>{
  const latest='2027-01-01',base=reviewedRates([],latest,'')[0];
  const unrelated={...base,id:'a',ch:[sale],k:'UNSURE' as const};
  const add=reviewedRates([unrelated],latest,'').filter(r=>r.t===base.t);
  assert.equal(add[0].ch.length,2);
  const partial={...base,id:'b',ch:[base.ch[0]]};
  assert.equal(reviewedRates([partial],latest,'')[0].ch[0].name,base.ch[1].name);
  const bad={...base,id:'c',d:'2026-11-04',ch:[{...base.ch[0],a:[18,19] as [number,number]}]};
  const disputed=withReviewedRates([bad],latest,'').filter(r=>r.t===base.t);
  assert.equal(disputed.length,2);assert.ok(disputed.every(r=>r.k==='UNSURE'&&r.review?.length));
});
test('POLYMED earnings and momentum use the standalone statement, never a conflicting group snapshot',()=>{
  const reportedResult={period:'Q2 FY27',end:'2026-09-30',filed:'2026-11-05',basis:'standalone',sales:17.2,eps:3.3} as NonNullable<GbRow['reportedResult']>;
  const record=row({ch:[{...sale,scope:'standalone'}],reportedResult});
  const group={...stock,t:'POLYMED',epsQYoY:3.6,revQYoY:30.9};
  const a=researchFor({...record,t:'POLYMED'},group,now,peer);
  assert.deepEqual([a.eps,a.sales,a.earningsBasis],[3.3,17.2,'Q2 FY27 · standalone']);
  assert.match(a.parts.find(x=>x.name==='Earnings')!.why,/standalone .*EPS YoY 3.3%/);
  for(const bad of [{basis:'consolidated' as const},{retained:true as const},{filed:'2026-12-01'},{eps:null}]){
    const b=card({...record,reportedResult:{...reportedResult,...bad}});
    assert.equal(b.eps,null);assert.equal(b.momentum,false);
    assert.equal(b.parts.find(x=>x.name==='Earnings')!.points,null);
  }
  assert.equal(card({...record,reportedResult:undefined}).eps,null);
});
