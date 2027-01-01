import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {GbDeliveryPanel} from '../../components/guidance-upgrades/GbDelivery';
import {annualRecords} from '../guidance-board/annual';
import {priorCallNotes} from '../guidance-board/delivery-server';
import reviewed from '../reviewed-call-targets.json';
import {annualGrowthRange,recordsDelivery,summarizeDelivery,type DeliveryFacts} from '../guidance-board/delivery';
import type {GbRecord,GbChange} from '../guidance-board/types';

const today='2027-01-01';
const sources=annualRecords([],today,today);
const guide=(t:string)=>sources.find(r=>r.t===t)!;
const annual=(ticker:string,last:number,sales:number[]):DeliveryFacts=>({
  ticker,market:'IN',scope:'consolidated',source:'Screener.in',url:'https://www.screener.in/company/'+ticker+'/consolidated/',
  fyEndMonth:3,asOf:'2026-12-30',
  years:{labels:['Mar 2026','TTM'],sales:[last,999999],pat:[],op:[]},
  quarters:{labels:['Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],sales,pat:[],op:[]}
});
const cp=annual('CPPLUS',4221,[740,920,1139,1422,1402,1746]);
const ihcl=annual('INDHOTEL',9689,[2041,2041,2842,2765,2339,2484]);
const sw=annual('SMARTWORKS',1796,[379,425,472,520,546,591]);
const ap=annual('ADANIPORTS',38736,[9126,9167,9705,10738,10821,11340]);
for(const [f,ytd,remaining,required] of [
  [cp,3148,3502,36.74],[ihcl,4823,6416.24,14.43],[sw,1137,1269.64,27.99],[ap,22161,22839,11.72],
] as const) test(f.ticker+' FY27 scenario reconciles actual H1 and FY26 and gives zero credit',()=>{
  const r=guide(f.ticker);
  const x=recordsDelivery([r],f,today);
  const h=x.scenarios?.[r.id];assert.ok(h);
  assert.equal(h.ytd,ytd);assert.equal(Number(h.remaining.toFixed(2)),remaining);
  assert.equal(Number(h.requiredGrowth.toFixed(2)),required);
  assert.equal(h.rating,null);assert.equal(h.priorYear,'FY26');assert.equal(h.priorSales,f.years!.sales[0]);
  assert.equal(x.hurdles,undefined);assert.deepEqual(x.bases,{});assert.deepEqual(x.lines,[]);
  const delivery={...summarizeDelivery(x.lines,today,x.bases),scenarios:x.scenarios};
  assert.equal(delivery.score,null);assert.equal(delivery.n,0);
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery,recordId:r.id}));
  assert.match(html,/revenue scenario · Unscored/);assert.match(html,/H2 needs/);
  assert.match(html,/assumes consolidated sales|comparison is unstated/);
  assert.match(html,/Management credibility · Unscored/);
  assert.doesNotMatch(html,/Highly demanding|Achievable/i);
  assert.doesNotMatch(renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery,recordId:'another'})),/H2 needs/);
});
test('Annual growth ranges retain the reported numbers without relabelling growth as YoY',()=>{
  const g=guide(ihcl.ticker).ch[0];assert.equal(g.yoy,false);
  assert.deepEqual(annualGrowthRange(g),[15,17]);assert.equal(g.yoy,false);
  assert.deepEqual(annualGrowthRange(guide(sw.ticker).ch[0]),[33,35]);
  for(const t of ['ACUTAAS','FSL','CPPLUS','COFORGE','POLYMED'])assert.equal(annualGrowthRange(guide(t).ch[0]),null,t);
  for(const patch of [{per:'Q2 FY27'},{quote:'Revenue growth guidance 15% to 17%'},{scope:'segment'},
    {quote:g.quote+' assuming 15% CAGR'},{basis:'ORGANIC'},{review:'Unclear'},{a:[16,19]}] as Partial<GbChange>[])
    assert.equal(annualGrowthRange({...g,...patch}),null);
});
test('Do not calculate when scope, dated reports, current or prior-period coverage are inconsistent',()=>{
  const r=guide(ihcl.ticker),c=r.ch[0];
  const no=(p:Partial<GbRecord>={},facts:DeliveryFacts=ihcl)=>{
    assert.equal(recordsDelivery([{...r,...p}],facts,today).scenarios,undefined);
  };
  no({src:{...r.src,primary:false}});no({review:['Conflicting statement']});no({ch:[c,c]});
  no({ch:[{...c,scope:'standalone'}]});no({ch:[{...c,quote:c.quote+' if demand recovers.'}]});
  no({ch:[{...c,b:[18,20]}]});no({}, {...ihcl,asOf:'2026-09-01'});no({}, {...ihcl,fyEndMonth:9});
  no({}, {...ihcl,years:{...ihcl.years!,labels:['TTM','Mar 2025']}});
  no({}, {...ihcl,quarters:{...ihcl.quarters!,sales:[100,100,100,100,2339,2484]}});
  no({}, {...ihcl,quarters:{...ihcl.quarters!,sales:[2041,2041,2842,2765,null,2484]}});
  no({}, {...ihcl,scope:'standalone'});no({}, {...ihcl,market:'US'});
});
test('Amount without stated scope requires two independently matching rounded growth endpoints',()=>{
  const r=guide(cp.ticker),c=r.ch[0];
  for(const quote of [c.quote!.replace('61%','62%'),c.quote!.replace('54%','53%'),
    c.quote!.split('which is')[0],c.quote!+' for domestic sales.',c.quote!.replace('which is a growth','EBITDA growth')]){
    assert.equal(recordsDelivery([{...r,ch:[{...c,quote}]}],cp,today).scenarios,undefined);
  }
  assert.equal(recordsDelivery([r],{...cp,scope:'standalone'},today).scenarios,undefined);
});

