'use client';
import { GradeKey } from '@/components/GradeKey';
import {useEffect,useState} from 'react';
import type {Outcome} from '@/lib/command-center/score-history';
import PROOF from '@/data/buy-score-proof.json';
type ProofRow={dates:number;link:number;linkRange:number[];topFifth:number;topFifthBeat:number;grades:Record<string,{n:number;ex:number;beat:number}>};
const sgn=(v:number)=>(v>0?'+':'')+v.toFixed(1);
/** zzz1434 — the replay on past dates, with companies that were not used to choose the weights (scripts/screen-proof/score.ts). */
function PastTest({market}:{market:'US'|'IN'}){
 const now=PROOF.now as unknown as Record<string,ProofRow>,old=PROOF.other as unknown as Record<string,ProofRow>;
 const a=now[market+'60'],b=old[market+'60'];
 const clear=a.linkRange[0]>0;
 return <section aria-label="Test on past dates"><h3>Test on past dates: new score against the old one</h3>
 <p>{PROOF.companies[market]} {market==='IN'?'Indian':'US'} small and mid caps that were not used to choose the weights, {a.dates} dates between {PROOF.from} and {PROOF.to}, held 60 sessions. Points better or worse than the average company of the same day, before costs.</p>
 <table className="mc-cc-tbl"><thead><tr>{['Grade','New: cases','New: vs average','New: beat the middle','Old: cases','Old: vs average','Old: beat the middle'].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{['A','B','C','D'].map(g=>{const x=a.grades[g],y=b.grades[g];return <tr key={g}><td>{g}</td><td>{x?.n.toLocaleString()??'—'}</td><td>{x?sgn(x.ex):'—'}</td><td>{x?x.beat+'%':'—'}</td><td>{y?.n.toLocaleString()??'—'}</td><td>{y?sgn(y.ex):'—'}</td><td>{y?y.beat+'%':'—'}</td></tr>;})}</tbody></table>
 <p><b>{clear?'Higher grades did better here, but only by a small tilt. It is not a forecast.':(a.grades.A?.ex??0)<=0?'High grades did NOT do better in this market. Use the score as a checklist only.':'The link is weak and may be chance.'}</b> Rank link {a.link.toFixed(3)} (likely range {a.linkRange[0].toFixed(3)} to {a.linkRange[1].toFixed(3)}; 0 = none, 1 = perfect); old score {b.link.toFixed(3)}. Only companies that still trade today could be tested, so real results would be somewhat worse.</p></section>;
}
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
 <p className="dim">The score was rebuilt on 22 Dec 2026, so this record starts again; the days of the old score are kept but not mixed in. One record a session, taken after the close. Reference close-to-close price returns (not executable trade returns; excludes dividends, fees and slippage). 180 calendar-day report window. Each score is a stock-day observation; overlapping horizons are not independent.</p>
 <GradeKey page="buy-score" />
 <PastTest market={market}/>
 <h3>Record since the new score went live</h3>
 {err?<p role="alert">{err}</p>:!r?<p role="status">Reading archive…</p>:!r.capturedDays?<p>No recorded sessions yet. Collection starts with eligible future screener builds; no historical scores are fabricated.</p>:<>
 <p>{r.from} – {r.to} · {r.capturedDays}/{r.expectedDays} captured sessions · {r.scoredObservations.toLocaleString()}/{r.universeObservations.toLocaleString()} stock-day scores available. Missing or delisted observations remain in the matured denominator; unknown returns are not treated as zero.</p>
 <p style={{fontWeight:700}}>{verdictOf(r.outcomes)}</p>
 <table className="mc-cc-tbl"><thead><tr>{['Grade','Sessions','Matured','Known','Missing','Pending','Mean','Median','Positive','Vs same-day middle','Beat it'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{r.outcomes.map(o=><tr key={o.grade+o.horizon}><td>{o.grade}</td><td>{o.horizon}</td><td>{o.matured}</td><td>{o.known}</td><td>{o.missing}</td><td>{o.pending}</td><td>{pct(o.mean)}</td><td>{pct(o.median)}</td><td>{pct(o.winRate)}</td><td style={{fontWeight:700}}>{o.excess==null?'—':(o.excess>0?'+':'')+o.excess.toFixed(1)+' pts'}</td><td>{pct(o.beat)}</td></tr>)}</tbody></table>
 <p>Mean, median and positive-rate use known outcomes only. Missing daily observations are not replaced with the next available quote; results can still suffer from missing-data selection bias. Delisting proceeds and ticker changes are not reconstructed.</p></>}
 </section></div>}</>;
}
