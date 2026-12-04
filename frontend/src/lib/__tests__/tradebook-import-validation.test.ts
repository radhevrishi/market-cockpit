import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tradeIdentity,type Trade} from '../tradebook/core';
import {validateTradebookBatch,MAX_TRADEBOOK_BATCH} from '../tradebook/import-validation';
const trade:Trade={key:'',isin:'SYM:SYNTH',symbol:'SYNTH',date:'2026-12-04',exchange:'NSE',segment:'EQ',side:'buy',qty:2,price:100.25,orderId:'123456789012345678',tradeId:'12345',time:null};
trade.key=tradeIdentity(trade);
const file={hash:'synthetic-file',name:'synthetic.csv',from:'2026-12-04',to:'2026-12-04',rows:1};
const body={file,trades:[trade],last:true};
test('valid batch retains exact execution IDs and canonical identity',()=>{
 assert.deepEqual(validateTradebookBatch(body),body);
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