test('Two earlier management commitments on the exact update retain their individual page links and have no score',()=>{
  const r=guide('COFORGE');
  const priorCalls=priorCallNotes([r],today)!;
  assert.equal(priorCalls[r.id].length,2);
  assert.ok(priorCalls[r.id].every(x=>/#page=\d+$/.test(x.prior)&&/#page=\d+$/.test(x.update)));
  const delivery={...summarizeDelivery([],today),priorCalls};
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery,recordId:r.id}));
  assert.match(html,/Earlier commitments discussed in this call · Unscored/);
  assert.match(html,/consolidated EBIT/);assert.match(html,/free cash flow/);
  assert.match(html,/Management credibility · Unscored/);
  assert.equal(delivery.score,null);
  assert.doesNotMatch(renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery,recordId:'another'})),/Earlier commitments/);
});
test('Reject cross-issuer, different update, stale, future and unsigned earlier call notes',()=>{
  const r=guide('ACUTAAS'),p=reviewed.open.find(x=>x.ticker===r.t)!;
  const u=p.update!;
  assert.equal(priorCallNotes([r],today,[p,p])![r.id].length,1);
  assert.equal(priorCallNotes([r],'2026-10-30'),undefined);
  assert.equal(priorCallNotes([r],'2027-04-01'),undefined);
  for(const x of [{...p,ticker:'OTHER'},{...p,pdfSha256:''},{...p,status:'unresolved'},
    {...p,period:'Q2 FY27'},{...p,update:{...u,url:'https://example.com/other.pdf'}},
    {...p,update:{...u,page:0}},{...p,update:{...u,day:'2028-01-03'}},{...p,update:{...u,pdfSha256:p.pdfSha256}}])
    assert.equal(priorCallNotes([r],today,[x]),undefined);
});
test('Earlier annual capital plan is a separate call note, never proof of a different quarterly outcome',()=>{
  const p=reviewed.open.find(x=>x.ticker==='BANKBARODA')!;
  const r={...guide('ACUTAAS'),id:'bank',t:p.ticker,d:p.fd,src:{u:p.update!.url+'#page=6',ty:'TRANSCRIPT',n:'Reviewed transcript'}};
  const notes=priorCallNotes([r],today);
  assert.match(notes!.bank[0].text,/Tier 2 capital/);
  assert.equal(priorCallNotes([{...r,src:{...r.src,primary:false}}],today),undefined);
  assert.equal(priorCallNotes([{...r,src:{...r.src,ty:'NEWS'}}],today),undefined);
});
