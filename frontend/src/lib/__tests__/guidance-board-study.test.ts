import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announcementFactors, partTests, studyRows } from '../guidance-board/study';
import { researchFor } from '../guidance-board/research';
import type { GbChange, GbRow } from '../guidance-board/types';

const sales:GbChange={m:'REVENUE',name:'Revenue',per:'FY27',b:[100,100],a:[110,110],scope:'consolidated',cur:'₹',u:'Cr',pct:false,d:10,e:10};
const margin:GbChange={...sales,m:'OP_MARGIN',name:'Operating margin',cur:'',u:'%',pct:true,b:[12,12],a:[12.5,12.5],d:0.5};
const orders:GbChange={...sales,m:'BACKLOG',name:'Orders',a:[100,100],d:0};
function event(ch:GbChange[]=[sales,margin,orders],i=0):GbRow {
  const d=new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10);
  return {k:'RAISE',d,ch,head:0,src:{u:'https://example.com/issuer'},fl:[],why:'',cred:{cut:0,raised:0,repeated:0},
    px:{react:1,reactA:0.5,f:[2,null,i,4],last:100,pre:101,lastD:d}} as unknown as GbRow;
}
test('Announcement revision, margin and visibility points agree with live formulas',()=>{
  for(const row of [event(),event([margin]),event([{...sales,b:[100,120],a:[110,121],d:5}])]){
    const f=announcementFactors(row)!;
    const points=researchFor(row,undefined,row.d,null).parts;
    for(const k of ['revision','margin','visibility'] as const){
      assert.equal(f[k],points.find(p=>p.name.toLowerCase()===k)?.points);
    }
  }
  assert.equal(announcementFactors(event())!.dual,true);
  assert.equal(announcementFactors(event([sales,{...margin,per:'FY28'}]))!.margin,null);
  assert.equal(announcementFactors(event([sales,{...orders,scope:'standalone'}]))!.visibility,null);
});
test('Historical grouping cannot read delivery, live ranks, analyst data or future-population priors',()=>{
  const rows=Array.from({length:42},(_,i)=>event([{...sales,a:[101+i%10,101+i%10],d:1+i%10}],i*15));
  const guard=rows.map(r=>new Proxy(r,{get(target,key,recv){
    if(['cred','research','delivery','newer','sc','gap','tide','est','bc'].includes(String(key)))throw Error('Read '+String(key));
    return Reflect.get(target,key,recv);
  }}));
  assert.deepEqual(studyRows(guard,0.4),studyRows(rows,0.4));
  const parts=partTests(guard);
  assert.deepEqual(parts.map(p=>p.k),['revision','margin','visibility']);
  assert.equal(parts[0].n,42);assert.ok(parts[0].lo!=null);
  assert.equal(parts[1].n,0);
});
test('Absolute thresholds remain fixed, rate changes use points and two-day price moves cannot select groups',()=>{
  const row=event([{...sales,a:[109.9,109.9],d:9.9}],2);
  row.px!.reactA=27;
  const raisedRate=event([{...margin,a:[15,15],d:3}],5);
  const study=studyRows([row,raisedRate],0.4);
  assert.deepEqual(study.map(x=>x.id),['raise','large','smaller']);
  assert.equal(study[1].f[2].med,4.6);
  assert.equal(study[2].f[2].med,1.6);
  assert.equal(study[0].f[1].n,0);
  assert.equal(studyRows([row,...Array(20).fill(raisedRate)],0.4).find(x=>x.id==='smaller')!.f[2].n,1);
});
test('Exclude missing or unverified targets, invalid amounts and missing 20-session returns',()=>{
  for(const r of [event([{...sales,review:'mismatch'}]),event([{...sales,b:null}]),event([{...sales,b:[-10,-10]}]),
      {...event(),review:['conflicting target']},{...event(),src:{...event().src,u:null}}]){
    assert.equal(announcementFactors(r),null);
    assert.deepEqual(studyRows([r],0.4),[]);
  }
  const r=event();
  r.px!.f[2]=null;
  assert.equal(partTests([r])[0].n,0);
});
test('A small subset cannot inherit its confidence from other dates and unavailable factors are never zero-filled',()=>{
  const rows=Array.from({length:50},(_,i)=>event(i<16?[sales,{...margin,d:i%2?1:0.5}]:[sales],i<16?i:i*12));
  const [,m,o]=partTests(rows);
  assert.equal(m.n,16);assert.equal(m.st,'EARLY');assert.equal(m.lo,null);
  assert.equal(o.n,0);assert.equal(o.ic,null);
});
