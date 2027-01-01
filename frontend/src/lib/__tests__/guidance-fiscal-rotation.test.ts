import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentFyYear, endOfPeriodLabel, periodOf } from '../growth-guidance';
import { periodEnd, periodStatusOf, statedFiscalYearEnd } from '../guidance-universe';
import { normPeriod, periodFacts } from '../guidance-universe-integrity';
import { fiscalYearNamedIn, lastCompletedFy } from '../guidance-horizon';
import { fyActualFromDatedSeries, baseFyFor } from '../guidance-extract-reader';
import { selectGuidancePassages } from '../guidance-docs-store';
import { extractedPeriod, extractGuidance, extractIndiaRevisions, multiYearSpan } from '../guidance-upgrades';
import { isStalePeriod, notAnAmount, periodGrain } from '../guidance-upgrades-validate';
import type { GuGuidancePoint } from '../guidance-upgrades-types';

const pub=new Date('2046-06-01T10:00:00Z');
const iso=(date:Date|null)=>date?.toISOString().slice(0,10);
const read=(s:string,text=s)=>periodOf(s,text,pub,'IN',false,s.indexOf('30%'));
for(let year=2028;year<=2047;year++)test('India FY'+year+' rotates at midnight IST, retaining the actual quarter, quote, year and comparative base',()=>{
  const yy=year%100,name='FY'+yy,span='FY '+(year-1)+'–'+yy;
  const before=new Date((year-1)+'-03-31T18:29:59Z'),after=new Date(+before+1000);
  assert.equal(currentFyYear(before,'IN'),year-1);
  assert.equal(currentFyYear(after,'IN'),year);
  assert.equal(lastCompletedFy(before.toISOString()),yy-2);
  assert.equal(lastCompletedFy(after.toISOString()),yy-1);
  assert.equal(baseFyFor('FY'+(year+1),after.toISOString()),'FY'+(yy-1));
  assert.equal(isStalePeriod(name,year+'-03-31','IN'),false);
  assert.equal(isStalePeriod(name,year+'-04-01','IN'),true);
  const statement='We are raising our '+span+' revenue growth guidance from 20% to 24%.';
  const [change]=extractIndiaRevisions(statement);
  assert.equal(change.before?.period,name);
  assert.equal(change.after.period,name);
  assert.equal(change.after.comparisonText,statement);
  assert.equal(fiscalYearNamedIn(statement),name);
  assert.equal(read('Revenue growth of 30% for Q2 '+span).period,'Q2 '+name);
  assert.equal(iso(read('Revenue growth of 30% for Q2 '+span).end),(year-1)+'-09-30');
  assert.equal(iso(read('Revenue growth of 30% for Q3'+name).end),(year-1)+'-12-31');
  assert.equal(normPeriod('H2 '+span),'H2 '+name);
  assert.equal(extractedPeriod('H1 '+span),'H1 '+name);
  const q=statement.replace(span,'Q2 '+span);
  assert.equal(extractGuidance(q)[0]?.after.period,'Q2 '+name);
  assert.deepEqual(extractIndiaRevisions(q),[]);
  assert.deepEqual(extractIndiaRevisions(q.replace('Q2 ','Q2')),[]);
  const marker='Distribution plan for '+name+' remains on track.';
  const passages=selectGuidancePassages('Other material.\n'.repeat(480)+marker+'\n'+'Other material.\n'.repeat(480),5000);
  assert.ok(passages.includes(marker));
  const point={raw:String(year),low:year,high:year,midpoint:year} as GuGuidancePoint;
  assert.match(notAnAmount('REVENUE',point)??'',/calendar year/);
  assert.equal(notAnAmount('REVENUE',{...point,unit:'Cr'}),null);
});

test('quarter and half-year CY labels keep calendar dates in India and in stored statements',()=>{
  for(const [label,end] of [['Q1 CY47','2047-03-31'],['Q2 CY47','2047-06-30'],['Q4 CY47','2047-12-31'],['H1 CY47','2047-06-30'],['H2 CY47','2047-12-31']]){
    const x=read(label+' estimated revenue growth of 30%');
    assert.equal(x.period,label);
    assert.equal(iso(x.end),end);
    assert.equal(iso(endOfPeriodLabel(label,'','IN')),end);
  }
  assert.equal(periodGrain('Q1 CY47'),'QUARTER');
  assert.equal(read('Q1 growth of 30%','FY46 results, FY47 forecasts. Q1 growth of 30%').end,null);
  assert.equal(read('Q1 growth of 30%','FY2046/47 forecasts. Q1 growth of 30%').period,'Q1 FY47');
  assert.equal(periodFacts('Q1','QUARTER',{context:'FY2046/47'}).fiscalYear,2047);
});

test('calendar anniversaries are pinned to valid issue dates including leap years',()=>{
  assert.equal(iso(endOfPeriodLabel('Next 12 months','2043-10-10','IN')),'2044-10-10');
  assert.equal(iso(endOfPeriodLabel('Next 12 months','2044-02-29','IN')),'2045-02-28');
  assert.equal(iso(endOfPeriodLabel('Next 5 years','2042-06-30','US')),'2047-06-30');
  assert.equal(iso(periodOf('30% growth over the next 12 months','',new Date('2043-11-02'),'US',false,0).end),'2044-11-02');
  assert.equal(endOfPeriodLabel('Next 5 years','2046-02-29','US'),null);
  assert.equal(periodEnd('Next 12 months','IN').end,null);
  assert.equal(periodStatusOf('Next 12 months','ROLLING_12M','IN',null,pub).status,'UNKNOWN');
  assert.equal(statedFiscalYearEnd('Fiscal year ending February 29, 2047','FY47'),null);
  assert.equal(iso(statedFiscalYearEnd('Fiscal year ending February 29, 2044','FY44')),'2044-02-29');
});

test('multi-year targets and mixed commitments do not become single-year upgrades or invented growth',()=>{
  for(const p of ['FY2046–2048','FY2046/48','FY47 to FY48','FY47 and FY48','Q1FY47','H1FY47'])
    assert.deepEqual(extractIndiaRevisions('We are raising our '+p+' revenue growth guidance from 20% to 24%.'),[]);
  assert.equal(multiYearSpan('raising guidance for FY47 to 50%'),null);
  assert.equal(read('Revenue guidance for FY47 to 50%').period,'FY47');
  assert.equal(read('Revenue growth of 30% over FY46–48').kind,'MULTI_YEAR_CAGR');
  assert.equal(fiscalYearNamedIn('We expect growth over FY46-48'),null);
  const dates=['Jun 2046','Sep 2046','Dec 2046','Mar 2047'];
  assert.equal(fyActualFromDatedSeries([1,2,3,4],dates,'FY47','IN'),10);
  assert.equal(fyActualFromDatedSeries([1,2,3,4,50],[...dates,'Mar 2047'],'FY47','IN'),null);
  assert.equal(fyActualFromDatedSeries([1,2,3,4],dates,'FY47','US'),null);
});
