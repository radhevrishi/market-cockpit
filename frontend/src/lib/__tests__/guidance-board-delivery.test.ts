import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GbDeliveryPanel } from '../../components/guidance-upgrades/GbDelivery';
import { recordsDelivery, reviewedLine, summarizeDelivery, usLines, type DeliveryFacts, type DeliveryLine } from '../guidance-board/delivery';
import { compareTarget } from '../delivery-checks';
import reviewed from '../reviewed-call-targets.json';
import type { GbRecord, GbChange } from '../guidance-board/types';

const today='2027-01-01';
const inFacts:DeliveryFacts={
  market:'IN',ticker:'TEST',scope:'consolidated',fyEndMonth:3,source:'Financial statements',url:'https://example.org/result',asOf:'2026-12-30',
  years:{labels:['Mar 2025','Mar 2026'],sales:[800,1250],pat:[80,90],op:[]},
  quarters:{labels:['Sep 2025','Sep 2026'],sales:[100,120],pat:[8,11],op:[]},
};
const c:GbChange={m:'REVENUE',name:'Sales',per:'FY26',b:[1000,1000],a:[1200,1200],cur:'₹',u:'Cr',pct:false,d:20,e:20,
  basis:'REPORTED',scope:'consolidated',quote:'We now expect consolidated sales of ₹1200 Cr in FY26.'};
const rec:GbRecord={id:'a',t:'TEST',n:'Test',m:'IN',d:'2025-11-15',k:'RAISE',ch:[c],also:[],src:{n:'Call',u:'https://example.org/guide',ty:'Call'},why:'',fl:[],first:'2025-11-15'};
const check=(patch:Partial<GbChange>={},facts=inFacts)=>recordsDelivery([{...rec,ch:[{...c,...patch}]}],facts,today);
const line=check().lines[0];
test('Earlier annual sales are the growth base, never the previous guide or a quarter',()=>{
  const {bases,lines}=check();
  assert.equal(bases['a:0'].value,800);
  assert.equal(lines[0].actual,1250);
  assert.equal(lines[0].low,1200);
  assert.equal(lines[0].verdict,'Beat');
  assert.equal(lines[0].dated,'observed');
  assert.equal(check({m:'NET_PROFIT',a:[99,99]}).lines[0].actual,90);
  assert.equal(check({m:'NET_PROFIT',a:[99,99]}).lines[0].verdict,'Missed');
});
test('Partial fiscal year can supply a prior base but never an actual outcome',()=>{
  const {bases,lines}=check({per:'FY27'});
  assert.equal(bases['a:0'].value,1250);
  assert.equal(lines.length,0);
});
test('Quarterly growth needs an explicit YoY comparison against the same quarter',()=>{
  const p:Partial<GbChange>={m:'REVENUE_GROWTH',per:'Q2 FY27',pct:true,u:'%',cur:'',a:[20,20],yoy:true};
  assert.equal(check(p).lines[0].verdict,'Met');
  assert.equal(check({...p,yoy:false}).lines.length,0);
  assert.equal(check({...p,per:'Q3 FY27'}).lines.length,0);
  assert.equal(check(p,{...inFacts,quarters:{...inFacts.quarters!,sales:[0,120]}}).lines.length,0);
});
test('No proxy for wrong currency, accounting basis, company, scope, unit or ambiguous wording',()=>{
  for(const p of [{basis:'NON_GAAP'},{scope:'standalone'},{scope:'segment'},{cur:'$'},{review:'Unclear'},{m:'EBITDA'},
    {quote:'At least 1,200'},{quote:'export sales'},{quote:'constant currency'},{u:'M'},{a:[9,7]}] as Partial<GbChange>[]){
    assert.deepEqual(check(p),{bases:{},lines:[]});
  }
  assert.equal(check({},{...inFacts,ticker:'OTHER'}).lines.length,0);
  assert.equal(check({},{...inFacts,fyEndMonth:12}).lines.length,0);
});
test('Reject hindsight, future, stale and duplicate financial columns',()=>{
  assert.equal(recordsDelivery([{...rec,d:'2026-04-04'}],inFacts,today).lines.length,0);
  assert.equal(check({},{...inFacts,asOf:'2027-01-02'}).lines.length,0);
  assert.equal(recordsDelivery([rec],{...inFacts,asOf:'2030-01-01'},'2030-01-02').lines.length,0);
  assert.equal(check({},{...inFacts,years:{...inFacts.years!,labels:['Mar 2026','Mar 2026']}}).lines.length,0);
});
test('SEC calendar-year company facts convert millions to guide units for growth',()=>{
  const facts:DeliveryFacts={...inFacts,market:'US',fyEndMonth:12,years:{...inFacts.years!,labels:['Dec 2024','Dec 2025']}};
  const r:GbRecord={...rec,m:'US',ch:[{...c,per:'CY25',cur:'$',u:'B',basis:'GAAP',scope:'unspecified',a:[1.2,1.3]}]};
  const {bases,lines}=recordsDelivery([r],facts,today);
  assert.equal(bases['a:0'].value,0.8);
  assert.equal(lines[0].low,1200);
  assert.equal(lines[0].actual,1250);
  assert.equal(lines[0].verdict,'Met');
  assert.equal(recordsDelivery([r],{...facts,fyEndMonth:1},today).lines.length,0);
});
const g={metric:'revenue',period:'quarter',guide_low:180e6,guide_high:200e6,guide_mid:190e6,unit:'usd',basis:'gaap',actual:202e6,
  guided_for_label:'Q2 FY26',guided_on:'2026-05-10',source_url:'https://www.sec.gov/Archives/a',compare:{verdict:'beat'}};
