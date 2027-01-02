'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { attention, type Scope, type Snapshot, type Switches } from '@/lib/owner-health';
import css from './health.module.css';
import ResourceUsage from './ResourceUsage';

const stamp=(time:string|null|undefined)=>time&&Number.isFinite(Date.parse(time))?new Date(time).toLocaleString('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Unknown';
const dollars=(v:number|null)=>v==null?'Unknown':'$'+v.toFixed(2);
const size=(n:number)=>Math.abs(n)>=1073741824?(n/1073741824).toFixed(2)+' GiB':(n/1048576).toFixed(1)+' MiB';
const labels:Record<Scope,string>={ai:'Optional AI',jobs:'Background jobs',external:'Bulk requests',readOnly:'Write access'};
const effects:Record<Scope,string>={
  ai:'Pauses optional model processing. Other spending limits still apply.',
  jobs:'Pauses scheduled workloads and job triggers. Data and emails may fall behind.',
  external:'Pauses selected expensive refreshes and paid AI. Other external services may still be called.',
  readOnly:'Enables read-only mode for API changes and pauses jobs. Sign-in, sign-out and these controls stay available.',
};
const keys=Object.keys(labels) as Scope[];
function Safety({state,onChange,onLost}:{state:Switches;onChange:(x:Switches)=>void;onLost:()=>void}){
  const [pending,setPending]=useState<Scope|null>(null),[phrase,setPhrase]=useState('');
  const [saving,setSaving]=useState(false),[message,setMessage]=useState('');
  const c=state.controls;
  const word=pending&&c[pending]?'RESUME':'PAUSE';
  async function apply(){
    if(!pending||saving||phrase!==word)return;
    const paused=!c[pending],key=pending;
    setSaving(true);
    try{
      const response=await fetch('/api/v1/ops/controls',{method:'POST',headers:{'Content-Type':'application/json','x-mc-control':'1'},
        body:JSON.stringify({key,paused,revision:c.revision,confirm:phrase}),signal:AbortSignal.timeout(12000),cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data?.ok||data.controls?.revision!==c.revision+1||data.controls[key]!==paused)throw Error();
      setMessage(labels[key]+(paused?' pause saved.':' pause removed.'));
      setPending(null);setPhrase('');onChange(data);
    }catch{onLost();}finally{setSaving(false);}
  }
  return <section className={css.box}>
    <h3>Emergency controls</h3>
    <p>Changes apply across devices. A pause does not cancel work already in progress. Resume only after checking the cause and any backlog.</p>
    {keys.map(k=><div className={css.switchRow} key={k}>
      <div><b>{labels[k]}</b> · {c[k]?'Paused':c.readOnly?'Restricted by read-only mode':k==='ai'&&c.external?'Restricted by bulk pause':'No pause set'}<small>{effects[k]}</small></div>
      <button type="button" disabled={saving} aria-label={(c[k]?'Resume ':'Pause ')+labels[k]} onClick={()=>{setPhrase('');setMessage('');setPending(k);}}>{c[k]?'Resume':'Pause'}</button>
    </div>)}
    {pending&&<div className={css.confirm}>
      <b>{word==='RESUME'?'Resume':'Pause'} {labels[pending]}?</b>
      <p>{word==='RESUME'?'Writes, jobs or provider costs may restart if other controls allow them.':effects[pending]}</p>
      <label>Type {word} <input value={phrase} autoComplete="off" disabled={saving} onChange={e=>setPhrase(e.target.value)}/></label>
      <button type="button" disabled={saving||phrase!==word} onClick={apply}>{saving?'Saving…':'Confirm change'}</button>
      <button type="button" disabled={saving} onClick={()=>setPending(null)}>Cancel</button>
    </div>}
    <div role="status">{message}</div>
    <details><summary>Recent control changes · revision {c.revision}</summary>
      {!state.history.length?'No changes recorded.':state.history.map((e,i)=><div key={i}>{stamp(e.at)} · {labels[e.key]} · {e.paused?'Paused':'Resumed'}</div>)}
    </details>
  </section>;
}
export default function SystemHealthPage(){
  const [data,setData]=useState<Snapshot|null>(null),[controls,setControls]=useState<Switches|null>(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const controller=useRef<AbortController|null>(null);
  const read=useCallback(async()=>{
    controller.current?.abort();
    const ctl=new AbortController();controller.current=ctl;
    setBusy(true);setError('');setControls(null);
    async function get(url:string){
      // A failed telemetry endpoint must leave authenticated emergency controls usable.
      const r=await fetch(url,{cache:'no-store',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(20000)])}).catch(()=>null);
      if(r?.status===403||r?.status===401)throw Error('Owner sign-in required.');
      return r?.ok?r.json().catch(()=>null):null;
    }
    try{
      const [s,c]=await Promise.all([get('/api/v1/system-health'),get('/api/v1/ops/controls')]);
      if(ctl.signal.aborted)return;
      setControls(c?.ok&&c.controls?c:null);
      setData(s?.generated_at?s:null);
      if(!s?.generated_at)setError('Health readings unavailable. Check Railway service and database logs.');
    }catch(e){
      if(ctl.signal.aborted)return;
      setData(null);
      setError(e instanceof Error&&e.message==='Owner sign-in required.'?e.message:'Health readings unavailable. Check your connection and sign-in.');
    }finally{if(!ctl.signal.aborted)setBusy(false);}
  },[]);
  useEffect(()=>{
    const timer=setTimeout(()=>void read(),0);
    return ()=>{clearTimeout(timer);controller.current?.abort();};
  },[read]);
  const s=data,status=s?attention(s,controls):null;
  const warnings=status?[...status.critical,...status.warnings]:[];
  const jobs=s?.jobs??[],failed=jobs.filter(j=>!j.paused&&!j.off&&j.ok===false);
  const b=s?.billing,d=s?.db;
  return <div className={css.health}>
    <div className={css.head}>
      <h2>System health</h2>
      {status&&!busy&&<strong className={css[status.status]}>{status.status}</strong>}
      <span>{s?'Read '+stamp(s.generated_at)+' UTC · 60s cache':'Owner access'}</span>
      <button type="button" disabled={busy} onClick={()=>void read()}>{busy?'Checking…':'Refresh'}</button>
    </div>
    {error&&<p role="alert" className={css.critical}>{error}</p>}
    {!!warnings.length&&!busy&&<section className={css.notice}>
      <b>Needs attention · {warnings.length}</b>
      {warnings.map(w=><div key={w}>{w}</div>)}
    </section>}
    {s&&b&&<div className={css.stats}>
      <div>Railway usage<strong>{dollars(b.usage)}</strong>Observed {b.observed}</div>
      <div>Bill at check<strong>{dollars(b.bill)}</strong>Hobby minimum</div>
      <div>Railway forecast<strong>{dollars(b.forecast)}</strong>{b.to} · before tax</div>
      <div>Metered AI<strong>{dollars(b.aiSpend)}</strong>{b.aiMonth||'Month unavailable'}</div>
      <div>Failed jobs<strong>{jobs.some(j=>j.last||j.ok!=null)?failed.length:'—'}</strong>{jobs.filter(j=>j.running).length} running</div>
      <div>Database<strong>{d?size(d.size):'—'}</strong>{d?d.connections+' connections':'Unavailable'}</div>
    </div>}
    <div className={css.grid}>
      {!busy&&controls?<Safety state={controls} onChange={setControls} onLost={()=>{setControls(null);setError('Control state unconfirmed. Refresh before making another change.');}}/>:
        !busy&&s?<section className={css.box}><h3>Emergency controls unavailable</h3>Refresh to verify the current revision. Do not retry a change until the state is known.</section>:null}
      {s&&b&&<>
      <section className={css.box}>
        <h3>Spend and safeguards</h3>
        <p>Railway snapshot on {b.observed} for {b.from} to {b.to}. The bill includes usage. The forecast covers infrastructure, database and storage together. Separate service prices and external API invoices are unavailable.</p>
        <p>At the last check, Railway had no soft or hard usage cap. <a href="https://railway.com/dashboard" target="_blank" rel="noreferrer">Review billing and alerts ↗</a></p>
        <b>AI limits · {s.budget?.state??'Unknown'}</b>
        <small>UTC · {s.budget?.day} · includes reservations. The AI ledger estimates usage separately from Railway.</small>
        {s.budget?.state!=='unavailable'&&s.budget?.metrics.map(q=>{
          const fmt=q.name.includes('USD')?dollars:(n:number)=>n.toLocaleString();
          return <div key={q.name} className={css.stat}><span>{q.name}</span><b className={q.threshold>=90?css.critical:undefined}>{fmt(q.used)} / {fmt(q.limit)}</b></div>;
        })}
        <a href="/system?tab=ai">Inspect AI runs</a>
      </section>
      <section className={css.box}>
        <h3>Database and storage</h3>
        {d?<><p>Postgres · {size(d.size)} · {d.connections} connections · metadata read {d.ms} ms</p>
        <p>{d.rollbacks} rolled-back transactions · {d.deadlocks} deadlocks since statistics reset {stamp(d.reset)} UTC. Rollbacks can be intentional.</p>
        <p>{d.baseline&&d.baseline.at.slice(0,16)!==s.generated_at.slice(0,16)?size(d.size-d.baseline.size)+' change since '+stamp(d.baseline.at)+' UTC.':'Growth requires a later observation on this process.'} Free volume capacity is unavailable here.</p></>:<p>Connection or metadata unavailable.</p>}
        <p>Check disk space and connection limits before starting another import. Suspend bulk work first if storage is tight.</p>
        <h3>Backups and recovery</h3>
        <p>Last known manual volume backup · {s.backup.volume} as of {b.observed}. No schedule confirmed. Last app export · {stamp(s.backup.exported)} UTC. No verified restore recorded.</p>
        Restore into an isolated database. Check portfolio balances, trade counts, settings and login before switching traffic. Keep the original volume intact.
      </section>
      {s.resources&&<ResourceUsage data={s.resources}/>}
      <section className={css.box}>
        <h3>Security and deployment</h3>
        <p>Release <b>{s.deployment.current??'Unknown'}</b> · process age {Math.floor(s.deployment.uptime/60)} min · memory {size(s.deployment.rss)}</p>
        <p>Previous healthy release · {s.deployment.previous??'Unverified'}. If a deploy fails, select a previously verified Railway build. Check database compatibility before rolling back.</p>
        <p>{d?d.sessions:'Unknown'} unexpired owner sessions. {s.traffic?'Since '+stamp(s.traffic.since)+' UTC this process counted '+s.traffic.owner+' owner, '+s.traffic.service+' service and '+s.traffic.anon+' anonymous requests.':'Traffic counters unavailable.'}</p>
        Anonymous traffic may be legitimate. Failed login and anomaly counts are unavailable. Review unexpected activity in access logs and revoke unrecognized sessions.
      </section>
      <section className={css.box}>
        <h3>Financial data and provider checks</h3>
        {['IN','US'].map(m=><div key={m}>{m} screener built · {stamp(s.scans.find(x=>x.market===m)?.builtAt)} UTC</div>)}
        <p>Data Watch · {stamp(s.watch?.ran_at)} UTC. Durations include service work and waiting. No live probes run here.</p>
        {s.watch?.checks.map(c=><div key={c.id}><div className={css.stat}><span>{c.name}</span><b className={c.level==='fail'?css.critical:c.level==='warn'?css.degraded:undefined}>{c.level} · {Math.round(c.ms)} ms</b></div>{c.detail&&<small>{c.detail}</small>}</div>)}
        <a href="/system?tab=pipelines">Review missing data and pipelines</a>
      </section>
      <section className={css.box}>
        <h3>Daily email receipts</h3>
        <p>Last completed session per market. Accepted means the provider accepted the request. Inbox delivery is unconfirmed.</p>
        {s.mail.map(m=><div key={m.name}><div className={css.stat}><span>{m.name} · {m.session}</span><b>{m.state}</b></div>
          {m.at&&<small>{stamp(m.at)} UTC · attempts {m.attempts??'—'} · Resend usage at send time, day {m.daily??'—'} / month {m.monthly??'—'}</small>}
        </div>)}
        {!s.mail.length&&<p>No receipts available.</p>}
        <p>Per-market session locks and idempotency keys protect against duplicates. Check the provider receipt and quota before retrying.</p>
        <a href="/alerts-center?view=auto">Review email settings</a>
      </section>
      <section className={css.box}>
        <h3>Background jobs</h3>
        <p>Local scheduler · {s.scheduler==null?'Unknown':s.scheduler?'Present':'Not observed here'} · scheduled times in UTC. Global pauses may delay runs.</p>
        {jobs.slice().sort((a,b)=>Number(b.ok===false)-Number(a.ok===false)).map(j=><details key={j.name}>
          <summary>{j.name} · {j.running?'Running':j.paused||j.off?'Paused':j.ok==null?'Unknown':j.ok?'OK':'Failed'}</summary>
          Last success {stamp(j.last)} · Next {j.next?stamp(j.next):'Unscheduled'}
        </details>)}
        <a href="/system?tab=jobs">Inspect failures and retry safely</a>
      </section>
      </>}
    </div>
  </div>;
}
