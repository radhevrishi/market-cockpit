import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCall,type Commitment} from '../call-review';
import {reviewedLedger} from '../verified-call-sources';
import type {BookRow} from '../results-book';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {DeliveryReview} from '../../components/results/DeliveryReview';

const r={t:'NEWISSUER',fd:'2028-07-26',q:'Q1 FY29',salesBasis:'consolidated',sg:20,reportedSales:120,url:'https://example.com/filing.pdf'} as BookRow;
const item=(goal:string):Commitment=>({day:'2028-04-30',url:'https://example.com/prior.pdf',text:'We expect consolidated revenue growth of '+goal+' YoY in Q1 FY29.'});
test('unseen issuer after fiscal rollover uses stated bounds and links both sources',()=>{
 for(const [goal,points] of [['20–24%',10],['20% to 24%',10],['at least 20%',10],['over 20%',0],['10–18%',0]] as const){
  const review=reviewCall(r,'IN',[],[],[item(goal)]);
  assert.equal(review.parts[4].available,10,goal);
  assert.equal(review.parts[4].points,points,goal);
  assert.equal(review.comparisons.length,1);
  const html=renderToStaticMarkup(createElement(DeliveryReview,{comparisons:review.comparisons}));
  assert.match(html,/Automatic comparison/);
  assert.match(html,/filing.pdf/);assert.match(html,/prior.pdf/);
 }
});
test('no grading with a missing filing, excluded precision, or growth reverse-engineered from a chart',()=>{
 for(const patch of [{url:null},{precisionExcluded:true as const},{sg:null,sq:[100,110,110,105,120]}]){
  assert.equal(reviewCall({...r,...patch},'IN',[],[],[item('20%')]).parts[4].available,0);
 }
});
test('reviewed full-year target rolls forward and closes only on an explicit annual result',()=>{
 const row={...r,t:'SPAL',fd:'2027-05-15',q:'Q4 FY27',reportedSales:2500};
 const ledger=reviewedLedger(row.t,row.fd,row.q);
 assert.equal(ledger.checks.length,0);
 assert.ok(ledger.pending.some(x=>x.period==='FY27'&&x.rule?.target===2000));
 assert.equal(reviewCall(row,'IN',[],[],[],ledger).parts[4].available,0);
 const review=reviewCall(row,'IN',[{kind:'TRANSCRIPT',day:'2027-05-19',url:'https://example.com/year.pdf',rows:[],
  statements:[{speaker:'CFO',text:'Our FY27 consolidated revenue was INR 1,925 crore.',topic:'Sales',kind:'Reported',ids:[],stages:[]}]}],[],[],ledger);
 assert.equal(review.pending.length,0);
 assert.equal(review.comparisons.length,1);
 assert.equal(review.comparisons[0].met,false);
 assert.equal(review.parts[4].available,10);
 assert.equal(ledger.pending.length,1);
});