function sec(p:Record<string,unknown>={},split_factor?:number){
  return usLines({ticker:'TEST',filing_date:'2026-08-11',filing_url:'https://www.sec.gov/Archives/b',fiscal_label:'Q2 FY26',
    vs_guide:{prior_filing_date:g.guided_on,for_quarter:[{...g,...p}],split_factor}});
}
test('Only matched SEC releases count, with % margins and dollar units preserved',()=>{
  assert.equal(sec()[0].line.actual,202);
  assert.equal(sec()[0].line.verdict,'Beat');
  const op={metric:'operating_margin',unit:'pct',guide_low:10,guide_high:12,guide_mid:11,actual:10};
  assert.equal(sec(op)[0].line.verdict,'Met');
  assert.equal(sec({...op,actual:9})[0].line.verdict,'Missed');
  const eps={metric:'eps',basis:'adjusted',unit:'usd_share',guide_low:1,guide_high:1,guide_mid:1,actual:0.999};
  assert.equal(sec(eps)[0].line.verdict,'Met');
  assert.equal(sec(eps,2).length,0);
  for(const patch of [{guided_for_label:'Q3 FY26'},{period:'year'},{source_url:'https://other.xyz/news'},{basis:'adjusted'},
    {compare:null},{guide_mid:133},{actual:null},{actual:202},{guided_on:'2026-08-01'}, {refused:'Split'}])assert.equal(sec(patch).length,0);
});
test('Score latest target once, show the earliest disclosed guide, withhold conflicting latest targets',()=>{
  const later={...line,day:'2026-01-01',low:1300,high:1300,verdict:'Missed'} as const;
  const summary=summarizeDelivery([line,line,later,later],today);
  assert.deepEqual(summary.timeline[0].original,[1200,1200]);
  assert.equal(summary.n,1);assert.equal(summary.met,0);assert.equal(summary.score,33);
  assert.equal(summarizeDelivery([line,later,{...later,high:1301}],today).n,0);
  assert.equal(summarizeDelivery([line,{...line,resultDay:'2027-02-01'}],today).n,1);
});
test('Confidence and score are conservative on sparse history and cap quarterly history at twelve',()=>{
  const one=summarizeDelivery([line],today);
  assert.equal(one.score,67);assert.equal(one.confidence,'Low');
  const many=Array.from({length:13},(_,i):DeliveryLine=>({...line,period:'Q'+(i%4+1)+' FY'+(24+Math.floor(i/4))}));
  const full=summarizeDelivery(many,today);
  assert.equal(full.periods,12);assert.equal(full.score,93);assert.equal(full.confidence,'High');
  assert.equal(summarizeDelivery([],today).score,null);
});
test('Reviewed India margin and its source pages render in the investor timeline',()=>{
  const row=reviewed.comparisons.find(x=>x.ticker==='LUMAXIND')!;
  const target=compareTarget(row,row.ticker,row.fd,row.period)!;
  const delivery=summarizeDelivery([reviewedLine(target)],today);
  assert.equal(delivery.n,1);
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery}));
  assert.match(html,/Consolidated EBITDA margin/);
  assert.match(html,/Margins/);
  assert.match(html,/#page=/);
  assert.match(html,/Management credibility/);
  assert.match(html,/Low confidence/);
  assert.match(renderToStaticMarkup(createElement(GbDeliveryPanel,{})),/Unscored/);
});
test('India reviewed pairs load per ticker without market-data requests or future outcomes',async()=>{
  const {readDeliveries}=await import('../guidance-board/delivery-server');
  const tickers=[...new Set(reviewed.comparisons.map(x=>x.ticker))];
  const asOf=new Date('2027-01-01T10:00:00Z');
  const info=await readDeliveries('IN',tickers,asOf);
  const known=reviewed.comparisons.filter(x=>x.after.day<=today&&x.after.day>='2024-01-01'&&compareTarget(x,x.ticker,x.fd,x.period));
  assert.equal([...info.values()].reduce((sum,d)=>sum+d.n+(d.operational?.n??0),0),known.length);
  assert.equal((await readDeliveries('IN',['LUMAXIND'],new Date('2026-03-01'))).size,0);
});

