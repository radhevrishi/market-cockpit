'use client';
import {useEffect,useState} from 'react';
import {loadSavedValuations} from '@/lib/valuation-calculators';
import {listAutoValuations} from '@/lib/auto-valuation-store';
import {valuationsFor,valuationMarketKey,valuationUpside} from '@/lib/valuation-records';
import NavLink from '@/components/NavLink';
export default function SavedCompanyValuations({market,ticker,price}:{market:'IN'|'US';ticker:string;price?:number|null}){
 const [open,setOpen]=useState(false),[version,setVersion]=useState(0);
 useEffect(()=>{if(!open)return;const refresh=()=>setVersion(v=>v+1);for(const e of ['storage','mc:valuations-updated','mc:auto-val:updated','mc:vault:restored'])window.addEventListener(e,refresh);return()=>{for(const e of ['storage','mc:valuations-updated','mc:auto-val:updated','mc:vault:restored'])window.removeEventListener(e,refresh)}},[open]);
 const saved=open?valuationsFor(loadSavedValuations(),market,ticker):[];
 const reports=open&&market==='IN'?listAutoValuations().filter(v=>valuationMarketKey('IN',v.ticker)===valuationMarketKey('IN',ticker)):[];
 const fmt=(v:number|null|undefined,currency:string)=>typeof v==='number'&&Number.isFinite(v)?currency+v.toLocaleString('en-US',{maximumFractionDigits:2}):'—';
 return <section style={{border:'1px solid var(--mc-border-1)',borderRadius:8,padding:8}}>
 <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} style={{background:'transparent',color:'inherit',border:0,fontWeight:800,padding:0,cursor:'pointer'}}>{open?'▾':'▸'} Saved valuation scenarios</button>
 {open&&<div data-valuation-version={version}>
 <p style={{fontSize:12,opacity:.8}}>Your existing calculator records; frozen assumptions, not a new price target. Upside uses this company card's price if available.</p>
 {!saved.length&&!reports.length&&<p>No saved valuation for this listing.</p>}
 {saved.map(e=>{const upside=valuationUpside(e.fairValue,price);return <div key={e.v.id} style={{borderTop:'1px solid var(--mc-border-1)',padding:'6px 0',fontSize:13}}><b>{e.v.calcKind} · {e.v.savedAt?.slice(0,10)}</b> · base {fmt(e.fairValue,e.currency)} · at card price {upside===null?'—':upside.toFixed(1)+'%'}<div>{e.v.baseSummary}</div>{e.v.notes&&<small>{e.v.notes}</small>}</div>})}
 {reports.map(v=><div key={v.ticker} style={{borderTop:'1px solid var(--mc-border-1)',padding:'6px 0',fontSize:13}}><b>Saved document valuation · {v.savedAt?.slice(0,10)} · {v.forwardYear??'year unknown'}</b><div>{v.recommendation} (saved assessment, not refreshed)</div>{v.rationale?.slice(0,3).map((s,i)=><div key={i}>{s}</div>)}</div>)}
 <NavLink href="/valuation" style={{fontSize:12}}>Open existing valuation calculators and saved reports</NavLink>
 </div>}
 </section>;
}
