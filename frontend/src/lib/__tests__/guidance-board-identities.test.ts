import test from 'node:test';
import assert from 'node:assert/strict';
import {coversFirst, uniqueDisclosures} from '../guidance-board/identity';
import {fromFirst, tidy} from '../guidance-board/normalise';
import {cachedBoard, mergeRecords} from '../guidance-board/server';
import {filterRows, GB_DEFAULT, recordKey} from '../guidance-board/view';
import {partTests, studyRows} from '../guidance-board/study';
import {guidedRate} from '../guidance-board/growth-display';
import type {GbRecord,GbRow,GbChange,GbPayload} from '../guidance-board/types';
import type {GuReviewItem} from '../guidance-upgrades-types';

const target=(name:string,low:number,high=low,per='FY27'):GbChange=>({
  m:'OTHER',name,pct:true,per,a:[low,high],b:null,d:null,e:null,u:'%',cur:'',
});
function record(t:string,d:string,ch:GbChange[]):GbRecord{
  return {m:'IN',id:t+'-OTHER',n:t,t,d,k:'INITIATE',ch,first:'',fl:[],also:[],why:'',
    src:{u:'https://example.test/filing',ty:'filing',n:'Issuer'}};
}
const insurance=(c:GbChange)=>record('ICICIGI','2026-09-29',[{...c,per:'FY29'},target('Return on equity',17,20,'FY29')]);
const loss=insurance(target('Large catastrophe loss share',5));
const cor=insurance({...target('Combined ratio advantage',10),u:'+pp',pct:false});
const quote='Hence, we project NIM in the range of 3.85% to 3.95% for Q3 and Q4.';
const nim=(per:string):GbChange=>({...target('Net interest margin',3.85,3.95,per),m:'REVENUE_GROWTH',quote});
const first=record('CUB','2026-10-28',[target('Return on assets',1.6),target('Cost-to-income ratio',45,47),
  target('Credit growth above industry',2,3),nim('Q3 FY27'),nim('Q4 FY27')]);
const second=record('CUB','2026-10-28',[target('Cost-to-income ratio',48,50)]);
const original=[loss,cor,first,second];
const view=(rows:GbRecord[])=>filterRows(rows as GbRow[],{...GB_DEFAULT,kind:'ALL'},{now:'2027-01-03',held:new Set(),seenAt:null});

test('same-day first targets retain distinct measures, both conflicting ranges and both quarters',()=>{
  const {rows,repeats}=tidy([...original,{...cor,ch:[...cor.ch].reverse()}]);
  assert.equal(repeats,1);
  assert.equal(rows.length,4);
  assert.equal(new Set(rows.map(r=>r.id)).size,4);
  assert.deepEqual(rows.filter(r=>r.t==='ICICIGI').map(r=>r.k),['INITIATE','INITIATE']);
  const cub=rows.filter(r=>r.t==='CUB');
  assert.deepEqual(cub.map(r=>r.k),['UNSURE','UNSURE']);
  assert.deepEqual(cub.map(r=>r.ch.find(c=>c.name==='Cost-to-income ratio')?.a),[[45,47],[48,50]]);
  assert.deepEqual(cub[0].ch.slice(-2).map(c=>[c.m,c.per]),[['OTHER','Q3 FY27'],['OTHER','Q4 FY27']]);
  assert.deepEqual(tidy([...original].reverse()).rows.map(r=>r.id).sort(),rows.map(r=>r.id).sort());
  assert.deepEqual(uniqueDisclosures(rows),rows);
  assert.equal(tidy([loss,{...loss}]).rows[0].id,loss.id);
  assert.equal(coversFirst(loss,cor),false);
  assert.equal(coversFirst(loss,{...loss,ch:loss.ch.slice(1)}),true);
  assert.equal(coversFirst(first,second),false);
});

test('old cached boards and filters preserve the four rows without changing upstream objects',()=>{
  const legacy={v:10,market:'IN',rows:original} as GbPayload;
  const fixed=cachedBoard('IN',legacy)!;
  assert.equal(cachedBoard('US',legacy),null);
  assert.equal(new Set(fixed.rows.map(r=>r.id)).size,4);
  assert.equal(new Set(legacy.rows.map(r=>r.id)).size,2);
  assert.equal(view([...original,cor]).length,4);
  assert.equal(new Set(view(original).map(recordKey)).size,4);
  assert.equal(view([...fixed.rows,...fixed.rows]).length,4);
  assert.equal(first.ch[3].m,'REVENUE_GROWTH');
  assert.equal(fixed.rows[2].ch[3].m,'OTHER');
});

test('NIM in two quarters is not revenue growth, and two identical quarter entries count once',()=>{
  const item={id:'cub',market:'IN',ticker:'CUB',status:'first_guidance',figures:[quote],announcement_date:'2026-10-28',
    firstPoints:['Q3 FY27','Q4 FY27','Q3 FY27'].map(period=>({period,metric:'REVENUE_GROWTH',low:3.85,high:3.95,
      isGrowthRate:true,midpoint:3.9,unit:'%',raw:quote}))} as GuReviewItem;
  const r=fromFirst(item,'2027-01-03')!;
  assert.deepEqual(r.ch.map(c=>[c.m,c.name,c.per]),[['OTHER','Net interest margin','Q3 FY27'],['OTHER','Net interest margin','Q4 FY27']]);
  assert.equal(guidedRate({...r,head:0} as GbRow),null);
});

test('partial refresh never transfers a sibling’s observation or loses its id',()=>{
  const old=[{...loss,first:'one'},{...cor,first:'two'}];
  const merged=mergeRecords(old,[cor,loss],'2027-01-03');
  const match=merged.find(r=>r.ch[0].name===loss.ch[0].name)!;
  assert.equal(match.first,'one');
  const partial=mergeRecords(merged,[loss],'2027-01-03');
  assert.equal(partial.length,2);
  assert.equal(partial.find(r=>r.id===match.id)?.first,'one');
  assert.equal(partial.find(r=>r.id!==match.id)?.first,'two');
});

test('study and factors count only distinct typed disclosures when cached ids collide',()=>{
  const raise=(n:number)=>({...loss,k:'RAISE',head:0,px:{react:1,reactA:1,f:[1,1,1,1]},
    ch:[{...target('Sales',n),m:'REVENUE',pct:false,u:'Cr',b:[100,100],d:n-100}]}) as GbRow;
  const rows=[raise(110),raise(110),raise(115)];
  assert.equal(studyRows(rows,0)[0].react.n,2);
  assert.equal(partTests(rows)[0].n,2);
});
