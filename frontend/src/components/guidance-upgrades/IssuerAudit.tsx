import React,{useMemo,useState} from 'react';
import {saveFile} from '@/components/rotation/bits';
import type {GbRow,GbPayload} from '@/lib/guidance-board/types';
import {issuerAudit,outcomes,auditCsv} from '@/lib/guidance-board/issuer-audit';
import {keyOf,recordKey,sourceLink} from '@/lib/guidance-board/view';
import styles from './GuBoard.module.css';

export function IssuerAudit({all,packs,market,pick}:{all:GbRow[];packs:GbPayload[];market:'ALL'|'IN'|'US';pick:(id:string)=>void}){
  const [term,search]=useState(''),[group,select]=useState(-1),[limit,more]=useState(20),[open,toggle]=useState(false);
  const a=useMemo(()=>issuerAudit(all.filter(r=>market==='ALL'||r.m===market)),[all,market]);
  const check=market==='US'?null:packs.find(p=>p.market==='IN')?.checks?.recheck;
  const q=term.trim().toUpperCase();
  const matches=open?a.companies.filter(x=>(group===-1||x.group===group)&&(!q||(x.main.t+' '+x.main.n).toUpperCase().includes(q))):[];
  if(!a.companies.length)return null;
  const label=market!=='ALL'?market:packs.length===2?'Both markets':packs[0]?.market+' only · partial coverage';
  return <details className={styles.audit} data-issuer-audit onToggle={e=>toggle(e.currentTarget.open)}>
    <summary><b>Why {a.raised} of {a.companies.length} companies?</b> · {label} · 120 days before filters</summary>
    {open&&<>
      <p>{a.events} active raises at {a.raised} companies · {a.scored} scored · {a.events-a.scored} unscored. Counts below use one entry per company. Scored raises take priority, followed by unscored raises and then the categories in order. Select a company for its evidence.</p>
      <div className={styles.quick} role="group" aria-label="Company outcome">
        <button type="button" className={styles.toggle} aria-pressed={group===-1} onClick={()=>{select(-1);more(20)}}>All · {a.companies.length}</button>
        {outcomes.map((label,i)=><button type="button" key={label} className={styles.toggle} aria-pressed={i===group} onClick={()=>{select(i===group?-1:i);more(20)}}>{label} · {a.counts[i]}</button>)}
      </div>
      {check&&<p className={styles.muted}>India · {check.retained} first disclosures saved for later comparisons. Earlier call check · {check.eligible-check.pending-check.missing} of {check.eligible} read, including {check.partial} partial · {check.pending} pending · {check.missing} unavailable. Only retained calls needing a new scan are included.</p>}
      <div className={styles.quick}>
        <input aria-label="Find a company before filters" placeholder="Company or symbol" value={term} onChange={e=>{search(e.target.value);more(20)}}/>
        <span role="status">{matches.length} matches</span>
        <button type="button" className={styles.link} disabled={!matches.length} onClick={()=>saveFile('guidance-companies-'+market+'.csv',auditCsv(matches))}>Export matches</button>
      </div>
      {matches.slice(0,limit).map(({main:r,rows,reason,label,group:g})=>{
        const url=sourceLink(r);
        return <div key={keyOf(r)} className={styles.auditRow}>
          <div><button className={styles.link} type="button" onClick={()=>pick(recordKey(r))}>{r.t} · {r.m}</button><small>{r.n}</small></div>
          <div><b>{outcomes[g]}</b>{label&&<small>{label}</small>}</div>
          <div>{reason}<small>{r.d} · {rows.length} {rows.length===1?'record':'records'}{url&&<> · <a target="_blank" rel="noreferrer" href={url}>Source ↗</a></>}</small></div>
        </div>;
      })}
      {matches.length>limit&&<button type="button" className={styles.link} onClick={()=>more(limit+20)}>Show next {Math.min(20,matches.length-limit)}</button>}
    </>}
  </details>;
}
