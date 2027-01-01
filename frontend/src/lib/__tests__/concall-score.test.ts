import {test} from 'node:test';
import assert from 'node:assert/strict';
import {concallScore} from '../concall-score';
const result={t:'TEST',fd:'2026-11-03'};
const doc={day:'2026-11-06',kind:'TRANSCRIPT',url:'https://www.bseindia.com/xml-data/corpfiling/AttachHis/test.pdf'};
const a={...result,call:doc.day,links:[doc],risks:['Sales slowing'],next:null,now:6,earned:18,coverage:41,
 parts:[[1,20],[0,0],[3,6],[14,15],[0,0]].map(([points,available])=>({points,available,notes:[]}))};
test('Call score uses the ranking points and real coverage including incomplete and zero evidence',()=>{
 const s=concallScore(a,result,doc)!;
 assert.equal(s.earned,18);assert.equal(s.assessed,41);assert.equal(s.factors[4].available,0);
 assert.equal(s.factors.reduce((n,f)=>n+f.max,0),100);
 assert.deepEqual(s.risks,a.risks);
 assert.deepEqual(concallScore(a,result,{...doc,url:doc.url.replace('His','Live')}),s);
 assert.equal(concallScore({...a,earned:0,parts:a.parts.map(p=>({...p,points:0}))},result,doc)?.earned,0);
});
test('Reject a prior call, unmatched PDF, month-only item, unrelated filing, mismatched period or different ticker',()=>{
 for(const patch of [{day:'2026-08-17'},{url:doc.url+'2'},{day:'2026-11'},{periodMismatch:true},{kind:'PRESENTATION'}])
   assert.equal(concallScore(a,result,{...doc,...patch}),undefined);
 for(const other of [{...result,t:'OTHER'},{...result,fd:'2026-11-02'},undefined])assert.equal(concallScore(a,other,doc),undefined);
 const old={...result,fd:'2026-10-06'};
 assert.equal(concallScore({...a,...old},old,doc),undefined);
});
test('Reported growth alone and inconsistent point totals never produce a score',()=>{
 assert.equal(concallScore({...a,coverage:100},result,doc),undefined);
 assert.equal(concallScore({...a,earned:99},result,doc),undefined);
 assert.equal(concallScore({...a,earned:1,coverage:20,parts:a.parts.map((p,i)=>i?{available:0,points:0,notes:[]}:p)},result,doc),undefined);
});

import {resultReview} from '../concall-score';
import type {BookRow} from '../results-book';
test('KNSA release can explain sales trend without a transcript rating',()=>{
 const actual=resultReview({t:'KNSA',fd:'2026-10-27',q:'Q3 FY26',sg:58.1,prevSalesYoy:55.4} as BookRow,'US');
 assert.equal(actual.assessed,20);
 assert.equal(actual.earned,13);
 assert.deepEqual(actual.factors.map(x=>x.name),['Acceleration']);
 assert.equal(concallScore(a,result,{...doc,kind:'RESULTS_RELEASE'}),undefined);
});
