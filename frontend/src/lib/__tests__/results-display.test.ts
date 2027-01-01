import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ResultEvidence} from '../../components/results/ResultEvidence';
import EarningsLens from '../../components/results/EarningsLens';
import {displayCoverage,earningsGaps,filingClock,resultDayText,resultLinks,resultTime,rowCaption,signedResult} from '../result-display';
import {seasonDays,selectResults} from '../result-season';
import type {ListItem} from '../results-book';

const fd='2026-11-25';
const row=(t:string,extra:Partial<ListItem>={}):ListItem=>({
  t,c:t,fd,pts:51,tier:'MIXED',ph:'WAIT',pq:[1,2,null,0],...extra,
});
const sample=[
  row('ENRIN',{om:24,x:1.9,sn:8.8,fs:85}),row('SBLI',{om:0,x:3.8,fs:66}),row('AJWA',{om:17}),
  row('ELITECON',{sg:261,pg:-60,om:6,x:-6,sn:-16.1,fs:8}),
  row('PULSRIN',{om:2,x:-6.4,fs:2}),row('SIMBHALS',{tier:'AVOID',sg:-26,turn:'loss',om:-8,x:-1.7,fs:4}),
];

test('25 November review keeps all six preliminary grades and counts only data that is present',()=>{
  const all=[...sample,row('NEW',{fd:'2026-12-30',tier:'STRONG'})];
  const day=seasonDays(all)[0];
  assert.deepEqual(day.counts,[0,0,5,1]);
  const filters={day:fd,top:true,crit:true,rejected:()=>true,fresh:()=>true};
  assert.equal(selectResults(all,filters).out.length,0);
  const review=selectResults(all,{...filters,inspect:true}).out;
  assert.equal(review.length,6);
  assert.deepEqual(displayCoverage(review),{complete:2,profitSeries:6,reaction:5,since:2});
  const html=renderToStaticMarkup(createElement(EarningsLens,{rows:review,market:'IN'}));
  assert.match(html,/1 conflict in 6 results · ELITECON/);
  assert.match(html,/4 need evidence/);
});

test('missing figures never become zeros and known zero is shown',()=>{
  assert.equal(earningsGaps(sample[1]),'Sales and profit');
  assert.equal(earningsGaps(sample[5]),'');
  assert.equal(earningsGaps(row('T',{sg:0,pg:0})),'');
  assert.equal(signedResult(0),'0');assert.equal(signedResult(-8.4),'−8.4');
  assert.equal(rowCaption('SBLI','',fd),'SBLI · 25 Nov');
  assert.equal(rowCaption('SBLI','',fd,'Q2 FY27','  '),'SBLI · Q2 FY27 · 25 Nov');
  assert.equal(resultDayText('2026-02-29'),'Date unavailable');
});

test('filing times use the correct market across midnight, daylight savings and missing zones',()=>{
  assert.equal(filingClock({fd,tm:'2026-11-24T21:15:00Z'},'IN'),'02:45 IST');
  assert.equal(filingClock({fd,tm:'2026-11-25T16:30:00+05:30'},'IN'),'16:30 IST');
  assert.equal(filingClock({fd,tm:'2026-11-25 16:30:00'},'IN'),'16:30 IST');
  assert.equal(filingClock({fd,tm:'2026-11-25T21:15:00Z'},'IN'),'Check filing date');
  assert.equal(filingClock({fd,tm:fd},'IN'),'');
  assert.equal(resultTime('2026-11-25T15:00:00Z','US'),'25 Nov 2026 · 10:00 ET');
  assert.equal(resultTime('2026-06-25T15:00:00Z','US'),'25 Jun 2026 · 11:00 ET');
  assert.equal(resultTime('2026-11-24T21:15:00Z','IN'),'25 Nov 2026 · 02:45 IST');
});

test('dated evidence explains absent comparisons and labels calculated figures with the matching source',()=>{
  const incomplete=row('AJWA',{reportedSales:100,reportedPat:0,tm:'2026-11-25T11:00:00Z'});
  const unknown=renderToStaticMarkup(createElement(ResultEvidence,{row:incomplete,market:'IN',exclusion:'200 EMA unavailable'}));
  assert.match(unknown,/200 EMA unavailable/);assert.match(unknown,/Sales ₹100 Cr · PAT ₹0 Cr/);
  assert.match(unknown,/Sales and profit YoY unavailable/);assert.match(unknown,/No filing linked/);
  const linked=row('TEST',{sg:21.5,pg:0,rd:'2026-11-26',url:'https://example.test/filing.pdf',
    growthEvidence:{period:'Q2 FY27',prior:'Q2 FY26',basis:'consolidated',sg:21.5,pg:0,source:'https://example.test/figures'}});
  const evidence=renderToStaticMarkup(createElement(ResultEvidence,{row:linked,market:'IN',detail:true}));
  assert.match(evidence,/Calculated sales, profit/);assert.match(evidence,/Q2 FY27 vs Q2 FY26/);
  assert.match(evidence,/Reaction 26 Nov/);assert.match(evidence,/href="https:\/\/example.test\/filing.pdf"/);
  assert.match(evidence,/href="https:\/\/example.test\/figures"/);
  for (const bad of ['javascript:alert(1)','http://test.example','https://user@example.com','//example.test','https://'])assert.equal(resultLinks(bad),undefined);
});

test('ENRIN reports a different fiscal year-end from the normalized India season',()=>{
  const html=renderToStaticMarkup(createElement(ResultEvidence,{row:row('ENRIN',{q:'Q2 FY27',issuerQuarter:'Q4 FY26'}),market:'IN'}));
  assert.ok(html.includes('Q4 FY26 (issuer) · Q2 FY27 (India season)'));
});

test('half-year reports and unknown periods are not described as quarters',()=>{
  for(const [t,cadence,label] of [['AJWA','half-yearly','Half-year results'],['SBLI','half-yearly','Half-year results'],['UNKNOWN','unverified','Period length unverified']] as const){
    const html=renderToStaticMarkup(createElement(ResultEvidence,{row:row(t,{cadence}),market:'IN'}));
    assert.ok(html.includes(label));
    assert.ok(!html.includes('Quarterly'));
  }
});
