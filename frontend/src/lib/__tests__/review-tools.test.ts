import {test} from 'node:test';
import assert from 'node:assert/strict';
import {focusOf,hurdle,nearPivot,refreshMs} from '../review-tools';
const row={t:'TEST',name:'Test',industry:'Test',rs:80,buy:75,business:80,volume:70,volumeDate:'',danger:false,forensic:80};
test('Review prioritizes forensic risk and requires evidence for alignment',()=>{
  assert.equal(focusOf({...row,danger:true}),'Risk');
  assert.equal(focusOf(row),'Aligned');
  assert.equal(focusOf({...row,buy:74}),'Demand');
  assert.equal(focusOf({...row,forensic:null,volume:null}),'Incomplete');
  assert.equal(focusOf({...row,business:79,rs:79}),'Other');
});
test('Pivot distance must be known, within bounds and forming',()=>{
  for(const d of [null,undefined,NaN,-10.01,10.01])assert.equal(nearPivot('FORMING',d),false);
  for(const d of [-10,0,10])assert.equal(nearPivot('FORMING',d),true);
  assert.equal(nearPivot(undefined,0),false);
});
test('Required EPS growth includes exit multiple compression and rejects invalid inputs',()=>{
  assert.equal(hurdle(25,3,5,25)?.toFixed(2),'24.57');
  assert.equal(hurdle(50,3,5,25)?.toFixed(2),'43.10');
  for(const p of [null,0,-1,NaN])assert.equal(hurdle(p,3,5,25),null);
  assert.equal(hurdle(25,3,0,25),null);
});
test('Bets uses a longer interval after getting a snapshot',()=>{
  assert.equal(refreshMs(false),45000);
  assert.equal(refreshMs(true),900000);
});
