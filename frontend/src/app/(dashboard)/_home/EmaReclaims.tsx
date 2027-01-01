'use client';
import {useEffect,useState} from 'react';
import {sessionCloseUtc} from '@/lib/exchange-calendar';
import NavLink from '@/components/NavLink';
import type {ReclaimMarket,ReclaimRow} from '@/lib/home-ema-reclaims-server';

type Market='IN'|'US';
type Scope=Market|'BOTH';
type Feed={ok:boolean;at:string;markets:Partial<Record<Market,ReclaimMarket>>};
type Props={scope:Scope;owned:(market:Market,ticker:string)=>boolean};
const markets=['IN','US'] as const;
const date=(day:string)=>new Date(day+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const time=(at:string,m:Market)=>new Date(at).toLocaleTimeString('en-GB',{timeZone:m==='IN'?'Asia/Kolkata':'America/New_York',hour:'2-digit',minute:'2-digit'})+(m==='IN'?' IST':' ET');
function price(m:Market,x:number){
 return (m==='IN'?'₹':'$')+x.toLocaleString(m==='IN'?'en-IN':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

function Match({m,row:r,held,live}:{m:Market;row:ReclaimRow;held:boolean;live:boolean}){
 const money=(x:number)=>price(m,x);
 return <li>
  <div className="er-row">
   <NavLink href={'/command-center?symbol='+encodeURIComponent(r.t)+'&market='+m} title={r.n}>{r.t} <svg aria-hidden="true" width="11" height="11" viewBox="0 0 16 16"><path d="M3 13 13 3M5 3h8v8" stroke="currentColor" fill="none" strokeWidth="1.7"/></svg></NavLink>
   {held&&<span className="er-held">Held</span>}
   <span>Stage {r.stage}</span>
   <strong>{money(r.px)} <span className="er-pos">+{r.chg.toFixed(1)}%</span></strong>
  </div>
  <div className="er-row">
   <b className="er-pos">Reclaimed {r.lines.map(n=>n+' EMA').join(' + ')}</b>
   <span>Low {money(r.low)}</span>
   <span>DCR {r.dcr.toFixed(1)}%</span>
   {live&&<span>{time(r.asOf,m)}</span>}
  </div>
  <details>
   <summary>Check levels</summary>
   <div>{r.n} · High {money(r.high)} · {live?'Last':'Close'} {money(r.px)}</div>
   {([50,200] as const).map(n=><div key={n}>{n} EMA · previous {money(n===50?r.prior50:r.prior200)} → {live?'now':'close'} {money(n===50?r.ema50:r.ema200)}{r.lines.includes(n)?' · reclaimed':''}</div>)}
  </details>
 </li>;
}

function Side({side:s,m,owned}:{side?:ReclaimMarket;m:Market;owned:Props['owned']}){
 const [all,expand]=useState(false);
 if(!s||s.status==='unavailable')return <div>{m} · Data unavailable. Retrying automatically.</div>;
 const live=s.mode==='live';
 const ready=s.status==='ready';
 const rows=s.status==='waiting'?[]:s.rows;
 return <div data-market={m}>
  <div className="er-row">
   <b>{m} · {date(s.session)}</b>
   {s.status==='waiting'?<span>Waiting for {live?'current quotes':'the closing scan'}</span>:<>
    <b className={live?'er-warn':rows.length?'er-pos':''}>{live?'Provisional':'Confirmed'} · {rows.length}</b>
    <span>{s.checked.toLocaleString('en-US')}/{s.eligible.toLocaleString('en-US')} {live?'candidates':'strong closes'} checked</span>
    {s.checkedAt&&<span>Checked {time(s.checkedAt,m)}</span>}
   </>}
  </div>
  {s.status==='partial'&&<div className="er-warn">Partial coverage · missing prices or history</div>}
  {ready&&!rows.length&&<div>No qualifying reclaim {live?'so far':'at the close'}.</div>}
  {!!rows.length&&<ul>{rows.slice(0,all?undefined:3).map(r=><Match key={r.t} m={m} row={r} held={owned(m,r.t)} live={live}/>)}</ul>}
  {rows.length>3&&<button type="button" aria-expanded={all} onClick={()=>expand(!all)}>{all?'Show fewer':'Show all '+rows.length}</button>}
 </div>
}

export default function EmaReclaims({scope,owned}:Props){
 const [state,set]=useState<{scope:Scope;feed:Feed|null}>();
 useEffect(()=>{
  let active=true,reading=false;
  let bell:ReturnType<typeof setTimeout>|undefined;
  function reset(){
   if(!active)return;
   set(undefined);
   void refresh();
  }
  const ctrl=new AbortController();
  async function refresh(){
   if(reading||document.hidden)return;
   reading=true;
   try{
    const r=await fetch('/api/v1/home/ema-reclaims?market='+scope,{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)])});
    const feed:Feed=r.ok?await r.json():null;
    if(active){
     clearTimeout(bell);
     set({scope,feed:feed?.ok&&feed.markets?feed:null});
     // Expire live rows at the exchange's closing bell even before the next
     // scheduled refresh. Use the server clock if the device time is wrong.
     const closes=Object.values(feed?.markets??{}).flatMap(s=>{
      const close=s?.mode==='live'?sessionCloseUtc(s.market,s.session):null;
      return close?[close-Date.parse(feed.at)]:[];
     }).filter(ms=>ms>0);
     if(closes.length)bell=setTimeout(reset,Math.min(...closes));
    }
   }catch{if(active)set({scope,feed:null})}
   finally{reading=false}
  }
  void refresh();
  const timer=setInterval(refresh,45000);
  document.addEventListener('visibilitychange',reset);
  window.addEventListener('focus',refresh);
  return ()=>{active=false;ctrl.abort();clearInterval(timer);clearTimeout(bell);document.removeEventListener('visibilitychange',reset);window.removeEventListener('focus',refresh)};
 },[scope]);
 const visible=markets.filter(m=>scope==='BOTH'||scope===m);
 const feed=state?.scope===scope?state.feed:undefined;
 const names=visible.flatMap(m=>{
  const s=feed?.markets[m];
  return s&&(s.status==='ready'||s.status==='partial')?s.rows.map(r=>m+' '+r.t+' '+r.lines.join(' and ')+' EMA '+(s.mode==='live'?'provisional':'confirmed')):[];
 });
 return <section id="home-ema-reclaims" aria-label="EMA reclaim alerts" className="er-home" data-active={names.length>0}>
  <style>{styles}</style>
  <div className="er-row">
   <h2>EMA reclaim alerts {names.length>0&&<span className="er-pos">· {names.length}</span>}</h2>
   <span>Strong closes · Stage 2 / 2A · above 200 EMA</span>
  </div>
  <div className="er-announce" role="status" aria-atomic="true">{names.join(', ')}</div>
  {feed===undefined?'Checking both EMA levels…':!feed?'Market data unavailable. Retrying automatically.':
   <div className="er-markets">{visible.map(m=><Side key={m+feed.markets[m]?.session} side={feed.markets[m]} m={m} owned={owned}/>)}</div>}
  <details><summary>How alerts work</summary>
   <p>Command Center stocks must pass the same Stage 2 or 2A, price and liquidity rules as Strong closes. The gain must be at least 4% and the price must be in the top fifth of the day’s range (DCR above 80%).</p>
   <p>The day’s low must touch or break the previous 50 or 200 EMA. The price must then be back above that line and above the 200 EMA. A stock that reclaims both appears once.</p>
   <p>Home refreshes every 45 seconds while visible. Quotes can be delayed. Provisional matches drop off if conditions change. Only completed daily prices confirm the signal.</p>
  </details>
 </section>;
}
const styles=`
.er-home{display:grid;gap:7px;min-width:0;border:1px solid var(--mc-border-2);border-radius:11px;padding:12px 14px;font-size:13px;font-variant-numeric:tabular-nums;color:var(--mc-text-2);overflow-wrap:anywhere}
.er-home[data-active=true]{border-left:4px solid var(--mc-bullish);background:color-mix(in srgb,var(--mc-bullish) 4%,transparent)}
.er-home .er-row{display:flex;align-items:baseline;gap:3px 12px;flex-wrap:wrap}
.er-home h2{color:var(--mc-text-1);font-size:16px;line-height:1.35;margin:0}
.er-home .er-markets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,390px),1fr));gap:10px 24px}
.er-home ul{padding:0;margin:0;list-style:none;display:block}
.er-home li{display:grid;gap:3px;border-top:1px solid var(--mc-border-2);padding:9px 0}
.er-home .er-row strong{margin-left:auto;color:var(--mc-text-1);font-size:15px}
.er-home .er-pos{color:var(--mc-bullish)}
.er-home .er-warn{color:var(--mc-warn)}
.er-home summary,.er-home button{cursor:pointer;color:var(--mc-text-3)}
.er-home a{color:var(--mc-text-1);font-weight:800;font-size:15px;text-decoration:none}
.er-home a:hover{text-decoration:underline}
.er-home .er-held{color:var(--mc-cyan)}
.er-home button{background:none;border:none;padding:2px 0;font:inherit;font-weight:600}
.er-home p{max-width:85ch;margin:5px 0}
.er-home .er-announce{position:absolute;height:1px;width:1px;overflow:hidden;clip-path:inset(50%)}
`;
