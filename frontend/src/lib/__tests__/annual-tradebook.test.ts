import test from 'node:test';
import assert from 'node:assert/strict';
import {annualResult,annualIndexPrices,restoreBenchmarkFunding} from '../tradebook/annual-returns';
import {buildLedger,dailySeries,dayMs,windowReturn,type Trade,type WindowReturn} from '../tradebook/core';

const base:WindowReturn={label:'FY24',from:'2023-04-01',to:'2024-03-31',startValue:100,endValue:165,invested:100,withdrawn:50,dividends:5,gain:20,simple:.16,xirr:.162,bench:{xirr:.08,gain:10,endValue:160},top:[],estimated:0,estimatedSymbols:[],annualised:true};
test('annual gain on opening value plus daily net buys is distinct from Dietz and XIRR, with a matching benchmark basis',()=>{
 const r=annualResult(base,true);
 assert.equal(r.label,'FY24');
 assert.equal(r.full,true);
 assert.equal(r.simple,.10);
 assert.equal(r.period,.16);
 assert.equal(r.benchmark,.05);
 assert.equal(r.difference,.05);
 assert.equal(annualResult({...base,gain:-20},true).simple,-.10);
});
test('calendar and fiscal years mark partial histories independently of the valuation date label',()=>{
 assert.equal(annualResult({...base,from:'2022-03-30',to:'2022-03-31'},true).partial,'Partial');
 assert.equal(annualResult({...base,from:'2026-01-01',to:'2026-12-30'},false).partial,'To date');
 assert.equal(annualResult({...base,from:'2026-01-01',to:'2026-12-31'},false).full,true);
 assert.equal(annualResult({...base,from:'2022-03-30',to:'2022-03-31'},true).label,'FY22');
 assert.equal(annualResult({...base,from:'2026-04-01',to:'2026-12-30'},true).label,'FY27');
});
test('missing marks or no capital cannot silently create zero annual returns',()=>{
 for(const r of [{...base,gain:null},{...base,estimated:1},{...base,startValue:0,invested:0}]){
  const summary=annualResult(r,true);
  assert.equal(summary.simple,null);
  assert.equal(summary.benchmark,null);
  assert.equal(summary.difference,null);
 }
 assert.equal(annualResult({...base,bench:null},true).simple,.10);
 assert.equal(annualResult({...base,bench:null},true).difference,null);
});
const mark=(date:string,c:number)=>({t:Date.parse(date),c});
test('index uses the last available close before the year and on or before its end, independent of trades',()=>{
 const history=[mark('2023-12-29',100),mark('2024-01-01',120),mark('2024-12-31',125),mark('2025-01-01',190)];
 const indexPrices=annualIndexPrices('2024-01-01','2024-12-31',history);
 assert.deepEqual(indexPrices,{from:'2023-12-29',to:'2024-12-31',opening:100,closing:125});
 const r=annualResult({...base,indexPrices,from:'2024-01-01',to:'2024-12-31'},false);
 assert.equal(r.indexReturn,.25);
 assert.equal(r.benchmark,.05);
 assert.equal(r.difference,.05);
 assert.equal(annualResult({...base,indexPrices,bench:null,estimated:1},true).indexReturn,.25);
 assert.equal(annualResult({...base,indexPrices,bench:null},true).difference,null);
});
test('fiscal close is shared with the following partial fiscal year, without using future levels',()=>{
 const marks=[mark('2024-03-28',100),mark('2025-03-28',200),mark('2025-04-15',150),mark('2025-04-16',999)];
 const prior=annualIndexPrices('2024-04-01','2025-03-31',marks);
 const indexPrices=annualIndexPrices('2025-04-01','2025-04-15',marks);
 assert.equal(prior?.closing,indexPrices?.opening);
 assert.equal(annualResult({...base,indexPrices},true).indexReturn,-.25);
});
test('stale or invalid levels leave the price return empty without hiding cash-flow matching',()=>{
 const hasOpen=mark('2024-12-31',100),hasEnd=mark('2025-12-31',105);
 for(const history of [[],[hasOpen],[hasEnd],[mark('2024-12-20',100),hasEnd],[hasOpen,mark('2025-12-18',120)],[hasOpen,mark('2025-12-31',0)],[mark('2024-12-31',NaN),hasEnd]]){
  const indexPrices=annualIndexPrices('2025-01-01','2025-12-31',history);
  assert.equal(indexPrices,null);
  assert.equal(annualResult({...base,indexPrices},false).indexReturn,null);
  assert.equal(annualResult({...base,indexPrices},false).benchmark,.05);
 }
 assert.equal(annualIndexPrices('2025-01-01','2025-01-02',[hasOpen]),null);
});

function turnover(reinvest?:string) {
 const trade=(key:string,date:string,side:Trade['side'],price:number):Trade=>({
  key,date,side,price,qty:1,isin:'ABC',symbol:'ABC',exchange:'NSE',segment:'EQ',time:null,tradeId:key,orderId:key,
 });
 const trades=[trade('1','2025-01-02','buy',100),trade('2','2025-06-02','sell',150)];
 if(reinvest)trades.push(trade('3',reinvest,'buy',150));
 const l=buildLedger(trades);
 const days=['2025-01-02','2025-06-02','2025-06-03','2025-12-31'].map(dayMs);
 const index=(t:number)=>t>=days[3]?200:100;
 const row=windowReturn(l,'2025',days[0],days[3],()=>150,index);
 const history=dailySeries(l,days,()=>150,index);
 assert(row.bench);
 const cached={...row,bench:{...row.bench,borrowed:undefined}};
 return {row,cached,history};
}
test('a sell-out above index value requires a short position even if later buys restore positive units',()=>{
 const {row,cached}=turnover();
 assert.equal(row.bench?.borrowed,true);
 assert.equal(row.bench?.gain,-50);
 assert.equal(row.gain,50);
 assert.equal(restoreBenchmarkFunding(cached,[]).bench?.borrowed,true);
 const later=turnover('2025-06-03');
 assert.equal(later.row.bench?.endValue,200);
 assert.equal(later.row.bench?.borrowed,true);
 const shifted=later.history.map(p=>({...p,indexUnits:p.indexUnits+33}));
 assert.deepEqual(restoreBenchmarkFunding(later.cached,shifted),later.row);
 assert.equal(later.cached.bench.borrowed,undefined);
 assert.equal(later.row.invested,250);
 assert.equal(annualResult(later.row,false).simple,.2);
});
test('same-day reinvestment offsets sales before funding and return calculations',()=>{
 const {row,cached,history}=turnover('2025-06-02');
 assert.equal(row.bench?.borrowed,false);
 assert.equal(row.invested,100);
 assert.equal(row.withdrawn,0);
 assert.equal(annualResult(row,false).simple,.5);
 assert.deepEqual(restoreBenchmarkFunding(cached,history),row);
 assert.equal(restoreBenchmarkFunding({...cached,bench:null},history).bench,null);
 assert.equal(restoreBenchmarkFunding(cached,[]),cached);
});
