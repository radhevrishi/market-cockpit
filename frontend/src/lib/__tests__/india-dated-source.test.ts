import test from 'node:test';
import assert from 'node:assert/strict';
import {readIndiaTable,forIndiaFiling} from '../earnings/india-dated-source';
import {gradeIndiaRow,pickIndiaGradeInput} from '../india-grade';
import {rowFromIndia} from '../results-book';
import {retainedFigures} from '../results-book-history';

const fd='2026-11-25';
const headers=['Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'];
const sales=[7.98,39.64,73.68,22.99,18.01],pat=[.18,3.29,-3.77,-.07,.12];
function page(symbol:string,slug:string,name:string,h:string[],s:number[],p:number[],label='Quarterly'){
  const url='https://www.screener.in/company/'+slug+'/';
  const cells=(a:(number|string)[])=>a.map(v=>'<td>'+v+'</td>').join('');
  const html='<link rel="canonical" href="'+url+'"><h1><span><img src="logo"></span>'+name+'</h1>'+
    '<a href="https://www.bseindia.com/stock-share-price/company/'+symbol+'/'+slug+'/">BSE</a>'+
    '<section id="quarters"><h2>'+label+' Results</h2><table><tr><th></th>'+cells(h)+'</tr>'+
    '<tr><td>Sales +</td>'+cells(s)+'</tr><tr><td>Net Profit</td>'+cells(p)+'</tr></table></section>';
  return {url,html};
}
const pul=page('PULSRIN','512591','Pulsar International Ltd',headers,sales,pat);
const source=readIndiaTable(pul.html,pul.url)!;
const tab=forIndiaFiling(source,'PULSRIN','Pulsar International Limited')!;

test('dated company evidence travels through the grade unchanged and never changes the grade itself',()=>{
  const base={symbol:'PULSRIN',company:'Pulsar International Ltd',hub_quality:'Good',filing_date:fd,
    quarter:'Q2 FY27',latest_quarter_end_iso:'2026-09-30',sales_curr_cr:18.01,pat_curr_cr:.12,quarters_sales:sales,quarters_pat:pat};
  const old=gradeIndiaRow({...base}),now=gradeIndiaRow({...base,dated_results:tab});
  assert.ok(old&&now&&tab);
  assert.equal(now.tier,old.tier);assert.equal(now.composite_score,old.composite_score);
  assert.deepEqual(now.grade_input.dated_results,tab);
  const r=rowFromIndia(now,'MIXED',fd)!;
  assert.equal(r.sg,125.7);assert.equal(r.pg,-33.3);
  assert.equal(r.growthEvidence?.source,pul.url+'#quarters');
  assert.equal(r.cadence,'quarterly');
});

test('reject a search redirect, wrong BSE code or symbol, calendar name mismatch and unknown table cadence',()=>{
  assert.equal(readIndiaTable(pul.html,pul.url.replace('512591','512599')),undefined);
  assert.equal(readIndiaTable(pul.html.replace('/PULSRIN/512591/','/PULSRIN/512594/'),pul.url),undefined);
  assert.equal(readIndiaTable(pul.html.replace('Quarterly Results','Annual Results'),pul.url),undefined);
  assert.equal(forIndiaFiling(source,'PULSRIN','Other Ltd'),undefined);
  assert.equal(forIndiaFiling(source,'PULSRIN',undefined),undefined);
  assert.equal(forIndiaFiling(source,'OTHER','Pulsar International Ltd'),undefined);
  assert.equal(forIndiaFiling({...source,bseTicker:'AJWA'},'AJWA','Pulsar International Ltd'),undefined);
});

test('two matching Ajwa half-year amounts are shown separately from quarterly rates',()=>{
  const s=[21.59,23.39],p=[2.32,2.44];
  const a=page('AJWA','545016','Ajwa Projects Ltd',['Sep 2025','Sep 2026'],s,p,'Half Yearly');
  const data=forIndiaFiling(readIndiaTable(a.html,a.url),'AJWA','Ajwa Projects Limited')!;
  const g=pickIndiaGradeInput({quarters_sales:s,quarters_pat:p,dated_results:data});
  const r=rowFromIndia({ticker:'AJWA',filing_date:fd,quarter:'Q2 FY27',grade_input:g},'MIXED',fd)!;
  assert.equal(r.cadence,'half-yearly');assert.equal(r.reportedSales,23.39);assert.equal(r.reportedPat,2.44);
  assert.equal(r.growthEvidence?.source,a.url+'#quarters');assert.equal(r.sg,null);assert.equal(r.pg,null);
  assert.equal(retainedFigures({...r,growthEvidence:undefined,reportedSales:99},data),undefined);
  assert.equal(retainedFigures({...r,growthEvidence:undefined,sq:[21,23.39]},data),undefined);
  assert.equal(retainedFigures({...r,growthEvidence:undefined,q:'Q1 FY27'},data),undefined);
});

test('a disputed basis, stale source, or different prior PAT prevents a rescue',()=>{
  const card={ticker:'PULSRIN',filing_date:fd,quarter:'Q2 FY27',grade_input:{quarters_sales:sales,quarters_pat:pat,dated_results:tab}};
  for(const changes of [{basis_note:'incompatible scope'},{pat_prev_cr:0.19},{latest_quarter_end_iso:'2026-06-30'}]){
    const r=rowFromIndia({...card,grade_input:{...card.grade_input,...changes}},'MIXED',fd)!;
    assert.equal(r.sg,null);assert.equal(r.pg,null);
  }
});

test('four retained cells need the reported date, both amounts and matching adjacent values',()=>{
  const g={quarters_sales:sales.slice(-4),quarters_pat:pat.slice(-4),dated_results:tab,
    latest_quarter_end_iso:'2026-09-30',sales_curr_cr:18.01,pat_curr_cr:.12};
  const read=(changes:object)=>rowFromIndia({ticker:'PULSRIN',filing_date:fd,quarter:'Q2 FY27',grade_input:{...g,...changes}},'MIXED',fd)!;
  assert.equal(read({}).sg,125.7);
  for(const changes of [{latest_quarter_end_iso:null},{sales_curr_cr:null},{pat_curr_cr:.13},
      {quarters_sales:[23.55,18.01]},{quarters_pat:[null,.12]}]){
    assert.equal(read(changes).sg,null);assert.equal(read(changes).pg,null);
  }
});
