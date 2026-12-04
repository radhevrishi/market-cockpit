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

import {parseTradebookRows} from '../tradebook/core';
import * as XLSX from 'xlsx';
test('Console CSV snake_case fields and long order IDs survive spreadsheet reader exactly',()=>{
 const csv='symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time\nSYNTH,INE000A01001,2026-12-02,BSE,EQ,EQ,buy,false,2,100.25,123456789,1234567890123456789,2026-12-02 10:11:12';
 const wb=XLSX.read(csv,{type:'string',raw:true});
 const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true}) as unknown[][];
 const p=parseTradebookRows(rows);
 assert.equal(p.trades.length,1);
 assert.equal(p.skipped,0);
 assert.equal(p.trades[0].orderId,'1234567890123456789');
 assert.equal(p.trades[0].tradeId,'123456789');
 assert.equal(p.trades[0].key,'BSE|2026-12-02|T123456789|O1234567890123456789');
 assert.equal(p.trades[0].qty,2);
 assert.equal(p.trades[0].price,100.25);
});
