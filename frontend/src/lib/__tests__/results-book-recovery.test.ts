import test from 'node:test';
import assert from 'node:assert/strict';
import {listItem,reactionIndex,rowFromIndia,rowsOfDay,type BookRow} from '../results-book';
import {composeItem} from '../results-book-compose';
import {datedGrowth,type StoredSales} from '../results-book-history';

const fd='2026-11-25';
const headers=['Sep 2024','Dec 2024','Mar 2025','Jun 2025','Sep 2025','Dec 2025','Mar 2026','Jun 2026','Sep 2026'];
const sales=[1484,1517,1880,1785,2646,1911,2394,2486,3453],pat=[146,232,246,263,360,313,375,441,652];
const card={ticker:'ENRIN',quarter:'Q2 FY27',filing_date:fd,filing_url:'https://example.org/result.pdf',filing_time_iso:fd+'T05:10:00Z',
  grade_input:{quarters_sales:sales,quarters_pat:pat,latest_quarter_end_iso:'2026-09-30'}};
const table:StoredSales={ticker:'ENRIN',basis:'consolidated',sales,pat,headers};
const row=rowFromIndia(card,'MIXED',fd)!;
function toList(r:BookRow){
  return listItem(composeItem(r,{market:'IN',rows:[r],anchors:{},snap:new Map(),card:()=>null,index:{small:null,big:null}}));
}

test('all grades retain genuine quarterly profits, timing and source even when YoY is absent',()=>{
  for(const tier of ['BLOCKBUSTER','STRONG','MIXED','AVOID'] as const){
    const l=toList({...row,tier});
    assert.deepEqual(l.pq,pat);
    assert.equal(l.tm,card.filing_time_iso);
    assert.equal(l.url,card.filing_url);
    assert.equal(l.sg,undefined);assert.equal(l.pg,undefined);
    assert.deepEqual(toList({...row,tier,pq:[null,0]}).pq,[null,0]);
    assert.deepEqual(toList({...row,tier,pq:[null]}).pq,undefined);
  }
});

test('zero absolute earnings are neither missing nor a turnaround. Skip synthetic EPS-derived profits',()=>{
  const input={ticker:'ZERO',pat_curr_cr:0,sales_curr_cr:0,pat_prev_cr:-1,quarters_pat:[3,2,1]};
  const rows=rowsOfDay('IN',{by_tier:{AVOID:[input,{ticker:'EMPTY',quarters_sales:[null,null]}]}},fd);
  assert.equal(rows.length,1);
  const l=toList(rows[0]);
  assert.equal(l.reportedSales,0);assert.equal(l.reportedPat,0);assert.deepEqual(l.pq,[0]);
  assert.equal(l.turn,undefined);assert.equal(l.precisionExcluded,true);
});

