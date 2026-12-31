import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,type BetIn} from '../bets';
import {openRisk,type HoldingRead} from '../portfolio-health';

test('Trust discloses missing checks without changing the owner verdict',()=>{
 const trust=(fields:Record<string,number>)=>answer({m:'IN',r:{t:'ABC',fsc:99,...fields},cats:[],looked:[]} as unknown as BetIn).qs.find(q=>q.id==='trust')!;
 const thin=trust({});
 assert.equal(thin.s,'yes');
 assert.deepEqual(thin.unchecked,['promoter pledges','share count','guidance record']);
 assert.deepEqual(trust({bb:0,plg:0}).unchecked,['guidance record']);
});
test('sell-line percentage covers positions with a line, excluding unknowns',()=>{
 const risk=openRisk([{symbol:'ABC',currentValue:100,cmp:100,weight:10},{symbol:'DEF',currentValue:900,cmp:100,weight:90}],
 new Map([['ABC',{exit:{line:90}} as HoldingRead]]))!;
 assert.deepEqual(risk.unknown,['DEF']);
 assert.equal(risk.known,1);
 assert.equal(risk.pct.toFixed(1),'10.0');
});
