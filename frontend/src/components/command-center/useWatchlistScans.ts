'use client';
import {useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {CC_KEY,cleanLayout,type CcMarket} from '@/lib/command-center/screens';
import {SCREENS_KEY,cleanScreens} from '@/lib/screener/filters';
import {CC_REVIEW_KEY,cleanReviews,reviewId} from '@/lib/command-center/review';
import {readDecisions,subscribeDecisions} from '@/lib/decisions';
import {chartRecord} from '@/lib/command-center/decision-record';
import {buildScanFeed,favoriteKey,parseStars,scanCatalog,type ScanItem} from '@/lib/command-center/watchlist-scans';
import {techRowsKey} from '@/lib/screener/tech-lists';
import {ScanContext} from './ScanContext';
import {readScanSnapshot,readScanSources,type Snapshot,type Extras} from './watchlist-sources';

const markets=['IN','US'] as const;
const ema='mc:cc:both-ema:v1',sales='mc:cc:quarter-sales-20:v1',levelsKey='mc:cc:above-ema-or-ipo:v1';
const keys=new Set([CC_KEY,SCREENS_KEY,CC_REVIEW_KEY,ema,sales,levelsKey,'mc_portfolio_holdings',...markets.flatMap(m=>[favoriteKey(m),techRowsKey(m)])]);
function prefs(){
  let blocked=false;
  const raw=(k:string)=>{try{return localStorage.getItem(k)}catch{blocked=true;return null}};
  const read=(k:string)=>{try{return JSON.parse(raw(k)??'null')}catch{blocked=true;return null}};
  const saved=cleanScreens(read(SCREENS_KEY));
  const favorites=markets.flatMap(m=>{
    const names=new Map(scanCatalog(m,saved).map(x=>[x.id,x.name]));
    return parseStars(raw(favoriteKey(m))).map(id=>({key:m+':'+id,market:m,id,name:names.get(id)??id}));
  });
  return {saved,favorites,layout:cleanLayout(read(CC_KEY)),both:read(ema)===true,sales:read(sales)===true,
    levels:read(levelsKey)===true,reviews:cleanReviews(read(CC_REVIEW_KEY)),decisions:readDecisions(),blocked};
}
type View={items:ScanItem[];errors:string[];asOf:string[];loading:boolean};
type Inputs={key:string;snapshot?:Snapshot;extras?:Extras;error?:string;updating?:boolean;at:Date};
const empty:View={items:[],errors:[],asOf:[],loading:false};
const ttl=180_000;
function useMarket(m:CcMarket,settings:ReturnType<typeof prefs>,choice:string,market:string,cycle:number,retry:number):View{
  const shared=useContext(ScanContext);
  const local=shared?.layout.market===m?shared:null;
  const levels=shared?.useLevels??settings.levels;
  const all=choice==='all';
  const ids=useMemo(()=>{
    if(market!=='ALL'&&market!==m)return [];
    const selected=new Set(choice.split(','));
    const stars=settings.favorites.filter(f=>f.market===m&&(all||choice==='favorites'||selected.has(f.key))).map(f=>f.id);
    return all?[...new Set([...stars,...scanCatalog(m,settings.saved).filter(s=>s.include).map(s=>s.id)])]:stars;
  },[m,choice,all,settings,market]);
  const active=local?.active?.id;
  const sources=JSON.stringify(ids.filter(x=>x!==active));
  const cache=useRef<{snapshot:Snapshot;time:number;retry:number}|undefined>(undefined);
  const [data,setData]=useState<Inputs>();
  const parentRows=local?.rows,parentTime=local?.builtAt;
  const key=JSON.stringify([m,choice,sources,levels,cycle,retry,parentTime,!!local]);
  const enabled=ids.length>0;
  const waiting=local?.waiting;
  useEffect(()=>{
    if(!enabled||waiting)return;
    const stop=new AbortController();
    const signal=stop.signal;
    let preview:ReturnType<typeof setTimeout>|undefined;
    const read=async()=>{
      const at=new Date();
      try{
        const prior=cache.current;
        let snapshot:Snapshot;
        if(parentRows)snapshot={rows:parentRows,builtAt:parentTime??null};
        else if(prior&&prior.retry===retry&&Date.now()-prior.time<ttl)snapshot=prior.snapshot;
        else{
          snapshot=await readScanSnapshot(m,prior?.snapshot,!!retry&&prior?.retry!==retry,signal);
          if(signal.aborted)return;
          cache.current={snapshot,time:Date.now(),retry};
        }
        const requested:string[]=JSON.parse(sources);
        const needLevels=levels&&requested.some(id=>!id.startsWith('support:')&&!id.startsWith('hidden:')&&id!=='early-business-change'&&id!=='ipo-vwap-cross');
        // Independent, local scanners can be read while slower sources finish.
        if(requested.length>1&&!needLevels)preview=setTimeout(()=>{
          if(!signal.aborted)setData({key,snapshot,extras:{warnings:[]},at,updating:true});
        },1100);
        const extras=await readScanSources(m,requested,snapshot,needLevels,AbortSignal.any([signal,AbortSignal.timeout(90_000)]));
        if(!signal.aborted)setData({key,snapshot,extras,at});
      }catch{
        if(!signal.aborted)setData({key,at,error:'Could not refresh the market snapshot or screen inputs.'});
      }finally{clearTimeout(preview)}
    };
    // Collapse rapid changes and Strict Mode remounts before starting a large read.
    const timer=setTimeout(()=>void read(),60);
    return ()=>{clearTimeout(timer);clearTimeout(preview);stop.abort()};
  },[enabled,waiting,key,parentRows,parentTime,m,retry,sources,levels]);
  return useMemo(()=>{
    if(!enabled)return empty;
    if(waiting||data?.key!==key)return {...empty,loading:true};
    const {snapshot,extras,at}=data;
    if(!snapshot?.rows||!extras)return {...empty,errors:[m+' · '+data.error]};
    const review=(t:string)=>settings.reviews[reviewId(m,t)];
    const {combined,lists}=buildScanFeed(m,ids,{...snapshot,...extras,now:at,saved:settings.saved,only:ids,
      layout:shared?.layout??settings.layout,bothEMA:shared?.bothEMA??settings.both,salesOnly:shared?.salesOnly??settings.sales,
      status:t=>chartRecord(settings.decisions,m,t,review(t)).status,flag:t=>review(t)?.flag,
      above200:local?.above200??true,
      levelPass:levels?t=>extras.levels?.has(t.toUpperCase())??false:undefined,active:local?.active,live:local?.live});
    const incomplete=data.updating?[]:lists.filter(x=>x.error||x.pending);
    const errors=[...new Set([...extras.warnings,...incomplete.map(x=>x.name+' · '+(x.error||'Waiting for data'))])].map(e=>m+' · '+e);
    const dt=snapshot.builtAt?new Date(snapshot.builtAt):null;
    const stamp=dt&&Number.isFinite(dt.getTime())?dt.toLocaleString('en-GB',{timeZone:m==='IN'?'Asia/Kolkata':'America/New_York',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+(m==='IN'?' IST':' ET'):'time unavailable';
    return {items:combined.items,errors,asOf:[m+' '+stamp],loading:!!data.updating};
  },[m,data,key,ids,enabled,waiting,levels,local,shared,settings]);
}

export function useWatchlistScans(selection:string[],market:'IN'|'US'|'ALL'='ALL'){
  const shared=useContext(ScanContext);
  const [settings,setSettings]=useState(prefs);
  const [cycle,setCycle]=useState(0),[retry,setRetry]=useState(0);
  const refresh=useCallback(()=>{
    setSettings(prefs());
    setRetry(x=>x+1);
    shared?.refresh();
  },[shared]);
  useEffect(()=>{
    let checked=Date.now();
    const reload=()=>setSettings(prefs());
    const changed=(event?:Event)=>{
      if(event?.type==='mc:vault:restored'){
        const touched=(event as CustomEvent).detail?.keys;
        if(Array.isArray(touched)&&!touched.some(k=>keys.has(k)))return;
      }
      reload();setCycle(n=>n+1);
    };
    const storage=(e:StorageEvent)=>{if(!e.key||keys.has(e.key))changed()};
    const tick=()=>{if(document.visibilityState!=='hidden'&&Date.now()-checked>=ttl){checked=Date.now();changed()}};
    const timer=setInterval(tick,ttl);
    document.addEventListener('visibilitychange',tick);
    const events=['mc:screen-stars','mc:vault:restored','conviction-beats:updated','conviction-beats-us:updated'];
    events.forEach(e=>window.addEventListener(e,changed));
    window.addEventListener('storage',storage);
    const stop=subscribeDecisions(reload);
    return ()=>{stop();clearInterval(timer);window.removeEventListener('storage',storage);
      document.removeEventListener('visibilitychange',tick);events.forEach(e=>window.removeEventListener(e,changed))};
  },[]);
  const choice=selection.join(',');
  const india=useMarket('IN',settings,choice,market,cycle,retry);
  const us=useMarket('US',settings,choice,market,cycle,retry);
  return useMemo(()=>{
    const errors=[...india.errors,...us.errors];
    if(settings.blocked)errors.unshift('Some saved preferences could not be read on this device.');
    if(choice!=='all'&&choice!=='favorites'&&choice.split(',').some(key=>!settings.favorites.some(f=>f.key===key)))
      errors.push('A selected screen is no longer a favourite. Choose a current screen.');
    return {favorites:settings.favorites,items:[...india.items,...us.items],errors,asOf:[...india.asOf,...us.asOf],loading:india.loading||us.loading,refresh};
  },[settings,india,us,refresh,choice]);
}