test('ENRIN fixture with independently dated Sep columns supports both YoYs and keeps the original grade',()=>{
  const patch=datedGrowth(row,table)!;
  assert.equal(patch.sg,30.5);assert.equal(patch.pg,81.1);
  assert.equal(patch.growthEvidence?.period,'Sep 2026');assert.equal(patch.growthEvidence?.prior,'Sep 2025');
  assert.match(patch.growthEvidence!.source,/ENRIN\/consolidated\/#quarters$/);
  const l=toList({...row,...patch});
  assert.equal(l.tier,'MIXED');assert.equal(l.pg,l.growthEvidence!.pg);
  assert.equal(row.pg,null);
  assert.equal(datedGrowth({...row,sg:30.5},table)?.sg,undefined);
  assert.deepEqual(datedGrowth({...row,pq:pat.slice(-2)},table)?.pq,pat);
});

test('reject conflicting histories, scope, sparse undated input, stale periods and mismatched columns',()=>{
  for(const changes of [{q:'Q1 FY27'},{reportedEnd:'2026-06-30'},{pg:0},{sg:0},{priorPat:200},{priorSales:0},
    {reportedPat:0},{reportedSales:3000},{precisionExcluded:true},{pq:[99,652]},{sq:sales.slice(-2)},{salesBasis:'standalone'}] as Partial<BookRow>[])
    assert.equal(datedGrowth({...row,...changes},table),undefined);
  for(const changes of [{headers:headers.map(h=>h==='Dec 2025'?'Mar 2026':h)},{headers:headers.map(h=>h==='Mar 2026'?'Mar 2025':h)},
    {basis:null},{ticker:'OTHER'},{sales:sales.slice(1)},{pat:null},{pat:pat.slice(1)},{pat:[...pat.slice(0,8),900]}])
    assert.equal(datedGrowth(row,{...table,...changes}),undefined);
});

test('positive base permits flat and zero current results. Loss bases do not produce percent growth',()=>{
  const flat={...row,salesBasis:'consolidated' as const,sq:[2646],pq:[0]};
  const matched={...table,sales:[...sales.slice(0,8),2646],pat:[...pat.slice(0,8),0]};
  assert.equal(datedGrowth(flat,matched)?.sg,0);assert.equal(datedGrowth(flat,matched)?.pg,-100);
  assert.equal(datedGrowth(flat,{...matched,pat:matched.pat.map(x=>x===360?-1:x)})?.pg,undefined);
});

test('India reaction uses filing day in IST and explicit timezone offsets including midnight crossover',()=>{
  const bars=['2026-11-24',fd,'2026-11-26'].map(d=>({d,h:5,c:5}));
  for(const tm of [fd+'T15:29:00+05:30',fd+'T15:29',fd+'T09:59:59Z','2026-11-24T21:40:00Z'])
    assert.equal(reactionIndex(bars,{fd,tm},'IN')?.at,1);
  for(const tm of [fd+'T15:30:00+05:30',fd+'T10:00Z','2026-11-24T10:00:00Z',fd,'invalid',null])
    assert.equal(reactionIndex(bars,{fd,tm},'IN')?.at,2);
});

test('ENRIN public quarter history has no Sep 2024. The group page marks its parent-only numbers (S).',()=>{
  // https://www.screener.in/company/ENRIN/consolidated/#quarters and
  // https://nsearchives.nseindia.in/corporate/ENRIN3_02122026155652_Reg30EarningsCallTranscript02122026.pdf, pp. 1–2.
  const dated={...table,sales:[0,...sales],pat:[0,...pat],
    headers:['Mar 2024','Jun 2024',...headers.slice(1)].map(h=>h+' (S)'),
    annualHeaders:['Sep 2024 (S) 8m','Feb 2025 (S) 5m','Sep 2025 (S)','Sep 2026 (S)']};
  const patch=datedGrowth(row,dated)!;
  assert.equal(patch.sg,30.5);assert.equal(patch.pg,81.1);
  assert.equal(patch.growthEvidence?.basis,'standalone');assert.equal(patch.issuerQuarter,'Q4 FY26');
  assert.equal(toList({...row,...patch}).q,'Q2 FY27');
  assert.equal(datedGrowth({...row,salesBasis:'consolidated'},dated),undefined);
  assert.equal(datedGrowth(row,{...dated,headers:dated.headers.map(h=>h==='Sep 2025 (S)'?'Sep 2025':h)}),undefined);
  assert.equal(datedGrowth(row,{...dated,annualHeaders:['Sep 2025 (S) 6m','Sep 2026 (S)']})?.issuerQuarter,undefined);
});

test('half-year filings and short unknown histories never masquerade as quarterly growth',()=>{
  const sbli={ticker:'SBLI',filing_date:fd,quarter:'Q2 FY27',grade_input:{
    quarters_sales:[5.36,30.73,28.35],quarters_pat:[.06,.10,.06]}};
  const r=rowFromIndia(sbli,'MIXED',fd)!;
  assert.equal(r.cadence,'unverified');
  const h:StoredSales={ticker:'SBLI',basis:'standalone',headers:['Sep 2025','Mar 2026','Sep 2026'],sales:r.sq,pat:r.pq};
  assert.deepEqual(datedGrowth(r,h),{cadence:'half-yearly'});
  const ajwa=rowFromIndia({ticker:'AJWA',filing_date:fd,quarter:'Q2 FY27',grade_input:{
    announcement_text:'Financial Result For The Half Year Ended On 30Th September, 2026',
    quarters_sales:[21.59,23.39],quarters_pat:[2.32,2.44]}},'MIXED',fd)!;
  assert.equal(toList(ajwa).cadence,'half-yearly');
  assert.equal(datedGrowth({...row,cadence:'half-yearly'},table),undefined);
  assert.equal(rowFromIndia({...card,headline:'Results for the quarter and half year ended September'},'MIXED',fd)?.cadence,'unverified');
  assert.equal(datedGrowth(row,table)?.cadence,'quarterly');
});
