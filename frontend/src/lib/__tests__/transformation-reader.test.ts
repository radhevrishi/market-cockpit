import test from 'node:test';
import assert from 'node:assert/strict';
import {patternEvidence} from '../call-transformation';
import {scanCall,type BriefSource} from '../call-brief';
import {reviewedFiling,reviewedNotes,reviewedSignals,verifiedCallSources,verifiedEvidence,reviewedLedger} from '../verified-call-sources';
import {compareTarget} from '../delivery-checks';
import {reviewCall} from '../call-review';
import type {BookRow} from '../results-book';
import {promiseSummary} from '../promise-review';
import targets from '../reviewed-call-targets.json';
import disclosures from '../reviewed-other-disclosures.json';

const source=(raw:string):BriefSource=>({kind:'PRESENTATION',day:'2026-11-02',url:'https://example.test/a',excerptOnly:false,canRead:false,scan:scanCall(raw,false)});
test('supplemental detection reads beyond headline selection, separates intentions and rejects negative, sector and question evidence',()=>{
 const rows=patternEvidence(source('Other business. '.repeat(10500)+'Our EBITDA margin moved from 14% to 18%. We are on track to commission the new plant in Q4. Plant utilisation climbed to 85%. Our exports doubled this year.'));
 assert.equal(rows[0].state,'lead');
 assert.equal(rows[4].state,'plan');
 assert.equal(rows[10].state,'lead');
 assert.equal(rows[11].state,'lead');
 for(const s of ['Can you confirm EBITDA margin moved from 14% to 18%?', 'Our EBITDA margin moved from 18% to 14%.','We never implemented robotic cells.','They can commission the plant in Q4.', 'We failed to commission the plant.','The plant was not commissioned.']){
  assert.ok(patternEvidence(source(s)).every(x=>!x.state),s);
 }
});
test('all reviewed pages bind to their own issuer, with separate states and no false credit for a risk',()=>{
 const calls=verifiedCallSources.filter(x=>x.day>='2026-10');
 assert.ok(calls.length>=287);
 for(const {ticker,day,url} of calls){
  const notes=reviewedNotes(ticker,day,url);
  if(ticker!=='MENONBE')assert.ok(notes&&notes.points.length>=3&&notes.watch,ticker);
  const signals=reviewedSignals(ticker,day,url);
  assert.ok(signals,ticker);
  assert.equal(reviewedSignals(ticker,day,url+'?other'),undefined);
  assert.equal(reviewedSignals('OTHER',day,url),undefined);
  assert.equal(reviewedSignals(ticker,'2026-01-01',url),undefined);
  const rows=patternEvidence({...source(''),url,day,notes,signals,scan:verifiedEvidence(ticker,day,url)!.scan});
  assert.equal(rows.length,15);
  assert.equal(rows.filter(x=>x.state&&x.state!=='risk').length,new Set(signals.filter(x=>x.state!=='risk').map(x=>x.id)).size,ticker);
  if(ticker==='MENONBE'){
   assert.deepEqual(rows[10].notes.map(n=>n.state),['reported','risk']);
   assert.equal(rows[5].state,'plan');
   assert.equal(rows[8].state,'reported');
  }
  if(ticker==='KMEW')assert.equal(rows[4].state,'reported');
  if(ticker==='PNB')assert.ok(!rows[10].hits.some(x=>x.text.includes("India's Merchandise exports")));
 }
 for(const item of disclosures)if(item.result){
  const release=reviewedFiling(item.ticker,item.result)!;
  assert.ok(release.notes&&release.notes.points.length>=3);
  assert.notEqual(release.kind,'TRANSCRIPT');
  assert.equal(reviewedFiling(item.ticker,'2026-01-02'),undefined);
  if(item.ticker==='TATVA')assert.ok(release.notice);
 }
});
test('comparisons enforce filing dates and period, thresholds, exact issuer and equal treatment of misses',()=>{
 for(const r of targets.comparisons){
  const {ticker:t,fd,period:q}=r;
  const c=compareTarget(r,t,fd,q);
  assert.ok(c,t);
  assert.equal(compareTarget(r,'OTHER',fd,q),undefined);
  assert.equal(compareTarget(r,t,fd,'FY27'),undefined);
  assert.equal(compareTarget({...r,after:r.before},t,fd,q),undefined);
  assert.equal(compareTarget({...r,actual:NaN},t,fd,q),undefined);
  assert.equal(compareTarget({...r,actual:r.target},t,fd,q)?.met,!['>','<'].includes(r.op));
  const ledger=reviewedLedger(t,fd,q);
  const row=reviewCall({t,fd,q} as BookRow,'IN',[],[],[],ledger);
  assert.equal(row.parts[4].available,10);
  assert.equal(row.parts[4].points,Math.round(10*ledger.checks.filter(x=>x.met).length/ledger.checks.length));
  assert.equal(promiseSummary(row).category,'Compared');
  if(t==='LUMAXIND')assert.equal(row.parts[4].points,0);
  assert.equal(reviewedLedger(t,fd,'Q3 FY27').checks.length,0);
 }
 const menon=reviewedLedger('MENONBE','2026-10-29','Q2 FY27');
 assert.equal(menon.checks.length,0);
 assert.match(menon.pending[0].text,/360/);
 assert.equal(menon.pending[0].update?.page,14);
});
