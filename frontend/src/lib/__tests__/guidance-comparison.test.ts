import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractGuidance, makeChange } from '../guidance-upgrades';
import { periodLabel, sameGuide } from '../guidance-board/comparison';
import { fromEvent, fromFirst, tidy, toChange } from '../guidance-board/normalise';
import { boardEvent, focusEvents } from '../guidance-board/to-events';
import type { GuChange, GuGuidancePoint as Point, GuidanceEvent, GuReviewItem } from '../guidance-upgrades-types';
import type { GbRow } from '../guidance-board/types';

const point=(v:number,extra:Partial<Point>={}):Point=>({
  low:v, high:v, midpoint:v, period:'FY27',metric:'REVENUE',isGrowthRate:false,unit:'Cr',currency:'₹',...extra,
});
const up=(b=1000,a=1200)=>makeChange(point(b),point(a,{raw:'We raise FY27 revenue guidance to ₹'+a+' crore from ₹'+b+' crore'}));
const event=(changes:GuChange[],extra:Partial<GuidanceEvent>={})=>({
  ticker:'TEST',company:'Test',market:'IN',announcement_date:'2026-11-06',guidance_event_id:'x',
  verification:'VERIFIED',classification:'RAISE',sources:[],changes,...extra,
}) as GuidanceEvent;
const record=(changes:GuChange[],extra:Partial<GuidanceEvent>={})=>fromEvent(event(changes,extra),'2027-01-03T11:00:00Z')!;
const sentence=(s:string)=>record(extractGuidance(s));

