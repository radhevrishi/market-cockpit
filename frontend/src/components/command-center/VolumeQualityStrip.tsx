'use client';
import {useEffect,useMemo,useState} from 'react';
import {lastCompletedSession,isTradingDay} from '@/lib/exchange-calendar';
import {archiveTicker} from '@/lib/research-archive';
import {completedVolumeBars,volumeQuality,archivedEarnings} from '@/lib/command-center/volume-quality';
type SymbolRef={t:string;m:'IN'|'US';x?:'NSE'|'BSE'};
type Load={raw:any;cut:string;dates:string[];archiveStatus:string};
export default function VolumeQualityStrip({symbol}:{symbol:SymbolRef}){
 const [load,setLoad]=useState<Load|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{
  let off=false,ctl:AbortController|null=null,busy=false;
  async function read(){
   if(busy||off)return;
   busy=true;ctl=new AbortController();
   const signal=ctl.signal,cut=lastCompletedSession(symbol.m,new Date()),t=encodeURIComponent(symbol.t);
   try{
    const chart='/api/v1/chart/'+t+'?market='+symbol.m+'&interval=1d&range=2y&basis=price'+(symbol.x?'&exchange='+symbol.x:'');
    const archive='/api/v1/command-center/events?market='+symbol.m+'&ticker='+t;
    const get=async(url:string)=>{const child=new AbortController();const abort=()=>child.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const timeout=setTimeout(abort,25000);try{const r=await fetch(url,{signal:child.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timeout);signal.removeEventListener('abort',abort)}};
    const archiveRead=get(archive).catch(()=>null);
    const price=await get(chart);
    if(off||signal.aborted)return;
    if(!price?.ok||price.market!==symbol.m||archiveTicker(price.ticker)!==archiveTicker(symbol.t)||price.interval!=='1d'||price.basis!=='price'||(symbol.x&&price.requestedExchange!==symbol.x))throw Error('Daily history unavailable or listing mismatch.');
    setLoad({raw:price,cut,dates:[],archiveStatus:'Reading results archive…'});setError('');
    const e=await archiveRead;
    if(off||signal.aborted)return;
    const valid=e?.ok&&e.market===symbol.m&&Array.isArray(e.tickers)&&e.tickers.includes(archiveTicker(symbol.t));
    const dates:string[]=valid?(Array.isArray(e.earningsDates)?e.earningsDates.filter((z:any)=>z.ticker===archiveTicker(symbol.t)&&typeof z.date==='string').map((z:any)=>z.date):archivedEarnings(Array.isArray(e.events)?e.events.filter((z:any)=>archiveTicker(z.ticker)===archiveTicker(symbol.t)):[])):[];
    const status=!valid?'Results archive unavailable':e.unavailable?.length?'Selective results archive · partial sources':'Selective archived filing / results dates';
    setLoad({raw:price,cut,dates,archiveStatus:status});setError('');
   }catch(e){if(!off&&!signal.aborted){setLoad(null);setError(e instanceof Error?e.message:'Volume history unavailable.');}}
   finally{busy=false;}
  }
  void read();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void read()},600000);
  return()=>{off=true;ctl?.abort();clearInterval(timer)};
 },[symbol.m,symbol.t,symbol.x,revision]);
 const report=useMemo(()=>load?volumeQuality(completedVolumeBars(load.raw,load.cut).filter(b=>isTradingDay(symbol.m,b.date)),symbol.m,load.cut,load.dates):null,[load,symbol.m]);
 const score=report?.score??null,hasEvent=report?.parts.some(p=>p.name==='Post-results demand'&&p.points!==null);
 const color=score===null?'inherit':score>=70?'#15803d':score<45?'#dc2626': '#b45309';
 return <section aria-label="Volume quality score" style={{flexShrink:0,border:'1px solid var(--mc-border-1,#cbd5e1)',borderRadius:7,padding:'6px 9px',fontSize:12,lineHeight:1.4}}>
 <div style={{display:'flex',gap:'6px 12px',alignItems:'center',flexWrap:'wrap'}}>
 <b>Volume Score</b><strong style={{color,fontSize:19,fontVariantNumeric:'tabular-nums'}}>{score??'—'}<small style={{fontSize:11}}>/100</small></strong>
 <span style={{fontWeight:600,color}}>{report?.verdict??(error?'Unavailable':'Reading completed sessions…')}</span>
 {report&&score!==null&&<><span>{hasEvent?'Technical + results':'Technical only'} · {report.coverage}% weighted evidence</span><span className="dim">Through {report.asOf}</span></>}
 <button type="button" className="mc-cc-btn" onClick={()=>setRevision(x=>x+1)} title="Refresh completed daily volume evidence">↻</button>
 </div>
 {error&&<div role="status">{error}</div>}
 {report&&score===null&&<div role="status">{report.warnings[0]??'Insufficient completed-session evidence.'}</div>}
 {report&&<details style={{marginTop:3}}><summary style={{cursor:'pointer',fontSize:12}}>Score evidence{report.warnings.length?' · '+report.warnings.length+' checks':''}</summary>
 <div style={{maxHeight:230,overflow:'auto',paddingTop:6}}>
 <div style={{display:'grid',gap:6}}>{report.parts.map(p=><div key={p.name}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><b>{p.name}</b><span>{p.points===null?'Unavailable':p.points+' / '+p.max}</span></div><div style={{height:4,background:'var(--mc-bg-2,#e2e8f0)',borderRadius:3}}>{p.points!==null&&<div style={{width:p.points/p.max*100+'%',height:'100%',background:p.points/p.max>=.65?'#15803d':p.points/p.max<.4?'#dc2626':'#b45309',borderRadius:3}}/>}</div><span className="dim">{p.evidence}</span></div>)}</div>
 {report.warnings.map(w=><div key={w} style={{color:'#b45309',marginTop:4}}>{w}</div>)}
 <p style={{margin:'6px 0'}}>Technical score {report.technical??'—'}/100. {load?.archiveStatus}. When results evidence is unavailable, the 80-point technical subtotal is normalised to 100. Missing technical factors receive neutral points only if minimum evidence coverage is met. Caps can reduce the displayed score.</p>
 <small>V{report.version} · split-adjusted daily OHLCV; completed sessions only. Archived dates may be filing dates, not release timestamps. Volume does not identify buyers. Rule-based score, not yet validated for predictive performance.</small>
 </div></details>}
 </section>;
}
