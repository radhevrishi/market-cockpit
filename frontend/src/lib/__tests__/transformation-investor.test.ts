import test from 'node:test';
import assert from 'node:assert/strict';
import {candidate,journey,initial,fits,csv} from '../transformation-view';
import type {Research,Fact,Project} from '../transformation-rank';
import type {ListItem} from '../results-book';

const row:ListItem={t:'TEST',c:'Fixture',fd:'2026-10-12',pts:87,tier:'STRONG',ph:'READY',sg:20,pg:25,pe:26,om:15,omp:10};
const fact:Fact={patterns:[2],date:'2026-10-08',text:'Net debt fell.',checks:[],stage:null,source:'Disclosure'};
const base:Research={t:row.t,cash:.83,roce:18,facts:[fact],url:null,accel:4};
const project:Project={date:'2026-08-01',first:'2026-01-02',stage:'Operating',amount:'',product:'Factory',use:null,scale:'',due:null,delays:0,source:'Filing'};
const notice={date:'2026-11-02',source:'Filing',text:'Receipt of order',id:5};

test('latest lead keeps the right source and next check, never receives filing credit',()=>{
 const a=candidate(row,{...base,projects:[project],notices:[{...notice,date:'2026-08-03'},notice]},2,false);
 const j=journey(a);
 assert.equal(a.filed,1);assert.equal(a.score,candidate(row,base,2,false).score);
 assert.equal(j.latestKind,'Notice');assert.equal(j.latestSource?.text,notice.text);
 assert.equal(j.event,notice.date);assert.equal(a.latest,notice.date);
 assert.deepEqual(j.filedTopics,[2]);
 assert.match(j.follow,/order value/i);
 assert.ok(fits(a,{...initial,coverage:'notice'},Date.now()));
 assert.ok(!fits(a,{...initial,coverage:'noticeOnly'},Date.now()));
 assert.match(csv([a],'IN'),/Unconfirmed notice/);
});
test('a same-day unconfirmed lead does not replace a dated driver or its next check',()=>{
 const j=journey(candidate(row,{...base,notices:[{...notice,date:fact.date}]},2,false));
 assert.equal(j.latestKind,'Disclosure');
 assert.equal(j.latestSource?.text,fact.text);
 assert.match(j.follow,/net debt/i);
 assert.deepEqual(j.leadTopics,[5]);
 assert.deepEqual(j.filedTopics,[2]);
});
test('dated evidence, economic thresholds and priority stay distinct',()=>{
 const a=candidate(row,{...base,facts:[],notices:[notice]},2,false);
 assert.equal(journey(a).economics.pass,true);assert.equal(a.priority,false);
 assert.ok(fits(a,{...initial,coverage:'noticeOnly'},Date.now()));
 assert.ok(fits(a,{...initial,coverage:'economic'},Date.now()));
 for(const [r,x] of [[{pg:17},{cash:.51,roce:12}],[{fin:true},{}],[{sg:undefined},{cash:null}],[{turn:'toloss'},{}]] as const){
  const b=candidate({...row,...r},{...base,...x},0,false);
  assert.equal(journey(b).economics.pass,false);
  assert.equal(fits(b,{...initial,coverage:'economic'},Date.now()),false);
 }
 const weak=journey(candidate({...row,sg:12,pe:60},{...base,roce:12,cash:.51},0,false));
 assert.match(weak.economics.gaps.join(' '),/Sales.*3 pp/);
 assert.match(weak.economics.gaps.join(' '),/CFO\/PAT.*0.29/);
 assert.match(weak.economics.gaps.join(' '),/ROCE.*3 pp/);
 assert.match(weak.economics.gaps.join(' '),/P\/E.*10/);
});
test('contrary evidence overrides routine follow-up, and uncertain dates cannot earn by-filing credit',()=>{
 const a=candidate({...row,gd:'lowered'},base,0,false);
 assert.match(journey(a).follow,/guidance/i);assert.equal(journey(a).blocked,true);
 const b=candidate(row,{...base,projects:[project,{...project,delays:1}]},0,false);
 assert.match(journey(b).follow,/commissioning/);
 const undated=candidate(row,{...base,facts:[{...fact,date:'2026-10'}]},0,false);
 assert.equal(undated.filed,0);assert.deepEqual(journey(undated).filedTopics,[]);
 const late=candidate(row,{...base,facts:[{...fact,date:'2026-10-13'}]},0,false);
 assert.deepEqual(journey(late).laterTopics,[2]);
 assert.equal(late.filed,0);
});
