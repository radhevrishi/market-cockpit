import test from 'node:test';
import assert from 'node:assert/strict';
import {collapseReviews,reviewDisclosure,readingKey} from '../guidance-board/disclosure-review';
import entries from '../guidance-board/india-disclosures.json';
import {boardCoverage,boardQuery,parseBoard,startView} from '../guidance-board/view';
import type {GbRecord,GbRow} from '../guidance-board/types';
import {comparisonIssue} from '../guidance-board/comparison';
import type {GuChange} from '../guidance-upgrades-types';

const day='2027-01-02';
function park(keys:number):GbRecord{
  const x=entries.filter(a=>a.ticker==='PARKHOTELS')[keys===472?0:1];
  return {id:x.id,m:'IN',t:x.ticker,n:x.ticker,d:x.indexed,first:day,k:'UNSURE',also:[],fl:[],why:'',
    src:{u:x.origin,n:'Presentation',ty:'Presentation',primary:true},
    ch:[{per:'FY30',a:[6719,6719] as [number,number],quote:'Hotel 87 6,719keys'},
      {per:'FY27',a:[keys,keys] as [number,number],quote:'Development Update – FY27 12 HOTELS 472 KEYS'}]
      .map(x=>({...x,m:'OTHER',name:'Keys',cur:'',u:'',pct:false,b:null,d:null,e:null}))};
}
test('distinct readings of one event each require an exact match and count once after review',()=>{
  const a=park(472),b=park(12);
  assert.equal(a.id,b.id);
  const reviewed=[a,b].map(x=>reviewDisclosure(x,day));
  for(const x of reviewed){
    assert.equal(x.k,'CONTEXT');assert.equal(x.ch.length,0);assert.match(x.src.u!,/#page=19/);
  }
  const one=collapseReviews(reviewed.map(r=>({...r,px:{pre:120} as GbRow['px']})));
  assert.equal(one.length,1);assert.equal(one[0].px,undefined);
  const c=boardCoverage(one as GbRow[]);
  assert.equal(c.counts.CONTEXT,1);assert.equal(c.counts.CHECK+c.counts.RAISE+c.evidence.price,0);
  for(const r of [park(13),{...a,t:'OTHER'},{...a,m:'US' as const},{...a,d:'2026-09-10'},{...a,src:{...a.src,u:'https://example.test/other.pdf'}}])
    assert.equal(reviewDisclosure(r,day).k,'UNSURE');
  assert.equal(reviewDisclosure(a,'2026-09-08'),a);
});
test('historical context requires dated evidence and unique reading keys',()=>{
  assert.equal(new Set(entries.map(x=>x.id+x.fingerprint)).size,entries.length);
  for(const x of entries){
    assert.ok(x.day<=x.filed&&x.excerpt.length>10&&x.detail.length>20);
    assert.ok(x.page>0);
    assert.equal(new URL(x.url).protocol,'https:');
  }
});
test('company search links can explicitly include stocks below both lines',()=>{
  for(const levels of [true,false]){
    const v={...startView,f:{...startView.f,levels,kind:'CONTEXT' as const}};
    assert.deepEqual(parseBoard(new URLSearchParams(boardQuery(v))),v);
  }
});
test('future issuers cannot turn prior questions, volume or profit growth into sales upgrades',()=>{
  const p={period:'FY28',metric:'REVENUE_GROWTH',unit:'%',isGrowthRate:true};
  for(const raw of ['Analyst: Could revenue grow 15%?','We expect 15% volume growth','Our FY28 profit growth is targeted at 15%','Growth in terms of volumes is 15%']){
    const c={metric:p.metric,before:{...p,raw},after:{...p,raw:'We raised FY28 sales growth guidance to 22%'}} as GuChange;
    assert.ok(comparisonIssue(c,[15,15],[22,22],'IN','2027-04-04'));
  }
});

test('same transcript in a different metric order retains review, any changed evidence reopens it',()=>{
  const base=park(12);
  const a=base.ch[0],b={...a,per:'Q2 FY27',quote:'Management outlook'};
  const key=readingKey({...base,ch:[a,b]});
  assert.equal(readingKey({...base,ch:[b,a]}),key);
  for(const ch of [[b,a,a],[a],[{...b,per:'FY27'},a],[a,{...b,quote:'New outlook'}]])
    assert.notEqual(readingKey({...base,ch}),key);
});
