import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prevTradingDay} from '../exchange-calendar';
import {emaOf} from '../screener/tech';
import {hiddenStrength,type StrengthBar,type StrengthResult} from '../screener/hidden-strength';

const series=(n=150,end='2026-12-31')=>{
  let day=end;
  const bars=Array.from({length:n},():StrengthBar=>{
    const d=day;day=prevTradingDay('IN',day);
    return {d,o:100,c:100,h:101,l:99,v:50000};
  }).reverse();
  const index=bars.map(({d})=>({d,c:1000}));
  const set=(i:number,c:number,h=c+1,l=c-1)=>Object.assign(bars[i],{c,h,l,o:c});
  const run=(r?:StrengthResult)=>hiddenStrength(bars,index,r);
  return {bars,index,set,run};
};

test('a crash is a positive previous-close return and a strict close above the high in the next five sessions',()=>{
  const {bars,index,set,run}=series();
  index[100].c=980;
  set(100,101,103);set(105,104);set(149,105);
  const x=run().crash!;
  assert.equal(x.day,bars[105].d);assert.equal(x.level,103);
  assert.match(x.evidence[0],/stock \+1.00% · Nifty Smallcap 250 -2.00%/);
  assert.ok(x.evidence.join(' ').includes(bars[100].d));
  set(105,103,114);set(106,104); // a wick and a late close are insufficient
  assert.equal(run().crash,undefined);
  set(104,104);set(149,103);assert.equal(run().crash,undefined);
  set(149,105);set(100,100,103);assert.equal(run().crash,undefined);
  set(100,101,103);index[100].c=980.01;assert.equal(run().crash,undefined);
});
test('crash age uses the date of the drop within the last 60 sessions, including holidays',()=>{
  const {bars,index,set,run}=series();
  index[89].c=970;set(89,101);set(91,104);set(149,105);
  assert.equal(run().crash,undefined);
  index[89].c=1000;index[90].c=970;set(89,100);set(90,101);
  assert.equal(run().crash?.day,bars[91].d);
  assert.equal(hiddenStrength(bars.slice(-60),index).crash,undefined);
});
test('multiple counts every distinct selloff, requires four, and treats equal performance as a tie',()=>{
  const {index,set,run,bars}=series();
  for(const i of [30,60,90]){index[i].c=985;set(i,101);}
  assert.equal(run().multiple,undefined);
  index[120].c=985;set(90,99);set(120,98.5);
  const x=run().multiple!;
  assert.equal(x.day,bars[149].d);
  assert.match(x.evidence[1],/2\/4 positive closes · 3\/4 beat/);
  set(90,98.5);assert.equal(run().multiple,undefined);
  set(90,99);set(30,100);assert.equal(run().multiple,undefined);
  set(30,101);index[30].c=985.01;assert.equal(run().multiple,undefined);
  index[29].c=980;assert.equal(run().multiple,undefined); // 121 sessions ago
});
test('all bad days enter the denominator, even after four successful ones',()=>{
  const {index,set,run}=series();
  for(const i of [40,50,60,70,80,90])index[i].c=980;
  for(const i of [40,50,60,70])set(i,102);
  set(80,97);set(90,97);assert.equal(run().multiple,undefined);
  set(90,99);assert.match(run().multiple!.evidence[1],/4\/6 positive closes · 5\/6 beat/);
});
test('a genuine 50 EMA reclaim needs a rising line on that session and the latest close above the line',()=>{
  const {bars,run,set}=series();
  set(148,99);set(149,104);
  const x=run().rising!;
  assert.equal(x.day,bars[149].d);
  assert.ok(Math.abs(x.level!-emaOf(bars.map(b=>b.c),50)!)<1e-10);
  set(149,100);assert.equal(run().rising,undefined); // above EMA, five-session slope still negative
  set(146,105);set(147,106);set(148,106);set(149,100);assert.equal(run().rising,undefined);
});
test('rising EMA 30-session boundary, no rollover on a continuous uptrend',()=>{
  const {bars,index,run,set}=series();
  for(let i=119;i<150;i++)set(i,104);
  assert.equal(run().rising,undefined);
  set(119,100);assert.equal(run().rising?.day,bars[120].d);
  assert.equal(hiddenStrength(bars.slice(-83),index).rising,undefined);
  assert.equal(hiddenStrength(bars.slice(-84),index).rising?.day,bars[120].d);
});
test('a more recent reclaim with a falling EMA cannot reuse an earlier qualifying reclaim',()=>{
  const {run,set}=series();
  set(142,104);set(143,104);set(144,104);set(145,104);
  for(let i=146;i<=148;i++)set(i,94);
  set(149,102);assert.equal(run().rising,undefined);
});
test('flat markets cannot trigger due to EMA rounding',()=>{
  const {run,set}=series();
  for(let i=0;i<150;i++)set(i,13.07);
  assert.deepEqual(run(),{});
});
const earningsCase=()=>{
  const s=series();
  s.set(100,105,107);s.set(101,104);s.set(120,108);s.set(149,108);
  return {...s,result:{day:s.bars[99].d,sales:20,pat:25}};
};
test('results need 20% sales and 25% profit YoY, a 5% full-session gain, a correction and a fresh reclaim',()=>{
  const {result,bars,set,run}=earningsCase();
  const hit=run(result).earnings!;
  assert.equal(hit.day,bars[120].d);assert.equal(hit.level,107);
  for(const i of [99,100,101,120])assert.ok(hit.evidence.join(' ').includes(bars[i].d));
  assert.equal(run().earnings,undefined);
  for(const p of [{sales:19.99},{pat:24.99},{sales:Infinity},{pat:NaN},{day:'2026-02-31'},{day:'2025-01-02'},{day:'2027-01-01'}])
    assert.equal(run({...result,...p}).earnings,undefined);
  set(100,104.99,107);assert.equal(run(result).earnings,undefined);
});
test('only a verified pre-open filing can use the same trading day',()=>{
  const {result,bars,run}=earningsCase();
  const day=bars[100].d;
  assert.equal(run({...result,day}).earnings,undefined);
  assert.equal(run({...result,day,preOpen:true}).earnings?.day,bars[120].d);
});
test('a weekend filing uses the first subsequent session',()=>{
  const {bars,set,run}=series(150,'2026-12-31');
  const i=bars.findIndex(x=>x.d==='2026-12-21');
  set(i,106,108);set(i+1,105);set(149,109);
  for(const preOpen of [true,false])assert.ok(run({day:'2026-12-20',sales:30,pat:50,preOpen}).earnings);
});
test('an old first recovery cannot be re-dated, a tag of the high or low alone cannot count',()=>{
  const {result,set,run}=earningsCase();
  set(119,108);assert.equal(run(result).earnings,undefined);
  set(119,106);set(149,107);assert.equal(run(result).earnings,undefined);
  for(let i=101;i<149;i++)set(i,105,109,99);
  set(149,108);assert.equal(run(result).earnings,undefined);
  set(148,104);assert.ok(run(result).earnings);
});
test('failed breakdown uses prior lows, then a later recovery and a distinct closing confirmation',()=>{
  const {bars,run,set}=series();
  set(120,95,103,94);for(let i=121;i<125;i++)set(i,96);
  set(125,100);set(126,104);
  const hit=run().failed!;
  assert.equal(hit.day,bars[126].d);assert.equal(hit.level,99);
  assert.ok(hit.evidence.join(' ').includes(bars[125].d));
  set(125,96);assert.equal(run().failed,undefined); // session six
  set(125,104);set(126,103);assert.equal(run().failed,undefined); // same day or equality
  set(126,104);set(149,99);assert.equal(run().failed,undefined);
});
test('intraday breach, equality with support, lower prior low or stale confirmation all fail',()=>{
  const {run,set}=series();
  set(115,100,103,95);set(117,104);assert.equal(run().failed,undefined);
  set(115,99,103,95);assert.equal(run().failed,undefined);
  set(115,96,103,95);assert.equal(run().failed,undefined);
  set(117,100);set(120,104);assert.ok(run().failed);
  set(55,100,101,95);assert.equal(run().failed,undefined);
});
test('missing stock or index sessions, gaps in both series, split jumps and stale or invalid bars fail closed',()=>{
  const {bars,index,set,result}=earningsCase();
  index[100].c=970;set(105,108);
  assert.ok(hiddenStrength(bars,index,result).crash);
  const without=<T>(a:T[])=>a.filter((_,i)=>i!==140);
  for(const [b,m] of [[without(bars),index],[bars,without(index)],[without(bars),without(index)],[bars.slice(0,-1),index],[bars,index.slice(0,-1)]] as const)
    assert.deepEqual(hiddenStrength(b,m,result),{});
  for(const patch of [{v:0},{c:NaN},{o:0},{l:110},{h:97},{d:'2026-13-31'},{d:bars[141].d},{o:70,l:69},{o:200,h:201}]){
    const changed=bars.map((x,i)=>i===140?{...x,...patch}:x);
    assert.deepEqual(hiddenStrength(changed,index,result),{});
  }
  assert.deepEqual(hiddenStrength([],index),{});
});
test('an extraordinary weekend session counts if both series cover it',()=>{
  const s=series(150,'2026-11-09');
  s.bars.splice(149,0,{...s.bars[148],d:'2026-11-08',c:102,h:103});
  s.index.splice(149,0,{d:'2026-11-08',c:980});
  s.set(150,104);assert.equal(s.run().crash?.day,'2026-11-09');
  s.index.splice(149,1);assert.equal(s.run().crash,undefined);
});
