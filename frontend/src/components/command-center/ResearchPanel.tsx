'use client';
import {useEffect,useMemo,useState} from 'react';
import {monthlySeasonality} from '@/lib/command-center/analytics';
import {compareExitRules} from '@/lib/command-center/exit-lab';
import {periodDate,quarterGrowth,type QuarterPoint} from '@/lib/command-center/earnings-growth';
import {lastCompletedSession,isTradingDay,marketDate} from '@/lib/exchange-calendar';
import {archiveTicker} from '@/lib/research-archive';
type SymbolRef={t:string;m:'US'|'IN';x?:'NSE'|'BSE'};
type Candle={date:string;open:number;high:number;low:number;close:number};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const num=(x:unknown)=>finite(x)?x:null;
const pct=(x:number|null)=>x===null?'—':(x>0?'+':'')+x.toFixed(1)+'%';
const today=(m:SymbolRef['m'])=>marketDate(m,new Date());
function candles(raw:any,cut:string,market:SymbolRef['m']):Candle[]{
 const b=raw?.bars;if(!Array.isArray(b?.t))return [];
 const map=new Map<string,Candle>();
 for(let i=0;i<b.t.length;i++){
  const t=b.t[i];if(!finite(t)||(i===b.t.length-1&&raw.provenance?.lastBarFromQuote))continue;
  const dt=new Date(t);if(!Number.isFinite(dt.getTime()))continue;
  const date=dt.toISOString().slice(0,10),open=b.o?.[i],high=b.h?.[i],low=b.l?.[i],close=b.c?.[i];
  if(date>cut||!isTradingDay(market,date)||![open,high,low,close].every(v=>finite(v)&&v>0)||low>Math.min(open,close)||high<Math.max(open,close))continue;
  map.set(date,{date,open,high,low,close});
 }
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export default function ResearchPanel({symbol,estimatedDays}:{symbol:SymbolRef;estimatedDays?:number|null}){
 const [view,setView]=useState<'earnings'|'seasonality'|'replay'|'exit-lab'|null>(null);
 return <><div className="mc-cc-plan" aria-label="Research tools">{(['earnings','seasonality','replay','exit-lab'] as const).map(v=><button key={v} type="button" className="mc-cc-btn" onClick={()=>setView(v)}>{v==='earnings'?'Quarterly earnings':v==='seasonality'?'Seasonality':v==='exit-lab'?'Exit Rule Lab':'Bar replay'}</button>)}</div>
 {view&&<ResearchDialog key={view+symbol.m+symbol.t+(symbol.x||'')} view={view} symbol={symbol} estimatedDays={estimatedDays} close={()=>setView(null)}/>}</>;
}
function ResearchDialog({symbol,view,estimatedDays,close}:{symbol:SymbolRef;view:'earnings'|'seasonality'|'replay'|'exit-lab';estimatedDays?:number|null;close:()=>void}){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[cursor,setCursor]=useState(59);
 const cut=today(symbol.m),barCut=lastCompletedSession(symbol.m,new Date());
 useEffect(()=>{
  const ctrl=new AbortController();let alive=true;
  const t=encodeURIComponent(symbol.t);
  const url=view==='earnings'?(symbol.m==='US'?'/api/earnings/history?ticker='+t+'&quarters=12':'/api/earnings/india-screener?ticker='+t+'&stored=1'):'/api/v1/chart/'+t+'?market='+symbol.m+'&interval=1d&range=10y&basis=price'+(symbol.x?'&exchange='+symbol.x:'');
  fetch(url,{signal:ctrl.signal}).then(async r=>{const j=await r.json();if(!r.ok||j.ok===false)throw Error(j.error||'Data unavailable');if(view!=='earnings'&&(!j.ok||j.market!==symbol.m||archiveTicker(j.ticker)!==archiveTicker(symbol.t)||j.interval!=='1d'||j.basis!=='price'||(j.requestedExchange??null)!==(symbol.m==='IN'?symbol.x??null:null)))throw Error('Historical chart listing mismatch');if(alive)setData(j);}).catch(e=>{if(alive&&!ctrl.signal.aborted)setError(String(e.message||e));});
  return()=>{alive=false;ctrl.abort()};
 },[symbol.t,symbol.m,symbol.x,view]);
 useEffect(()=>{const on=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',on);return()=>window.removeEventListener('keydown',on)},[close]);
 const bars=useMemo(()=>candles(data,barCut,symbol.m),[data,barCut,symbol.m]);
 const quarters=useMemo(()=>{
  const raw=symbol.m==='IN'?data?.quarterly:data?.quarters;
  const points:QuarterPoint[]=[];
  if(Array.isArray(raw))for(const r of raw){const d=periodDate(symbol.m==='IN'?r.period:r.date);if(d)points.push({date:d,revenue:num(symbol.m==='IN'?r.sales:r.revenue),eps:num(r.eps)});}
  return quarterGrowth(points,cut);
 },[data,symbol.m,cut]);
 const months=useMemo(()=>monthlySeasonality(bars,cut),[bars,cut]);
 const pos=Math.min(cursor,bars.length-1),visible=bars.slice(Math.max(0,pos-79),pos+1);
 return <div role="dialog" aria-modal="true" aria-label={symbol.t+' '+view} style={{position:'fixed',inset:0,zIndex:9999,background:'#111827ee',color:'#f9fafb',display:'flex',justifyContent:'center',alignItems:'center',padding:20}}>
  <section style={{width:'min(900px,100%)',maxHeight:'90vh',overflow:'auto',background:'#182232',padding:20,borderRadius:10}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h2>{symbol.t} · {view==='earnings'?'Quarterly growth':view==='seasonality'?'Seasonality':view==='exit-lab'?'Exit Rule Lab':'Historical replay'}</h2><button type="button" autoFocus onClick={close}>Close ✕</button></div>
   {error?<p role="alert">{error}</p>:!data?<p role="status">Loading {view}…</p>:view==='earnings'?<>
    <p>Latest eight available fiscal quarters. YoY growth compares the same quarter a year earlier; nonpositive bases are not comparable. {estimatedDays!=null?'Next results estimate: '+(estimatedDays<=0?'due now':estimatedDays+' days')+' (not confirmed).':'Next results date unavailable.'}</p>
    <QuarterGrowthBars quarters={quarters}/>
    <table style={{width:'100%',textAlign:'right',borderCollapse:'collapse',fontVariantNumeric:'tabular-nums'}}><thead><tr><th>Fiscal end</th><th>Revenue YoY</th><th>EPS YoY</th><th>EPS</th></tr></thead><tbody>{quarters.map(q=><tr key={q.date}><td>{q.date}</td><td>{pct(q.revenueYoY)}</td><td>{pct(q.epsYoY)}</td><td>{q.eps?.toFixed(2)??'—'}</td></tr>)}</tbody></table>
    {!quarters.length&&<p>No comparable quarterly data.</p>}<p>Coverage: {quarters.length}/8 quarters. Source: existing {symbol.m==='IN'?'India filings / screener':'US earnings / EDGAR'} endpoint. Historical EPS may not be consistently adjusted for splits.</p>
   </>:!bars.length?<p>No completed daily bars available.</p>:view==='seasonality'?<>
    <p>Split-adjusted price returns, not total returns. Current month excluded. Adjacent months with available closes only; data gaps can affect estimates.</p>
    <table style={{width:'100%',textAlign:'right'}}><thead><tr><th>Month</th><th>Samples</th><th>Mean</th><th>Median</th><th>Positive</th></tr></thead><tbody>{months.map(m=><tr key={m.month}><td>{new Date(Date.UTC(2020,m.month-1,1)).toLocaleString('en',{month:'short',timeZone:'UTC'})}</td><td>{m.samples}</td><td>{pct(m.mean)}</td><td>{pct(m.median)}</td><td>{pct(m.winRate)}</td></tr>)}</tbody></table>
   </>:view==='exit-lab'?<ExitLab bars={bars}/>:<>
    <p>Daily candle replay · {bars[pos]?.date}. Only revealed candles are plotted; axes rescale from those candles alone.</p>
    <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}><button type="button" disabled={pos<=0} onClick={()=>setCursor(Math.max(0,pos-1))}>Previous bar</button><button type="button" disabled={pos>=bars.length-1} onClick={()=>setCursor(pos+1)}>Next bar</button><button type="button" onClick={()=>setCursor(59)}>Restart</button><label>Start / seek date <input type="date" onChange={e=>{const i=bars.findIndex(b=>b.date>=e.target.value);if(i>=0)setCursor(i)}}/></label></div>
    <ReplayChart bars={visible}/>
    <p>Training only: modern split-adjusted historical series, not a reconstruction of historical fundamentals or market membership.</p>
   </>}
  </section></div>;
}
function QuarterGrowthBars({quarters}:{quarters:ReturnType<typeof quarterGrowth>}){
 if(!quarters.length)return null;
 const max=Math.max(10,...quarters.flatMap(q=>[q.revenueYoY,q.epsYoY]).filter((v):v is number=>v!==null).map(Math.abs));
 return <div role="region" aria-label="Quarterly revenue and EPS growth bars" style={{margin:'12px 0 18px',overflowX:'auto'}}>
 <div style={{minWidth:380,display:'grid',gap:9}}><div style={{display:'grid',gridTemplateColumns:'100px 1fr 1fr',gap:14,fontWeight:700,fontSize:13}}><span>Fiscal quarter</span><span>Revenue growth</span><span>EPS growth</span></div>
 {quarters.map(q=><div key={q.date} style={{display:'grid',gridTemplateColumns:'100px 1fr 1fr',gap:14,alignItems:'center',fontSize:12}}><span>{q.date}</span>{[q.revenueYoY,q.epsYoY].map((v,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'minmax(50px,1fr) 64px',gap:6,alignItems:'center'}}><div style={{height:15,position:'relative',background:'var(--mc-bg-2,#334155)',borderRadius:3}}><span style={{position:'absolute',height:'100%',left:'50%',borderLeft:'1px solid #94a3b8'}}/>{v!==null&&<span style={{position:'absolute',height:'100%',left:(v>=0?50:50-Math.abs(v)/max*50)+'%',width:Math.abs(v)/max*50+'%',background:v>=0?'#34d399':'#f87171',borderRadius:2}}/>}</div><span style={{textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{pct(v)}</span></div>)}</div>)}
 <small style={{opacity:.8}}>Shared scale ±{max.toFixed(1)}%; centre = zero. Missing or noncomparable quarters remain blank.</small></div></div>;
}
function ReplayChart({bars}:{bars:Candle[]}){
 if(!bars.length)return null;
 const lo=Math.min(...bars.map(b=>b.low)),hi=Math.max(...bars.map(b=>b.high)),range=hi-lo||hi*.01||1;
 const y=(v:number)=>20+(hi-v)/range*280,step=740/bars.length;
 return <svg viewBox="0 0 840 340" role="img" aria-label="Revealed historical candles" style={{width:'100%',marginTop:12}}>{[0,1,2,3,4].map(i=>{const p=hi-range*i/4;return <g key={i}><line x1="20" x2="760" y1={y(p)} y2={y(p)} stroke="#475569"/><text x="765" y={y(p)+4} fontSize="12" fill="currentColor">{p.toFixed(2)}</text></g>})}{bars.map((b,i)=>{const x=20+(i+.5)*step,c=b.close>=b.open?'#34d399':'#f87171';return <g key={b.date}><title>{b.date+' O '+b.open+' H '+b.high+' L '+b.low+' C '+b.close}</title><line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={c}/><rect x={x-step*.3} width={step*.6} y={Math.min(y(b.open),y(b.close))} height={Math.max(1,Math.abs(y(b.open)-y(b.close)))} fill={c}/></g>})}<text x="20" y="325" fontSize="12" fill="currentColor">{bars[0].date}</text><text x="760" y="325" textAnchor="end" fontSize="12" fill="currentColor">{bars[bars.length-1].date}</text></svg>;
}

function ExitLab({bars}:{bars:Candle[]}){
 const [cost,setCost]=useState(10),[start,setStart]=useState('');
 const report=useMemo(()=>compareExitRules(bars,cost,start||undefined),[bars,cost,start]);
 return <>
 <p>Compare holding the stock against confirmed 50DMA and 200DMA exit and re-entry rules. Every rule starts invested on the same date after 200 warmup sessions; decisions at close execute at the next open.</p>
 <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
 <label>Start date <input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
 <label>Cost per buy or sell <select value={cost} onChange={e=>setCost(Number(e.target.value))}>{[0,10,25,50,100].map(n=><option key={n} value={n}>{n} bps</option>)}</select></label>
 </div>
 {!report?<p>Insufficient valid history: at least 200 warmup bars and 20 evaluation bars are required.</p>:<>
 <p>{report.from} to {report.to} · {report.sessions} sessions · {report.costBps} bps per side</p>
 <div style={{overflowX:'auto'}}><table style={{width:'100%',textAlign:'right',borderCollapse:'collapse'}}><thead><tr>{['Rule','Return','CAGR','Drawdown','Exits','Re-entry','Whipsaws','Exposure'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{report.results.map(r=><tr key={r.rule?r.rule.ma+':'+r.rule.confirm:'hold'}><td>{r.rule?r.rule.ma+'DMA · '+r.rule.confirm+' closes':'Buy and hold'}</td><td>{pct(r.returnPct)}</td><td>{pct(r.cagr)}</td><td>{pct(-r.maxDrawdownPct)}</td><td>{r.exits}</td><td>{r.reentries}</td><td>{r.whipsaws}</td><td>{pct(r.exposurePct)}</td></tr>)}</tbody></table></div>
 <small>Whipsaw = re-entry within 20 sessions after an exit. Drawdown uses daily opens and closes, not intraday extremes. Cash earns zero. Excludes dividends, taxes and unavailable-session gap checks. Single surviving symbol study, not a portfolio backtest; no claim of optimal rules.</small>
 </>}
 </>;
}
