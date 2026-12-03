import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanReviews,patchReview,reviewId,flagForKey} from '../command-center/review';
test('flags, notes and rejected tags are isolated by market and BSE exchange',()=>{
 const inKey=reviewId('IN','ABC'),usKey=reviewId('US','ABC'),bse=reviewId('IN','ABC','BSE');
 let all=patchReview({},inKey,{flag:2,note:'thesis'});
 all=patchReview(all,usKey,{flag:4,rejected:true});all=patchReview(all,bse,{flag:5});
 assert.deepEqual(all[inKey],{flag:2,note:'thesis'});assert.deepEqual(all[usKey],{flag:4,rejected:true});
 assert.deepEqual(all[bse],{flag:5});assert.equal(patchReview(all,inKey,{flag:undefined})[inKey].flag,undefined);
 assert.equal(patchReview(all,usKey,{flag:undefined,rejected:false})[usKey],undefined);
});
test('review storage rejects malformed values and bounds notes',()=>{
 assert.deepEqual(cleanReviews({'bad':{flag:1},'US:ABC':{flag:9,rejected:'yes'},'IN:XYZ':{note:'x'.repeat(5000)}}),{'IN:XYZ':{note:'x'.repeat(4000)}});
 assert.equal(flagForKey('0'),0);assert.equal(flagForKey('5'),5);assert.equal(flagForKey('6'),null);
});
