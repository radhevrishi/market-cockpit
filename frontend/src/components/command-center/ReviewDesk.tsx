'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {useReviewPins} from '@/lib/use-review-pins';
import {distance} from '@/lib/decision-review';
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
  const {pin,pins,error}=useReviewPins(market);
  const [book,onlyPins]=useState(false),[view,setView]=useState('Scores'),[gate,setGate]=useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const [mode,setMode]=useState(initial), [q,setQ]=useState(''), [limit,setLimit]=useState(40);
  const [order,setOrder]=useState('');
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
  const [asc,ascending]=useState(false),[quality,requireQuality]=useState(false);
  const pinSet=useMemo(()=>new Set(pins),[pins]);
  const subset=useMemo(()=>rows.filter(r=>(!book||pinSet.has(r.t))&&(!quality||((r.cash??-1)>=0.8&&(r.roce??-1)>=18))&&
    (!gate||(Math.abs(distance(r.px,gate==='50'?r.ema50:r.ema200)??Infinity)<=2))&&[r.t,r.name,r.industry].join(' ').toLowerCase().includes(q.trim().toLowerCase())),[rows,book,pinSet,quality,gate,q]);
  const visible=subset.filter(r=>!mode||focusOf(r)===modes[mode]);
  const columns:[string,(r:ReviewRow)=>number|null|undefined,string][]=
    view==='Trend'?[['Price',r=>r.px,''],['Day',r=>r.chg,'%'],['1 month',r=>r.month,'%'],['vs EMA50',r=>distance(r.px,r.ema50),'%'],['vs EMA200',r=>distance(r.px,r.ema200),'%'],['RS',r=>r.rs,'']]:
    view==='Business'?[['Sales YoY',r=>r.sales,'%'],['EPS YoY',r=>r.eps,'%'],['CFO/PAT 3Y',r=>r.cash,'×'],['ROCE',r=>r.roce,'%'],['D/E',r=>r.debt,'×'],['P/E',r=>r.pe,'×']]:
    metrics.map((k,i)=>[['Buy score','Business','RS','Volume','Forensic'][i],r=>r[k],'']);
  const sort=columns.find(c=>c[0]===order);
  if(sort)visible.sort((a,b)=>{
    const x=sort[1](a),y=sort[1](b);
    return x==null?(y==null?0:1):y==null?-1:asc?x-y:y-x;
  });
  const present=(v:number|null|undefined,unit:string)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString(market==='IN'?'en-IN':'en-US',{maximumFractionDigits:2})+unit;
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
    <div>{stamp || 'Price time unavailable'} · {visible.length} matches</div>
    <div className="rd-line" style={{marginTop:10}}>
      {['Scores','Trend','Business'].map(x=><button key={x} aria-pressed={x===view} onClick={()=>{setView(x);setOrder('')}}>{x}</button>)}
      <select aria-label="Additional check" value={gate} onChange={e=>setGate(e.target.value)}><option value="">Any EMA</option><option value="50">Within 2% of EMA50</option><option value="200">Within 2% of EMA200</option></select>
      <button aria-pressed={quality} onClick={()=>requireQuality(!quality)}>Cash ≥0.8× &amp; ROCE ≥18%</button>
      <button aria-pressed={book} onClick={()=>onlyPins(!book)}>★ Pinned in screen · {rows.filter(r=>pinSet.has(r.t)).length}</button>
      <a href={'/bets?market='+market+'&pinned=1'}>Pinned in Bets ↗</a></div>
    {error&&<p role="alert">Pins could not be saved in this browser.</p>}
    <div className="rd-tabs">{modes.map((label,i)=><button key={label} aria-pressed={i===mode} onClick={()=>{setMode(i);setLimit(40)}}>{label}<b>{i?subset.filter(r=>focusOf(r)===label).length:subset.length}</b></button>)}</div>
    <div className="rd-line"><input autoFocus aria-label="Search current screen" placeholder="Ticker, company or industry" value={q} onChange={e=>{setQ(e.target.value);setLimit(40)}}/>
    <select aria-label="Order by" value={order} onChange={e=>{setOrder(e.target.value);ascending(false)}}><option value="">Table order</option>{columns.map(([k])=><option key={k} value={k}>{k}</option>)}</select>
    {order&&<button onClick={()=>ascending(!asc)}>{asc?'Ascending ↑':'Descending ↓'}</button>}
    <button onClick={()=>{setMode(0);setGate('');setQ('');setOrder('');onlyPins(false);requireQuality(false);setLimit(40)}}>Reset</button></div>
    <p style={{marginTop:10}}>{notes[mode]}</p>
    <div className="rd-body"><table><thead><tr>{['Company','Review',...columns.map(c=>c[0]),'Research'].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{visible.slice(0,limit).map(r=><tr key={r.t}><td><button aria-label={'Pin '+r.t} aria-pressed={pinSet.has(r.t)} onClick={()=>pin(r.t)}>{pinSet.has(r.t)?'★':'☆'}</button> <button onClick={()=>pick(r.t)}>{r.t}</button><small>{r.name} · {r.industry}</small></td>
      <td style={{color:r.danger?'#ad351e':focusOf(r)==='Aligned'?'#047455':'#475969'}}>{focusOf(r)}</td>
      {columns.map(([k,get,unit])=><td key={k}>{present(get(r),unit)}{k==='Volume'&&r.volumeDate&&<small>{r.volumeDate}</small>}</td>)}
      <td><a href={`/bets?market=${market}&symbol=${encodeURIComponent(r.t)}`}>Bets ↗</a></td></tr>)}</tbody></table>
      {!visible.length&&<p role="status">No matches in this screen. Change the search or review group.</p>}</div>
    {visible.length>limit&&<button onClick={()=>setLimit(n=>n+40)}>Show more · {visible.length-limit} remaining</button>}
  </dialog>;
}
