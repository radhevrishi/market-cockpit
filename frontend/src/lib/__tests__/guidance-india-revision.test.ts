import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidateGuidance, extractIndiaRevisions, extractGuidance, isGuidanceUpgradeCandidate, processCandidates } from '../guidance-upgrades';
import { extractFromDocument } from '../guidance-upgrades-queue';
import { comparisonIssue, lineBasis, metricName, scopeOf } from '../guidance-board/comparison';

const fsl = 'Based on our H1 performance and the visibility we have for the second half, we are raising the lower end of our FY27 revenue guidance. We now expect constant currency revenue growth of 10.5% to 13%, compared with 10% to 13% earlier.';
const cpplus = 'On the back of a strong first half, we are raising our FY2027 guidance. Revenue, we are raising it to INR 6,500 crores, INR 6,800 crores, up from INR 6,000 crores, INR 6,500 crores, which is a growth of 54% to 61% over the year.';
const acutaas = "Before I conclude, I would also like to revise our revenue growth guidance for current year from 25% to around 30%. We are also raising our EBITDA margin guidance between 38%-40% range for FY '27.";
const ihcl = 'Building on this strong foundation, sustained momentum and seasonally strong quarters ahead, we are confident of exceeding our previously communicated FY27 consolidated revenue growth guidance of 12% to 14% by 300 basis points. Accordingly, we are revising our full year growth guidance upwards to 15% to 17%.';
const coforge = 'We are pleased to raise our consolidated EBIT margin guidance for fiscal year 2027 to 16%, from the 15.5% we had shared at the beginning of the year.';
const item = { id:'IN:call', ticker:'DEMO', company:'Demo', market:'IN' as const, source_type:'Transcript',subject:'Earnings transcript', event_date:'2026-11-12',source_url:'https://www.bseindia.com/demo.pdf' };

for (const [name,text,metric,lo,hi,nextLo,nextHi] of [
  ['FSL',fsl,'REVENUE_GROWTH',10,13,10.5,13],
  ['CPPLUS',cpplus,'REVENUE',6000,6500,6500,6800],
  ['ACUTAAS',acutaas,'REVENUE_GROWTH',25,25,30,30],
  ['INDHOTEL',ihcl,'REVENUE_GROWTH',12,14,15,17],
  ['COFORGE',coforge,'OP_MARGIN',15.5,15.5,16,16],
  ['SMARTWORKS',"On the back of this, we are raising our FY '27 revenue growth guidance to 33% to 35% from 28% to 30%.",'REVENUE_GROWTH',28,30,33,35],
  ['POLYMED','We are increasing our standalone EBITDA margin guidance from 25%-27% to 26%-27.5% for FY27 on improved performance.','OP_MARGIN',25,27,26,27.5],
] as const) test(name+' retains both bounds, FY and the attributable words through queue and grouping',()=>{
  const textFromPdf = text.replace(/ /g,'\n');
  const changes = extractIndiaRevisions(textFromPdf);
  assert.equal(changes.length,1);
  const c = changes[0];
  assert.ok(c.before);
  assert.deepEqual([c.metric,c.before.low,c.before.high,c.after.low,c.after.high],[metric,lo,hi,nextLo,nextHi]);
  assert.equal(c.after.period,'FY27');assert.equal(c.before.period,c.after.period);
  assert.ok(c.after.comparisonText && text.includes(c.after.comparisonText));
  assert.equal(c.before.comparisonText,c.after.comparisonText);
  assert.equal(comparisonIssue(c,[lo,hi],[nextLo,nextHi],'IN',item.event_date),undefined);
  if(name==='FSL'){ assert.equal(lineBasis(c.after),'CONSTANT_CURRENCY'); assert.equal(c.percentagePointChange,.25); }
  if(name==='CPPLUS'){ assert.equal(c.absoluteChange,400);assert.equal(c.percentageChange,6.4);assert.equal(c.after.currency,'₹');assert.equal(c.after.unit,'Cr'); }
  if(name==='INDHOTEL')assert.equal(scopeOf(c.after),'consolidated');
  if(name==='POLYMED'){assert.equal(scopeOf(c.after),'standalone');assert.equal(metricName(c.after,'Margin'),'EBITDA margin');}
  if(name==='COFORGE')assert.equal(metricName(c.after,'Margin'),'EBIT margin');
  const r=extractFromDocument('Reported FY27 revenue at ₹1,000 crores. '.repeat(60)+textFromPdf+' revenue at a CAGR of 23%.',item);
  assert.ok(r.complete&&r.candidate);assert.equal(r.metrics,1);
  assert.equal(isGuidanceUpgradeCandidate(r.candidate).include,true);
  assert.deepEqual(candidateGuidance(r.candidate),changes);
  const events=processCandidates([r.candidate],()=>({}),new Date('2026-11-14T00:00:00Z'),'14D');
  assert.equal(events.length,1);
  assert.deepEqual(events[0].changes.map(g=>[g.metric,g.before?.low,g.after.high]),[[metric,lo,nextHi]]);
});

