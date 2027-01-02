'use client';
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { marketDate } from '@/lib/exchange-calendar';
import { visibleUpdates } from '@/lib/visible-updates';
import { reviewGet } from '@/lib/review-fetch';
import { HIDDEN_RULES, hiddenKeys, hiddenMatches, hiddenHref, initialHiddenSort, validHidden, type HiddenSort, type HiddenMatch } from '@/lib/command-center/hidden-view';
import type { HiddenPayload, HiddenKey } from '@/lib/screener/hidden-types';
import css from './HiddenStrength.module.css';

const money = (v?:number) => v==null?'—':'₹'+v.toLocaleString('en-IN',{maximumFractionDigits:2});
const percent = (v:number|null) => v==null?'—':(v>0?'+':'')+v.toFixed(2)+'%';
const tone = (v:number|null) => v==null||v===0?undefined:v<0?css.down:css.up;
const day = (s:string) => new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});
const stamp = (s:string) => new Date(s).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const levelName:Partial<Record<HiddenKey,string>>={
  rising:'EMA at reclaim',crash:'Crash high',guidance:'First close',earnings:'Reaction high',failed:'Support',
};

export function useHiddenStrength(active:HiddenKey|null, session:string,pass?:(t:string,m:'IN')=>boolean) {
  const [data,setData]=useState<HiddenPayload|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const [options,setOptions]=useState<{key:HiddenKey|null;query:string;sort:HiddenSort}>({key:null,query:'',sort:initialHiddenSort});
  const enabled=active!=null;
  const warming=data?.sessions!=null&&data.sessions<121;
  useEffect(()=>{
    if(!enabled)return;
    let retryAt=0;
    return visibleUpdates(async signal=>{
      if(Date.now()<retryAt)return false;
      setBusy(true);
      try {
        const response=await reviewGet('/api/v1/hidden-strength',signal,'no-store',{timeoutMs:85_000});
        if(!response.ok){
          const wait=Number(response.headers.get('retry-after'));
          if(Number.isFinite(wait)&&wait>0)retryAt=Date.now()+wait*1000;
          throw Error(response.status===503?'The scan is still being prepared.':'Unable to read the scan (HTTP '+response.status+').');
        }
        const next=await response.json();
        if(!validHidden(next,marketDate('IN',new Date())))throw Error('The scan could not be verified.');
        if(signal.aborted)return false;
        setData(old=>old&&old.builtAt>next.builtAt?old:next);
        setError('');
        return true;
      }catch(e){
        if(!signal.aborted)setError(e instanceof Error&&e.name==='Error'?e.message:'Unable to refresh the scan.');
        return false;
      }finally{if(!signal.aborted)setBusy(false);}
    },warming?85_000:600_000);
  },[enabled,reload,session,warming]);
  const query=active===options.key?options.query:'';
  const sort=active===options.key?options.sort:initialHiddenSort;
  const eligible=useMemo(()=>pass?data?.rows.filter(x=>pass(x.t,'IN')):data?.rows,[data,pass]);
  const matches=useMemo(()=>active&&eligible?hiddenMatches(eligible,active,query,sort):[],[eligible,active,query,sort]);
  const totals=useMemo(()=>new Map(hiddenKeys.map(k=>[k,eligible?.filter(x=>x.signals[k]).length])),[eligible]);
  return {data,matches,totals,query,sort,error,busy,stale:!!data&&data.asOf<session,refresh:()=>setReload(n=>n+1),
    search:(q:string)=>setOptions({key:active,query:q,sort}),
    order:(by:HiddenSort['by'])=>setOptions({key:active,query,sort:{by,asc:sort.by===by?!sort.asc:by==='t'}}),
  };
}
function Evidence({match,active,onChart}:{match:HiddenMatch;active:HiddenKey;onChart:()=>void}){
  const {row,signal,hits}=match, info=HIDDEN_RULES[active];
  const source=signal.url&&/^https?:\/\//i.test(signal.url)?signal.url:null;
  const t=encodeURIComponent(row.t);
  return <section className={css.evidence} aria-label={row.t+' evidence'}>
    <div className={css.line}><b>{row.t} · {row.n}</b><button type="button" onClick={onChart}>Show chart</button></div>
    {signal.evidence.map((s,i)=><div key={i}>{s}</div>)}
    {signal.impact&&<div><b>Earnings impact</b> · {signal.impact}</div>}
    <div><strong>Risk</strong> · {signal.contrary||info.caution}</div>
    <div><strong>Check next</strong> · {signal.next||info.next}</div>
    <div className={css.links}>
      {source&&<a href={source} target="_blank" rel="noopener noreferrer">Disclosure ↗</a>}
      {active==='guidance'&&<a href={'/guidance-upgrades?ws=board&gb=1&market=IN&kind=ALL&q='+t} target="_blank" rel="noopener noreferrer">Guidance ↗</a>}
      <a href={'/command-center?view=calls&market=IN&ticker='+t} target="_blank" rel="noopener noreferrer">Call review ↗</a>
      {hits.filter(k=>k!==active).map(k=><a key={k} href={hiddenHref(k,row.t)} target="_blank" rel="noopener noreferrer">{HIDDEN_RULES[k].short} ↗</a>)}
    </div>
  </section>;
}
type Props={
  scan:ReturnType<typeof useHiddenStrength>;active:HiddenKey;selected:string|null;linked:string;
  onSwitch:(key:HiddenKey)=>void;onPick:(t:string)=>void;onChart:()=>void;
  full:boolean;toggleFull:()=>void;list:RefObject<HTMLDivElement|null>;copy:()=>void;copied:boolean;
};
export function HiddenStrengthPanel({scan,active,selected,linked,onSwitch,onPick,onChart,full,toggleFull,list,copy,copied}:Props){
  const {data,matches,sort,query,totals}=scan;
  const info=HIDDEN_RULES[active];
  const chosen=matches.find(x=>x.row.t===selected);
  const count=totals.get(active);
  const sourcePending=(k:HiddenKey)=>data?.notes.some(note=>
    (k==='guidance'&&note.startsWith('Guidance unavailable'))||
    (k==='earnings'&&note.startsWith('Results unavailable')));
  const pending=(k:HiddenKey)=>!!sourcePending(k)||!!data&&(data.sessions??Infinity)<({crash:61,rising:84,multiple:121,earnings:4,guidance:2,failed:63})[k];
  const level=levelName[active];
  const showLevel=level&&matches.some(x=>x.signal.level!=null);
  const [link,setLink]=useState(false);
  const th=(by:HiddenSort['by'],text:string,hint?:string)=>(
    <th aria-sort={sort.by===by?sort.asc?'ascending':'descending':'none'} title={hint}>
      <button type="button" onClick={()=>scan.order(by)}>{text}{sort.by===by?(sort.asc?' ↑':' ↓'):''}</button>
    </th>
  );
  return <section aria-label="Hidden Strength" className={css.scan} ref={list}>
    <div className={css.line}>
      <strong>Hidden Strength · India</strong>
      <button type="button" onClick={scan.refresh} disabled={scan.busy}>{scan.busy?'Refreshing…':'Refresh'}</button>
      <button type="button" onClick={toggleFull}>{full?'Exit full screen':'Full screen'}</button>
    </div>
    {data&&<div className={css.meta}>Close {data.asOf} · {data.priced.toLocaleString('en-IN')} of {data.universe.toLocaleString('en-IN')} priced · built {stamp(data.builtAt)} IST</div>}
    {scan.stale&&<div role="status" className={css.warning}>Previous close shown. A newer session has closed. Check the date before using these matches.</div>}
    {scan.error&&<div role="alert" className={css.warning}>{scan.error} {data?'Showing the last successful scan. ':''}Retrying automatically.</div>}
    <div className={css.tiles} role="group" aria-label="Hidden Strength screens">
      {hiddenKeys.map(k=><button type="button" key={k} title={HIDDEN_RULES[k].title} aria-label={HIDDEN_RULES[k].title}
        aria-pressed={k===active} onClick={()=>onSwitch(k)}>
        <span>{HIDDEN_RULES[k].short}</span><b>{pending(k)?'…':totals.get(k)??'—'}</b>
      </button>)}
    </div>
    <details className={css.rule}>
      <summary>{info.title} · {active==='failed'?'Experimental · ':''}Rules & coverage</summary>
      <p>{info.rule}</p>
      <p>Completed sessions only. The six screens can overlap. No additional size, watchlist, review or EMA filters apply.</p>
      {data&&<div className={css.meta}>{[['Prices',data.snapshotAt],['Guidance',data.guidanceAt],['Earnings',data.earningsAt]].map(([label,s])=>s&&<div key={label}>{label} · {s}</div>)}</div>}
    </details>
    {data?.notes.map((n,i)=><div key={i} className={css.warning}>{n}</div>)}
    {data?.sessions!=null&&data.sessions<245&&!pending(active)&&(active==='rising'||active==='failed')&&
      <div role="status" className={css.warning}>Provisional · {data.sessions} of 245 sessions loaded. Older prices can change {active==='rising'?'the initial EMA and crossing dates':'which breakdowns qualify'}.</div>}
    {!data&&!scan.error&&<p role="status">Reading completed sessions and disclosures…</p>}
    {data&&<>
      {linked&&!pending(active)&&!data.rows.some(r=>r.t===linked&&r.signals[active])&&<div role="status">{linked} has no verified match on this screen.</div>}
      <div className={css.line}>
        <input aria-label="Search Hidden Strength" type="search" placeholder="Company or ticker" value={query} onChange={e=>scan.search(e.target.value)}/>
        <span aria-live="polite">{pending(active)?'Waiting for data':<>{query?matches.length+' of ':''}{count} {count===1?'match':'matches'}</>}</span>
        {!!matches.length&&<button type="button" onClick={copy}>{copied?'Copied':'Copy list'}</button>}
        <button type="button" onClick={()=>setLink(!link)}>Link</button>
      </div>
      {link&&<input key={active} readOnly aria-label="Link to selected screen" value={location.origin+hiddenHref(active,selected??undefined)} onFocus={e=>e.target.select()}/>}
      {sourcePending(active)?<p role="status">Waiting for a fresh {active==='guidance'?'guidance':'earnings'} update.</p>:pending(active)?<p role="status">Building the required price history. This screen updates automatically.</p>:count===0?<p role="status">{!data.priced?'No completed prices are available.':'No verified matches in the available data.'} Check coverage before interpreting this as a market signal.</p>:
        !matches.length?<p role="status">No names match this search. <button type="button" onClick={()=>scan.search('')}>Clear search</button></p>:<>
          {chosen&&<Evidence match={chosen} active={active} onChart={onChart}/>}
          <table className={css.table} aria-label={info.title}>
            <thead><tr>{th('t','Company')}{th('day',active==='guidance'?'Announced':'Signal')}{th('px','Close')}{th('chg','Day %')}
              {showLevel&&<>{th('level',level)}{th('gap','vs level','Latest close relative to the reference level')}</>}
              {active==='guidance'&&th('impact','Earnings impact')}
              {th('hits','Screens','Number of these six screens the company matches')}
            </tr></thead>
            <tbody>{matches.map(({row:r,signal:s,hits,gap},i)=><tr key={r.t} data-i={i} aria-selected={r.t===selected}
              onClick={()=>{onPick(r.t);requestAnimationFrame(()=>list.current?.querySelector('[aria-label$=" evidence"]')?.scrollIntoView({block:'nearest'}));}} onDoubleClick={onChart}>
              <td title={r.n}><button type="button" aria-label={'Review '+r.t}>{r.t}</button><small>{r.n}</small></td>
              <td title={s.day}>{day(s.day)}</td><td>{money(r.px)}</td><td className={tone(r.chg)}>{percent(r.chg)}</td>
              {showLevel&&<><td>{money(s.level)}</td><td className={tone(gap)}>{percent(gap)}</td></>}
              {active==='guidance'&&<td className={css.impact}>{s.impact??'—'}</td>}
              <td title={hits.map(k=>HIDDEN_RULES[k].title).join(' · ')}>{hits.length}</td>
            </tr>)}</tbody>
          </table>
        </>}
    </>}
  </section>;
}
