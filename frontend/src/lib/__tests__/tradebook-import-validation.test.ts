import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv} from '../csv';
import {parseTradebookRows,tradeIdentity,type Trade} from '../tradebook/core';
import {validateTradebookBatch,MAX_TRADEBOOK_BATCH} from '../tradebook/import-validation';
const trade:Trade={key:'',isin:'SYM:SYNTH',symbol:'SYNTH',date:'2026-12-04',exchange:'NSE',segment:'EQ',side:'buy',qty:2,price:100.25,orderId:'123456789012345678',tradeId:'12345',time:null};
trade.key=tradeIdentity(trade);
const file={hash:'synthetic-file',name:'synthetic.csv',from:'2026-12-04',to:'2026-12-04',rows:1};
const body={file,trades:[trade],last:true};
test('valid batch retains exact execution IDs and canonical identity',()=>{
 assert.deepEqual(validateTradebookBatch(body),body);
});
test('CSV file selection preserves a 19-digit order ID before validation',()=>{
 const csv='symbol,trade_date,trade_type,quantity,price,trade_id,order_id\r\nSYNTH,2026-12-04,buy,2,100.25,12345,"1234567890123456789"\r\n';
 const parsed=parseTradebookRows(parseCsv(csv));
 assert.equal(parsed.skipped,0);
 assert.equal(parsed.trades[0].orderId,'1234567890123456789');
 assert.equal(validateTradebookBatch({...body,trades:parsed.trades}).trades[0].key,'NSE|2026-12-04|T12345|O1234567890123456789');
});
test('rejects entire invalid batch rather than accepting a truncated or filtered import',()=>{
 for(const bad of [{...trade,qty:0},{...trade,qty:Infinity},{...trade,price:NaN},{...trade,date:'2026-02-31'},{...trade,key:'forged'},{...trade,orderId:123},{...trade,qty:'2'}]){
  assert.throws(()=>validateTradebookBatch({...body,file:{...file,rows:2},trades:[trade,bad]}),/Invalid tradebook row 2/);
 }
 assert.throws(()=>validateTradebookBatch({...body,trades:[]}),/metadata/);
 assert.throws(()=>validateTradebookBatch({...body,file:{...file,rows:MAX_TRADEBOOK_BATCH+1},trades:Array(MAX_TRADEBOOK_BATCH+1).fill(trade)}),/metadata/);
 assert.throws(()=>validateTradebookBatch({...body,file:{...file,rows:0}}),/metadata/);
 assert.throws(()=>validateTradebookBatch({...body,last:'true'}),/metadata/);
 assert.throws(()=>validateTradebookBatch({...body,file:{...file,from:'2026-12-05'}}),/metadata/);
});
