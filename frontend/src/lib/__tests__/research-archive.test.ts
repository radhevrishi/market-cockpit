import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveDate,archiveTicker,archiveUrl,mergeArchive,type ArchiveEvent} from '../research-archive';
const base:ArchiveEvent={id:'a',market:'IN',ticker:'ABC',date:'2026-11-30',kind:'ORDERS',label:'O',headline:'Firm order',url:'https://example.com/filing',sources:['filing intelligence']};
test('archive requires real date, bounded symbol and safe source link',()=>{
 assert.equal(archiveDate('2026-02-30'),null);assert.equal(archiveDate('2026-11-30T12:00:00Z'),'2026-11-30');assert.equal(archiveTicker('NSE:ABC@Q2'),'ABC');assert.equal(archiveTicker('ABC;DROP'),null);assert.equal(archiveUrl('javascript:alert(1)'),null);assert.equal(archiveUrl('https://x:y@example.com'),null);
});
test('dedupe identical evidence across archives but retain different claims, markets and filings',()=>{
 const rows=mergeArchive([base,{...base,id:'b',sources:['transformation archive']},{...base,id:'c',headline:'Second order'},{...base,id:'d',market:'US'},{...base,id:'e',date:'2027-01-01'}],'2026-09-01','2026-12-03');
 assert.equal(rows.length,3);assert.deepEqual(rows.find(r=>r.id==='a')?.sources,['filing intelligence','transformation archive']);
});
