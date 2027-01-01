'use client';
import { useMemo, useEffect, useRef, useState } from 'react';
import { exposures, stress, paired, type History } from '@/lib/decision-risk';
import type { PortfolioRow } from '@/app/(dashboard)/portfolio/types';
import { lastCompletedSession, isTradingDay } from '@/lib/exchange-calendar';
import s from './panel.module.css';
const money = (x:number) => '₹'+Math.round(x).toLocaleString('en-IN');
const pct = (x:number) => x.toFixed(1)+'%';
const link = (t:string) => '/command-center?market=IN&symbol='+encodeURIComponent(t);
type Position = ReturnType<typeof exposures>['positions'][number];
async function series(r:Position, session:string, signal:AbortSignal):Promise<History | null> {
  const bse = r.key.startsWith('BSE:');
  const t = r.key.replace(/^BSE:/,'');
  try {
    const response=await fetch('/api/v1/chart/'+encodeURIComponent(t)+'?interval=1d&range=2y&market=IN&basis=price&exchange='+(bse?'BSE':'NSE'),
      {signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])});
    if(!response.ok) return null;
    const j=await response.json();
    if(!j.ok||j.ticker!==t||j.market!=='IN'||j.basis!=='price'||j.exchange!==(bse?'BSE':'NSE')||j.currency!=='INR') return null;
    const closes=new Map<string,number>();
    for(let i=Math.max(0,j.bars.t.length-110);i<j.bars.t.length;i++){
      const d=new Date(j.bars.t[i]).toISOString().slice(0,10);
      if(d<=session&&isTradingDay('IN',d)&&Number.isFinite(j.bars.c[i])&&j.bars.c[i]>0) closes.set(d,j.bars.c[i]);
    }
    return closes.has(session)?{...r,closes}:null;
  }catch{return null}
}
function Correlations({positions,total}:{positions:Position[]; total:number}){
  const [busy,working]=useState(false);
  const [result,set]=useState<{session:string;ready:number;pairs:NonNullable<ReturnType<typeof paired>>[]}>();
  const ctrl=useRef<AbortController|null>(null);
  useEffect(()=>()=>ctrl.current?.abort(),[]);
  const names=positions.slice(0,8);
  async function check(){
    const controller=new AbortController();
    ctrl.current=controller;
    working(true);
    const session=lastCompletedSession('IN',new Date());
    const all:History[]=[];
    for(let i=0;i<names.length;i+=3){
      const reads=await Promise.all(names.slice(i,i+3).map(r=>series(r,session,controller.signal)));
      if(controller.signal.aborted)return;
      for(const row of reads) if(row)all.push(row);
    }
    const pairs = all.flatMap((a,i)=>all.slice(i+1).map(b=>paired(a,b,session))).filter(p=>p!=null).sort((a,b)=>b.corr-a.corr);
    working(false);
    set({session,ready:all.length,pairs});
  }
  if(names.length<2)return null;
  return <details>
    <summary>Do the largest positions move together?</summary>
    <p>Top {names.length} names · {pct(100*names.reduce((a,r)=>a+r.value,0)/total)} of priced equity. Compare up to 60 matched daily returns from split-adjusted price charts. Requires 30 observations ending at the last completed session.</p>
    <button type="button" disabled={busy} onClick={check}>{busy?'Reading charts…':result?'Refresh pair analysis':'Compare daily returns'}</button>
    {result&&<div aria-live="polite">
      <p>{result.session} · {result.ready}/{names.length} histories current · {result.pairs.length} usable pairs. {result.pairs.length?'Higher Pearson correlation indicates closer co-movement. Both down counts sessions with two negative returns.':'No reliable comparison. Check date coverage, venue and price variation.'}</p>
      {result.pairs.map(p=><div key={p.a+'-'+p.b} className={s.item}><span><b>{p.a} + {p.b}</b><small>From {p.from} · {pct(p.sum/total*100)} combined</small></span><b>{p.corr.toFixed(2)} correlation</b><span>Both down {p.down}/{p.n}</span></div>)}
      <small>Pairs can have different date windows. Dividends excluded. Historical relationships can break under stress.</small>
    </div>}
  </details>;
}
export default function BookRisk({rows, expanded=false}:{rows:PortfolioRow[];expanded?:boolean}){
  const b=useMemo(()=>exposures(rows),[rows]);
  const [base,setBase]=useState('5'),[extra,setExtra]=useState('10'),[cap,setCap]=useState('10');
  const [selection,select]=useState('');
  const [order,sort]=useState('loss');
  const target=b.options.some(([k])=>k===selection)?selection:(b.options.find(([k])=>k.startsWith('Sector'))??b.options[0])?.[0];
  const test=stress(b,target,parseFloat(base),parseFloat(extra),parseFloat(cap));
  const [open,toggle]=useState(expanded);
  if(!b.total)return <p className={s.panel}>Stress test unavailable until at least one equity holding is priced.</p>;
  const listed=test?.results.slice().sort((x,y)=>order==='day'?(x.contribution??Infinity)-(y.contribution??Infinity):order==='relief'?y.relief-x.relief:y.loss-x.loss);
  return <details data-risk="portfolio" className={s.panel} open={open} onToggle={e=>toggle(e.currentTarget.open)}>
    <summary><strong>Portfolio stress test</strong>{b.positions.length} names · {b.effective?.toFixed(1)} effective holdings · {money(b.total)} priced equity</summary>
    <p className={s.dim}>Full India book before filters · latest available holding quotes. Excluded {b.cash} cash funds and {b.excluded} missing or non-positive positions. {b.stale>0&&<b className={s.warn}>{b.stale} stale valuations included.</b>}</p>
    <div className={s.row}>
      <label>Extra shock to<select value={target} onChange={e=>select(e.target.value)}>{b.options.map(([k,v])=><option key={k} value={k}>{k} ({pct(100*v/b.total)})</option>)}</select></label>
      <label>Market fall %<input type="number" min={0} max={100} value={base} onChange={e=>setBase(e.target.value)}/></label>
      <label>Extra fall, pp<input type="number" min={0} max={100} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
      <label>Name cap %<input type="number" min={0} max={100} value={cap} onChange={e=>setCap(e.target.value)}/></label>
    </div>
    {!test?<p role="alert">Use 0–100 for each input. Combined falls cannot exceed 100%.</p>:<>
      <div className={s.stats} aria-live="polite">
        <span>Scenario loss<b className={s.neg}>{money(test.loss)}</b>{pct(100*test.loss/b.total)} of priced equity</span>
        <span>Gain to recover<b>{test.recovery==null?'Total loss':pct(test.recovery)}</b>After the shock</span>
        <span>Loss with cap<b>{money(test.net)}</b>{money(test.released)} held in cash</span>
        <span>Loss avoided<b>{money(test.relief)}</b>Before fees and tax</span>
      </div>
      <p>{pct(test.weight)} exposed to the extra fall. Each position loses the market fall plus the extra percentage points if selected. The cap moves excess above {cap}% of starting equity to unchanged cash. This is a hypothetical stress scenario.</p>
      <details>
        <summary>Loss drivers and daily attribution · {b.known}/{b.positions.length} day moves known</summary>
        <p>Day contribution uses previous value of positions with known moves. {b.dayReturn!=null?'Combined move '+pct(b.dayReturn)+'.':'Day return unavailable.'} Current quantities, excluding cash flows.</p>
        <div className={s.row}>{[['loss','Largest stress loss'],['day','Worst day impact'],['relief','Most loss avoided']].map(([k,v])=><button type="button" key={k} aria-pressed={order===k} onClick={()=>sort(k)}>{v}</button>)}</div>
        {listed?.map(r=><div className={s.item} key={r.key}><span><a href={link(r.key)}>{r.key}</a> · {pct(r.weight)}<small>{r.sector} · {r.cap}{r.focus?' · extra fall':''}</small><div className={s.meter}><i style={{width:pct(test.loss?100*r.loss/test.loss:0)}}/></div></span>
          <span>Loss <b>{money(r.loss)}</b><small>Avoided {money(r.relief)}</small></span>
          <span>Day {r.contribution==null?'—':r.contribution.toFixed(2)+' pp'}<small>To cash {money(r.excess)}</small></span></div>)}
      </details>
    </>}
    <Correlations key={JSON.stringify([b.total,b.positions.slice(0,8).map(x=>[x.key,x.value])])} positions={b.positions} total={b.total}/>
    <small>Effective holdings = 1 ÷ sum of squared equity weights, after combining matching tickers. Bars show shares of stress loss. &nbsp;<a href="/cockpit">Compare pending actions</a></small>
  </details>;
}
