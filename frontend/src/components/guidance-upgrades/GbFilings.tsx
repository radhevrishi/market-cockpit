import checks from '@/lib/guidance-board/filing-checks.json';
import {R} from './gu-tokens';

export function GbFilings({query,exact=false}:{query:string;exact?:boolean}){
  const q=query.toUpperCase().trim();
  const matches=checks.filter(x=>exact?x.t===q:(x.t+' '+x.n).toUpperCase().includes(q));
  if(!matches.length)return null;
  return <details key={q} open={exact||!!q&&matches.length===1} style={{fontSize:13,lineHeight:1.55,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer',fontWeight:700,color:R.cyan}}>India · Q2 FY27 filing checks ({matches.length})</summary>
    {!exact&&<p style={{color:R.dim,margin:'4px 0'}}>Historical document checks follow company search only. Includes unconfirmed changes and unchanged targets. Separate from filtered totals.</p>}
    {matches.map(x=><div key={x.t} style={{padding:'9px 0',borderTop:'1px solid '+R.border}}>
      <b>{x.t} · {x.metric}</b> · {x.day}
      <div>{x.old} → <b>{x.new}</b></div>
      <div>{x.note}</div>
      <details>
        <summary style={{cursor:'pointer',color:R.cyan}}>Read the evidence</summary>
        <div>“{x.quote}” <a href={x.url} target="_blank" rel="noreferrer">Original disclosure ↗</a></div>
        {x.priorUrl&&<div>“{x.priorQuote}” <a href={x.priorUrl} target="_blank" rel="noreferrer">Earlier call ↗</a></div>}
      </details>
    </div>)}
  </details>;
}