test('a ₹200 Cr midpoint increase is a 20% revision, and contains no implied annual growth without an actual',()=>{
  const text='We are raising our consolidated FY27 revenue guidance from ₹1,000 Cr to ₹1,200 Cr.';
  const [c]=extractGuidance(text);
  assert.equal(c.before?.raw,'₹1,000 Cr');
  const r=record([c]),g=r.ch[0];
  assert.equal(r.k,'RAISE');assert.equal(g.absolute,200);assert.equal(g.d,20);
  assert.equal(g.scope,'consolidated');assert.equal(g.yoy,false);assert.equal(g.bps,null);
  assert.match(r.text![0],/raising our consolidated/);
});
test('quoted margin points differ from growth rates, and guided YoY must be explicit',()=>{
  const r=sentence('We raised FY27 EBITDA margin guidance from 17% to 19%.');
  assert.equal(r.k,'RAISE');assert.equal(r.ch[0].name,'EBITDA margin');
  assert.equal(r.ch[0].bps,200);assert.equal(r.ch[0].d,2);assert.equal(r.ch[0].yoy,false);
  const v=sentence('We raised FY27 volume growth guidance to 20% from 12% YoY.');
  assert.equal(v.ch[0].d,8);assert.equal(v.ch[0].yoy,true);assert.equal(v.ch[0].bps,null);
  const g=sentence('The company raised FY27 revenue growth outlook to 25% YoY from 22% YoY.');
  assert.equal(g.ch[0].d,3);assert.equal(g.ch[0].yoy,true);
});
test('a mixed disclosure preserves capex as a separate operating metric',()=>{
  const c=extractGuidance('We raised FY27 capex guidance to ₹500 crore from ₹400 crore.');
  assert.equal(record(c).k,'UNSURE');
  const r=record([...c,up()]);
  assert.equal(r.k,'RAISE');assert.equal(r.ch.find(x=>x.name==='Capex')?.absolute,100);
});
test('first guidance, reiterations and contradictions cannot be credited as a raise',()=>{
  const first=record([{...up(),before:null}]);
  assert.equal(first.k,'INITIATE');assert.equal(first.ch[0].d,null);
  const same=record([up(1200,1200)]);assert.equal(same.k,'REAFFIRM');
  const maintained=sentence('We reaffirm FY27 revenue guidance of ₹1,200 crore from ₹1,000 crore.');
  assert.equal(maintained.k,'UNSURE');assert.equal(maintained.ch[0].d,null);
  const conflict=record([up()],{sourceConflict:{metric:'REVENUE',period:'FY2027'} as GuidanceEvent['sourceConflict']});
  assert.equal(conflict.k,'UNSURE');assert.equal(conflict.ch[0].absolute,null);
  const firstQueue=fromFirst({status:'first_guidance',figures:['Sales FY27 new ₹1,200 Cr'],firstPoints:[point(1200)],market:'IN',announcement_date:'2026-11-02',ticker:'TEST'} as GuReviewItem,'2027-01-03')!;
  assert.equal(firstQueue.ch[0].b,null);assert.equal(firstQueue.ch[0].a[0],1200);
});
test('dates, reporting scope, units, actuals and long-term outlook require a like-for-like basis',()=>{
  assert.equal(periodLabel('FY 2026–27','IN'),'FY27');assert.equal(periodLabel('Q2 FY2027'),'Q2 FY27');
  assert.notEqual(periodLabel('FY 2026-27','US'),'FY27');
  const p=up().after;
  for(const old of [
    {period:'FY26'},{period:'Q1 FY27'},{period:'CY27'},{grain:'QUARTER'},{metric:'BACKLOG'},
    {basis:'GAAP'},{raw:'Standalone revenue'},{isGrowthRate:true},{currency:'$'},{unit:'shares'},
    {valueKind:'ACTUAL'},{periodKind:'MULTI_YEAR_CAGR'},
  ] as Partial<Point>[]){
    const c=makeChange(point(1000,old),{...p,basis:'NON_GAAP',raw:'We raised consolidated revenue guidance to ₹1200 crore'});
    const r=record([c]);assert.equal(r.k,'UNSURE',JSON.stringify(old));assert.equal(r.ch[0].d,null);
  }
  assert.equal(record([up()],{announcement_date:'2026-02-29'}),null);
  assert.equal(record([up()],{announcement_date:'2027-01-04'}),null);
  assert.equal(record([up()],{announcement_date:'2027-03-31'}),null);
  assert.equal(fromEvent(event([up()],{announcement_date:'2027-04-01'}),'2027-04-02')?.k,'UNSURE');
  assert.equal(sentence('We have increased FY27 revenue from ₹1000 crore to ₹1200 crore.').k,'UNSURE');
});
test('same-currency units convert before direction and amount comparisons, and each range is retained',()=>{
  const c=makeChange(point(1000,{low:900,high:1100,currency:'USD',unit:'million'}),point(1.2,{low:1.1,high:1.3,unit:'B',currency:'$',raw:'We raised revenue guidance to $1.1–1.3 billion'}));
  const r=record([c],{market:'US'});
  assert.equal(r.k,'RAISE');assert.deepEqual(r.ch[0].b,[0.9,1.1]);assert.deepEqual(r.ch[0].a,[1.1,1.3]);
  assert.equal(r.ch[0].absolute,0.2);assert.equal(r.ch[0].d,20);
  assert.equal(toChange(makeChange(point(1000),point(1200,{low:1300,high:1100}))),null);
  const spread=record([makeChange(point(1000),point(1100,{low:900,high:1300}))]);
  assert.equal(spread.k,'UNSURE');assert.equal(spread.ch[0].d,null);
});
test('duplicate documents cannot build an upgrade streak and a cut breaks the sequence',()=>{
  const statement=(day:string,b:number,a:number)=>record([makeChange(point(b),point(a,{raw:'We '+(a>b?'raise':'cut')+' FY27 revenue guidance to ₹'+a+' crore from ₹'+b+' crore'}))],{guidance_event_id:day,classification:a>b?'RAISE':'DOWNGRADE',announcement_date:day});
  const first=statement('2026-09-10',900,1000),second=statement('2026-10-10',1000,1200),cut=statement('2026-10-15',1200,1050),last=statement('2026-11-05',1050,1200);
  const history=tidy([last,cut,second,first,{...first,id:'dup'}]);
  assert.equal(history.repeats,1);assert.deepEqual(history.rows.map(r=>r.ch[0].streak),[1,2,0,1]);
  assert.equal(history.rows[3].ch[0].reversal,true);
  assert.equal(sameGuide(first.ch[0],{...first.ch[0],basis:'GAAP'}),false);
  const records=tidy([first,{...first,id:'clash',ch:second.ch}]);
  assert.deepEqual(records.rows.map(r=>r.k),['UNSURE','UNSURE']);
});
test('Focus cannot reintroduce a held or superseded comparison through a raw candidate',()=>{
  const current=record([up()]) as GbRow;
  const earlier=event([up()],{announcement_date:'2026-10-16',guidance_event_id:'earlier'});
  assert.equal(focusEvents([current],[earlier]).length,1);
  assert.equal(boardEvent(current).changes[0].absoluteChange,200);
  assert.equal(focusEvents([{...current,newer:'2026-12-01'}],[]).length,0);
});
test('the dated disclosure must support the new figure, and an exchange timestamp beats a recycled media date',()=>{
  const url='https://nsearchives.nseindia.com/corporate/CUPID_30092026195955_SE_Intimation_Press_Release_Q2_FY27_Business_Update.pdf';
  const meta={announcement_date:'2026-12-11',primarySourceUrl:url,primarySourceDate:'2026-12-11'};
  const r=record([up(250,275)],meta);
  assert.equal(r.k,'UNSURE');assert.match(r.review![0],/2026-09-30/);
  const alt={url:'https://example.com/new.pdf',tier:'PRIMARY' as const,name:'Issuer',type:'IR',date:'2026-12-11',claims:[{metric:'REVENUE' as const,period:'FY27',display:'₹275 Cr',low:275,high:275}]};
  const fixed=record([up(250,275)],{...meta,sources:[alt]});
  assert.equal(fixed.k,'RAISE');assert.equal(fixed.src.u,alt.url);
});
test('a guidance floor, a product target or beating the raised guide does not establish a company upgrade',()=>{
  for(const raw of ['We raised FY27 guidance to ₹250+ Cr','We raised FY27 guidance to ₹250 Cr+','We raised FY27 guidance to >₹250 Cr',
    'We raised FY27 net product revenue guidance to ₹250 Cr',
    'FY27 sales of ₹250 Cr are expected to exceed our raised guidance.',
    'Revenue of ₹250 Cr, above its previously increased guidance.']){
    const r=record([makeChange(point(200),point(250,{raw}))]);
    assert.equal(r.k,'UNSURE',raw);assert.equal(r.ch[0].d,null);
  }
});
test('a later cash flow floor does not turn the revenue outlook into an adjusted or one-sided target',()=>{
  const text='We are raising our fiscal 2027 outlook to $50.4 billion in revenue, 6.5% core operating margin, $22.25 in core EPS and more than $1.8 billion in adjusted free cash flow.';
  const p=extractGuidance(text).find(c=>c.metric==='REVENUE')!.after;
  assert.equal(p.midpoint,50.4);assert.equal(p.basis,'UNSTATED');
  const r=record([makeChange(point(48,{currency:'$',unit:'B'}),p)],{market:'US'});
  assert.equal(r.k,'RAISE');assert.equal(r.ch[0].d,5);
});
test('a PDF line wrap after & cannot attach the second annual floor to the quarter in an earlier heading',()=>{
  const text='Q2 FY27 Revenue Expected to Cross ₹200 Cr; FY27 Revenue Guidance Raised to ₹800+ Cr &\n Net Profit Guidance to ₹250+ Cr';
  const p=extractGuidance(text).find(c=>c.metric==='NET_PROFIT')!;
  assert.equal(p.after.period,'FY27');assert.match(toChange(p)?.review??'',/One-sided/);
});
test('a range cannot become an exact point upgrade by dropping the upper endpoint',()=>{
  const text='We are raising our FY27 revenue growth guidance to around 30%, from 26 to 30% earlier.';
  const r=sentence(text);
  assert.deepEqual(r.ch[0].b,[26,30]);assert.deepEqual(r.ch[0].a,[30,30]);
  assert.match(r.ch[0].review??'',/Approximate/);assert.equal(r.ch[0].d,null);
  const clipped=sentence('FY27 revenue growth guidance of 30% from 26 to 30% earlier.');
  assert.match(clipped.ch[0].review??'',/Range narrowed/);
});
test('credit and deposits move 100 bp apiece, neither gets matched to credit cost or a sales growth rate',()=>{
  const credit=extractGuidance('FY27 credit growth guidance increased from 12–14% to 13–15%.')[0];
  const deposit=extractGuidance('FY27 deposit growth guidance raised from 10–12% to 11–13%.')[0];
  const a=toChange(credit)!,b=toChange(deposit)!;
  assert.equal(a.name,'Credit growth');assert.equal(a.bps,100);assert.equal(b.name,'Deposit growth');assert.equal(b.bps,100);
  assert.equal(sameGuide(a,b),false);assert.equal(a.e,null);assert.equal(a.yoy,false);
  for(const raw of ['Credit cost 0.6%','NIM 3%','ROA 2%','GNPA 1%','NNPA 1%']){
    const prior={...credit.before!,raw,comparisonText:undefined};
    const c=toChange(makeChange(prior,credit.after))!;assert.equal(c.d,null,raw);
  }
  assert.equal(record([credit,deposit]).k,'UNSURE');
});
test('PAT and PBT definitions, basis-point expansion and conditional expectations remain separate',()=>{
  const current=extractGuidance('FY27 PAT margin guidance revised to 10–12% from 15%.')[0];
  assert.equal(toChange(current)?.name,'PAT margin');
  for(const raw of ['PBT margin 15%','EBITDA margin expansion 70–100 bps','PAT margin medium term','PAT margin when stable']){
    const prior={...current.before!,raw,comparisonText:undefined};
    assert.equal(toChange(makeChange(prior,current.after))?.bps,null,raw);
  }
  const expansion=toChange(makeChange(current.before,{...current.after,raw:'EBITDA margin expansion of 70 to 100 bps',comparisonText:undefined}))!;
  assert.equal(expansion.name,'EBITDA margin expansion');assert.match(expansion.review??'',/Margin change/);
});
test('acquisition scope and power units must be comparable before computing a change',()=>{
  const revised=point(312.5,{low:300,high:325,raw:'FY27 post-merger revenue guidance raised to ₹300–325 crore'});
  const old=point(287.5,{low:275,high:300,raw:'FY27 post-merger revenue guidance of ₹275–300 crore'});
  assert.equal(toChange(makeChange(old,revised))?.d,8.7);
  for(const raw of ['FY27 revenue excluding mergers','revenue target',''])assert.equal(toChange(makeChange({...old,raw},revised))?.d,null);
  const cap=extractGuidance('FY30 operational capacity target increased from 10 GW to 15 GW.')[0];
  assert.equal(toChange(cap)?.u,'GW');assert.equal(toChange(cap)?.d,50);
  const mismatch=extractGuidance('FY30 operational capacity target increased from 10 GW to 15 GWh.')[0];
  assert.equal(toChange(mismatch)?.d,null);
});
test('a blank, a prior floor, an aspiration and a qualitative target do not produce a revision',()=>{
  const growth=extractGuidance('We raised FY27 revenue growth guidance to 80% from 60%.')[0];
  for(const raw of ['previous guidance of at least 60%','doubling our revenue','mid-teens','three to four years']){
    assert.equal(toChange(makeChange({...growth.before!,raw,comparisonText:undefined},growth.after))?.d,null);
  }
  assert.equal(toChange(makeChange(point(1200),point(1300)))?.d,null);
});
test('a stated 70–100 bp expansion is never printed as 70–100% margin',()=>{
  const text='We reaffirm our FY27 EBITDA margin expansion guidance of 70–100 bps.';
  const c=toChange(extractGuidance(text)[0])!;
  assert.equal(c.u,'bps');assert.equal(c.pct,false);assert.equal(c.d,null);
  assert.match(c.review??'',/Margin change/);
  const booking=toChange(extractGuidance('FY27 booking guidance raised from ₹39,000 Cr to at least ₹40,000 Cr.')[0])!;
  assert.equal(booking.name,'Booking value');assert.match(booking.review??'',/One-sided/);assert.equal(booking.d,null);
});

