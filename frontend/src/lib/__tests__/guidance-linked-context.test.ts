import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {annualRecords} from '../guidance-board/annual';
import {displayGrowth,guidedRate,statedSalesRange} from '../guidance-board/growth-display';
import {linkContext,retainContext} from '../guidance-board/filing-context';
import type {GbRow} from '../guidance-board/types';
import type {GuidanceDocIndexRow} from '../guidance-docs-types';
import type {AutoBrief} from '../call-auto-generate';
import {GbOperatingContext} from '../../components/guidance-upgrades/GbOperatingContext';
const rows=()=>annualRecords([],'2027-01-02','').map(x=>({...x,head:0} as GbRow));
const get=(t:string)=>rows().find(x=>x.t===t)!;
test('guided rates keep their original endpoints, scope and approximate wording without borrowing another metric',()=>{
  const values:Record<string,string>={SMARTWORKS:'33–35%',INDHOTEL:'15–17%',ACUTAAS:'≈30%',FSL:'10.5–13% CC',
    COFORGE:'—',POLYMED:'—',CPPLUS:'54–61%',ADANIPORTS:'14–19%'};
  for(const [t,value] of Object.entries(values))assert.equal(displayGrowth(get(t)),value,t);
  assert.equal(guidedRate(get('CPPLUS')),57.5);
  assert.equal(get('CPPLUS').ch[0].d,6.4);
  assert.equal(guidedRate(get('FSL')),11.75);
  const c=get('CPPLUS').ch[0];
  for(const quote of [c.quote!.replace('6,800','7,700'),c.quote!.replace('Revenue','Domestic revenue'),
    c.quote!.replace('over the year','quarter on quarter'),c.quote!+' CAGR',c.quote!+'?']){
    assert.equal(statedSalesRange({...c,quote}),null,quote);
  }
  assert.equal(displayGrowth({...get('SMARTWORKS'),k:'UNSURE'}),'—');
});
test('historical cues require exact issuer and original document, stay separate from the score and quote both pages',()=>{
  const r=get('CPPLUS'),wrong={...r,t:'OTHER'},edited={...r,src:{...r.src,u:'https://example.test/other.pdf'}};
  linkContext([r,wrong,edited],[],'2027-01-01');
  assert.equal(wrong.context,undefined);assert.equal(edited.context,undefined);
  assert.equal(r.context?.length,4);assert.equal(r.why,'');
  const html=renderToStaticMarkup(React.createElement(GbOperatingContext,{r}));
  assert.match(html,/#page=5/);assert.match(html,/#page=6/);assert.match(html,/Base effect/);
});
test('a new indexed call carries only distinct, paged operating context, with dates, market and speaker checks',()=>{
  const r=get('CPPLUS');r.src={...r.src,u:'https://example.test/another.pdf'};
  const p={title:'Order book',body:'The order book closed the quarter at ₹2,500 crore.',page:3,kind:'Reported',speaker:'Speaker A'};
  const brief={version:1,points:[{...p,page:undefined},{...p,speaker:'Analyst'},{...p,body:p.body+'?'},p,{...p,title:'Capacity'}],lead:[],questions:[]} as AutoBrief;
  const revisionContext=retainContext(brief);assert.equal(revisionContext.length,1);
  const d={market:'IN',ticker:r.t,url:r.src.u,kind:'TRANSCRIPT',filedAt:r.d,revisionContext} as GuidanceDocIndexRow;
  for(const patch of [{market:'US' as const},{ticker:'OTHER'},{forwarded:true as const},{filedAt:'2026-10-10'},{filedAt:'2027-01-03'}]){
    linkContext([r],[{...d,...patch}],'2027-01-01');assert.equal(r.context,undefined);
  }
  linkContext([r],[d],'2027-01-01');assert.deepEqual(r.context,revisionContext);
});
test('the previous quarter growth rate remains a percentage and never a cash amount',()=>{
  const r=get('CPPLUS');
  r.reportedResult={period:'Q2 FY27',end:'2026-09-30',filed:'2026-11-05',basis:'consolidated',source:'https://example.test/filing',
    sourceKind:'Filing',financial:false,sales:13.4,salesCr:339,patCr:153,pat:-5,margin:20,marginPp:3,eps:-4.8,previousSalesYoy:32.8};
  const text=renderToStaticMarkup(React.createElement(GbOperatingContext,{r})).replace(/<[^>]+>/g,' ');
  assert.match(text,/Previous quarter · sales \+32.8% YoY/);assert.doesNotMatch(text,/₹32.8/);
});
