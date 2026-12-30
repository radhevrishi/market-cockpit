import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidate,compare,fits,restored,initial,csv} from '../transformation-view';
import {evidence,salesAcceleration} from '../transformation-rank';
import type {ListItem} from '../results-book';

const now=Date.parse('2026-12-30'),r:ListItem={t:'TEST',tier:'STRONG',c:'Example Ltd',fd:'2026-11-06',pts:78,ph:'HOLD',sg:32.5,pg:60,om:18,omp:14,pe:28.8};
const x={t:r.t,facts:[],cash:.9,roce:19,url:null};
const a=candidate(r,x,20.7,false);
test('financial changes displayed without inventing disclosed business drivers',()=>{
 assert.deepEqual(a.signals,['Margin expanded','Sales + profit growth']);
 assert.equal(a.count,0);
 assert.equal(salesAcceleration([100,100,21,23,110,130]),20);
 assert.equal(salesAcceleration([0,10,1,1,12,30]),null);
});
test('multiple limits and missing data, zero and negative values',()=>{
 const q=restored({numbers:{cash:'.9',sg:'32',pg:'60',pe:'30',gap:'21'}});
 assert.ok(fits(a,q,now));
 assert.ok(!fits(candidate({...r,pe:0},x,20,false),q,now));
 assert.ok(!fits(candidate(r,{...x,cash:null},20,false),q,now));
 assert.ok(!fits(a,{...initial,days:'30'},now));
 assert.ok(fits(a,{...initial,q:'X, TEST'},now));
 assert.ok(!fits(a,{...initial,ids:[0,2],join:true},now));
 assert.equal(restored({sort:'constructor',ids:[99,null,1]}).sort,'score');
});
test('missing numbers are last both ways, ties stable and CSV cells safe',()=>{
 const b=candidate({...r,pe:undefined,c:'=2+2'},x,0,false);
 for(const asc of [false,true])assert.ok(compare(a,b,'pe',asc)<0);
 assert.match(csv([b],'IN'),/"'=2\+2"/);
});
test('undated and stale lines have separate coverage and no score',()=>{
 const line={source:'Filing',text:'Approved capacity expansion.'};
 const v=evidence([{...line,date:''},{...line,date:'2021-01-01'}],now);
 assert.deepEqual([v.undated,v.expired,v.dated,v.facts.length],[1,1,0,0]);
});
