import {test} from 'node:test';
import assert from 'node:assert/strict';
import {releaseFor,issuerClasses,selectRelease} from '../us-issuer-release';
import type {CallSource} from '../call-discovery';

const base='https://www.sec.gov/Archives/edgar/data/1652044/000165204426000080/';
const index=base+'0001652044-26-000080-index.htm';
const date='2026-10-28';
const sample:CallSource={docId:'1234',ticker:'GOOG',kind:'RESULTS_RELEASE',filedAt:date,url:base+'googexhibit991q32026.htm'};
const result={fd:date,url:index};
const now=new Date('2027-01-03T00:00:00Z');
test('Class A may read the issuer release, never another class rating, an unrelated CIK or a transcript',()=>{
 assert.deepEqual(issuerClasses('GOOGL'),['GOOG','GOOGL']);
 assert.deepEqual(issuerClasses('NEWCO'),['NEWCO']);
 assert.deepEqual(releaseFor('GOOGL',[sample],result,now),sample);
 assert.equal(releaseFor('GOOGL',[{...sample,url:base.replace('1652044/','8463/')+'release.htm'}],undefined,new Date('2026-01-02')),undefined);
 assert.equal(releaseFor('NEWCO',[{...sample,ticker:'NEWCO',kind:'TRANSCRIPT'}],result,now),undefined);
 assert.equal(releaseFor('NEWCO',[sample],result,now),undefined);
 assert.equal(releaseFor('GOOGL',[sample],undefined,new Date('2026-01-02')),undefined);
});
test('prefer results over a same day supplement or later unrelated release without freezing future quarters',()=>{
 const release={...sample,ticker:'OTHER',url:base+'ex991.htm'};
 const other={...release,url:base+'supplement.htm'};
 const later={...release,filedAt:'2026-11-15',url:base+'sale.htm'};
 assert.equal(releaseFor('OTHER',[later,other,release],result,now),release);
 const future={...sample,filedAt:'2027-02-13',url:base+'next.htm'};
 assert.equal(releaseFor('GOOG',[future,sample],{fd:future.filedAt,url:null},new Date('2027-02-14')),future);
});
test('recovery requires exactly one original release in the graded accession',()=>{
 const e={url:base+'ex991.htm',size:135500,name:'ex991.htm',type:'EX-99.1',description:'Earnings release'};
 assert.deepEqual(selectRelease(index,[e]),e);
 assert.equal(selectRelease(index,[e,e]),undefined);
 for(const patch of [{size:1e8},{type:'8-K'},{description:'Earnings slides presentation'},
  {url:e.url.replace('000080/','000081/')},{url:e.url.replace('1652044/','8463/')},{url:e.url.replace('www.sec.gov','example.org')}])
  assert.equal(selectRelease(index,[{...e,...patch}]),undefined);
 assert.equal(selectRelease(index.replace('000080-index','000081-index'),[e]),undefined);
});
