import {test} from 'node:test';
import assert from 'node:assert/strict';
import {completeUsQuote,usQuoteFacts,usSnapshotRow} from '../gu-us-quote';
import {emptyFacts,usFactsFromRow} from '../gu-skygold-facts';

const day='2026-12-31', built=day+'T21:15:00Z', now=Date.parse('2027-01-01T10:00:00Z');
const row={t:'ACCV',mc:140.5,px:12.34,sec:'Technology',ind:'Services',q:'Q3 2026',revQYoY:18.4,revAYoY:0,
  pe:18,roceTTM:12.4,de:0,ps:2,nmTTM:13,twSt:2,perf3M:14};
const quote={cap:135.9,price:11.2,sector:'Technology',industry:'Services',at:day};
test('ACCV-shaped record preserves a current quote when the SEC reader returns no quarterly revenue or fails',()=>{
  const absent=usFactsFromRow('ACCV',{source:'none',why:'no quarterly revenue'});
  assert.equal(absent,null);
  for(const f of [absent,undefined]){
    const x=usQuoteFacts('ACCV',f,row,built,undefined,now)!;
    assert.equal(x.quoteOnly,true);
    assert.deepEqual([x.price,x.priceDate,x.mcap,x.priceSource],[12.34,day,140.5,'screener snapshot']);
    assert.deepEqual([x.salesYoyQ,x.salesGrowthFy,x.roce,x.debtToEquity,x.pe,x.period],[18.4,0,12.4,0,18,'Q3 2026']);
    for(const n of [x.patFy,x.opmNow,x.salesBase,x.patYoyQ,x.cfo,x.streetEpsNext,x.streetEpsGrowthPct])assert.equal(n,null);
    assert.equal(x.salesTtm,undefined);assert.equal(x.patTtm,undefined);
  }
});
test('Nasdaq price, cap-only and price-only responses are retained through a failed issuer lookup',()=>{
  const x=usQuoteFacts('ACCV',null,null,null,quote,now)!;
  assert.equal(x.mcap,quote.cap);
  assert.equal(x.price,quote.price);
  assert.match(x.source,/Nasdaq/);
  assert.equal(x.quarters,null);
  assert.equal(usQuoteFacts('ACCV',null,null,null,{...quote,price:null},now)?.price,null);
  assert.equal(usQuoteFacts('ACCV',null,null,null,{...quote,cap:null},now)?.mcap,null);
  assert.equal(usQuoteFacts('ACCV',null,{...row,px:null},built,{...quote,cap:null},now)?.mcap,row.mc);
  assert.equal(usQuoteFacts('ACCV',null,{...row,mc:null},built,{...quote,price:null},now)?.price,row.px);
});
test('reject stale, conflicted, nonpositive, invalid or mismatched quotes and stale fundamental periods',()=>{
  for(const p of [{pxConflict:true},{pxAt:'2026-12-10'},{pxAt:'2027-01-02'},{t:'OTHER'},{mc:-1,px:Infinity}]){
    assert.equal(usQuoteFacts('ACCV',null,{...row,...p},built,null,now),null);
  }
  assert.equal(usQuoteFacts('ACCV',null,row,'2026-12-01',null,now),null);
  assert.equal(usQuoteFacts('ACCV',null,null,null,{...quote,at:'2027-01-03'},now),null);
  for(const q of ['Q1 2026','Q1 2027','Q4 FY26',null]){
    const x=usQuoteFacts('ACCV',null,{...row,q},built,null,now)!;
    assert.equal(x.price,row.px);
    assert.equal(x.salesYoyQ,null);assert.equal(x.pe,null);assert.equal(x.period,null);
  }
});
test('retain valid SEC facts, match share classes strictly and avoid a second quote read for complete rows',()=>{
  const original={...emptyFacts('US','ACCV','SEC XBRL filings'),salesYoyQ:28};
  const x=usQuoteFacts('ACCV',original,row,built,quote,now)!;
  assert.equal(x.quoteOnly,undefined);assert.equal(x.salesYoyQ,28);assert.equal(x.price,row.px);
  assert.equal(original.price,null);
  assert.equal(completeUsQuote('ACCV',row,built,now),true);
  assert.equal(completeUsQuote('ACCV',{...row,mc:null},built,now),false);
  const get=(t:string)=>t==='MOG.A'?{...row,t}:null;
  assert.equal(usSnapshotRow('MOG-A',get)?.t,'MOG.A');
  assert.equal(usSnapshotRow('MOGA',get),null);
  assert.equal(completeUsQuote('MOG-A',get('MOG.A'),built,now),true);
  assert.equal(completeUsQuote('MOG-B',get('MOG.A'),built,now),false);
});
