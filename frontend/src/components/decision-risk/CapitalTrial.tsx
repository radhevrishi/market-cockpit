'use client';
import { useState } from 'react';
import { capitalTrial } from '@/lib/decision-risk';
import type { ActionRow } from '@/lib/action-list';
import s from './panel.module.css';
const euro=(x:number|null)=> x==null?'Unknown':'€'+x.toLocaleString('en-GB',{maximumFractionDigits:2});

export default function CapitalTrial({rows,at,stale}:{rows:ActionRow[];at:string;stale?:boolean}){
  const [cash,setCash]=useState('0'), [limit,setLimit]=useState('250');
  const [down,setDown]=useState('8'), [up,setUp]=useState('16');
  const [recycle,setRecycle]=useState(false),[first,pin]=useState('');
  const [omit,skip]=useState<string[]>([]);
  const pending=rows.filter(r=>!omit.includes(r.id));
  const order=[...pending].sort((a,b)=>Number(b.id===first)-Number(a.id===first));
  const trial=capitalTrial(order,parseFloat(cash),parseFloat(limit),parseFloat(down),parseFloat(up),recycle);
  const deployed=new Map(trial?.adds.map(x=>[x.r.id,x]));
  const ideas=pending.filter(r=>r.act==='BUY'||r.act==='ADD');
  const exposed=rows.filter(r=>r.eur!=null&&r.eur>0).sort((a,b)=>b.eur!-a.eur!);
  if(!rows.length)return null;
  return <details data-risk="cockpit" className={s.panel}>
    <summary><strong>Capital trade-offs</strong>{ideas.length} potential additions · {trial?euro(trial.need)+' known demand':'check assumptions'} · {exposed.length} current positions under review</summary>
    <p>Open actions only · {new Date(at).toLocaleString()}. {stale&&<strong className={s.warn}>Cached inputs. Refresh before deciding.</strong>} Change a hypothetical budget, temporarily exclude proposals or put one opportunity first. No trades or marks are saved.</p>
    <div className={s.row}>
      <label>New cash €<input value={cash} type="number" min={0} onChange={e=>setCash(e.target.value)}/></label>
      <label>Loss budget €<input value={limit} type="number" min={0} onChange={e=>setLimit(e.target.value)}/></label>
      <label>Downside %<input value={down} type="number" min={0.01} max={100} onChange={e=>setDown(e.target.value)}/></label>
      <label>Upside %<input value={up} type="number" min={0} onChange={e=>setUp(e.target.value)}/></label>
    </div>
    {!trial?<p role="alert">Enter non-negative values and a downside above 0% up to 100%.</p>:<>
      {trial.releases.length>0&&<label><input type="checkbox" checked={recycle} onChange={e=>setRecycle(e.target.checked)}/> Assume selected trims and sales completed first · up to {euro(trial.possible)} gross</label>}
      {ideas.length>0&&<>
        <div className={s.stats} aria-live="polite">
          <span>Allocated<b>{euro(trial.used)}</b>{euro(trial.available)} assumed funds</span>
          <span>Unfunded<b className={s.warn}>{euro(trial.gap)}</b>{trial.limit<trial.available?'Loss budget binds first':'Cash binds first'}</span>
          <span>New capital at risk<b className={s.neg}>{euro(trial.downside)}</b>All fall {down}%</span>
          <span>Upside case<b className={s.pos}>{euro(trial.upside)}</b>{trial.breakEven.toFixed(1)}% wins to break even</span>
        </div>
        <p>Allocate in list order up to each proposed amount, limited by available funds and loss budget ÷ downside fraction. Binary break-even = downside ÷ (upside + downside). No probabilities inferred. Excludes existing exposure, costs, currency moves and whole-share rounding.</p>
        <label>Allocate first<select value={ideas.some(r=>r.id===first)?first:''} onChange={e=>pin(e.target.value)}><option value="">Original priorities</option>
          {ideas.map(r=><option key={r.id} value={r.id}>{r.m} · {r.t}</option>)}</select></label>
      </>}
      {!!trial.missing&&<p className={s.warn}>{trial.missing} unsized proposals excluded from monetary totals.</p>}
      <p className={s.dim}>Holding downside assumes the same fall on the current position. It is separate from the new loss budget.</p>
      {[...rows].sort((a,b)=>Number(b.id===first)-Number(a.id===first)).map(r=>{
        const plan=deployed.get(r.id);
        return <div key={r.id} className={s.item}>
          <span>{r.act!=='WAIT'&&<input aria-label={'Include '+r.m+' '+r.t} type="checkbox" checked={!omit.includes(r.id)} onChange={()=>skip(x=>x.includes(r.id)?x.filter(k=>k!==r.id):[...x,r.id])}/>}
            <a href={r.href}>{r.t}</a> · {r.m} · {r.act}
            <small>{r.todo}</small>
            {!!r.but.length&&<small className={s.warn}>Counterpoint · {r.but[0]}</small>}
            {!!r.missing.length&&<small className={s.warn}>Missing · {r.missing.join(', ')}</small>}
          </span>
          {r.eur!=null&&r.eur>0&&<span>Holding downside<b> {euro(r.eur*Number(down)/100)}</b></span>}
          {r.act!=='WAIT'&&<span>{omit.includes(r.id)?'Excluded':plan?'Fund '+euro(plan.deployed):'Release '+euro(r.amount&&r.eur?Math.min(r.eur,r.amount):null)}<small>Proposal {euro(r.amount)}{plan?' · risk '+euro(plan.risk):''}</small></span>}
        </div>;
      })}
      <div className={s.row}><a href="/portfolio?tab=analytics">Stress India holdings</a><a href="/alerts-center?view=price">Check alert coverage</a><a href="/book-tools?view=sizing">Size a position</a></div>
    </>}
  </details>;
}
