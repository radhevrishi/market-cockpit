import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {GuTopBar} from '../../components/guidance-upgrades/GuTopBar';
import {GuUpgradeAudit} from '../../components/guidance-upgrades/GuIntegrityAudit';
import {checkCoverage} from '../guidance-coverage-check';
import type {GuidanceUpgradesResponse} from '../guidance-upgrades-types';
import {matchesTrend,scopeGuidance,type GuidanceTrend} from '../guidance-trend-scope';

const trend:GuidanceTrend={active:true,pass:(m,t)=>m==='IN'?t==='AAA':t==='BBB'};
const event=(market:string,ticker:string,raise=true)=>({ticker,market,links:{inBook:true},verification:'VERIFIED',
  pipeline:{bucket:raise?'verifiedUpgrades':'mixed',status:raise?'CARD':'AUDIT'},
  announcement_date:'2027-01-02',materiality:'HIGH',expectationGap:'POSITIVE',consensus:{value:null}});
function fixture(){
  const events=[event('IN','AAA'),event('US','BBB',false),event('IN','BBB'),event('US','AAA'),event('GLOBAL','AAA'),event('IN','')];
  return {events,summary:{window:'7D',asOf:'2027-01-02T10:00:00Z',pipeline:{processed:500,verifiedUpgrades:258},verified:258},
    scan:{IN:{complete:false}},coverage:{cards:[{market:'IN',processed:700}]},reviewQueue:[...events],reviewQueueCount:601,
    verificationAudit:[...events],awaitingVerification:[...events],awaitingVerificationCount:600,
    upgradeAudit:{assertions:['period'],checked:80,passed:79,failed:[{ticker:'BBB',company:'ExcludedCo',market:'IN',failures:['period']}],
      reconciliation:{buckets:{},sum:80,processed:80,holds:true}}} as unknown as GuidanceUpgradesResponse;
}
test('Only matched tickers in their own market enter loaded lists and headline counts. Keep scan health global.',()=>{
  const base=fixture(),result=scopeGuidance(base,trend);
  assert.deepEqual(result.events.map(x=>x.ticker),['AAA','BBB']);
  assert.equal(result.reviewQueueCount,2);assert.equal(result.reviewQueue?.length,2);
  assert.equal(result.awaitingVerificationCount,undefined);
  assert.equal(result.awaitingVerification?.length,2);assert.equal(result.verificationAudit?.length,2);
  assert.equal(result.summary.detected,2);assert.equal(result.summary.verified,1);assert.equal(result.summary.material,1);
  assert.equal(result.summary.today,1);assert.equal(result.summary.expectationPositive,0);
  assert.equal(result.summary.byMarket?.US.verified,0);assert.equal(result.summary.byMarket?.IN.verified,1);
  assert.equal(result.summary.pipeline,undefined);assert.equal(result.coverage,base.coverage);assert.equal(result.scan,base.scan);
  assert.equal(result.upgradeAudit?.failed.length,0);assert.equal(result.upgradeAudit?.totalFailed,1);
  assert.equal(result.upgradeAudit?.checked,80);
  assert.equal(base.summary.verified,258);assert.equal(base.events.length,6);assert.equal(base.reviewQueueCount,601);
  assert.equal(scopeGuidance(base,{...trend,active:false}),base);
  assert.equal(scopeGuidance(null,trend),null);
  assert.equal(scopeGuidance(base,{...trend,loading:true}).events.length,0);
  assert.deepEqual(scopeGuidance(base,{...trend,failed:['IN']}).events.map(x=>x.ticker),['BBB']);
  const none=scopeGuidance(base,{active:true,pass:()=>false});
  assert.equal(none.summary.detected,0);assert.equal(none.events.length,0);assert.equal(none.reviewQueueCount,0);
});
test('Restricted cards identify partial review queues, do not claim a failed system audit passed',()=>{
  const result=scopeGuidance(fixture(),trend);
  const html=renderToStaticMarkup(React.createElement(GuTopBar,{summary:result.summary,window:'7D',scope:'ALL',onScope:()=>{},
    metric:'ALL',onMetric:()=>{},onWindow:()=>{},inBookCount:0,bookLoaded:true,incomplete:true}));
  assert.match(html,/Review matches/);assert.match(html,/part of the review queue/);
  assert.match(html,/Matching events/);assert.match(html,/Market scan incomplete/);assert.doesNotMatch(html,/258|500|601/);
  const audit=renderToStaticMarkup(React.createElement(GuUpgradeAudit,{audit:result.upgradeAudit}));
  assert.match(audit,/System audit across all stocks/);assert.match(audit,/1 failed at least one check/);assert.doesNotMatch(audit,/ExcludedCo/);
});
test('A name outside the filter cannot become an unread candidate or expose a different listing’s guidance',()=>{
  const active=[{company:'Issuer',market:'US',ticker:'AAA',display:'wrong market'},
    {company:'Issuer',market:'IN',ticker:'AAA',display:'correct market'},{company:'ExcludedCo',market:'US',ticker:'AAA',display:'excluded'}];
  const rows=checkCoverage(['Issuer','ExcludedCo','Unreported'],active.filter(x=>matchesTrend(x,trend)),[]).filter(x=>matchesTrend(x,trend));
  assert.equal(rows.length,1);assert.equal(rows[0].status,'ACTIVE');assert.deepEqual(rows[0].guidance,['correct market']);
  assert.equal(matchesTrend({market:'GLOBAL',ticker:'AAA'},trend),false);assert.equal(matchesTrend({market:'IN'},trend),false);
});
