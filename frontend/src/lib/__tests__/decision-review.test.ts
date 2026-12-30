import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isClose,signalNow,waitFor,type Bet,type Plant} from '../bets';
import {lane,projectStats,distance,annualHurdleGap,catalystStatus} from '../decision-review';
function sample(chart:Record<string,unknown>,co='open'){
  return {ch:{trend:'yes',base:{},setup:'FORMING',toPivot:-2.3,buy:'part',baseState:'yes',...chart},co,chance:{p20:16}} as unknown as Bet;
}
test('A failed breakout cannot rank as close on historical frequency',()=>{
  const failed=sample({setup:'FAILED',baseState:'no',buy:'no'});
  assert.equal(isClose(failed,'IN'),false);
  assert.equal(lane(failed,'IN'),'reset');
  assert.match(waitFor(failed),/Failed breakout/);
  for(const setup of ['MISSED','REJECTED','LATE','FAILED']){
    const b=sample({setup,buy:'yes'});
    assert.equal(signalNow(b),false);
    assert.equal(lane(b,'US'),'reset');
  }
  assert.equal(lane(sample({heavyBreak:'2026-12-29'}),'IN'),'reset');
  assert.equal(isClose(sample({toPivot:null}),'IN'),false);
});
test('A chart signal alone cannot pass the core or the base',()=>{
  const b=sample({setup:'BREAKOUT',buy:'yes',dry:null,baseState:'?'});
  assert.equal(lane(b,'IN'),'signal');
  assert.match(waitFor(b),/missing/);
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'yes'},'pass'),'IN'),'ready');
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'yes'},'fail'),'IN'),'avoid');
  assert.equal(lane(sample({setup:'BREAKOUT',buy:'part',sig:{score:60,ok:false}}),'IN'),'near');
});
test('Project coverage retains a reported zero and later project delays',()=>{
  const b=sample({});
  b.plant={use:null,delays:0} as Plant;
  assert.equal(projectStats(b).utilisation,'—');
  b.projects=[b.plant,{use:0,delays:1} as Plant,{use:78,delays:0} as Plant];
  assert.deepEqual(projectStats(b),{count:3,known:2,delayed:1,utilisation:'0% / 78%'});
});
test('Cumulative orders, future capacity and unknown valuation are distinct',()=>{
  const b=sample({});
  b.cats=[{sum:true,done:true}] as Bet['cats'];
  assert.equal(catalystStatus(b),'Period total');
  b.cats=[{done:false}] as Bet['cats'];
  assert.equal(catalystStatus(b),'Planned');
  b.fig={pe:null,g5:25} as Bet['fig'];
  assert.equal(annualHurdleGap(b),null);
  b.fig.pe=50;
  assert.equal(annualHurdleGap(b)?.toFixed(1),'-18.1');
  assert.equal(distance(100,0),null);
  assert.equal(distance(98,100)?.toFixed(1),'-2.0');
});
import {summary,partition} from '../decision-review';
test('Summary totals match selectable lanes, including an empty ready group',()=>{
  const rows=[sample({setup:'FAILED'}),sample({setup:'BREAKOUT',buy:'yes',baseState:'part'}),sample({})];
  rows.forEach((b,i)=>{b.cats=i===1?[{done:true}] as Bet['cats']:[]});
  assert.deepEqual(summary(rows,'IN'),{ready:0,close:2,signals:1,cat:1});
  assert.equal(Object.values(partition(rows,'IN')).flat().length,3);
  assert.equal(partition(rows,'IN').reset.length,1);
  assert.equal(distance(98,100),-2);
  assert.equal(distance(102,100),2);
});
