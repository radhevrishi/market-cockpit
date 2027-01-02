'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import { hiddenKeys,hiddenId,HIDDEN_RULES } from '@/lib/command-center/hidden-view';
import {parseStars} from '@/lib/command-center/screen-favorites';
import { IPO_SCREEN } from '@/lib/screener/ipo-winner-route';
export type ScreenChoice={id:string;name:string;group:string;num?:string;hint?:string;live?:boolean;run:()=>void};
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Keep existing per-market IDs, including screens loaded asynchronously.
// The limit applies to visible shortcuts only. More favourites remain saved.
const ROW_SIZE=6, SHORTCUTS=ROW_SIZE*2;
const shortNames:Record<string,string>={
  ...Object.fromEntries(hiddenKeys.map(k=>[hiddenId(k),HIDDEN_RULES[k].short])),
  'early-business-change':'Early Change',
  [IPO_SCREEN]:'IPO VWAP Winners','new-setups':'New stocks · 7d',convergence:'Prime Setups',
  'daily-gainers':'Daily Gainers','volume-surge':'Volume Surge','stage2-early':'Early Stage 2',
  'trend-template':'Trend + RS 80','strong-close':'Strong closes','golden-cross':'Golden cross',
  'my-portfolio':'My portfolio',tight:'3 weeks tight',vcp:'VCP setups',
};
const storage='mc:screen-finder:v1:';
function load(key:string):string[]{
  try{return parseStars(localStorage.getItem(storage+key))}catch{return []}
}
export default function ScreenFinder({choices,current,market,title,open,show,quick}:{
  choices:ScreenChoice[];current:string;market:string;title:string;open:boolean;show:(v:boolean)=>void;quick:string[];
}){
  const [stars,setStars]=useState<string[]>([]),[recent,setRecent]=useState<string[]>([]);
  const [q,query]=useState(''),[group,filter]=useState('All'),[error,warn]=useState(false);
  const ref=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const reload=()=>{setStars(load(market+'-stars'));setRecent(load(market+'-recent'))};
    const timer=setTimeout(reload,0);
    const sync=(e:StorageEvent)=>{if(!e.key||e.key.startsWith(storage+market+'-'))reload()};
    window.addEventListener('storage',sync);window.addEventListener('mc:vault:restored',reload);
    return ()=>{clearTimeout(timer);window.removeEventListener('storage',sync);window.removeEventListener('mc:vault:restored',reload)};
  },[market]);
  useEffect(()=>{
    const el=ref.current;
    if(!el||!open)return;
    el.showModal();input.current?.focus();
    return ()=>{el.close()};
  },[open]);
  function save(key:string,ids:string[]){
    try{localStorage.setItem(storage+market+key,JSON.stringify(ids));if(key==='-stars')window.dispatchEvent(new Event('mc:screen-stars'))}catch{warn(true)}
  }
  const options=useMemo(()=>Array.from(new Map([...choices].reverse().map(c=>[c.id,c] as const)).values()).reverse(),[choices]);
  const index=useMemo(()=>open?new Map(options.map(c=>[c.id,normalize([c.num,c.name,c.group,c.hint,c.live?'live':''].join(' '))])):null,[options,open]);
  const byId=(ids:string[])=>ids.map(id=>options.find(c=>c.id===id)).filter((v):v is ScreenChoice=>!!v);
  const saved=byId(stars);
  const overflow=Math.max(0,saved.length-SHORTCUTS);
  // A selected favourite stays in its own slot. Switching screens must
  // never move the other shortcuts one place to the left.
  const shortcuts=saved.slice(0,SHORTCUTS);
  if(shortcuts.length<ROW_SIZE){
    const fill=byId([...new Set([...recent,...quick])]).filter(c=>!stars.includes(c.id)&&c.id!==current);
    shortcuts.push(...fill.slice(0,ROW_SIZE-shortcuts.length));
  }
  function manage(){
    query('');filter('Favourites');show(true);
  }
  function move(id:string,offset:number){
    const other=saved[saved.findIndex(c=>c.id===id)+offset];
    if(!other)return;
    const next=[...stars],a=stars.indexOf(id),b=stars.indexOf(other.id);
    next[a]=other.id;next[b]=id;
    setStars(next);save('-stars',next);
  }
  function choose(c:ScreenChoice){
    const next=[c.id,...recent.filter(id=>id!==c.id)].slice(0,SHORTCUTS);
    setRecent(next);save('-recent',next);show(false);query('');filter('All');c.run();
  }
  function star(id:string){
    const next=stars.includes(id)?stars.filter(x=>x!==id):[id,...stars];
    setStars(next);save('-stars',next);
  }
  const names=open?[...new Set(options.map(c=>c.group))]:[];
  const tokens=normalize(q).split(' ');
  const number=/^\d{1,2}$/.test(q.trim())?Number(q.trim()):null;
  const exact=number!=null?options.find(c=>c.num&&Number(c.num)===number):null;
  const matches=(c:ScreenChoice)=>exact?c.id===exact.id:tokens.every(w=>index?.get(c.id)?.includes(w));
  const groups=!open?[]:[...['Favourites','Recent',...names].map(name=>({name,items:(name==='Favourites'?byId(stars):name==='Recent'?byId(recent):options.filter(c=>c.group===name)).filter(matches)}))];
  const visible=groups.filter(g=>g.items.length&&(group==='All'?names.includes(g.name):g.name===group));
  const found=visible.flatMap(g=>g.items);
  return <div className="sf-shell">
    <style>{`
    .sf-shell{min-width:0;flex:none;font:13px/1.35 system-ui}
    .sf-shell button{font:inherit;color:inherit;cursor:pointer;background:transparent;border:0;text-align:left}
    .sf-shell button:focus-visible{outline:2px solid #178e98;outline-offset:-2px}
    .sf-shell .sf-current{display:flex;align-items:center;width:100%;justify-content:space-between;gap:8px;padding:9px 11px;background:#113d50;color:#fff;border-radius:8px}
    .sf-current small{color:#c4e6ed;white-space:nowrap}
    .sf-shortcuts{container-type:inline-size}
    .sf-links{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;padding-top:6px}
    .sf-links button{min-width:0;border:1px solid var(--mc-border-2,#ccd8dd);border-radius:6px;padding:5px 3px;text-align:center;font-size:12px;line-height:1.22;min-height:40px}
    .sf-links button span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;text-wrap:balance}
    .sf-links button[data-star=true]{border-top:2px solid #d5a142;font-weight:550}
    .sf-links button:hover,.sf-links button[aria-pressed=true]{background:color-mix(in srgb,var(--mc-accent,#00847b) 14%,transparent);border-color:var(--mc-accent,#00847b)}
    .sf-links button[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--mc-accent,#00847b)}
    .sf-shell .sf-more{padding:4px 0 0;text-decoration:underline;font-size:12px}
    @container(max-width:515px){.sf-links{grid-template-columns:repeat(3,minmax(0,1fr))}}
    @media(max-width:640px){.sf-links button{min-height:44px}}
    .sf-shell .sf-status{font-size:12px;margin-top:5px;color:#51697b}
    .sf-shell .sf-order{display:flex;align-items:center;font-variant-numeric:tabular-nums}
    .sf-order button{font-size:18px;padding:6px;color:#185665;min-width:32px;text-align:center}
    .sf-order button:disabled{opacity:.35;cursor:default}
    .sf-results section.sf-favs{grid-template-columns:minmax(0,1fr)}
    .sf-order small{margin:0;padding:0 6px}

    .sf-finder{margin:auto;position:fixed;inset:0;width:min(920px,96vw);height:min(740px,88dvh);max-height:92dvh;background:#f6f9fa;color:#173446;border:none;border-radius:16px;padding:0;box-shadow:0 20px 70px #14293845;overflow:hidden}
    .sf-finder[open]{display:flex;flex-direction:column}.sf-finder::backdrop{background:#10263e88}
    .sf-head{padding:16px 18px 10px;background:white;border-bottom:1px solid #dfe7ea}
    .sf-head strong{font-size:19px}.sf-head button{float:right;padding:4px 8px}
    .sf-head input{display:block;width:100%;box-sizing:border-box;border:1px solid #aebfc8;background:white;color:#19384c;border-radius:8px;padding:10px;font-size:15px;margin-top:12px}
    .sf-grid{display:grid;grid-template-columns:175px minmax(0,1fr);flex:1;min-height:0}
    .sf-nav,.sf-results{overflow:auto;overscroll-behavior:contain;padding:12px}
    .sf-nav{background:white}.sf-nav button{padding:9px;width:100%;border-radius:6px;display:flex;gap:10px;justify-content:space-between}
    .sf-nav button[aria-pressed=true]{background:#105c62;color:white}
    .sf-results section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr));gap:7px;margin:0 0 16px}
    .sf-results h3{grid-column:1/-1;font:650 12px system-ui;letter-spacing:.06em;text-transform:uppercase;color:#50697c;margin:4px 0}
    .sf-item{display:flex;background:white;border:1px solid #dbe5e8;border-radius:9px;min-width:0;align-items:stretch}
    .sf-item:hover,.sf-item[data-active=true]{border-color:#128078;background:#ecfaf6}
    .sf-item>button:first-child{padding:11px;flex:1;min-width:0;overflow-wrap:anywhere}
    .sf-item small{display:block;font:12px/1.4 system-ui;margin-top:5px;color:#51697b}
    .sf-item em{font:600 11px system-ui;color:#13766d;margin-right:6px}
    .sf-item>button:last-child{font-size:20px;padding:9px;color:#577388}
    .sf-item>button:last-child[aria-pressed=true]{color:#ac6502}
    @media(max-width:640px){.sf-grid{display:flex;flex-direction:column}.sf-nav{display:flex;flex:none;padding:6px;overflow:auto}.sf-nav button{white-space:nowrap;width:auto}.sf-head{padding:12px}.sf-results{padding:10px}}
    `}</style>
    <button className="sf-current" aria-haspopup="dialog" aria-expanded={open} aria-controls="mc-cc-screens" onClick={()=>show(true)}><b>{title}</b><small>Find screen ▾</small></button>
    <div className="sf-shortcuts">
      <div className="sf-links" role="group" aria-label="Often used screens">{shortcuts.map(c=>
        <button key={c.id} title={c.name} aria-label={c.name} aria-pressed={current===c.id} data-star={stars.includes(c.id)} onClick={()=>choose(c)}>
          <span>{shortNames[c.id]??c.name}</span>
        </button>)}</div>
      {overflow>0&&<button className="sf-more" onClick={manage}>+{overflow} more favourites · Manage order</button>}
    </div>
    <dialog ref={ref} id="mc-cc-screens" className="sf-finder" aria-label="Screens" onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();show(false)}} onClick={e=>{if(e.target===ref.current)show(false)}}>
    {open&&<>
      <div className="sf-head"><button onClick={()=>show(false)}>Close ×</button><strong>Find a screen · {market}</strong>
      <div>Current · {title}</div>
      <div role="status" className="sf-status">★ {saved.length} saved · {group==='Favourites'?'Use ↑ and ↓ to move screens.':'Open Favourites to reorder.'} The first {SHORTCUTS} appear under Find screen.</div>
      <input ref={input} type="search" aria-label="Find screen by name or number" placeholder="Search 06, Stage 2, VCP, portfolio…" value={q} onChange={e=>{query(e.target.value);filter('All')}} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'&&found.length===1)choose(found[0]);if(e.key==='ArrowDown'){e.preventDefault();ref.current?.querySelector<HTMLButtonElement>('.sf-item button')?.focus()}}}/>
      {error&&<div role="alert">Preferences could not be saved on this browser.</div>}</div>
      <div className="sf-grid"><nav className="sf-nav" aria-label="Screen categories">
      {[{name:'All',items:options.filter(matches)},...groups].map(g=><button key={g.name} aria-pressed={group===g.name} onClick={()=>{if(g.name==='Favourites')query('');filter(g.name)}}>{g.name}<span>{g.items.length}</span></button>)}</nav>
      <div className="sf-results" key={group+q}>
        {!found.length&&<p role="status">{group==='Favourites'?'Use the star beside a screen to add it here.':group==='Recent'?'Choose a screen to start your history.':'No matching screens.'} <button onClick={()=>{query('');filter('All')}}>Show all</button></p>}
        {visible.map(g=><section className={g.name==='Favourites'?'sf-favs':undefined} key={g.name}><h3>{g.name}</h3>{g.items.map((c,i)=><div key={c.id} className="sf-item" data-active={current===c.id}>
        <button onKeyDown={e=>{
          if(!['ArrowDown','ArrowUp'].includes(e.key))return;
          e.preventDefault();
          const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.sf-item>button:first-child')??[]);
          const i=buttons.indexOf(e.currentTarget)+(e.key==='ArrowDown'?1:-1);
          if(i<0)input.current?.focus();else buttons[i]?.focus();
        }} aria-pressed={current===c.id} onClick={()=>choose(c)}><em>{c.num} {c.live?'LIVE':''} {current===c.id?'✓':''}</em><b>{c.name}</b>{c.hint&&<small>{c.hint}</small>}</button>
        {g.name==='Favourites'&&<div className="sf-order">
          <small>{i<SHORTCUTS?i+1:'More'}</small>
          <button disabled={i===0} aria-label={'Move '+c.name+' up'} onClick={()=>move(c.id,-1)}>↑</button>
          <button disabled={i===g.items.length-1} aria-label={'Move '+c.name+' down'} onClick={()=>move(c.id,1)}>↓</button>
        </div>}
        <button aria-label={'Favourite '+c.name} aria-pressed={stars.includes(c.id)} onClick={()=>star(c.id)}>{stars.includes(c.id)?'★':'☆'}</button>
        </div>)}</section>)}
      </div></div></>}
    </dialog>
  </div>
}
