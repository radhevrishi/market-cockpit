import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIndiaSnapshot, reconcileIndiaSnapshot, previewBrokerSnapshot, confirmBrokerSnapshot } from '../broker-snapshot';
const at = '2026-12-03T10:00:00Z';
const now = Date.parse(at);
const header = 'symbol,exchange,quantity,average_price,as_of';
const row = 'ABC,NSE,100,50,' + at;
const existing = [{symbol:'ABC',quantity:20,entryPrice:40,weight:10,addedAt:at,notes:'keep'}, {symbol:'XYZ',quantity:5,entryPrice:10,weight:5,addedAt:at}];
test('snapshot replaces quantity and cost, preserves notes and absent holdings, and is idempotent', () => {
 const result = parseIndiaSnapshot(header+'\n'+row, now);
 if (!result.ok) throw Error(result.error);
 assert.equal(result.ok,true);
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

test('preview binds revision and account, rejects stale and conflicting snapshots',()=>{
 const a=previewBrokerSnapshot(existing,header+'\n'+row,'account-A',4,null,now);
 assert.equal(a.revision,4);assert.equal(a.cursor.account,'account-A');
 assert.equal(a.holdings[0].quantity,100);assert.equal(existing[0].quantity,20);
 assert.equal(previewBrokerSnapshot(a.holdings,header+'\n'+row,'account-A',5,a.cursor,now).duplicate,true);
 assert.throws(()=>previewBrokerSnapshot(existing,header+'\n'+row,'account-B',4,a.cursor,now),/account scope/);
 assert.throws(()=>previewBrokerSnapshot(existing,header+'\n'+row.replace(',100,',',101,'),'account-A',4,a.cursor,now),/Conflicting/);
 assert.throws(()=>previewBrokerSnapshot(existing,header+'\n'+row.replace(at,'2026-12-02T10:00:00Z'),'account-A',4,a.cursor,now),/predates/);
});

test('confirmation rejects changed revision, account and payload; replay cannot undo manual edits',()=>{
 const csv=header+'\n'+row;
 const preview=previewBrokerSnapshot(existing,csv,'account-A',4,null,now);
 const confirmed=confirmBrokerSnapshot(existing,csv,'account-A',4,null,preview,now);
 assert.equal(confirmed.apply,true);assert.equal(confirmed.holdings[0].quantity,100);
 assert.throws(()=>confirmBrokerSnapshot(existing,csv,'account-A',5,null,preview,now),/Portfolio changed/);
 assert.throws(()=>confirmBrokerSnapshot(existing,csv,'account-B',4,null,preview,now),/Snapshot changed/);
 assert.throws(()=>confirmBrokerSnapshot(existing,csv.replace(',100,',',101,'),'account-A',4,null,preview,now),/Snapshot changed/);
 const edited=confirmed.holdings.map(h=>h.symbol==='ABC'?{...h,quantity:75}:h);
 const replay=previewBrokerSnapshot(edited,csv,'account-A',6,confirmed.cursor,now);
 const result=confirmBrokerSnapshot(edited,csv,'account-A',6,confirmed.cursor,replay,now);
 assert.equal(result.apply,false);assert.deepEqual(result.holdings,edited);assert.deepEqual(result.changed,[]);
});
