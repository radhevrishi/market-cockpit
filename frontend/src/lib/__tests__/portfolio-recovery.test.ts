import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendPortfolioRecovery} from '../portfolio-recovery';
const key='synthetic-recovery';
const at='2026-12-04T11:00:00Z';
const holding={symbol:'SYNTH',entryPrice:125,quantity:8,weight:25,addedAt:at,notes:'keep'};
function fake(){
 const data=new Map<string,string>();
 return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)}};
}
test('portfolio recovery preserves distinct failed drafts, including empty portfolio, without duplicating history',()=>{
 const s=fake();
 appendPortfolioRecovery(s,key,[holding],at);
 appendPortfolioRecovery(s,key,[holding],at);
 appendPortfolioRecovery(s,key,[{...holding,quantity:12}],at);
 appendPortfolioRecovery(s,key,[],at);
 assert.deepEqual(JSON.parse(s.getItem(key)!),[{at,holdings:[holding]},{at,holdings:[{...holding,quantity:12}]},{at,holdings:[]}]);
});
test('portfolio recovery fails visibly on invalid history or quota failure without replacing earlier copies',()=>{
 const s=fake();s.setItem(key,'{"invalid":true}');
 assert.throws(()=>appendPortfolioRecovery(s,key,[holding],at),/unreadable/);
 assert.equal(s.getItem(key),'{"invalid":true}');
 const q=fake();appendPortfolioRecovery(q,key,[holding],at);
 const prior=q.getItem(key);
 assert.throws(()=>appendPortfolioRecovery({getItem:q.getItem,setItem:()=>{throw Error('quota')}},key,[],at),/quota/);
 assert.equal(q.getItem(key),prior);
});
