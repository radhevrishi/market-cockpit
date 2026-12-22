'use client';
import {useEffect,useState} from 'react';
import type {Outcome} from '@/lib/command-center/score-history';
type Report={from:string|null;to:string|null;asOf:string;capturedDays:number;expectedDays:number;universeObservations:number;scoredObservations:number;outcomes:Outcome[]};
/** One plain sentence: does a higher grade do better so far? 'Vs same-day middle' takes the market's own move out. */
function verdictOf(o:Outcome[]):string{
 const at=(g:string)=>o.find(x=>x.grade===g&&x.horizon===20&&x.days>=20)??null;
 const a=at('A')??at('B'),d=at('D');
 if(!a||!d||a.excess==null||d.excess==null){const n=Math.max(0,...o.filter(x=>x.horizon===5).map(x=>x.days));return `Too early to judge: ${n} signal day${n===1?'':'s'} have a 5-session result so far. The score is a checklist of published rules, not a proven forecast.`;}
 const gap=a.excess-d.excess;
 return gap>1?`So far grade ${a.grade} did better than grade D by ${gap.toFixed(1)} points over 20 sessions.`:gap<-1?`So far grade ${a.grade} did WORSE than grade D by ${(-gap).toFixed(1)} points over 20 sessions.`:`So far there is no real difference between grade ${a.grade} and grade D over 20 sessions.`;
}
export default function ScoreHistory({market}:{market:'US'|'IN'}){
 const [open,setOpen]=useState(false);
 const [report,setReport]=useState<{market:'US'|'IN';value:Report}|null>(null);
 const [err,setErr]=useState('');
 useEffect(()=>{
  if(!open)return;
  const ctl=new AbortController();setErr('');setReport(null);
  fetch('/api/v1/command-center/score-history?market='+market,{signal:ctl.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'Archive unavailable');if(!ctl.signal.aborted)setReport({market,value:j});}).catch(e=>{if(!ctl.signal.aborted)setErr(String(e.message||e))});
  return()=>ctl.abort();
 },[market,open]);
 useEffect(()=>{if(!open)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[open]);
 const r=report?.market===market?report.value:null;
 const pct=(v:number|null)=>v===null?'—':v.toFixed(1)+'%';
 return <><button type="button" className="mc-cc-btn" onClick={()=>setOpen(true)}>Score track record</button>{open&&<div role="dialog" aria-modal="true" aria-label="Buy-score track record" style={{position:'fixed',inset:0,zIndex:9999,background:'#111827dd',display:'flex',justifyContent:'center',alignItems:'center',padding:20}}>
 <section style={{width:'min(980px,100%)',maxHeight:'90vh',overflow:'auto',background:'var(--mc-bg-0)',color:'var(--mc-text-0)',padding:20,borderRadius:10}}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h2>Buy-score forward outcomes · {market}</h2><button autoFocus type="button" className="mc-cc-btn" onClick={()=>setOpen(false)}>Close</button></div>
 <p>One record a session, taken after the close. Reference close-to-close price returns (not executable trade returns; excludes dividends, fees and slippage). 180 calendar-day report window. Each score is a stock-day observation; overlapping horizons are not independent.</p>
 {err?<p role="alert">{err}</p>:!r?<p role="status">Reading archive…</p>:!r.capturedDays?<p>No recorded sessions yet. Collection starts with eligible future screener builds; no historical scores are fabricated.</p>:<>
 <p>{r.from} – {r.to} · {r.capturedDays}/{r.expectedDays} captured sessions · {r.scoredObservations.toLocaleString()}/{r.universeObservations.toLocaleString()} stock-day scores available. Missing or delisted observations remain in the matured denominator; unknown returns are not treated as zero.</p>
 <p style={{fontWeight:700}}>{verdictOf(r.outcomes)}</p>
 <table className="mc-cc-tbl"><thead><tr>{['Grade','Sessions','Matured','Known','Missing','Pending','Mean','Median','Positive','Vs same-day middle','Beat it'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{r.outcomes.map(o=><tr key={o.grade+o.horizon}><td>{o.grade}</td><td>{o.horizon}</td><td>{o.matured}</td><td>{o.known}</td><td>{o.missing}</td><td>{o.pending}</td><td>{pct(o.mean)}</td><td>{pct(o.median)}</td><td>{pct(o.winRate)}</td><td style={{fontWeight:700}}>{o.excess==null?'—':(o.excess>0?'+':'')+o.excess.toFixed(1)+' pts'}</td><td>{pct(o.beat)}</td></tr>)}</tbody></table>
 <p>Mean, median and positive-rate use known outcomes only. Missing daily observations are not replaced with the next available quote; results can still suffer from missing-data selection bias. Delisting proceeds and ticker changes are not reconstructed.</p></>}
 </section></div>}</>;
}
