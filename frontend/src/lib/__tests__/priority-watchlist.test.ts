import {test} from 'node:test';
import assert from 'node:assert/strict';
import { acknowledgePrices, reviewedMoves, parseReview } from '../watchlist-review';
const a={ticker:'HAL',market:'IN' as const,exchange:'NSE',price:100,quoteTime:'2026-10-10T09:00:00Z',priceSource:'feed'};
const b={...a,ticker:'US:ABC',market:'US' as const,exchange:'NYSE'};
test('a single acknowledgement leaves others open and saves the previous source',()=>{
 const first=acknowledgePrices([a,b],null,1)!;
 const next={...a,price:106,quoteTime:'2026-10-11T09:00:00Z'};
 const second=parseReview(JSON.stringify(acknowledgePrices([next],first,2)))!;
 assert.equal(second.history?.HAL[1].source,'feed');
 assert.equal(second.history?.HAL[1].price,100);
 assert.deepEqual(Object.keys(reviewedMoves([next,{...b,price:80}],second,5).changed),['US:ABC']);
 assert.equal(acknowledgePrices([a],second,3),null);
 assert.equal(acknowledgePrices([next],second,3),null);
});
test('unknown, ambiguous and mismatched markets cannot trigger false moves',()=>{
 const first=acknowledgePrices([a],null,1)!;
 for(const v of [{market:'US' as const},{marketAmbiguous:true},{exchange:'BSE'},{market:undefined},{price:null},{price:Infinity}]){
  const row={...a,price:200,...v};
  assert.deepEqual(reviewedMoves([row],first,5).changed,{});
 }
 assert.equal(acknowledgePrices([{...a,marketAmbiguous:true}],first,2),null);
 assert.deepEqual(reviewedMoves([{...a,price:80}],{prices:{HAL:100},at:0},5).changed,{});
});
