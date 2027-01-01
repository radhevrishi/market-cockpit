import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidates,guidanceSignal,latestResults,quarter,snapshotBasis} from '../screener/hidden-research';
import {measure} from '../guidance-board/normalise';
import type {GbChange,GbRow} from '../guidance-board/types';
import type {BookRow} from '../results-book';
const d='2026-12-30',asOf='2026-12-31';
const bars=[100,100,105].map((c,i)=>({c,d:'2026-12-'+(29+i),h:c+1,l:c-1,o:c,v:10}));
const ix=bars.map(x=>({d:x.d,c:1000}));
function change(m:GbChange['m']='REVENUE',x=100,y=110,pct=false):GbChange{
  return {m,b:[x,x],a:[y,y],pct,quote:'Guidance revised',scope:'standalone',per:'FY27',name:m,u:pct?'%':'Cr',cur:pct?'':'₹',...measure(m,pct,[x,x],[y,y])};
}
const row={m:'IN',t:'TEST',k:'RAISE',d,ch:[change()],src:{u:'https://example.invalid/a'}} as GbRow;
const get=(r:Partial<GbRow>={},more:GbRow[]=[])=>candidates([{...row,...r},...more],asOf,asOf).get('TEST');
test('the 10% sales, five point growth and 5% reaction boundaries are inclusive, without rounded near misses',()=>{
  assert.ok(get());assert.ok(get({ch:[change('REVENUE_GROWTH',10,15,true)]}));
  assert.equal(get({ch:[change('REVENUE_GROWTH',10,14.999,true)]}),undefined);
  assert.equal(get({ch:[change('REVENUE',100,109.999)]}),undefined);
  assert.equal(get({ch:[change('BACKLOG')]}),undefined);
  assert.equal(guidanceSignal(row,bars,ix,asOf,asOf)?.level,100);
  assert.equal(guidanceSignal(row,[...bars.slice(0,2),{...bars[2],c:105.001}],ix,asOf,asOf),undefined);
  assert.ok(guidanceSignal(row,[...bars.slice(0,2),{...bars[2],o:94,l:93,c:94,h:95}],ix,asOf,asOf));
});
test('no stale, superseded, other-market, unlinked or incompatible guidance',()=>{
  for(const x of [{k:'INITIATE'},{m:'US'},{newer:d},{review:['mixed basis']},{d:'2026-11-01'},{d:'2027-01-01'},{src:{u:null}},
    {ch:[{...change(),review:'merger'}]},{ch:[{...change(),per:'FY25'}]}])assert.equal(get(x as Partial<GbRow>),undefined);
  assert.ok(get({d:'2026-11-02'}));
  assert.equal(guidanceSignal(row,[bars[0],bars[2]],ix,asOf,asOf),undefined);
});
test('same-day and subsequent profit cuts disqualify an upgrade. Only same-scope earnings impact is shown',()=>{
  const cut=change('OP_MARGIN',16,14,true);
  assert.equal(get({ch:[change(),cut]}),undefined);
  assert.equal(get({},[{...row,d:asOf,k:'CUT',ch:[cut]}]),undefined);
  const x=change('EPS',2,3);
  assert.ok(guidanceSignal({...row,ch:[change(),x]},bars,ix,asOf,asOf)?.impact);
  assert.equal(guidanceSignal({...row,ch:[change(),{...x,scope:'consolidated'}]},bars,ix,asOf,asOf)?.impact,undefined);
});
test('a later weak result takes precedence, a conflicting print or unsupported profit base blocks the event',()=>{
  const r={t:'TEST',fd:d,sg:20,pg:25,q:'Q2 FY27',tm:d+'T09:14:00+05:30'} as BookRow;
  const weak={...r,sg:10,fd:asOf};
  assert.equal(latestResults([weak,r],asOf).get('TEST')?.sg,10);
  assert.equal(latestResults([r,{...weak,fd:d}],asOf).size,0);
  assert.equal(quarter(r,null,asOf)?.preOpen,true);
  assert.equal(quarter({...r,tm:d+'T03:45:00Z'},null,asOf)?.preOpen,false);
  assert.equal(quarter({...r,cadence:'half-yearly'},null,asOf),null);
  assert.equal(quarter({...r,cadence:'unverified'},null,asOf),null);
  assert.equal(quarter({...r,turn:'profit'},null,asOf),null);
  assert.equal(quarter({...r,q:'FY27'},null,asOf),null);
  assert.equal(quarter(r,Date.parse(asOf)/86400000,asOf),null);
});
test('same-day corrected closes change the scan input, unrelated live prices do not',()=>{
  const base={n:'Test',sesD:Date.parse(asOf)/86400000,sesC:null,px:99,pxAt:d};
  const missing=snapshotBasis(base,asOf);
  assert.equal(missing.close,null);
  assert.deepEqual(snapshotBasis({...base,px:180},asOf),missing);
  const added=snapshotBasis({...base,pxAt:asOf},asOf);
  assert.equal(added.close,99);
  const corrected=snapshotBasis({...base,pxAt:asOf,sesC:120},asOf);
  assert.equal(corrected.close,120);
  assert.notDeepEqual(corrected,added);
  assert.deepEqual(snapshotBasis({...base,sesC:120,sesD:base.sesD-1},asOf),missing);
});
