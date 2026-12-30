import {test} from 'node:test';
import assert from 'node:assert/strict';
import {noticesOf,evidence,salesAcceleration} from '../transformation-rank';
import {candidate,journey,fits,initial} from '../transformation-view';
import type {ListItem} from '../results-book';
const r:ListItem={t:'AEROFLEX',c:'Aeroflex Industries Ltd',tier:'BLOCKBUSTER',ph:'READY',pts:96,fd:'2026-10-28',sg:86.5,pg:164.3,om:13,omp:12,pe:79.3};
const at=Date.parse('2026-12-30'),line={text:'Aeroflex Industries Limited has informed the Exchange about Capacity addition',date:'2026-12-23',source:'Filing'};
const x={t:r.t,facts:evidence([line],at).facts,notices:noticesOf([line,line],at),cash:1.18,roce:19,accel:13.9,url:null};
test('capacity headline is discoverable without credit for commercial execution',()=>{
 const a=candidate(r,x,12.82,false),j=journey(a);
 assert.equal(j.after,true);
 assert.equal(j.level,'Notice only');
 assert.equal(j.active,true);
 assert.equal(j.topics.length,1);
 assert.equal(x.notices.length,1);
 assert.equal(a.milestones.length,0);
 assert.ok(fits(a,{...initial,ids:[4]},at));
 assert.ok(j.hurdle&&Math.abs(j.hurdle-51.3)<.3);
 assert.ok(j.caveat.includes('follows'));
});
test('unverified dates and negative statements earn no notice',()=>{
 assert.deepEqual(noticesOf([{...line,date:''},{...line,date:'2027-01-01'},{...line,text:'Capacity addition cancelled'}],at),[]);
});
test('financial changes alone remain distinct from projects',()=>{
 const a=candidate(r,{...x,notices:[]},0,false);
 assert.equal(journey(a).bucket,'Find the cause');
 assert.equal(journey(a).priority,false);
 assert.equal(salesAcceleration([]),null);
 assert.equal(journey(candidate({...r,gd:'lowered'},x,0,false)).priority,false);
});
test('a late capacity notice cannot substantiate the quarter or pass priority',()=>{
 const a=candidate(r,x,12.82,false),j=journey(a);
 assert.equal(j.priority,false);
 assert.equal(j.bucket,'Await results');
 assert.deepEqual(j.metrics,[7,8]);
 assert.deepEqual(a.milestones,[]);
 assert.equal(a.filed,0);
});
test('all observed milestones survive a shared excerpt without invented intermediate steps',()=>{
 const facts=evidence([{...line,text:'Commissioned a new plant. Received first commercial order. EBITDA margin expanded by 50 bps.'}],at).facts;
 const a=candidate(r,{...x,facts},4,false);
 assert.deepEqual(a.milestones,[3,5,8]);
 assert.equal(a.count,1);
 assert.ok(fits(a,{...initial,stage:'3'},at));
 assert.ok(!fits(a,{...initial,stage:'4'},at));
});
test('legal and cancelled orders earn no demand credit',()=>{
 for(const text of ['Received a tax order for ₹500 crore.','Received a GST order from the commissioner','Company won a first commercial order but it was subsequently cancelled.','Receipt of order from tax tribunal']){
  assert.deepEqual(evidence([{...line,text}],at).facts,[]);
  assert.deepEqual(noticesOf([{...line,text}],at),[]);
 }
});
test('filing chronology, governance and any project delay constrain priority',()=>{
 const facts=evidence(['Commissioned a new plant.','Received a commercial order.','Net debt fell.'].map(text=>({...line,text,date:'2026-10-12'})),at).facts;
 const base={...x,facts,notices:[]},row={...r,pe:26};
 const a=candidate(row,base,5,false);
 assert.equal(a.priority,true);
 assert.equal(journey(a).bucket,'Research first');
 assert.equal(journey(candidate(row,{...base,facts:facts.slice(0,2)},5,false)).early,true);
 assert.equal(candidate(row,{...base,pledge:10},5,false).priority,false);
 assert.equal(candidate(row,{...base,forensic:49},5,false).priority,false);
 assert.equal(candidate({...row,fd:'2026-10-01'},base,5,false).priority,false);
 const p={date:'2026-10-13',first:'2026-01-01',stage:'Operating',amount:'',scale:'',use:null,due:null,delays:0,product:'',source:'Filing'};
 const delayed=candidate(row,{...base,projects:[p,{...p,delays:1}]},5,false);
 assert.equal(journey(delayed).bucket,'Recheck risk');
 assert.equal(delayed.priority,false);
});
test('new notices use the prior visit date without relabeling same-day events',()=>{
 assert.equal(candidate(r,x,2,false,undefined,line.date).changed,false);
 assert.equal(candidate(r,x,2,false,undefined,'2026-12-22').changed,true);
 assert.equal(candidate(r,x,2,false).changed,false);
});
