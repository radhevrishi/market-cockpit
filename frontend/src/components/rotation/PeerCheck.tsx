'use client';
import { useMemo, useState } from 'react';
import { lastCompletedSession } from '@/lib/exchange-calendar';
import { orderEvidence, peerEvidence, peerLabels, type PeerMode, type PeerEvidence } from '@/lib/rotation-engine/peer-confirmation';
import type { RotationPayload } from '@/lib/rotation-engine/types';
import type { WlItem } from '@/lib/chart-watchlist';
import { openChartList } from '@/lib/command-center/chart-list';
import { useRotation } from './useRotation';

type SymbolRef = Pick<WlItem, 'm'|'t'|'x'>;
interface Props {
  items: SymbolRef[];
  payload?: RotationPayload;
  onPick: (item: SymbolRef) => void;
  scope: 'watchlist'|'screen'|'leaders';
}
const modes = Object.keys(peerLabels) as PeerMode[];
const number = (v: number | null, unit: string) => v == null || !Number.isFinite(v) ? '—' : Number(v.toFixed(2)) + unit;
const source = {watchlist: 'visible symbols', screen: 'screen results', leaders: 'filtered leaders'};

export function PeerCheck(props: Props) {
  const [open, setOpen] = useState(false);
  if (!props.items.length) return null;
  return <details data-testid="peer-check" style={{ fontSize: 12, lineHeight: 1.5, flexShrink: 0,
    padding: '4px 8px', borderLeft: '3px solid var(--mc-cyan, #148993)', color: 'var(--mc-text-1)',
    background: 'var(--mc-bg-2)', minWidth:0, overflowWrap:'anywhere' }}
    onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:650}}>Industry confirmation · {props.items.length} {source[props.scope]}</summary>
    {open && <PeerPanel {...props}/>}
  </details>;
}

