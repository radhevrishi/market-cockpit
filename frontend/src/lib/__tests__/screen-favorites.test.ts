import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FAVORITE_KEYS,mergeStars,parseStars} from '../command-center/screen-favorites';
import {VAULT_BASE_KEYS,VAULT_MERGERS} from '../chart-sync';
import {USER_STATE_KEYS_CLIENT} from '../user-vault-keys';
test('star sync has separate histories for both markets and no recent or result rows',()=>{
  assert.equal(new Set(FAVORITE_KEYS).size,2);
  for(const key of FAVORITE_KEYS){
    assert.ok(USER_STATE_KEYS_CLIENT.includes(key));
    assert.equal(VAULT_MERGERS[key],mergeStars);
    assert.ok(VAULT_BASE_KEYS.has(key));
    assert.equal(VAULT_MERGERS[key.replace('-stars','-recent')],undefined);
  }
});
test('a later unstar is retained, additions combine, and alias IDs do not duplicate',()=>{
  assert.deepEqual(mergeStars(['a','c'],['a','b','d'],['a','b']),['a','d','c']);
  assert.deepEqual(mergeStars(['b'],[],['b']),[]);
  assert.deepEqual(mergeStars(['b','a'],['a','b','c'],['a','b']),['b','a','c']);
  assert.deepEqual(mergeStars(['a','b'],['b','a'],['a','b']),['b','a']);
  assert.deepEqual(mergeStars(['ss:in-ipo-winners','b'],['ipo-vwap-cross','x']),['ipo-vwap-cross','b','x']);
  assert.deepEqual(mergeStars('not a list',['b'],['b']),['b']);
  assert.deepEqual(parseStars('["a",null," a ","",1]'),['a']);
  assert.equal(mergeStars(Array.from({length:16},(_,i)=>'id'+i),[]).length,16);
});
