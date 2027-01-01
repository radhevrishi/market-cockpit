import test from 'node:test';
import assert from 'node:assert/strict';
import {indiaCash3,usCash3,type Cash3} from '../company-lab/cash-three';
import {usAnnualRows} from '../company-lab/annual';
import {chartFundamentals} from '../command-center/chart-fundamentals';
import type {ScreenRow} from '../screener/types';

const now=Date.parse('2027-01-02T00:00:00Z');
const labels=['Mar 2024','Mar 2025','Mar 2026'];
function raw(pat=[40,110,50],cfo=[10,130,40],p=labels,c=labels){
  return {T:{a:{headers:[...p,'TTM'],rows:{'Net Profit':[...pat,3333]}},
    cf:{headers:c,rows:{'Cash from Operating Activity':cfo}}}};
}
const india=(...args:Parameters<typeof raw>)=>indiaCash3(raw(...args),'consolidated',now);
const stats=(cash3:Cash3,row:ScreenRow|null=null)=>chartFundamentals(row,{rows:[],cash3}).slice(3,5);
test('India ratio of matched totals differs from average of ratios and excludes TTM',()=>{
  const d=india();
  assert.equal(d.ratio,.90);
  assert.deepEqual(d.years.map(y=>y.end),['2024-03-31','2025-03-31','2026-03-31']);
  assert.deepEqual(stats(d).map(s=>[s.k,s.v]),[['CFO / PAT · FY','0.80×'],['CFO / PAT · 3Y','0.90×']]);
  assert.match(stats(d)[1].tip!,/180.*200.*₹ crore/);
  assert.equal(stats(d)[1].cash3,d);
});

test('one loss still participates in three-year totals, but a negative or zero total is not interpretable',()=>{
  const d=india([80,30,-10],[10,70,10]);
  assert.equal(d.ratio,.9);
  assert.match(stats(d)[0].v,/loss Mar 2026/);
  assert.match(stats(d)[1].tip!,/loss in Mar 2026/);
  assert.equal(stats(india([80,-30,50],[100,10,50]))[1].tone,undefined,'A loss year can inflate the ratio.');
  for(const p of [[-1,-1,1],[-1,0,1],[.1,.2,-.3]]){
    const value=india(p);
    assert.equal(value.ratio,null);
    assert.match(value.reason!,/zero or negative/);
    assert.equal(value.years.length,3);
  }
  assert.equal(india([0,5,0],[0,0,0]).ratio,0);
  assert.match(stats(india([5,1,0]))[0].v,/zero profit/);
  assert.equal(stats(india([2,4,4],[0,-9,-11]))[1].v,'-2.00×');
});

test('India rejects duplicate years, skipped periods, shortened years and mixed reporting scopes',()=>{
  for(const bad of [
    ['Mar 2023','Mar 2025','Mar 2026'],['Mar 2025','Mar 2025','Mar 2026'],
    ['Mar 2024 (S)','Mar 2025','Mar 2026'],['Mar 2024 9m','Mar 2025','Mar 2026'],
    ['Dec 2024','Mar 2025','Mar 2026']
  ])assert.equal(india(undefined,undefined,bad,bad).ratio,null);
  assert.equal(india(undefined,undefined,labels,labels.map(x=>x+' (S)')).ratio,null);
  const standalone=labels.map(x=>x+' (S)');
  assert.equal(india(undefined,undefined,standalone,standalone).basis,'standalone');
  assert.equal(india(undefined,undefined,standalone,standalone).ratio,.9);
  const cfLag=india(undefined,undefined,labels,['Mar 2023','Mar 2024','Mar 2025']);
  assert.equal(cfLag.ratio,null);assert.equal(cfLag.years.length,0);
  assert.equal(stats(cfLag)[0].v,'—');
});

test('no bridging over blanks and no fallback to another stock source for stale or lender data',()=>{
  const partial=india([1,1,1,1],[1,NaN,1,2],['Mar 2023',...labels],['Mar 2023',...labels]);
  assert.equal(partial.ratio,null);assert.equal(partial.years.length,2);
  assert.equal(stats(partial)[0].v,'2.00×');
  const stale=indiaCash3(raw(),'standalone',Date.parse('2029-01-01'));
  assert.match(stale.reason!,/610/);
  assert.equal(stats(stale,{cp3:1.75} as ScreenRow)[1].v,'—');
  assert.match(stats(india(),{cpN:'lender'} as ScreenRow)[1].tip!,/lender/);
  assert.equal(indiaCash3({...raw(),industry:'Banks'},'standalone',now).ratio,null);
});

