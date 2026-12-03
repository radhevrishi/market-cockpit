import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forwardReturn,replayCloses,monthlySeasonality,linePrice,lineCross,type ScoreObservation} from '../command-center/analytics';
const dates=Array.from({length:61},(_,i)=>new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10));
const bars=dates.map((date,i)=>({date,close:100+i}));
const obs:ScoreObservation={market:'US',ticker:'TEST',date:dates[0],score:80,close:100};
test('forward returns mature only at explicit session horizons',()=>{
 for(const h of [5,20,60] as const){assert.equal(forwardReturn(obs,bars,dates,h,dates[h-1]),null);assert.ok(Math.abs(forwardReturn(obs,bars,dates,h,dates[h])!-h)<1e-8);}
});
test('missing target, invalid price, invalid score and future observation are unknown',()=>{
 assert.equal(forwardReturn(obs,bars.filter(b=>b.date!==dates[5]),dates,5,dates[6]),null);
 assert.equal(forwardReturn({...obs,close:0},bars,dates,5,dates[6]),null);
 assert.equal(forwardReturn({...obs,score:NaN},bars,dates,5,dates[6]),null);
 assert.equal(forwardReturn({...obs,date:dates[7]},bars,dates,5,dates[6]),null);
});
test('replay excludes all later candles, orders dates and rejects invalid closes',()=>{
 assert.deepEqual(replayCloses([...bars].reverse(),dates[2]),bars.slice(0,3));
 assert.deepEqual(replayCloses([{date:dates[0],close:NaN}],dates[1]),[]);
});
test('seasonality ignores current incomplete month and does not bridge missing months',()=>{
 const s=monthlySeasonality([{date:'2025-12-31',close:100},{date:'2026-01-30',close:110},{date:'2026-03-31',close:130},{date:'2026-04-15',close:999}], '2026-04-15');
 assert.equal(s[0].samples,1);assert.ok(Math.abs(s[0].mean!-10)<1e-8);assert.equal(s[0].winRate,100);
 assert.equal(s[2].samples,0);assert.equal(s[3].samples,0);
});
test('linear and logarithmic projections and directional crossings',()=>{
 const l={t0:0,p0:100,t1:10,p1:400,scale:'linear' as const};
 assert.equal(linePrice(l,5),250);assert.ok(Math.abs(linePrice({...l,scale:'log'},5)!-200)<1e-8);
 assert.equal(lineCross(l,{t:5,price:240},{t:6,price:290},'up'),true);
 assert.equal(lineCross(l,{t:5,price:260},{t:6,price:290},'up'),false);
 assert.equal(lineCross(l,{t:5,price:260},{t:6,price:270},'down'),true);
 assert.equal(linePrice({...l,t1:0},5),null);assert.equal(linePrice({...l,p0:0},5),null);
 assert.equal(lineCross(l,{t:6,price:270},{t:5,price:260},'up'),false);
});
