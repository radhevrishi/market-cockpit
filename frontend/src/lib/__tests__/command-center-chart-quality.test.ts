import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indiaChartInputs,matchReportedCash} from '../company-lab/chart-india';
import {rawFromHtml} from '../screener/in-assemble';
import type {ScreenRow} from '../screener/types';
import {chartFundamentals,type ChartFilingFigures} from '../command-center/chart-fundamentals';
import {chartQuality} from '../command-center/chart-quality';
import {keyStats} from '../command-center/key-stats';

const now=new Date('2027-01-02T00:00:00Z');
const rows=(id:string,data:Array<Array<string|number>>)=>'<section id="'+id+'">'+data.map(line=>'<tr>'+line.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</section>';
const source=rows('quarters',[['','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'],['Sales',100,86,98,113,135]])+
  rows('profit-loss',[['','Mar 2025','Mar 2026','TTM'],['Sales',390,500,680]])+
  rows('balance-sheet',[['','Mar 2026','Sep 2026'],['Equity Capital',20,20],['Reserves',170,180],['Borrowings',40,50]])+
  rows('cash-flow',[['','Mar 2025','Mar 2026'],['Cash from Operating Activity',100,180],['Cash from Investing Activity',-30,-150],['Free Cash Flow',60,50]])+
  rows('ratios',[['','Mar 2025','Mar 2026'],['ROCE %','11%','18%']]);
const india=(html=source):ChartFilingFigures=>({rows:[],indiaChart:indiaChartInputs(rawFromHtml(html),'consolidated')});
const stock=(change:Partial<ScreenRow>={})=>({q:'Sep 2026',revQYoY:35,roeTTM:17.2,roceTTM:18,fcfmTTM:6,fcfmAt:'Mar 2026',r40:41,...change} as ScreenRow);
test('reported Indian free cash flow survives the compact parser and matches the fiscal sales column',()=>{
  const data=india(),row=stock();
  assert.equal(data.indiaChart?.growth?.end,'2026-09-30');
  assert.equal(data.indiaChart?.fcf?.end,'2026-03-31');
  const metrics=chartFundamentals(row,data,'IN',now).slice(5,9);
  assert.deepEqual(metrics.map(x=>x.v),['0.25×','45.0%','17.2%','18.0%']);
  assert.ok(metrics.every(x=>x.quality&&x.tip?.includes('Screener.in')));
  assert.match(metrics[1].tip!,/Sep 2026.*35\.0%.*10\.0%.*45\.0%.*₹50 Cr.*₹500 Cr.*Mar 2026/);
  assert.equal(metrics[3].k,'ROCE · FY');
  assert.equal(keyStats(row,'IN',null,now,data).find(x=>x.k==='Rule of 40')?.v,'45.0%');
});
test('Indian proxy, mixed bases, shortened years, duplicate periods and semiannual reports cannot satisfy the rule',()=>{
  const row=stock();
  assert.equal(chartQuality('IN',row,false,now).rule.v,'—');
  for(const html of [source.replace('Free Cash Flow','Other cash flow'),
    source.replace('Mar 2025','Dec 2025'),source.replace('Mar 2025','Mar 2026'),
    source.replace('Mar 2026</td></tr><tr><td>Cash from','Mar 2026 (S)</td></tr><tr><td>Cash from'),
    source.replace('Dec 2025','Mar 2026'),source.replace('Sep 2025','Jun 2025'),
    source.replace('500</td>','0</td>')]){
    assert.equal(chartQuality('IN',row,india(html),now).rule.v,'—');
  }
  assert.equal(chartQuality('IN',row,india(),new Date('2028-01-02')).rule.v,'—');
});
test('US quarterly sales plus matching trailing margin, then separately identified full-year fallback',()=>{
  const row=stock({q:'Q3 2026',fcfmT:13,fcfmTAt:'2026-09-30',fcfmAt:'2025-12-31',opmTTM:12,de:0.14});
  const read=(x:Partial<ScreenRow>={})=>chartQuality('US',{...row,...x},undefined,now);
  assert.deepEqual([read().rule.v,read().de.v,read().roe.v,read().roce.v],['48.0%','0.14×','17.2%','18.0%']);
  assert.match(read().rule.tip!,/SEC filings.*Q3 2026.*TTM.*2026-09-30.*capex/);
  assert.equal(read({fcfmTAt:'2026-03-31'}).rule.v,'41.0%');
  assert.equal(read({fcfmTAt:'2026-03-31'}).rule.k,'Rule of 40 · FY FCF');
  assert.equal(read({fcfmTAt:'2026-03-31',fcfmAt:'2023-12-31'}).rule.v,'—');
  assert.equal(read({fcfmTAt:'2027-03-31',fcfmAt:undefined}).rule.v,'—');
  assert.equal(read({opmTTM:null,roceFY:31}).roce.k,'ROCE · FY');
  assert.equal(read({opmTTM:null}).roce.v,'—');
  for (const patch of [{revQYoY:null,revAYoY:80},{revQYoY:301},{fcfmT:101},{q:'Q2 2024'},{q:'Q1 2027'}]){
    assert.equal(read(patch).rule.v,'—');
  }
  assert.equal(read({revQYoY:0,fcfmT:0}).rule.v,'0.0%');
});
test('negative and unreported equity and debt do not become zero leverage',()=>{
  assert.equal(chartQuality('IN',stock(),india(source.replace('170</td><td>180','170</td><td>-21')),now).de.v,'n/m');
  assert.equal(chartQuality('IN',stock({de:0}),india(source.replace('Borrowings','Missing')),now).de.v,'—');
  assert.equal(chartQuality('IN',stock(),india(source.replace('40</td><td>50','40</td><td>0')),now).de.v,'0.00×');
  const read=(fields:Partial<ScreenRow>)=>chartQuality('US',stock({q:'Q3 2026',...fields}),undefined,now).de.v;
  assert.equal(read({de:99}),'n/m');
  assert.equal(read({de:0,approx:['de']}),'—');
  assert.equal(read({de:0,etDebtEquity:0}),'0.00×');
});
test('filing fallback requires actual capex, matching annual sales and quarterly growth',()=>{
  const data:ChartFilingFigures={rows:[{end:'2026-06-30',label:'FY2026',revenue:500,cfo:160,capex:110,eps:1,netIncome:90,debt:120,equity:400}],
    quarter:{basis:'quarterly',points:[{e:'2026-09-30',label:'Sep 26',revYoY:32,rev:110,gm:null,om:null}],
      om:{now:null,yearAgo:null,trend:'unknown',label:'Sep 26'}}};
  assert.equal(chartQuality('US',null,data,now).rule.v,'42.0%');
  assert.equal(chartQuality('US',null,data,now).de.v,'0.30×');
  assert.equal(chartQuality('US',null,{...data,rows:[{...data.rows[0],capex:null}]},now).rule.v,'—');
  assert.equal(chartQuality('US',null,{...data,quarter:{...data.quarter!,basis:'yearly'}},now).rule.v,'—');
});
test('lender exclusions are explicit and a negative return remains visible',()=>{
  const result=chartQuality('IN',stock({cpN:'lender',roeTTM:-2}),india(),now);
  assert.equal(result.rule.v,'—');
  assert.match(result.rule.tip!,/financial/);
  assert.equal(result.roce.v,'—');
  assert.equal(result.roe.v,'-2.0%');
});

test('a different Indian reporting scope cannot fill missing metrics, or stand in for dated ROCE',()=>{
  const data=india(source.replace('ROCE %','Prior ROCE %').replace('Borrowings','No debt row'));
  const r=chartQuality('IN',stock({fundBasis:'standalone',de:0.21,roceFY:18}),data,now);
  assert.deepEqual([r.de.v,r.roe.v,r.roce.v],['—','—','—']);
  assert.equal(r.rule.v,'45.0%');
  assert.equal(chartQuality('IN',stock({roceFY:18}),data,now).roce.v,'—');
});

test('on-demand FCF fills a legacy statement only with matching basis, quarter and fiscal year',()=>{
  const base=india(source.replace('Free Cash Flow','Other cash flow')).indiaChart!;
  const found=india().indiaChart!;
  assert.ok(base.checkCash);
  const updated=matchReportedCash(base,found);
  assert.deepEqual(updated,found);
  assert.equal(base.fcf,null);
  for (const mismatch of [{...found,basis:'standalone'},india(source.replace('500</td>','501</td>')).indiaChart!,
    india(source.replace('135</td>','132</td>')).indiaChart!,{...found,fcf:{...found.fcf!,end:'2025-03-31'}},base]) {
    assert.equal(matchReportedCash(base,mismatch),base);
  }
  assert.equal(matchReportedCash(found,base),found);
});

test('MBAPL Sep 2026 uses reported FY cash instead of the investing cash proxy',()=>{
  const base=source.replace('135</td>','158.9</td>').replace('500</td>','1866</td>')
    .replace('60</td><td>50','60</td><td>-524');
  const read=(html:string)=>indiaChartInputs(rawFromHtml(html),'standalone');
  const candidate=read(base);
  const old=read(base.replace('Free Cash Flow','Other cash flow'));
  const row=stock({revQYoY:58.9,fcfmTTM:-26.8,r40:32.1,fundBasis:'standalone'});
  const check=(input:typeof old)=>chartQuality('IN',row,{rows:[],indiaChart:input},now);
  assert.equal(check(old).rule.v,'—');
  const q=check(matchReportedCash(old,candidate));
  assert.equal(q.fcf.v,'-28.1%');
  assert.equal(q.rule.k,'Rule of 40 · FY FCF');
  assert.equal(q.rule.v,'30.8%');
  assert.match(q.rule.tip!,/Sep 2026.*58\.9%.*-28\.1%.*30\.8%.*-524.*1,866.*Mar 2026/);
  assert.equal(check({...candidate,fcf:{...candidate.fcf!,cash:0}}).rule.v,'58.9%');
  for(const sales of [-10,0,NaN])assert.equal(check({...candidate,fcf:{...candidate.fcf!,sales}}).rule.v,'—');
});

test('KARAMTARA pairs the two September quarters despite the missing December column',()=>{
  const data=rows('quarters',[['','Jun 2025','Sep 2025','Mar 2026','Jun 2026','Sep 2026'],['Sales',918,1017,1257,1581,1647]])+
    rows('profit-loss',[['','Mar 2025','Mar 2026'],['Sales',3158,4312]])+
    rows('cash-flow',[['','Mar 2025','Mar 2026'],['Free Cash Flow',-221,-247]]);
  const earlier=india(data.replace('Free Cash Flow','Other')).indiaChart!;
  const verified=india(data).indiaChart!;
  assert.equal(earlier.growth?.value,61.9);
  assert.equal(earlier.checkCash?.sales,4312);
  const score=chartQuality('IN',stock(),{rows:[],indiaChart:matchReportedCash(earlier,verified)},now).rule;
  assert.equal(score.v,'56.2%');assert.equal(score.ruleGap,16.2);
  for(const broken of [data.replace('Jun 2025','Mar 2025'),data.replace('Jun 2026','May 2026'),
    data.replace('Sep 2025','Sep 2025 (S)'),data.replace('Mar 2026','Sep 2025'),data.replace('Sep 2026','Dec 2026')]){
    assert.equal(india(broken).indiaChart?.growth,null);
  }
  assert.equal(chartQuality('IN',stock(),india(data.replace('Free Cash Flow','Other')),now).rule.ruleIssue,'FCF unavailable');
});

test('Rule of 40 distinguishes rounded zero cash, missing data and a real miss',()=>{
  const marsons=india(source.replace('135</td>','162</td>').replace('50</td></tr></section><section id="ratios"','-0</td></tr></section><section id="ratios"'));
  const check=chartQuality('IN',stock(),marsons,now).rule;
  assert.match(check.tip!,/rounded to ₹0/);
  assert.equal(check.v,'62.0%');
  assert.equal(chartQuality('IN',stock(),india(source.replace('135</td>','120</td>')),now).rule.ruleGap,-10);
  assert.equal(chartQuality('IN',stock({cpN:'lender'}),india(),now).rule.ruleIssue,'Not comparable');
});
