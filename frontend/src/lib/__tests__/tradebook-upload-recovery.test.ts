import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmedTradebookBatch} from '../tradebook/upload-recovery';
test('only full and consistent batch acknowledgements are accepted',()=>{
 assert.deepEqual(confirmedTradebookBatch({ok:true,duplicateFile:false,added:2,received:3},3),{added:2,duplicateFile:false});
 assert.deepEqual(confirmedTradebookBatch({ok:true,duplicateFile:true,added:0,received:3},3),{added:0,duplicateFile:true});
 for(const response of [null,{ok:false},{ok:true,added:3,received:3},{ok:true,duplicateFile:false,added:1,received:2},{ok:true,duplicateFile:true,added:1,received:3},{ok:true,duplicateFile:false,added:4,received:3}]){
  assert.throws(()=>confirmedTradebookBatch(response,3));
 }
});

test('staging cannot report committed trades and final acknowledgement can include earlier chunks', () => {
  const acknowledgement = { ok: true, duplicateFile: false, received: 1, added: 2001 };
  assert.throws(() => confirmedTradebookBatch({ ...acknowledgement, added: 1 }, 1, 0));
  assert.equal(confirmedTradebookBatch(acknowledgement, 1, 2001).added, 2001);
});