test('open, hypothetical and approximate narrowings do not gain verified old→new pairs',()=>{
  for (const q of [
    'Moving to our outlook, given our strong H1 performance and healthy order book, we are raising our FY27 revenue growth guidance to around 30%, from 26 to 30% earlier.',
    'We are raising our FY27 revenue growth guidance from 20% plus to 25% plus.',
    'If exports recover, we are raising our FY27 revenue growth guidance from 20% to 25%.',
    'We could raise FY27 revenue growth guidance from 20% to 25%.',
    'We are raising FY27 revenue growth guidance from 20% to 25% if we win.',
    'We are raising FY27 revenue growth guidance from 20% to 25% or more.',
    'We are raising FY27 revenue growth guidance from 20% to 25%+.',
    'We are raising FY27 revenue growth guidance from 20% to ≥25%.',
    'We are raising FY27 revenue growth guidance from 20% to ~25%.',
    'We are not raising FY27 revenue growth guidance from 20% to 25%.',
    ihcl.replace('300','400'),ihcl.split(' Accordingly')[0],
  ])assert.deepEqual(extractIndiaRevisions(q),[],q);
});

test('analysts, missing dates, segment targets, mixed financial bases and malformed ranges do not qualify',()=>{
  for(const q of [
    'Analyst: '+fsl,'Unknown Person: '+coforge,coforge.replace('16%','16%?'),
    acutaas.split(' We are')[0],acutaas.replace('for FY','for next year FY'),
    'We have revised the FY27 logistics EBITDA margin guidance to 28% from 24%.',
    'We are raising our EBITDA margin guidance to 29%-30% from 27%-28% earlier.',
    'We are raising FY27 revenue guidance from INR 400 crore to 500%.',
    'We are raising FY27 EBITDA margin guidance to 17% from 15% EBIT margin.',
    'We are raising FY27 revenue growth guidance from 10% to 15% for FY28.',
    'We are raising FY27 revenue growth guidance from 10% to 15% for Q4.',
    'We are raising FY27 revenue growth guidance from 10% to 15% to 20%.',
    'We are raising FY27 EBITDA margin guidance to 15% from 16%.',
    'We are raising FY27 revenue growth guidance to 15% compared with 10% last year.',
    coforge+' '+coforge.replace('16%','17%'),
  ])assert.deepEqual(extractIndiaRevisions(q),[],q);
  assert.equal(extractIndiaRevisions(coforge+' '+coforge).length,1);
});

test('queue does not splice unrelated guidance or drop an independent cut, and US and media retain original parsing',()=>{
  const r=extractFromDocument(fsl+' We are cutting FY27 EBITDA margin guidance from 22% to 19%.',item);
  const candidate=r.candidate;assert.ok(candidate);
  assert.deepEqual(candidateGuidance(candidate).map(c=>c.direction),['UP','DOWN']);
  for(const c of [{...candidate,revisionEnd:undefined},{...candidate,market:'US' as const},{...candidate,kind:'NEWS' as const}])
    assert.deepEqual(candidateGuidance(c),extractGuidance(c.title+'. '+c.text));
});
