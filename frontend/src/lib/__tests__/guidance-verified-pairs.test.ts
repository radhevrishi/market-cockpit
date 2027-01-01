import test from 'node:test';
import assert from 'node:assert/strict';
import { applyVerifiedPairs } from '../guidance-board/verified-pairs';
import { tidy } from '../guidance-board/normalise';
import type { GbChange, GbRecord } from '../guidance-board/types';

const bse=(id:string)=>'https://www.bseindia.com/xml-data/corpfiling/AttachHis/'+id+'.pdf';
const nse=(file:string)=>'https://nsearchives.nseindia.com/corporate/'+file+'.pdf';
const today='2027-01-01';
function row(t:string,d:string,u:string,quote:string,count=1,per='FY27'):GbRecord {
  const ch=Array.from({length:count},(_,i):GbChange=>({m:'REVENUE',name:'Sales',per,b:[1,1],a:[1,1],pct:false,
    cur:'₹',u:'Cr',d:null,e:null,review:'Check',quote:i===count-1?quote:'Adjacent metric'}));
  return {t,m:'IN',id:t+d,n:t,d,k:'UNSURE',first:today,why:'',ch,fl:['wording'],also:[],review:['Check'],src:{n:t,u,ty:'Transcript',primary:true}};
}
const read=(r:GbRecord)=>applyVerifiedPairs([r],today)[0];
const infy=row('INFY','2026-10-28',bse('7982fc61-7765-4981-ab3d-6aec36ba2137'),'our revenue growth guidance is 1% to 2% YoY',3);
test('a reviewed pair never spills into a different issuer, filing, market, period, event or as-of date',()=>{
  const examples:GbRecord[]=[{...infy,m:'US'},{...infy,t:'OTHER'},{...infy,d:'2026-10-23'},{...infy,k:'RAISE'},
    {...infy,src:{...infy.src,u:'https://example.com/'+infy.src.u!.split('/').pop()}},
    {...infy,src:{...infy.src,primary:false}},{...infy,ch:infy.ch.map(c=>({...c,per:'FY28'}))},
    {...infy,ch:infy.ch.map(c=>({...c,quote:'New guidance'}))},{...infy,ch:[...infy.ch,...infy.ch]}];
  for(const sample of examples)assert.equal(read(sample),sample);
  for(const asOf of ['2026-10-24','invalid','2027-02-29'])assert.equal(applyVerifiedPairs([infy],asOf)[0],infy);
});

test('INFY removes deal growth, separates CC growth cut from margin held, and discards date-specific observations',()=>{
  const original:GbRecord={...infy,beat:{revPct:7},est:null,jv:4,next:'2027-01-11',initialPe:{at:'2026-10-28',value:22},px:null};
  const fixed=read(original);
  assert.equal(fixed.k,'CUT');assert.equal(fixed.d,'2026-10-23');assert.match(fixed.why,/2026-10-28/);
  assert.deepEqual(fixed.ch.map(c=>[c.b,c.a,c.d]),[[[1.5,3],[1,2],-0.75],[[20,22],[20,22],0]]);
  assert.equal(fixed.ch[0].basis,'CONSTANT_CURRENCY');assert.equal(fixed.ch[0].yoy,true);
  assert.equal(fixed.px,undefined);assert.equal(fixed.est,undefined);assert.equal(fixed.jv,undefined);
  assert.equal(fixed.next,undefined);assert.equal(fixed.beat,undefined);assert.equal(fixed.initialPe,undefined);
  assert.equal(read(fixed),fixed);assert.equal(original.ch.length,3);assert.equal(original.jv,4);
});

test('three distinct issuer increases preserve ranges, bases, prior sources and unit changes',()=>{
  const s=read(row('SAGILITY','2026-10-29',nse('SAGILITY_29102026100454_IntimationEarningscalltranscriptQ2FY27signed'),"we are raising our FY '27 adjusted EBITDA margin guidance"));
  assert.equal(s.k,'RAISE');assert.equal(s.ch[0].basis,'NON_GAAP');assert.equal(s.ch[0].bps,100);
  assert.deepEqual(s.ch[0].a,[25,26]);
  const steel=read(row('STEELCAS','2026-11-13',bse('4d883447-31ca-4c52-b40f-1e2c0ea1cf49'),'management is maintaining its revenue growth guidance of approximately 30%'));
  assert.equal(steel.k,'RAISE');assert.equal(steel.ch[0].priorSource?.d,'2026-07-30');assert.equal(steel.ch[0].d,5);
  const g=read(row('GRWRHITECH','2026-10-26',bse('b986e278-9f48-4d13-a0c3-f5e2025f8588'),'upgraded our FY27 EBITDA margin guidance by 200 basis points',3));
  assert.equal(g.k,'RAISE');assert.deepEqual(g.ch[0].b,[23,27]);assert.deepEqual(g.ch[0].a,[25,29]);assert.equal(g.ch[0].bps,200);
  assert.equal(g.ch[0].priorSource?.d,'2026-08-07');assert.equal(g.ch.length,1);
});