function PeerPanel({items,payload,onPick,scope}:Props) {
  const [choice, setChoice] = useState<'IN'|'US'>(items[0].m);
  const market = items.some(x=>x.m===choice) ? choice : items[0].m;
  const [reload,setReload] = useState(0);
  const [mode,setMode] = useState<PeerMode|null>(null);
  const [limit,setLimit] = useState(5);
  const [sending,setSending] = useState(false);
  const region = market === 'IN' ? 'india' : 'us';
  const remote = useRotation(region, reload, !payload);
  const p = payload ?? remote.p;
  const evidence = useMemo(() => p && p.market===market ? peerEvidence(p) : new Map<string,PeerEvidence>(), [p,market]);
  const members = items.filter(x=>x.m===market);
  const reviewed = members.flatMap(item=>{
    const e = evidence.get(item.t);
    if (!e) return [];
    // Never use a primary NSE listing as evidence for a distinct BSE line.
    if (market==='IN' && ((item.x ?? 'NSE').toUpperCase() !== e.stock.ex?.toUpperCase())) return [];
    return [{item,e}];
  }).sort((a,b)=>orderEvidence(a.e,b.e));
  const counts = Object.fromEntries(modes.map(k=>[k,reviewed.filter(r=>r.e.mode===k).length]));
  const showing = mode ?? modes.find(k=>counts[k]) ?? 'backed';
  const filtered = reviewed.filter(r=>r.e.mode===showing);
  const session = lastCompletedSession(market,new Date());
  const button = (active:boolean) => ({cursor:'pointer',border:'1px solid var(--mc-border, #8190a855)', borderRadius:5,
    color:'inherit',fontSize:12,padding:'3px 6px',background:active?'var(--mc-bg-3, #758ab836)':'transparent',fontWeight:active?700:400});
  return <div style={{maxHeight:scope==='watchlist'?'29vh':'34vh',overflowY:'auto',overscrollBehavior:'contain',paddingRight:4}}>
    {items.some(x=>x.m!==market) && <div role="group" aria-label="Peer market">{(['IN','US'] as const).map(m=>
      <button key={m} type="button" aria-pressed={market===m} style={button(market===m)}
        onClick={()=>{setChoice(m);setMode(null);setLimit(5)}}>{m==='IN'?'India':'USA'}</button>)}</div>}
    {!payload && remote.err && <div role="alert">Rotation refresh failed. {p?'Last saved comparison shown. ':''}
      <button type="button" style={button(false)} onClick={()=>setReload(v=>v+1)}>Retry</button></div>}
    {!p ? (!remote.err && <div role="status">Loading industry comparisons…</div>) :
    p.market!==market || p.session!==p.indexClose || p.session>session ? <div role="status">No matching completed stock and index session.</div> :
    <>
      <div><b>{p.session!==session?'Historical only · ':''}{p.session}</b> · Rotation vs {p.benchName} · {p.bar.label} · {reviewed.length}/{members.length} matched</div>
      {p.bar.state==='RISK_OFF' && <div>Weak market. A relative lead can coexist with a falling price.</div>}
      {reviewed.length===0 ? <div role="status">No matching liquid listings with an industry and full RS history.</div> :
      <>
        <div role="group" aria-label="Industry evidence" style={{display:'flex',gap:4,flexWrap:'wrap',margin:'5px 0'}}>
          {modes.filter(k=>counts[k] || k===showing).map(k=><button type="button" key={k} aria-pressed={k===showing}
            style={button(k===showing)} onClick={()=>{setMode(k);setLimit(5)}}>{peerLabels[k]} {counts[k]}</button>)}
        </div>
        {filtered.length>0 && <button type="button" disabled={sending} style={button(false)}
          onClick={async()=>{
            setSending(true);
            try {
              await openChartList(market,filtered.map(r=>r.item.t),filtered[0].item.t,
                peerLabels[showing]+' · '+p.session,'/command-center',
                market==='IN'?filtered.map(r=>r.item.x ?? 'NSE'):undefined);
            } finally { setSending(false); }
          }}>{sending?'Opening…':'Review '+filtered.length+' in Command Center'}</button>}
        {!filtered.length && <div role="status">No matches in this category. Select another group.</div>}
        {filtered.slice(0,limit).map(({e,item})=>{
          const s = e.stock;
          return <div key={s.t} style={{padding:'6px 0',borderTop:'1px solid var(--mc-border, #8190a855)'}}>
            <button type="button" style={button(true)} onClick={()=>onPick(item)} title={s.n}>{s.t} →</button>{' '}
            {p.groups.some(g=>g.id===s.ind) ?
              <a style={{color:'var(--mc-cyan,inherit)'}} href={'/market-leadership?market='+region+'&theme='+encodeURIComponent(s.ind!)}>{s.ind!.slice(4)} →</a>
              : s.ind?.slice(4)}
            <div>RS 20d / 5d / now · {s.rs4} → {s.rs1} → <b>{s.rs}</b> · 1M vs index {number(s.x1,' pp')} · vs peers {number(e.spread,' pp')}</div>
            <div>{e.measured ? e.ahead+'/'+e.measured+' peers beat index · '+e.strengthening+' rising' : 'Peer returns unavailable'} · {e.peers-e.measured} missing</div>
            <div>Up/down vol {number(s.udv,'×')} · vs SMA50 {number(s.v50,'%')} · quarterly YoY sales {number(s.rev,'%')} · EPS {number(s.eps,'%')}</div>
            <b>{e.reason}</b>
          </div>;
        })}
        {filtered.length>limit && <button type="button" style={button(false)} onClick={()=>setLimit(n=>n+10)}>Show more · {filtered.length-limit} left</button>}
      </>}
      <details>
        <summary style={{cursor:'pointer'}}>How to read this</summary>
        RS ranks are from 20 sessions ago, 5 ago and the latest close, among today's liquid universe.
        Largest absolute 20-session moves first. A leader beats both the index and its industry median over 1M
        with two consecutive rank gains. Other liquid industry members alone form the peer group.
        Require at least four peers and half the group measured. Broad support requires a majority beating
        the index, positive 50-day SMA distance and 50-session up/down volume above 1×. Isolated moves lack majority support.
        Fading means a 3M lead, 1M lag and falling 5-session rank. Conflicts flag index winners with
        forensic or circuit warnings, weak trend, volume or negative reported quarterly sales or EPS growth YoY.
        Fading and conflicts take precedence. Missing data stays unscored. Reporting periods can differ.
        Figures use the rotation snapshot, independent of live prices. Relative gains can include losses.
      </details>
    </>}
  </div>;
}
