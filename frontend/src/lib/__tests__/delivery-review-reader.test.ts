import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DeliveryReview,deliveryContext} from '../../components/results/DeliveryReview';
import {reviewedLedger} from '../verified-call-sources';
import {reviewCall} from '../call-review';
import type {BookRow} from '../results-book';
import targets from '../reviewed-call-targets.json';

test('pending targets have dated sources, wording and explicit unscored status',()=>{
 for(const r of targets.open){
  const ledger=reviewedLedger(r.ticker,r.fd,'Q2 FY27');
  const html=renderToStaticMarkup(createElement(DeliveryReview,ledger));
  assert.match(html,/Awaiting verification/);
  assert.match(html,/Unscored/);
  assert.ok(html.includes('page='+r.page));
  if(r.period==='Q2 FY27')assert.match(html,/Quarterly target/);
  if(r.period==='FY27')assert.match(html,/Annual outlook/);
  assert.equal(renderToStaticMarkup(createElement(DeliveryReview,reviewedLedger(r.ticker,r.fd,'Q3 FY27'))),'');
 }
});
test('matched comparisons report both sides without a zero-record headline',()=>{
 const r=targets.comparisons.find(x=>x.ticker==='LUMAXIND')!;
 const ledger=reviewedLedger(r.ticker,r.fd,r.period);
 const row=reviewCall({t:r.ticker,fd:r.fd,q:r.period} as BookRow,'IN',[],[],[],ledger);
 const html=renderToStaticMarkup(createElement(DeliveryReview,ledger));
 assert.match(html,/Below target/);
 assert.match(html,/Outcome for Consolidated EBITDA margin/);
 assert.match(deliveryContext(row).summary,/1 matched quarterly comparison/);
 assert.equal(row.parts[4].points,0);
 assert.equal(row.parts[4].available,10);
});
test('a guidance-only company is distinct from verified delivery',()=>{
 const a=reviewCall({t:'TEST',fd:'2026-10-28',q:'Q2 FY27',gl:'FY27 revenue expected to grow 12%'} as BookRow,'IN',[]);
 assert.match(deliveryContext(a).summary,/Outlook on file/);
 assert.match(deliveryContext(a).guidance??'',/12%/);
 assert.equal(a.parts[4].available,0);
});
