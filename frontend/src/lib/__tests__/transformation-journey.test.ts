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