const periods=[2023,2024,2025].map(y=>({start:y+'-01-01',end:y+'-12-31',form:'10-K',fp:'FY',filed:(y+1)+'-02-01',accn:'doc'+y}));
const make=(values:number[])=>periods.map((year,i)=>({...year,val:values[i]}));
const flow='NetCashProvidedByUsedInOperatingActivities';
function facts(){
  return {facts:{'us-gaap':{
    Revenues:{units:{USD:make([600e6,900e6,1100e6])}},
    [flow]:{units:{USD:make([16e6,21e6,8e6])}},
    NetIncomeLoss:{units:{USD:make([20e6,-10e6,40e6])}}
  }}};
}
function fromSEC(f:any){return usCash3(f,usAnnualRows(f),now)}
test('US source uses raw annual dimensions and restated matched reports, excluding quarterly facts',()=>{
  const f=facts(),g=f.facts['us-gaap'];
  g.NetIncomeLoss.units.USD.push({...periods[2],form:'10-Q',val:100e6});
  const base=fromSEC(f);assert.equal(base.ratio,.90);
  assert.equal(base.unit,'USD million');
  assert.deepEqual(base.years.map(y=>y.pat),[20,-10,40]);
  const amend={...periods[1],filed:'2026-02-02',form:'10-K/A',accn:'restated'};
  g.NetIncomeLoss.units.USD.push({...amend,val:-15e6});
  assert.equal(fromSEC(f).ratio,null,'one-sided restatement');
  g[flow].units.USD.push({...amend,val:30e6});
  assert.equal(fromSEC(f).ratio,1.2);
});

test('US rejects quarter and fiscal timing mismatches, currency switches, label changes and unavailable latest rows',()=>{
  for(const changes of [{start:'2024-01-02'},{end:'2024-12-30'},{start:'2024-10-01'},{form:'8-K'},{fp:'Q4'},{val:NaN}]){
    const f=facts();Object.assign(f.facts['us-gaap'].NetIncomeLoss.units.USD[1],changes);
    assert.equal(fromSEC(f).ratio,null);
  }
  const f=facts(),g:any=f.facts['us-gaap'];
  g.NetIncomeLoss.units.EUR=[g.NetIncomeLoss.units.USD.pop()];
  assert.equal(fromSEC(f).ratio,null);
  assert.equal(stats(fromSEC(f))[0].v,'—');
  g.ProfitLoss={units:{USD:g.NetIncomeLoss.units.EUR}};
  assert.equal(fromSEC(f).ratio,null,'net income tag switch');
  g.NetCashProvidedByUsedInOperatingActivitiesContinuingOperations=g[flow];delete g[flow];
  assert.equal(fromSEC(f).ratio,null,'continuing operations are not the full-year company amount');
});

test('IFRS retains a single reporting currency, valid weekly boundaries pass, gaps do not',()=>{
  const calendar=[
    ['2023-01-01','2023-12-30'],['2023-12-31','2024-12-28'],['2024-12-29','2026-01-03']];
  const report=(val:number)=>({units:{EUR:calendar.map(([start,end])=>({form:'20-F',start,end,fp:'FY',val}))}});
  const f={facts:{'ifrs-full':{CashFlowsFromUsedInOperatingActivities:report(1.5e6),ProfitLoss:report(1e6)}}};
  const d=fromSEC(f);
  assert.equal(d.ratio,1.5);assert.equal(d.unit,'EUR million');
  for(const data of Object.values(f.facts['ifrs-full']))data.units.EUR[2].start='2024-12-30';
  assert.equal(fromSEC(f).ratio,null);
});

test('future SEC filing dates, future year ends and duplicate conflicting facts cannot earn coverage',()=>{
  const f=facts(),g=f.facts['us-gaap'];
  for(const rows of [g.NetIncomeLoss.units.USD,g[flow].units.USD])rows[2].filed='2027-01-03';
  assert.equal(fromSEC(f).ratio,null);
  assert.equal(indiaCash3(raw(),'standalone',Date.parse('2026-03-15')).ratio,null);
  const conflict=facts();
  const profits=conflict.facts['us-gaap'].NetIncomeLoss.units.USD;
  profits.push({...profits[2],val:33e6});
  assert.equal(fromSEC(conflict).ratio,null);
});
