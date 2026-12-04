import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshotUploadError,SNAPSHOT_MAX_BYTES,parseIndiaSnapshot} from '../broker-snapshot';
test('large Excel tradebooks are routed to Tradebook before holdings size validation',()=>{
 for(const name of ['tradebook-SYNTH.xlsx','export.XLS','tradebook.csv'])assert.match(snapshotUploadError(name,SNAPSHOT_MAX_BYTES+1000)??'',/Tradebook.*Automatic Zerodha sync needs no file/);
 assert.equal(snapshotUploadError('holdings.CSV',SNAPSHOT_MAX_BYTES),null);
 assert.match(snapshotUploadError('holdings.csv',SNAPSHOT_MAX_BYTES+1)??'',/200 KB/);
 assert.match(snapshotUploadError('holdings.csv',0)??'',/empty/);
 assert.match(snapshotUploadError('export.pdf',100)??'',/normalized holdings CSV/);
 const tradebook=parseIndiaSnapshot('Symbol,Trade Date,Quantity,Price\nSYNTH,2026-12-04,1,100');
 assert.equal(tradebook.ok,false);
 if(!tradebook.ok)assert.match(tradebook.error,/Portfolio → Tradebook/);
});
