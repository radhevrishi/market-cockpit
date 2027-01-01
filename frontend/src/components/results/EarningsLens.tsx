'use client';
import {useState} from 'react';
import {comparePrints,earningsLens,groups,type Print,type Lane} from '@/lib/earnings-lens';

export default function EarningsLens({rows,market,partial=false}:{rows:Print[];market:'IN'|'US';partial?:boolean}) {
  const [pinned,pin]=useState('');
  const keyOf=(r:Print)=>[market,r.t,r.q,r.fd].join('|');
  const versus=rows.find(r=>keyOf(r)===pinned);
  const [picked,pick]=useState<Lane|null>(null);
  const [limit,more]=useState(6);
  const buckets=new Map<Lane,Array<Print & ReturnType<typeof earningsLens>>>();
  for(const r of rows){
    const lens=earningsLens(r);
    if(!buckets.has(lens.lane))buckets.set(lens.lane,[]);
    buckets.get(lens.lane)!.push({...r,...lens});
  }
  const options=(Object.keys(groups) as Lane[]).filter(k=>buckets.has(k));
  const lane=picked&&buckets.has(picked)?picked:options[0];
  const visible=buckets.get(lane)||[];
  const conflictCount=buckets.get('split')?.length??0;
  const conflicts=buckets.get('split')?.slice(0,3).map(r=>r.t).join(', ');
  const missing=buckets.get('missing')?.length??0;
  const sharedCheck=visible.length>1&&visible.every(r=>r.check===visible[0].check);
  const chip={border:'1px solid var(--mc-border-2)',borderRadius:7,padding:'6px 9px',cursor:'pointer',color:'var(--mc-text-1)'};
  return <details data-testid="earnings-lens" style={{padding:'10px 12px',fontSize:13,lineHeight:1.55,border:'1px solid var(--mc-border-1)',borderRadius:9,marginBlock:10,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer'}}><strong>Check the earnings story</strong> · {rows.length? (partial?'Partial view · ':'')+conflictCount+(conflictCount===1?' conflict':' conflicts')+' in '+rows.length+(rows.length===1?' result':' results'):'No results in the current filters'}{conflicts&&' · '+conflicts+(conflictCount>3?' +'+(conflictCount-3):'')}{missing>0&&' · '+missing+' need evidence'}</summary>
    <p>Sales, profit and EPS are year over year. Each result appears once. Conflicts take priority over recoveries, index moves and cash support. Grades stay unchanged.</p>
    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{options.map(k=><button type="button" key={k} aria-pressed={k===lane}
      style={{...chip,background:k===lane?'color-mix(in srgb, var(--mc-cyan) 18%, transparent)':'transparent'}}
      onClick={()=>{pick(k);more(6)}}>{groups[k]} · {buckets.get(k)!.length}</button>)}</div>
    {versus&&<div style={{marginTop:8}}>Compare with <b>{[versus.t,versus.q].filter(Boolean).join(' · ')}</b> across groups. Differences use matching period labels. Confirm accounting basis and one-offs. <button type="button" className="rb-b" onClick={()=>pin('')}>Clear comparison</button></div>}
    {sharedCheck&&<div style={{marginTop:8,color:'var(--mc-text-2)'}}>{visible[0].check}</div>}
    {visible.slice(0,limit).map(r=><div key={r.t+'|'+r.fd+'|'+r.q} style={{paddingBlock:9,borderBottom:'1px solid var(--mc-border-1)'}}>
      <strong>{[r.t,r.q,r.tier,r.fd].filter(Boolean).join(' · ')}</strong> · <a href={'/command-center?view=calls&market='+market+'&ticker='+encodeURIComponent(r.t)}>Review calls →</a>
      {r.fd&&market==='IN'&&/^\d{4}-\d{2}-\d{2}$/.test(r.fd)&&<a style={{marginLeft:12}} href={'/earnings-opportunities?ticker='+encodeURIComponent(r.t)+'&d='+r.fd}>Dated result →</a>}
      <div style={{fontVariantNumeric:'tabular-nums'}}>{r.facts.join(' · ')||'No comparable financial figures available.'}</div>
      {!sharedCheck&&<div style={{color:'var(--mc-text-2)'}}>{r.check}</div>}
      {r.q&&rows.length>1&&<button type="button" className="rb-b" aria-pressed={keyOf(r)===pinned} onClick={()=>pin(keyOf(r)===pinned?'':keyOf(r))}>{keyOf(r)===pinned?'Comparison base':'Compare with '+r.t}</button>}
      {versus&&r.t!==versus.t&&<Comparison row={r} base={versus}/>}
    </div>)}
    {visible.length>limit&&<button style={{...chip,background:'transparent'}} onClick={()=>more(limit+12)}>Show more · {visible.length-limit} remaining</button>}
    {!!rows.length&&<small>Positive sales and PAT with CFO/PAT ≥1× qualify for cash support. Below 1× prompts review. Financials skip this test. Check the ratio period against the filing. Missing values earn no confirmation.</small>}
  </details>;
}

function Comparison({row,base}:{row:Print;base:Print}){
 const c=comparePrints(row,base);
 if(!c.match)return <small> · Period labels differ or unavailable</small>;
 const diffs=([['Sales',c.sales],['PAT',c.pat],['EPS',c.eps]] as const).flatMap(([name,value])=>value==null?[]:[name+' '+(value>0?'+':'')+value+' pp']);
 return <div><b>Growth vs {base.t}</b> · {diffs.join(' · ')||'No comparable figures'}</div>;
}
