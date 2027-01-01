import {manifestTiming} from '../exchange-call-proof';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decision,lanes,latestChanges,researchOrder,resultSample} from '../conviction-decisions';
import {candidate,csv,fits,initial,journey,value} from '../transformation-view';
import {marginDelta,type Fact,type Research} from '../transformation-rank';
import type {Change,ListItem} from '../results-book';

const row:ListItem={t:'TEST',tier:'STRONG',c:'Test Industries',fd:'2026-11-06',pts:78,ph:'HOLD',sg:33,pg:61,om:18,omp:14,pe:29};
const fact=(id:number):Fact=>({patterns:[id],date:'2026-11-05',text:'Filed change '+id,checks:[],stage:null,source:'Disclosure'});
const base:Research={t:row.t,cash:.98,roce:18,facts:[fact(2),fact(4),fact(5)],url:null,accel:2};
const make=(r:Partial<ListItem>={},x:Partial<Research>={})=>candidate({...row,...r},{...base,...x},2,false);
test('each driver candidate has one review group with concrete conditions and a single direction',()=>{
 const ready=make(),early=make({}, {facts:[fact(2)]}),risk=make({gd:'lowered'}),gap=make({},{cash:.42});
 const sorted=[risk,gap,early,ready].sort(researchOrder);
 assert.deepEqual(sorted,[ready,early,gap,risk]);
 assert.equal(decision(ready).state,'ready');
 assert.equal(decision(early).state,'early');
 assert.equal(decision(risk).caution,'Guidance cut');
 assert.match(decision(gap).caution,/CFO\/PAT 0\.42×.*0\.38×/);
 for(const a of sorted)assert.equal(lanes.filter(k=>journey(a).bucket===k).length,1);
});
test('a later unconfirmed notice does not become an independent filing driver',()=>{
 const a=make({}, {notices:[{id:10,date:'2026-11-07',text:'Export order',source:'Filing'}]});
 assert.equal(decision(a).source,'Unconfirmed notice');assert.match(decision(a).theme,/export/i);
 assert.equal(a.filed,3);assert.equal(a.score,make().score);
 assert.match(decision(a).caution,/after results/);
});
test('negative profit base and lenders do not display ordinary profit growth or operating margins',()=>{
 const recovery=make({turn:'profit'}),loss=make({turn:'loss'}),bank=make({fin:true,opmChange:4});
 for(const a of [recovery,loss]){
  assert.equal(value(a,'pg'),null);
  assert.ok(!fits(a,{...initial,numbers:{pg:'15'}},Date.now()));
  assert.equal(a.points.Earnings,12);
 }
 assert.equal(bank.margin,null);
 assert.equal(journey(bank).economics.pass,false);
});
test('published margin movement overrides rounded levels and is consistent with the direction signal',()=>{
 const a=make({opmChange:-.1,om:18,omp:18});
 assert.equal(marginDelta(a.r),-.1);
 assert.ok(!a.signals.includes('Margin expanded'));
 assert.ok(a.risks.includes('Margin contraction'));
 assert.equal(a.priority,false);
});
test('result age includes today and refuses future dates',()=>{
 const now=Date.parse('2026-11-06'),q={...initial,days:'7'};
 assert.ok(fits(make({fd:'2026-10-31'}),q,now));
 for(const fd of ['2026-10-30','2026-11-07','invalid'])assert.ok(!fits(make({fd}),q,now));
});
test('latest grade change per company keeps rejoins and original timeline unchanged',()=>{
 const c:Change={t:'TEST',c:'Test',k:'out',at:'2026-11-02T18:00Z',from:'STRONG',to:'MIXED',why:'Downgrade'};
 const entries:Change[]=[c,{...c,t:'XYZ',at:'2026-11-04T17:00Z'},{...c,k:'added',at:'2026-11-05T12:00Z',from:'MIXED',to:'STRONG'}];
 assert.deepEqual(latestChanges(entries),[entries[2],entries[1]]);
 assert.equal(entries.length,3);assert.equal(entries[0].k,'out');
});
test('performance compares only return observations and counts a tie separately from ahead',()=>{
 const sample=(...values:(number|undefined)[])=>resultSample(values.map(sx=>({...row,sx})));
 assert.deepEqual(sample(-1,4,0,2,undefined),{ahead:2,n:4,median:1,unknown:1});
 assert.deepEqual(sample(NaN,undefined),{ahead:0,n:0,median:null,unknown:2});
});

