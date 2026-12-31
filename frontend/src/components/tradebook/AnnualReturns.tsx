import {useState} from 'react';
import {annualResult} from '@/lib/tradebook/annual-returns';
import type {WindowReturn} from '@/lib/tradebook/core';
import {C,Card,inr,pct,tone} from './tb-ui';

const points=(n:number|null)=>n==null?'—':(n>=0?'+':'')+(n*100).toFixed(1)+' pp';
const level=(n:number)=>n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});

function YearList({rows,fiscal,fullOnly}:{rows:WindowReturn[];fiscal:boolean;fullOnly:boolean}){
 const all=rows.map(r=>({...annualResult(r,fiscal),r})).reverse();
 const shown=all.filter(x=>!fullOnly||x.full);
 const max=Math.max(.01,...shown.map(x=>Math.abs(x.simple??0)));
 return <section aria-label={fiscal?'Fiscal returns':'Calendar returns'}>
  <header><b>{fiscal?'Fiscal years':'Calendar years'}</b><small>{fiscal?'Apr – Mar':'Jan – Dec'}</small></header>
  {!shown.length?<p>No full year in this trade history yet.</p>:<>
   <div className="tb-year-row"><small>Year</small><small>Simple</small><small>Gain</small><small>Period</small><small>XIRR*</small></div>
   {shown.map(({r,label,partial,simple,period,base,benchmark,difference,indexReturn})=>
    <details key={r.from}>
     <summary className="tb-year-row">
      <span>▸ {label}{partial&&<small style={{display:'block'}}>{partial}</small>}</span>
      <strong style={{color:tone(simple)}}>{pct(simple)}
       {simple!=null&&<span style={{display:'block',marginLeft:'auto',height:3,marginTop:4,borderRadius:3,background:'currentColor',width:(Math.abs(simple)/max*100)+'%'}}/>}
      </strong>
      <span style={{color:tone(r.gain)}}>{inr(r.gain)}</span>
      <span style={{color:tone(period)}}>{pct(period)}</span>
      <span>{pct(r.xirr)}</span>
      <span className="tb-year-index">
       <span>Nifty Smallcap 100 <b data-testid="index-price-return">{pct(indexReturn)}</b></span>
       <span>Same trades <b data-testid="index-matched-return">{pct(benchmark)}</b></span>
       <span>Simple gap <b data-testid="index-gap" style={{color:tone(difference)}}>{points(difference)}</b></span>
      </span>
      {r.bench?.borrowed&&<small style={{gridColumn:'1/-1',textAlign:'left'}}>Same trades and gap are hypothetical · borrowing required</small>}
      {!!r.estimated&&<small style={{gridColumn:'1/-1',textAlign:'left',color:C.amber}}>Close missing · {r.estimatedSymbols.join(', ')}</small>}
     </summary>
     <div className="tb-year-proof">
      <b>{r.from} → {r.to}</b>
      {r.indexPrices&&indexReturn!=null?<div>Nifty Smallcap 100 · {r.indexPrices.from} at {level(r.indexPrices.opening)} → {r.indexPrices.to} at {level(r.indexPrices.closing)} · <b>{pct(indexReturn,2)}</b></div>:<div>Index price return unavailable · missing opening or closing index level.</div>}
      {r.estimated?<p>Opening or closing values need verified prices before returns can be calculated.</p>:<>
       <div>Opening {inr(r.startValue)} · Net buys {inr(r.invested)} · Net sales {inr(r.withdrawn)} · Closing {inr(r.endValue)}</div>
       {r.bench?.borrowed&&<div>Withdrawals exceeded the value of the simulated index holding. The model carries a short position without borrowing costs. This affects the same-trade comparison only.</div>}
       <div>Gain includes {inr(r.dividends)} in estimated dividends.</div>
       {simple!=null&&<div>Simple return · {inr(r.gain)} ÷ {inr(base)} = <b>{pct(simple,2)}</b></div>}
       {difference!=null?<div>Same trades in the index · {inr(r.bench?.gain)} ÷ {inr(base)} = {pct(benchmark,2)} · <b style={{color:tone(difference)}}>{points(difference)}</b> vs index</div>:<div>Same-trade comparison unavailable · requires index prices on trade dates and a positive capital base.</div>}
       <div>{r.xirr==null?'No reliable XIRR for this window.':r.annualised?'XIRR is annualised.':'XIRR is adjusted to this period.'}</div>
      </>}
     </div>
    </details>)}
  </>}
 </section>;
}
export function AnnualReturns({fy,cy}:{fy:WindowReturn[];cy:WindowReturn[]}){
 const [full,setFull]=useState(false);
 return <Card title="Yearly returns" right={<label style={{fontSize:12,cursor:'pointer'}}><input type="checkbox" checked={full} onChange={e=>setFull(e.target.checked)}/> Full years only</label>}>
  <style>{`
  .tb-years{container-type:inline-size;font-size:13px;font-variant-numeric:tabular-nums;color:var(--mc-text-1)}
  .tb-years>div:first-child{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}
  .tb-years header{display:flex;justify-content:space-between;align-items:baseline;margin:6px 0}
  .tb-years small,.tb-years p{font-size:11.5px;line-height:1.55;color:var(--mc-text-3)}
  .tb-years details{border-top:1px solid var(--mc-border-2)}
  .tb-years summary{cursor:pointer;list-style:none}
  .tb-years summary::-webkit-details-marker{display:none}
  .tb-years summary:hover,.tb-years details[open]{background:var(--mc-bg-2)}
  .tb-year-row{display:grid;grid-template-columns:1fr 1.15fr 1.3fr 1fr 1fr;gap:6px;text-align:right;align-items:center;padding:9px 3px}
  .tb-year-row>:first-child{text-align:left;font-weight:650}
  .tb-year-row strong{font-size:15px}
  .tb-year-index{grid-column:1/-1;display:grid;grid-template-columns:1.35fr 1fr 1fr;gap:4px;align-items:end;text-align:right;font-size:11.5px;line-height:1.5;color:var(--mc-text-3)}
  .tb-year-index>span:first-child{text-align:left}
  .tb-year-index b{color:var(--mc-text-1);white-space:nowrap;font-size:12px}
  .tb-year-index>span:first-child b{color:var(--mc-text-1)}
  .tb-year-proof{padding:5px 8px 10px;line-height:1.7;font-size:12px}
  @container(max-width:860px){.tb-years>div:first-child{grid-template-columns:minmax(0,1fr)}}
  @container(max-width:1020px) and (min-width:861px){.tb-year-index b{display:block}}
  @container(max-width:500px){.tb-year-index b{display:block}.tb-year-index{font-size:11px}}
  @container(max-width:430px){.tb-year-row{font-size:11.5px;gap:3px;padding-inline:0}.tb-year-row small{font-size:10px}.tb-year-row strong{font-size:12px}}
  `}</style>
  <div className="tb-years" data-testid="annual-returns">
   <div><YearList rows={fy} fiscal fullOnly={full}/><YearList rows={cy} fiscal={false} fullOnly={full}/></div>
   <p><b>Simple</b> divides gain by opening value plus net buys on buying days. Buys and sales offset each other within a day. Reinvesting proceeds on later days counts that money again. <b>Period</b> adjusts for when money went in and out using Modified Dietz. Neither rate is annualised.</p>
   <p><b>Nifty Smallcap 100</b> shows the change in the price index over those dates. <b>Same trades</b> applies your buys and sales to the index on the same dates. <b>Simple gap</b> is your simple return minus that same-trades return, in percentage points. The index excludes dividends.</p>
   <p>* XIRR uses dated cash flows. Short periods show the rate for that period. Gain includes estimated dividends before fees and tax. Select any year to see the arithmetic and index comparison.</p>
  </div>
 </Card>;
}
