'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {lastCompletedSession,isTradingDay} from '@/lib/exchange-calendar';
import {readVolumeEvidence,type VolumeSymbol,type VolumeEvidence} from '@/lib/command-center/volume-evidence-loader';
import {completedVolumeBars,volumeQualityWithFreshness} from '@/lib/command-center/volume-quality';
import {chartFetch,sharedChartCache} from '@/lib/chart-load-cache';
import {freshChart} from '@/lib/chart-refresh';
import {fetchJson} from '@/lib/client-fetch';
type SymbolRef=VolumeSymbol;
type Load=VolumeEvidence;
export type VolumeScoreReport=ReturnType<typeof volumeQualityWithFreshness>;
export default function VolumeQualityStrip({symbol,onReport}:{symbol:SymbolRef;onReport?:(symbol:SymbolRef,report:VolumeScoreReport|null)=>void}){
 const dialogRef=useRef<HTMLDialogElement>(null);
 const [load,setLoad]=useState<Load|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{
  let off=false,ctl:AbortController|null=null,busy=false;
  async function read(force=false){
   if(busy||off)return;
   busy=true;ctl=new AbortController();
   const signal=ctl.signal,cut=lastCompletedSession(symbol.m,new Date());
   try{
    const get=async(url:string)=>{
      if(!url.startsWith('/api/v1/chart/')){
       const {data,error}=await fetchJson(url,{signal,timeoutMs:25_000,ttlMs:0});
       if(error)throw Error('Results archive unavailable.');
       return data;
      }
      const cached=force?null:freshChart(sharedChartCache(),url,60_000);
      if(cached)return cached;
      const result=await chartFetch(url,{signal});
      if(!result.ok)throw Error('HTTP '+result.status);
      return result.json();
    };
    await readVolumeEvidence(symbol,cut,get,e=>{setLoad(e);setError('')},()=>!off&&!signal.aborted);
   }catch(e){if(!off&&!signal.aborted){setLoad(null);setError(e instanceof Error?e.message:'Volume history unavailable.');}}
   finally{busy=false;}
  }
  void read(revision>0);
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void read()},600000);
  return()=>{off=true;ctl?.abort();clearInterval(timer)};
 },[symbol.m,symbol.t,symbol.x,revision]);
 const report=useMemo(()=>load?volumeQualityWithFreshness(completedVolumeBars(load.raw,load.cut).filter(b=>isTradingDay(symbol.m,b.date)),symbol.m,load.cut,load.dates):null,[load,symbol.m]);
 useEffect(()=>{if(report||error)onReport?.(symbol,report)},[report,error,onReport,symbol]);
 const score=report?.score??null,hasEvent=report?.parts.some(p=>p.name==='Post-results demand'&&p.points!==null);
 const color=score===null?'inherit':score>=70?'#15803d':score<45?'#dc2626': '#b45309';
 const reason=error||report?.warnings[0]||'Reading completed sessions…';
 return <span style={{display:'inline-flex',flexShrink:0,alignItems:'center',verticalAlign:'middle'}}>
 <button type="button" aria-label="Volume Score details" aria-haspopup="dialog" data-testid="volume-score" title={score===null?reason:report?.verdict+' · through '+report?.asOf+(report?.staleSessions?' · delayed history':'')} onClick={()=>dialogRef.current?.showModal()} style={{display:'inline-flex',alignItems:'center',gap:5,whiteSpace:'nowrap',fontSize:12,lineHeight:1.3,padding:'4px 8px',border:'1px solid var(--mc-border-2,#94a3b8)',borderRadius:5,background:'var(--mc-bg-0,#fff)',color:'var(--mc-text-0,#111827)',cursor:'pointer'}}>
 <b>Volume Score</b><strong style={{color,fontVariantNumeric:'tabular-nums'}}>{score??'—'}/100</strong>{!!report?.staleSessions&&<small style={{color:'#b45309'}}>Delayed</small>}{score===null&&<small>{error||report?'N/A':'Loading'}</small>}
 </button>
 <dialog ref={dialogRef} aria-label="Volume Score evidence" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close()}} style={{boxSizing:'border-box',width:'min(540px,calc(100vw - 32px))',maxHeight:'min(75vh,720px)',overflow:'auto',margin:'auto',padding:18,border:'1px solid var(--mc-border-2,#94a3b8)',borderRadius:10,background:'var(--mc-bg-0,#fff)',color:'var(--mc-text-0,#111827)',fontSize:13,lineHeight:1.5,boxShadow:'0 16px 60px #0005'}}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><h2 style={{fontSize:18,margin:0}}>{symbol.t} · Volume Score</h2><button type="button" autoFocus onClick={()=>dialogRef.current?.close()}>Close ✕</button></div>
 <p style={{margin:'8px 0'}}><strong style={{fontSize:25,color}}>{score??'—'}/100</strong> · {report?.verdict??(error?'Unavailable':'Reading completed sessions…')}</p>
 {score===null?<p role="status">{reason}</p>:<p>{hasEvent?'Technical + results':'Technical only'} · {report?.coverage}% weighted evidence · Through {report?.asOf}</p>}
 <button type="button" onClick={()=>setRevision(x=>x+1)}>Refresh evidence</button>
 {report&&<><div style={{display:'grid',gap:9,marginTop:12}}>{report.parts.map(p=><div key={p.name}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><b>{p.name}</b><span>{p.points===null?'Unavailable':p.points+' / '+p.max}</span></div><div style={{height:5,background:'var(--mc-bg-2,#e2e8f0)',borderRadius:3}}>{p.points!==null&&<div style={{width:p.points/p.max*100+'%',height:'100%',background:p.points/p.max>=.65?'#15803d':p.points/p.max<.4?'#dc2626':'#b45309',borderRadius:3}}/>}</div><span>{p.evidence}</span></div>)}</div>
 {report.warnings.map(w=><p key={w} style={{color:'#b45309'}}>{w}</p>)}
 <p>Technical score {report.technical??'—'}/100. {load?.archiveStatus}. Without results evidence the technical subtotal is normalised to 100. Caps may reduce the score.</p>
 <small>V{report.version} · Completed daily sessions only. Archived dates may be filing dates. Volume does not identify buyers. Rule-based score, not validated predictive performance.</small></>}
 </dialog></span>;
}