import {callTopics} from '../transformation-call-evidence';
import {conflicts} from '../conviction-focus';
test('page-reviewed call themes agree with MENONBE and ACE and add zero independent drivers',()=>{
 const at=Date.parse('2026-12-31');
 for(const [t,fd,n] of [['MENONBE','2026-10-29',5],['ACE','2026-11-12',9]] as const){
  const topics=callTopics('IN',t,fd,'Q2 FY27',[],at);
  const a=make({t,fd},{facts:[],callTopics:topics}),j=journey(a);
  assert.equal(j.callTopics.length,n);
  assert.equal(j.callCounts.reported+j.callCounts.plan,n);
  assert.equal(j.callCounts.risk,1);
  assert.equal(a.count,0);
  assert.equal(a.filed,0);assert.equal(a.score,make({t,fd},{facts:[]}).score);
  assert.ok(j.after);
  assert.ok(j.call.every(s=>s.url?.includes('#page=')));
  assert.equal(callTopics('US',t,fd,'Q2 FY27',[],at).length,0);
  assert.equal(callTopics('IN',t,'2026-09-01','Q1 FY27',[],at).length,0);
  assert.equal(callTopics('IN',t,fd,'Q2 FY27',[],Date.parse(fd)).length,0);
  assert.ok(!fits(a,{...initial,coverage:'missing'},at));
 }
});
test('new calls can supply text leads automatically without mining a question or awarding points',()=>{
 const at=Date.parse('2026-12-31');
 const source='Concall / presentation';
 const lines=['We added 4 new customers.', 'We added 4 new customers.', 'Did you pay down debt?', 'We have not opened 4 new markets.']
   .map(text=>({date:'2026-11-11',source,text}));
 const topics=callTopics('IN','NEWCO','2026-11-06','Q2 FY27',lines,at);
 assert.deepEqual(topics.map(x=>[x.id,x.state]),[[5,'lead']]);
 assert.equal(callTopics('US','NEWCO','2026-12-01',null,lines,at).length,0);
 assert.equal(make({}, {facts:[],callTopics:topics}).count,0);
 assert.deepEqual(conflicts({...row,opmChange:-.1}),['Margin down 0.1 pp']);
});

import {verifiedCallSources,reviewedSignals} from '../verified-call-sources';
test('every page-reviewed primary and secondary call retains the reviewed signals and exact page numbers',()=>{
 let primary=0,secondary=0;
 for(const s of verifiedCallSources){
  const review=reviewedSignals(s.ticker,s.day,s.url);
  if(!review)continue;
  if('pdfSha256' in s)primary++;else secondary++;
  // A verified call can precede its publication. The synthetic result
  // must be no later than the event and cover the same fiscal quarter.
  const timing=manifestTiming(s);
  const actual=callTopics('IN',s.ticker,timing?.held??s.day,timing?.period??null,[],Date.parse(s.day));
  if(timing){
   assert.deepEqual(callTopics('IN',s.ticker,s.day,null,[],Date.parse(s.day)),[]);
   assert.deepEqual(callTopics('IN',s.ticker,timing.held,'Q1 FY20',[],Date.parse(s.day)),[]);
  }
  assert.deepEqual(actual.map(x=>[x.id,x.state,x.text,x.url]),
   review.map(x=>[x.id,x.state,x.why,s.url.split('#')[0]+'#page='+x.page]),s.ticker+' '+s.day);
 }
 assert.ok(primary>0&&secondary>0);
});

test('risk-only calls surface as new warnings in the shortlist, filters and CSV without any bullish credit',()=>{
 const risk={date:'2026-11-12',source:'Call p. 6',url:'https://example.test/filing.pdf#page=6',state:'risk' as const,id:4,text:'Commercial production has been delayed.'};
 const weak={...row,sg:4,pg:5,om:14,omp:14};
 const data={...base,accel:0,facts:[],callTopics:[risk]};
 const a=candidate(weak,data,2,false,undefined,'2026-11-11'),j=journey(a);
 assert.ok(a.changed&&j.active&&j.blocked&&!j.early&&!j.priority);
 assert.equal(a.latest,risk.date);
 assert.equal(j.latestKind,'Call risk');assert.equal(j.event,risk.date);
 assert.equal(j.bucket,'Recheck risk');
 assert.equal(decision(a).state,'risk');assert.equal(decision(a).lead,false);
 assert.equal(decision(a).caution,risk.text);
 assert.ok(a.risks.includes('Call risk'));
 assert.ok(!fits(a,{...initial,risk:'clear'},Date.now()));
 assert.ok(fits(a,{...initial,risk:'flagged'},Date.now()));
 assert.ok(!fits(a,{...initial,ids:[4]},Date.now()));
 assert.deepEqual(j.callCounts,{reported:0,plan:0,lead:0,risk:1});
 assert.deepEqual([...j.topics,...j.callTopics,...j.leadTopics,...a.ids,...a.checks],[]);
 assert.equal(a.filed,0);assert.equal(a.count,0);
 assert.equal(a.score,make(weak,{...data,callTopics:[]}).score);
 assert.equal(candidate(weak,data,2,false,undefined,risk.date).changed,false);
 const [headers,values]=csv([a],'IN').split('\r\n').map(s=>s.slice(1,-1).split('","'));
 const record=Object.fromEntries(headers.map((h,i)=>[h,values[i]]));
 assert.equal(record.Flags,'Call risk');assert.equal(record['Latest source type'],'Call risk');
 assert.equal(record['Latest event'],risk.date);assert.equal(record['Call pages'],risk.url);
 assert.match(record['Call evidence (unscored)'],/2026-11-12.*risk.*delayed/);
 assert.equal(record['Scored patterns'],'');assert.equal(record['Unconfirmed leads'],'');
});
test('a later risk keeps earlier positive evidence distinct and removes priority without changing driver points',()=>{
 const warning={date:'2026-11-14',source:'Call p. 2',state:'risk' as const,id:9,text:'Demand has softened.'};
 const reported={...warning,state:'reported' as const,id:10,text:'Export sales rose 20%.',date:'2026-11-09'};
 const a=make({}, {callTopics:[reported,warning]}),j=journey(a);
 assert.ok(make().priority&&!a.priority);
 assert.equal(j.latestKind,'Call risk');assert.equal(j.callCounts.risk,1);
 assert.deepEqual(j.callTopics,[10]);assert.equal(a.count,3);
 assert.equal(a.score,make().score);assert.equal(j.callCounts.reported,1);
});
