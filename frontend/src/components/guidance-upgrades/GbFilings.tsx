import type { useGuidanceLevels } from './GuidanceLevels';
import checks from '@/lib/guidance-board/filing-checks.json';
import {R} from './gu-tokens';

export function GbFilings({query,exact=false,emptySearch=false,levels}:{query:string;exact?:boolean;emptySearch?:boolean;levels?:ReturnType<typeof useGuidanceLevels>}){
  const q=query.toUpperCase().trim();
  const matches=checks.filter(x=>!levels?.active||levels.pass('IN',x.t)).filter(x=>exact?x.t===q:(x.t+' '+x.n).toUpperCase().includes(q));
  if(!matches.length)return null;
  return <details key={q} open={exact||!!q&&(matches.length===1||emptySearch&&matches.length<=3)} style={{fontSize:13,lineHeight:1.55,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer',fontWeight:700,color:R.cyan}}>India · Q2 FY27 filing checks ({matches.length})</summary>
    {!exact&&<p style={{color:R.dim,margin:'4px 0'}}>These historical checks follow company search and the price filter. They include unchanged and unconfirmed targets and do not add to the filtered totals.</p>}
    {matches.map(x=><div key={x.t} style={{padding:'9px 0',borderTop:'1px solid '+R.border}}>
      <b>{x.t} · {x.n}</b>
      <div style={{color:R.dim}}>Call {x.day}{x.filed&&' · Filed '+x.filed}</div>
      <div>{x.metric} · {x.old} → <b>{x.new}</b></div>
      <div>{x.note}</div>
      <a style={{color:R.cyan}} href={x.url} target="_blank" rel="noreferrer">Original disclosure ↗</a>
      {x.priorUrl&&<> · <a style={{color:R.cyan}} href={x.priorUrl} target="_blank" rel="noreferrer">Earlier call ↗</a></>}
      <details>
        <summary style={{cursor:'pointer',color:R.cyan}}>Read the evidence</summary>
        <div>“{x.quote}”</div>
        {x.priorQuote&&<div>Earlier statement · “{x.priorQuote}”</div>}
      </details>
    </div>)}
  </details>;
}
