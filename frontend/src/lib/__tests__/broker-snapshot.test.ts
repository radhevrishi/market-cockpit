import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIndiaSnapshot, reconcileIndiaSnapshot } from '../broker-snapshot';
const at = '2026-12-03T10:00:00Z';
const now = Date.parse(at);
const header = 'symbol,exchange,quantity,average_price,as_of';
const row = 'ABC,NSE,100,50,' + at;
const existing = [{symbol:'ABC',quantity:20,entryPrice:40,weight:10,addedAt:at,notes:'keep'}, {symbol:'XYZ',quantity:5,entryPrice:10,weight:5,addedAt:at}];
test('snapshot replaces quantity and cost, preserves notes and absent holdings, and is idempotent', () => {
 const result = parseIndiaSnapshot(header+'\n'+row, now);
 assert.equal(result.ok,true);
 if (!result.ok) throw Error(result.error);
 let reconciled = reconcileIndiaSnapshot(existing,result.positions,at);
 assert.deepEqual(reconciled.changed,['ABC']);
 assert.deepEqual(reconciled.absent,['XYZ']);
 assert.equal(reconciled.holdings[0].quantity,100);
 assert.equal(reconciled.holdings[0].entryPrice,50);
 assert.equal(reconciled.holdings[0].notes,'keep');
 assert.deepEqual(reconciled.holdings[1],existing[1]);
 const expected = reconciled.holdings;
 for(let i=0;i<5;i++) reconciled=reconcileIndiaSnapshot(reconciled.holdings,result.positions,at);
 assert.deepEqual(reconciled.holdings,expected);
 assert.deepEqual(reconciled.unchanged,['ABC']);
 assert.equal(existing[0].quantity,20);
});
test('rejects invalid snapshots atomically', () => {
 for(const input of [header,header+'\n'+row+'\n'+row,header+'\n'+row.replace('NSE','BSE'),header+'\n'+row.replace(',100,',',-1,'),header+'\n'+row.replace(',100,',',0.5,'),header+'\n'+row.replace(at,'2026-11-01T10:00:00Z'),header+'\n'+row.replace(at,'2026-12-04T10:00:00Z'),header+'\n'+row+'\nBAD']) assert.equal(parseIndiaSnapshot(input,now).ok,false);
});
test('new holdings are added once and duplicate current holdings fail closed', () => {
 const pos = [{symbol:'NEW',exchange:'NSE' as const,quantity:10,entryPrice:20}];
 const a = reconcileIndiaSnapshot(existing,pos,at);
 assert.deepEqual(a.added,['NEW']);
 assert.deepEqual(reconcileIndiaSnapshot(a.holdings,pos,at).holdings,a.holdings);
 assert.throws(()=>reconcileIndiaSnapshot([...existing,existing[0]],pos,at));
});
