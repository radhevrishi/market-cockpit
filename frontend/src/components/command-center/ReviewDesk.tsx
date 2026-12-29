'use client';
import { useEffect, useRef, useState } from 'react';
import { focusOf, type ReviewRow } from '@/lib/review-tools';

const modes = ['All','Risk','Aligned','Demand','Incomplete'] as const;
const notes = [
  'Each company appears once. Risk takes priority, then Aligned, Demand, Incomplete and Other. Choose a company to open its chart.',
  'The forensic screen flags danger. Review the underlying evidence first.',
  'Buy score ≥75 and business ≥80, with a known forensic score outside danger.',
  'RS ≥80 and volume ≥70 among remaining names. Check the volume date.',
  'One or more measures missing after the other groups are assigned.',
];
const metrics = ['buy','business','rs','volume','forensic'] as const;
export default function ReviewDesk({initial, rows, market, stamp, pick, close}: {
  initial: number; rows: ReviewRow[]; market: string; stamp: string; pick:(t:string)=>void; close:()=>void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode,setMode]=useState(initial), [q,setQ]=useState(''), [limit,setLimit]=useState(40);
  const [order,setOrder]=useState('');
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
  const subset=rows.filter(r=>[r.t,r.name,r.industry].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const visible=subset.filter(r=>!mode||focusOf(r)===modes[mode]);
  const key=metrics.find(k=>k===order);
  if(key) visible.sort((a,b)=>(b[key]??-Infinity)-(a[key]??-Infinity));
  return <dialog ref={ref} aria-label="Screen review" className="rd-panel" onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}>
    <style>{`
    dialog.rd-panel{margin:auto;position:fixed;inset:0;width:min(940px,96vw);max-height:88dvh;border:0;border-radius:16px;background:white;color:#162f43;padding:20px;box-shadow:0 24px 80px #102e4755;font:14px/1.45 system-ui;text-align:left;overflow:auto}
    .rd-panel::backdrop{background:#10263e80}.rd-panel .rd-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .rd-panel :is(button,input,select){border:1px solid #d5dfe6;background:#fff;color:#17364a;border-radius:8px;padding:8px;font:inherit;min-width:0}
    .rd-panel input{flex:1 1 200px}.rd-panel button{cursor:pointer}.rd-panel button:hover,.rd-panel button[aria-pressed=true]{background:#114f58;color:white}
    .rd-panel .rd-tabs{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:14px 0}
    .rd-panel .rd-tabs b{display:block;font-size:21px;font-variant-numeric:tabular-nums}
    .rd-panel .rd-body{overflow:auto;max-height:48dvh;margin:12px 0}.rd-panel table{width:100%;border-collapse:collapse;white-space:nowrap;font:13px system-ui;font-variant-numeric:tabular-nums}
    .rd-panel :is(th,td){padding:9px;text-align:right;border-bottom:1px solid #e6edf2;color:#193950}.rd-panel th{position:sticky;top:0;background:#eff5f8;z-index:2}
    .rd-panel tr>:first-child{text-align:left;position:sticky;left:0;background:white;z-index:1}.rd-panel thead tr>:first-child{z-index:3}
    .rd-panel td button{font-weight:700;border:0;padding:2px;color:#096765}.rd-panel small{display:block;color:#546879;max-width:180px;white-space:normal}
    .rd-panel a{color:#096765;text-decoration:underline}.rd-panel :focus-visible{outline:2px solid #078994}
    @media(max-width:600px){dialog.rd-panel{padding:12px}.rd-panel .rd-tabs{grid-template-columns:repeat(3,1fr)}.rd-panel .rd-tabs button{font-size:12px;padding:4px}.rd-panel small{max-width:110px}}
    `}</style>
    <div className="rd-line"><strong style={{fontSize:21,flex:1}}>Screen review · {market}</strong><button onClick={close}>Close ×</button></div>
    <div>{stamp || 'Price time unavailable'}</div>
    <div className="rd-tabs">{modes.map((label,i)=><button key={label} aria-pressed={i===mode} onClick={()=>{setMode(i);setLimit(40)}}>{label}<b>{i?subset.filter(r=>focusOf(r)===label).length:subset.length}</b></button>)}</div>
    <div className="rd-line"><input autoFocus aria-label="Search current screen" placeholder="Ticker, company or industry" value={q} onChange={e=>{setQ(e.target.value);setLimit(40)}}/>
    <select aria-label="Order by" value={order} onChange={e=>setOrder(e.target.value)}><option value="">Table order</option>{metrics.map((k,i)=><option key={k} value={k}>{['Buy score','Business','RS','Volume','Forensic'][i]} ↓</option>)}</select></div>
    <p style={{marginTop:10}}>{notes[mode]}</p>
    <div className="rd-body"><table><thead><tr>{['Company','Review','Buy score','Business','RS','Volume','Forensic','Research'].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{visible.slice(0,limit).map(r=><tr key={r.t}><td><button onClick={()=>pick(r.t)}>{r.t}</button><small>{r.name} · {r.industry}</small></td>
      <td style={{color:r.danger?'#ad351e':focusOf(r)==='Aligned'?'#047455':'#475969'}}>{focusOf(r)}</td>
      {metrics.map(k=><td key={k}>{r[k]??'—'}{k==='volume'&&r.volumeDate&&<small>{r.volumeDate}</small>}</td>)}
      <td><a href={`/bets?market=${market}&symbol=${encodeURIComponent(r.t)}`}>Bets ↗</a></td></tr>)}</tbody></table>
      {!visible.length&&<p role="status">No matches in this screen. Change the search or review group.</p>}</div>
    {visible.length>limit&&<button onClick={()=>setLimit(n=>n+40)}>Show more · {visible.length-limit} remaining</button>}
  </dialog>;
}
