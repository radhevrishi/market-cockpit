import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trendlineAt,cleanTrendline} from '../alerts/trendline';
import {sanitizeAlertInput,sanitizeCondition} from '../alerts/types';
import {evalCondition,needsDaily,type LiveQuote} from '../alerts/conditions';
const line={d0:'2026-11-25',p0:100,d1:'2026-11-27',p1:110,scale:'linear' as const};
test('daily anchors count exchange sessions, skip Thanksgiving and weekend, handle logarithmic price',()=>{
 assert.equal(trendlineAt(line,'US','2026-11-30'),120);
 assert.ok(Math.abs(trendlineAt({...line,scale:'log'},'US','2026-11-30')!-121)<1e-8);
 assert.equal(trendlineAt(line,'US','2026-11-28'),null);
 assert.equal(cleanTrendline({...line,d1:'2026-02-30'}),null);
 assert.equal(cleanTrendline({...line,p0:0}),null);
});
test('alert first observation arms without firing and subsequent direction uses persistent crossing sign',()=>{
 const cond={type:'trendline_cross_up' as const,trendline:line};
 const q=(price:number):LiveQuote=>({price,prevClose:null});
 assert.equal(needsDaily(cond,'D'),false);
 const first=evalCondition(cond,q(119),null,undefined,'D','2026-11-30','US');
 assert.equal(first.met,false);assert.equal(first.state,-1);
 const crossed=evalCondition(cond,q(121),null,first.state,'D','2026-11-30','US');
 assert.equal(crossed.met,true);
 assert.equal(evalCondition(cond,q(122),null,crossed.state,'D','2026-11-30','US').met,false);
 assert.equal(evalCondition(cond,q(122),null,first.state,'D','2026-11-30').known,false);
});
test('trendlines are single ticker daily alerts with valid anchors',()=>{
 const conditions=[{type:'trendline_cross_down',trendline:line}];
 const now=new Date('2026-12-01T15:00:00Z');
 assert.equal(sanitizeCondition(conditions[0]).ok,true);
 assert.equal(sanitizeAlertInput({target:{kind:'ticker',id:'US:ABC'},conditions},now).ok,true);
 assert.equal(sanitizeAlertInput({target:{kind:'book-us'},conditions},now).ok,false);
 assert.equal(sanitizeAlertInput({target:{kind:'ticker',id:'US:ABC'},conditions,interval:'W'},now).ok,false);
});
