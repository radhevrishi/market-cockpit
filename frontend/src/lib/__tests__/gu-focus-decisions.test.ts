import test from 'node:test';
import assert from 'node:assert/strict';
import { guDecision } from '../gu-decision';
import type { FocusRow } from '../gu-focus';
import type { SkyFacts } from '../gu-skygold-facts';
import type { Opportunity, Required } from '../gu-opportunity';
import { validationChecks } from '../gu-multibagger';

const now = new Date('2027-01-01T10:00:00Z');
const guide = (patch: Partial<FocusRow>): FocusRow => ({
  ticker: 'X', market: 'IN', growthPct: 50, growthMetric: 'REVENUE', growthTrust: 'verified', growthType: 'EXPLICIT',
  growthPeriod: 'FY27', growthDate: '2026-12-01', growthVerification: 'primary_verified', ...patch,
} as FocusRow);
const check = (patch: Partial<FocusRow>, facts?: Partial<SkyFacts>, pace?: Partial<Required>) => {
  const r = guide(patch);
  const f = { ticker: r.ticker, market: r.market, period: 'Sep 2026', pe: 45, ...facts } as SkyFacts;
  const opp = pace ? { required: { computed: true, quartersDone: 2, far: true, ...pace } } as Opportunity : null;
  return guDecision(r, f, null, null, opp, { now });
};
test('LMW · a dated guide retains the arithmetic but cannot produce a current delivery verdict', () => {
  const d = check({ ticker:'LMW', growthDate:'2026-10-26', growthVerification:'stale' }, { pe:151.1 }, { pacePct:31.5, needPct:66.6 });
  assert.equal(d.peg, null);
  assert.equal(d.delivery, 'UNKNOWN');
  assert.equal(d.decision, 'RECHECK');
  assert.match(d.deliveryText, /18.5 pp below target pace · H2 needs \+66.6%/);
});
test('CNL and MARKOLINES · latest quarter and stale computed data cannot grade multi-year ambitions', () => {
  for (const [ticker,growthPct,salesYoyQ,pe] of [['CNL',30,14.6,25],['MARKOLINES',42.2,10.8,14.2]] as const) {
    const d = check({ ticker, growthPct, growthCohort:'MULTI_YEAR_CAGR', growthPeriod:'FY26–29' },
      { salesYoyQ, pe }, { pacePct:salesYoyQ, needPct:100 });
    assert.equal(d.peg,null);
    assert.equal(d.delivery,'UNKNOWN');
    assert.match(d.deliveryText,/Multi-year/);
    assert.doesNotMatch(d.deliveryText,/behind|ahead/i);
  }
});
test('RACLGEAR · lower endpoint already on pace, no false miss at the midpoint', () => {
  const r = { ticker:'RACLGEAR', growthPct:35, growthLow:20, growthHigh:50 };
  const pace = { pacePct:21.7, needPct:45.9 };
  const d = check({ ...r, growthDate:'2026-09-01', raiseDate:'2026-12-30' }, { pe:41.8 }, pace);
  assert.equal(d.peg,null);
  assert.equal(d.decision,'RECHECK');
  assert.equal(d.fresh.docAgeDays,122);
  assert.match(d.deliveryText,/inside range.*45.9% for midpoint/);
  assert.equal(check(r,{},pace).delivery,'ON_TRACK');
});
test('BBOX · quantify the gap to the floor, distinguish low, midpoint and high hurdles', () => {
  const d = check({ ticker:'BBOX', growthMetric:'PAT', growthPct:44, growthLow:38, growthHigh:50, growthDate:'2026-09-22' },
    { pe:85.6 }, { metric:'pat', pacePct:25.2, needPct:60.8, needLowPct:49.4, needHighPct:72.2 });
  assert.equal(d.peg,null);
  assert.equal(d.decision,'RECHECK');
  assert.match(d.deliveryText,/12.8 pp below the floor.*49.4% to \+72.2%.*midpoint \+60.8%/);
});
test('HNDFDS · calculated PAT percentage is neither stated guidance nor EPS growth', () => {
  const d = check({ ticker:'HNDFDS', growthMetric:'PAT', growthPct:34.2, growthTrust:'derived', growthType:'DERIVED' },
    { pe:45.5 }, { metric:'pat', pacePct:25.7, needPct:41.7, remaining:104, unit:'₹ Cr' });
  assert.equal(d.peg,null);
  assert.match(d.deliveryText,/implied \+34.2%.*8.5 pp.*41.7%.*₹104 Cr/);
});
test('PEG requires current stated EPS growth. A sales ratio cannot return via multibagger validation', () => {
  const eps = { growthMetric:'EPS' };
  assert.equal(check(eps).peg,0.9);
  for (const p of [{growthMetric:'ADJ_EPS'},{growthType:'DERIVED'},{growthDate:null},{growthDate:'2027-02-01'},
    {growthVerification:'partly_verified'},{growthPeriod:'FY26'},{growthHigh:60,growthLow:40},{growthOpen:true}]) {
    assert.equal(check({...eps,...p}).peg,null);
  }
  const checks=validationChecks({row:guide({}),facts:{pe:12} as SkyFacts,decision:{peg:null}});
  assert.equal(checks.find(x=>x.key==='valuation')?.result,'UNKNOWN');
});
test('reject unrelated, future, mismatched and partial evidence even when a computed comparison survives', () => {
  const req = { pacePct:90, needPct:10 };
  for (const growthMetric of ['EPS','EBITDA','EBIT','ORGANIC_GROWTH']) assert.equal(check({growthMetric},{},req).delivery,'UNKNOWN');
  for (const facts of [{ticker:'Y'},{period:'Sep 2025'},{period:'Sep 2027'}]) assert.equal(check({},facts,req).delivery,'UNKNOWN');
  assert.equal(check({growthMetric:'PAT'},{},{...req,metric:'sales'}).delivery,'UNKNOWN');
  assert.equal(check({},{period:'Jun 2026'},{...req,quartersDone:1}).delivery,'UNKNOWN');
  assert.equal(check({growthVerification:'contradicted'},{},req).delivery,'UNKNOWN');
});
test('STEELCAS · low sequential run rate cannot turn +22.9% H1 into +30% annual on-track delivery', () => {
  const d = guDecision(guide({ticker:'STEELCAS',growthDate:'2026-11-19',growthPct:30}),
    {ticker:'STEELCAS',market:'IN',period:'Sep 2026'} as SkyFacts, {score:85} as Parameters<typeof guDecision>[2], null,
    {required:{computed:true,metric:'sales',pacePct:22.9,quartersDone:2,needPct:36.4,runRate:1.04,far:false}} as Opportunity,{now});
  assert.equal(d.delivery,'BEHIND');
  assert.match(d.deliveryText,/7.1 pp below target pace/);
  assert.notEqual(d.decision,'TOP');
  const detailed = check({ ticker:'STEELCAS',growthDate:'2026-11-19',growthPct:30 },{},
    { metric:'sales',pacePct:23.2,needPct:36.9,remaining:287.36,unit:'₹ Cr',runRate:1.04,far:false });
  assert.equal(detailed.delivery,'BEHIND');
  assert.match(detailed.deliveryText,/6.8 pp below target pace · H2 needs \+36.9% \(₹287.4 Cr\)/);
});
