import test from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS, type Bet, type OwnMark } from '../bets';
import { readMarks, measureIdea, pricePath, proofWindow, originalAnswers, savedIdeas, type SavedIdea, type PricePath } from '../bets-saved-proof';
import { sessionCloseUtc } from '../exchange-calendar';

const at='2026-07-02T21:15:00Z';
const idea: SavedIdea={t:'ABC',at,states:{},session:'2026-07-02',close:105};
const dates=proofWindow('US',at,20);
function series():PricePath{
  const path:PricePath=new Map([[idea.session!,{o:90,c:105}]]);
  dates.forEach((date,i)=>path.set(date,{o:100,c:i===0?120:i===1?90:i===19?95:100}));
  return path;
}
const end=sessionCloseUtc('US',dates.at(-1)!)!;

test('strictly subsequent regular open respects each exchange, early close and holidays',()=>{
  assert.equal(dates[0],'2026-07-06');
  assert.equal(proofWindow('US','2026-11-27T14:29:00Z',20)[0],'2026-11-27');
  assert.equal(proofWindow('US','2026-11-27T14:30:00Z',20)[0],'2026-11-30');
  assert.equal(proofWindow('IN','2026-01-23T12:00:00Z',20)[0],'2026-01-27');
  assert.deepEqual(proofWindow('IN','2026-01-23',20),[]);
});
test('failed ideas keep frozen manual answers after list changes and edited notes',()=>{
  const b={n:'ABC',co:'fail',ch:{setup:'FAILED',c:105,d:'2026-07-02'},qs:QUESTIONS.map(q=>({id:q.id,s:q.id==='growth'?'no':'yes'}))} as Bet;
  const own:OwnMark={ok:['theme'],at};
  const snapshot=originalAnswers(b,own,at);
  own.ok.length=0; b.qs[2].s='yes';
  const after=originalAnswers(b,{...own,snapshot,note:'changed'},'2026-08-03T22:00:00Z');
  assert.equal(after.at,at);assert.equal(after.states.growth,'no');assert.deepEqual(after.manual,['theme']);
  const rows=savedIdeas('US',{'US:ABC':{...own,snapshot},'IN:ABC':{...own,snapshot}});
  assert.equal(rows.length,1);assert.equal(rows[0].setup,'FAILED');assert.equal(rows[0].company,'fail');
});
test('price return, closing drawdown and point difference use the identical fixed window',()=>{
  const prices=series(),bench=series();bench.set(dates[19],{o:100,c:110});
  prices.set('2026-12-30',{o:20,c:1000});
  const result=measureIdea('US',idea,20,prices,bench,end);
  assert.ok('gain' in result);
  assert.equal(result.gain.toFixed(2),'-5.00');
  assert.equal(result.drawdown,-25);
  assert.equal(result.benchmark?.toFixed(2),'10.00');
  assert.equal(result.difference?.toFixed(2),'-15.00');
  const noBench=measureIdea('US',idea,20,prices,null,end);
  assert.ok('gain' in noBench);assert.equal(noBench.difference,null);
});
test('missing sessions, changed basis, unavailable initial close and unfinished horizons stay unmeasured',()=>{
  const prices=series();
  assert.ok('reason' in measureIdea('US',idea,20,prices,null,end-1));
  assert.ok('reason' in measureIdea('US',idea,60,prices,null,end));
  assert.ok('reason' in measureIdea('US',{...idea,close:210},20,prices,null,end));
  assert.ok('reason' in measureIdea('US',{...idea,session:dates[0]},20,prices,null,end));
  prices.delete(dates[5]);assert.ok('reason' in measureIdea('US',idea,20,prices,null,end));
});
test('wrong market, currency, ticker, total-return price, synthetic open and duplicate series are rejected',()=>{
  const data={ok:true,market:'US',ticker:'ABC',basis:'price',currency:'USD',interval:'1d',bars:{t:[1000000000],o:[100],c:[90]}};
  assert.equal(pricePath(data,'US','ABC')?.size,1);
  for(const other of [{currency:'INR'},{ticker:'XYZ'},{market:'IN'},{basis:'tr'},{interval:'1wk'},{bars:{t:[1000000000,1000000000],o:[100,100],c:[90,90]}}])
    assert.equal(pricePath({...data,...other},'US','ABC'),null);
  assert.equal(pricePath({...data,provenance:{lastBarFromQuote:true}},'US','ABC')?.size,0);
});

test('malformed personal storage cannot be mistaken for an empty prior book',()=>{
  assert.deepEqual(readMarks(null),{});
  assert.deepEqual(readMarks('{"US:ABC":{"ok":[],"note":"watch","at":"2026-01-02"}}')['US:ABC'].note,'watch');
  for(const raw of ['','[{}]','null','{"US:X":{"ok":"yes"}}','{"IN:A":{"ok":[],"snapshot":{}}}'])
    assert.throws(()=>readMarks(raw));
});