test('ICICIGI FY29 insurance metrics are separate even in cached first statements',()=>{
  const base=record([up()]);
  const measure=(quote:string,n:number)=>({...base.ch[0],m:'OTHER' as const,name:'Other measure',per:'FY29',quote,
    b:null,a:[n,n] as [number,number],pct:true,u:'%',cur:'',d:null});
  const first=(id:string,quote:string,n:number)=>({...base,id,k:'INITIATE' as const,ch:[measure(quote,n),measure('RoE sustained at 17% - 20%',17)]});
  const a=first('a','5% Outperformance maintained in Large-Cat Loss Share',5);
  const b=first('b','CoR advantage sustained 10+pp over industry',10);
  const rows=tidy([a,b]).rows;
  assert.deepEqual(rows.map(x=>x.k),['INITIATE','INITIATE']);
  assert.deepEqual(rows.map(x=>x.ch[0].name),['Large catastrophe loss share','Combined ratio advantage']);
  assert.equal(rows[1].ch[0].u,'+pp');assert.equal(rows[1].ch[0].pct,false);
  assert.equal(rows[0].ch[1].name,'Return on equity');
  assert.equal(a.ch[0].name,'Other measure');
  assert.equal(sameGuide(measure('Rate of A',10),measure('Rate of B',12)),false);
  assert.equal(sameGuide(measure('Rate of A',10),measure('Rate of A',10)),true);
});
test('CUB cost-to-income disclosures conflict but industry-relative credit growth is a separate metric',()=>{
  const item=(raw:string,n:number)=>fromFirst({status:'first_guidance',figures:[raw],firstPoints:[
    point(n,{raw,metric:'OTHER',unit:'%',currency:undefined,isGrowthRate:true})],market:'IN',announcement_date:'2026-10-28',ticker:'TEST'} as GuReviewItem,'2027-01-03')!;
  const a=item('We expect CIR in the range of 48% to 50% for the current financial year.',48);
  const b=item('Our cost-to-income will largely be in the range of 45% to 47% for FY27.',45);
  assert.equal(a.ch[0].name,'Cost-to-income ratio');
  assert.deepEqual(tidy([{...a,id:'a'},{...b,id:'b'}]).rows.map(x=>x.k),['UNSURE','UNSURE']);
  assert.equal(sameGuide(item('Credit growth of 2%, 3% above the industry',2).ch[0],item('Credit growth of 15%',15).ch[0]),false);
});
