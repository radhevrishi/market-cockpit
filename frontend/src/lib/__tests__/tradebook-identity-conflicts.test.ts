import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertCompatibleExecutions} from '../tradebook/identity-conflicts';
const a={key:'synthetic-execution',symbol:'SYNTH',side:'buy' as const,qty:2,price:100};
test('compatible repeated executions remain idempotent',()=>{
 assert.doesNotThrow(()=>assertCompatibleExecutions([a,{...a}],[a]));
 assert.doesNotThrow(()=>assertCompatibleExecutions([{...a,key:'another',qty:3}],[a]));
});
test('conflicting executions rejected within batch and against previously stored rows',()=>{
 for(const bad of [{...a,qty:3},{...a,price:101},{...a,symbol:'OTHER'},{...a,side:'sell' as const}]){
  assert.throws(()=>assertCompatibleExecutions([a,bad]),/identity conflict/);
  assert.throws(()=>assertCompatibleExecutions([bad],[a]),/identity conflict/);
 }
});