test('OM Infra compares the same FY27 table in two distinct primary filings',()=>{
  const r=read(row('OMINFRAL','2026-11-18',bse('680ddaa0-9b43-4c34-89bb-5ef96b7365f1'),'Rs. 600-700 Crores',2));
  assert.equal(r.k,'CUT');assert.equal(r.ch[0].d,-10.34);assert.equal(r.ch[1].bps,-250);
  assert.match(r.src.u!,/18112026.*#page=33/);
  for(const c of r.ch)assert.match(c.priorSource!.u,/26092026.*#page=33/);
});

test('JSL is mixed and per-ton figures are separate from company EBITDA',()=>{
  const r=read(row('JSL','2026-10-28',bse('a4571bdb-eb61-4885-9135-b151e295d4c4'),'The capex and net debt guidance range remains unchanged',2));
  assert.equal(r.k,'MIXED');assert.equal(r.ch[0].d,-3);assert.equal(r.ch[1].absolute,2000);
  assert.equal(r.ch[1].u,'/ton');assert.equal(r.ch[1].e,null);
});

test('explicit confirmations keep segment figures distinct and restore truncated ranges',()=>{
  const cards=[
    row('RADICO','2026-10-27',bse('f9f21f48-c1dd-4da6-aabb-57871a555bd1'),'we upgrade our Prestige & Above volume growth guidance to 30%',3),
    row('TEMBO','2026-11-21',bse('a071f6d4-305f-4970-8616-c8c8ba8b5495'),'FY27 Revenue Guidance: INR 1,200 Crores'),
    row('CMSINFO','2026-11-18',bse('2f1d7623-f6be-48e9-9b01-f3d64e879683'),'we are reaffirming our FY27 guidance. Services revenue',4),
    row('JNKINDIA','2026-11-06',nse('JNKINDIA23_06112026110944_Q2FY27_investor_presentation'),'continue to maintain our FY27 revenue growth guidance',2),
    row('DBL','2026-11-19',bse('e7d547e0-e32f-41b1-b80d-c0c8975accb4'),'we reiterate our FY27 order inflow guidance',7),
  ];
  assert.equal(applyVerifiedPairs(cards,'2026-11-30')[1],cards[1]);
  const out=applyVerifiedPairs(cards,today);
  assert.deepEqual(out.map(r=>r.ch[0].a),[[20,20],[1600,1600],[2750,2850],[20,25],[10000,12000]]);
  assert.deepEqual(out[3].ch[1].a,[12,14]);
  for(const r of out){assert.equal(r.k,'REAFFIRM');assert.ok(r.ch.every(c=>c.d===0&&!c.review));}
});

test('unsupported comparison, historical targets and conflicting readings never create a verified pair',()=>{
  const a=applyVerifiedPairs([
    row('TMB','2026-12-10',bse('45dcbbd6-ae05-4ec1-85bf-c46a8f0cecff'),'guided for overall advances growth of approximately 21–22%'),
    row('SKYGOLD','2026-10-27',bse('bbd1ad86-10e9-4ce1-9895-ec28d8c961f2'),'we had earlier guided for INR18,000 crores revenue by FY2030',3,'FY30'),
    row('RVNL','2026-11-20',bse('35a6c014-ae05-4886-9aca-00fa062ec09a'),'this year we are targeting growth of around 10-15%',4),
    row('ONWARDTEC','2026-10-16',nse('MD11015_16102026123123_Press_Release'),'FY27 outlook revised upward to 15'),
    row('ONWARDTEC','2026-10-26',bse('241b90ee-ff71-4b38-9674-3baf4653588d'),'we have increased our FY27 outlook',2),
  ],today);
  assert.deepEqual(a.map(r=>r.k),['CONTEXT','CONTEXT','UNSURE','CONTEXT','CONTEXT']);
  assert.ok(a.every(r=>r.ch.every(c=>!c.b&&c.d===null&&c.e===null)));
  assert.equal(a[0].ch[0].name,'Advances growth');assert.equal(a[1].ch.length,0);
  assert.equal(tidy(a).rows.length,4);assert.deepEqual(a[3].ch[0].a,[15,18]);
});