const fyFacts:DeliveryFacts={...inFacts,
  years:{labels:['Mar 2025','Mar 2026'],sales:[800,850],pat:[],op:[]},
  quarters:{labels:['Jun 2024','Sep 2024','Dec 2024','Mar 2025','Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],
    sales:[180,200,210,210,200,200,220,230,200,200],op:[],pat:[]}};
const guide:GbChange={...c,per:'FY27',a:[1000,1000],quote:'Consolidated revenue guidance for FY27 is ₹1,000 Cr'};
function hurdle(ch=[guide],f=fyFacts){
  return recordsDelivery([{...rec,ch,d:'2026-11-03'}],f,today).hurdles?.a;
}
test('H2 revenue workload reconciles the annual target and matched half years',()=>{
  const h=hurdle()!;
  assert.equal(h.ytd,400);assert.equal(h.achieved,40);assert.equal(h.previous,450);
  assert.equal(h.remaining,600);assert.equal(h.runRate,300);assert.equal(h.peak,230);
  assert.equal(h.requiredGrowth.toFixed(1),'33.3');assert.equal(h.rating,'Highly demanding');
  assert.equal(h.seasons,2);assert.equal(h.through,'Sep 2026');
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery:{...summarizeDelivery([],today),hurdles:{a:h}},recordId:'a'}));
  assert.match(html,/FY27 revenue hurdle/);assert.match(html,/H2 needs/);assert.match(html,/Highly demanding/);
  const other=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery:{...summarizeDelivery([],today),hurdles:{a:h}},recordId:'b'}));
  assert.doesNotMatch(other,/revenue hurdle/);
});
test('Use midpoint and annual YoY base, hold rating on insufficient seasonality',()=>{
  assert.equal(hurdle([{...guide,a:[950,1050]}])!.remaining,600);
  assert.equal(hurdle([{...guide,pct:true,m:'REVENUE_GROWTH',u:'%',cur:'',a:[20,20],yoy:true}])!.target,1020);
  assert.equal(hurdle([{...guide,a:[300,300]}])!.remaining,0);
  const q=fyFacts.quarters!;
  const one=hurdle([guide],{...fyFacts,quarters:{...q,sales:q.sales.slice(4),labels:q.labels.slice(4)}});
  assert.equal(one?.rating,null);assert.equal(one?.remaining,600);
});
test('No hurdle for conflicting revenue targets, incomplete quarters, stale tables or mismatches',()=>{
  assert.equal(hurdle([guide,guide]),undefined);
  assert.equal(hurdle([{...guide,scope:'standalone'}]),undefined);
  assert.equal(hurdle([{...guide,per:'Q2 FY27'}]),undefined);
  assert.equal(hurdle([guide],{...fyFacts,asOf:'2026-08-01'}),undefined);
  for(const idx of [4,8]){
    const q=fyFacts.quarters!,sales=[...q.sales];sales[idx]=null;
    assert.equal(hurdle([guide],{...fyFacts,quarters:{...q,sales}}),undefined);
  }
  assert.equal(hurdle([guide],{...fyFacts,years:{...fyFacts.years!,sales:[800,650]}}),undefined);
});
test('US December fiscal revenue uses dollar millions and the matching seasonal quarters',()=>{
  const q=fyFacts.quarters!;
  const facts:DeliveryFacts={...fyFacts,market:'US',fyEndMonth:12,years:{...fyFacts.years!,labels:['Dec 2024','Dec 2025']},
    quarters:{...q,labels:['Mar 2024','Jun 2024','Sep 2024','Dec 2024','Mar 2025','Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026']},
    asOf:'2026-08-15'};
  const r:GbRecord={...rec,m:'US',d:'2026-08-01',ch:[{...guide,per:'FY26',basis:'GAAP',cur:'$',u:'B',a:[1,1]}]};
  const h=recordsDelivery([r],facts,'2026-08-30').hurdles!.a;
  assert.equal(h.unit,'$M');assert.equal(h.target,1000);
  assert.equal(h.previous,450);assert.equal(h.remaining,600);
});
test('Operational milestones receive a separate sample and no financial points',()=>{
  const op:DeliveryLine={...line,unit:'milestone',metric:'Plant launch',low:1,high:1,actual:1,verdict:'Met'};
  const alone=summarizeDelivery([op],today);
  assert.equal(alone.score,null);assert.equal(alone.n,0);assert.equal(alone.operational?.score,67);
  const mixed=summarizeDelivery([op,{...line,actual:1000,verdict:'Missed'}],today);
  assert.equal(mixed.n,1);assert.equal(mixed.score,33);assert.equal(mixed.operational?.n,1);
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery:alone}));
  assert.match(html,/Financial credibility · Unscored/);assert.match(html,/Operational delivery/);
});
test('Later cuts retain earlier disclosed misses and every distinct interim target',()=>{
  const first={...line,low:1400,high:1400,verdict:'Missed'} as const;
  const second={...first,low:1300,high:1300,day:'2025-12-05'};
  const repeated={...second,day:'2026-01-05'};
  const last={...line,day:'2026-02-01'};
  const delivery=summarizeDelivery([last,repeated,first,second],today);
  assert.equal(delivery.n,1);
  assert.equal(delivery.timeline[0].revisions?.length,3);
  const html=renderToStaticMarkup(createElement(GbDeliveryPanel,{delivery}));
  assert.match(html,/2 cuts/);assert.match(html,/fell short of the first observed target/);assert.match(html,/2025-12-05/);
});
