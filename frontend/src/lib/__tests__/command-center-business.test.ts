import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessScore} from '../command-center/business-score';
import type {ScreenRow} from '../screener/types';
const row=(p:Record<string,unknown>)=>p as unknown as ScreenRow;
test('complete evidence required; zero debt is a valid pass',()=>{
 const r=row({revQYoY:20,epsQYoY:25,opmTTM:15,roceTTM:18,de:0});
 assert.equal(businessScore(r).score,100);
 assert.equal(businessScore({...r,de:null}).score,null);
 assert.equal(businessScore({...r,de:-1}).score,80);
 assert.equal(businessScore({...r,revQYoY:10}).score,80);
});
test('missing trailing values can use annual values but missing evidence is never rewarded',()=>{
 const r=row({revQYoY:20,epsQYoY:25,opmFY:15,roceFY:18,de:.75});
 assert.equal(businessScore(r).score,100);
 assert.equal(businessScore(row({})).score,null);
});
