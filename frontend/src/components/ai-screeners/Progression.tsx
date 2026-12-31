import type { AsRow } from '@/lib/ai-screeners/core';
import { proofProgress } from '@/lib/ai-screeners/proof-progress';

export function Progression({row}:{row:AsRow}) {
  const {history,first,undated,financial,milestone}=proofProgress(row);
  return <section style={{fontSize:13,lineHeight:1.55,overflowWrap:'anywhere'}}>
    <b>What changed in dated excerpts</b>
    <div>Each step shows the highest claim supported by then. Different projects may contribute. Today’s figures appear separately.</div>
    {first && <strong style={{color:'var(--mc-amber, #b7791f)'}}>First possible contradiction · {first.day}. Check project identity and revised terms before relying on the stage or score.</strong>}
    {!history.length && <div>No dated steps established from these excerpts.</div>}
    {history.map(h=><div key={h.day} style={{paddingBlock:4}}>
      <b>{h.day}</b>
      {h.proof && <> · {h.from ? 'Step '+h.from+' → ' : ''}Step {h.stage} · {h.proof}</>}
      {h.issues.map(({reason,e},i)=><div key={i}>Review {reason?.toLowerCase()} · {e.line}
        {'url' in e && typeof e.url==='string' && /^https?:\/\//i.test(e.url) && <a href={e.url} target="_blank" rel="noopener noreferrer"> Source ↗</a>}
      </div>)}
    </div>)}
    {!!undated && <div>{undated} excerpts lack a precise date and are excluded from this history.</div>}
    <div style={{marginTop:5}}>{financial.map(f=><span key={f.label} style={{display:'inline-block',marginRight:16}}><b>{f.label}</b> · {f.observed ?? 'unresolved'}</span>)}</div>
    <div>Next check · {milestone}. The reporting lag and project share of company results are unresolved.</div>
  </section>;
}
