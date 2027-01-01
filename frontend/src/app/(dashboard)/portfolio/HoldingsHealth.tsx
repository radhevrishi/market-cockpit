'use client';
// zzz1437 — stage, real size and sell line for every holding, the short list of names that need a look, and the phone cards.
import { pollWhenVisible } from '@/lib/client-fetch';
import React, { useEffect, useState } from 'react';
import { openRisk, readOf, stageText, lineText, sizeOf, type HealthRow, type HoldingRead } from '@/lib/portfolio-health';
import { bookDrivers, priceScenario, holdingKey, type DriverRow } from '@/lib/portfolio-health';
import { useHoldingReview } from './useHoldingReview';
import { nextDay, libraryPath, type HoldingIssue } from '@/lib/holding-review';
import { openChartList } from '@/lib/command-center/chart-list';
import { openPassport } from '@/lib/engines';
import { isCashFund } from '@/lib/tradebook/core';
import { capBadge } from './PortfolioAnalytics';
import { fmt, fmtPct } from './helpers';
import type { PortfolioRow } from './types';

export const TONE = { good: 'var(--mc-bullish)', warn: 'var(--mc-warn)', bad: 'var(--mc-bearish)', none: 'var(--mc-text-3)' } as const;
export interface Health { reads: Map<string, HoldingRead>; builtAt: string | null; state: 'loading' | 'ok' | 'part' }
const get = async (u: string, ms: number) => { try { const r = await fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() : null; } catch { return null; } };

export function useHoldingsHealth(symbols: readonly string[], on: boolean, market: 'IN' | 'US' = 'IN'): Health {
  const key = [...new Set(symbols.map((s) => s.toUpperCase()))].sort().join(',');
  const [h, setH] = useState<Health & {scope?: string}>({ reads: new Map(), builtAt: null, state: 'loading' });
  useEffect(() => {
    if (!on || !key) return;
    let alive = true,reading=false;
    const update=async ()=>{
      if(!alive||reading)return;
      reading=true;
      try{
      const all = key.split(','), parts: string[][] = []; for (let i = 0; i < all.length; i += 60) parts.push(all.slice(i, i + 60));
      const [slim, ...ex] = await Promise.all([get(`/api/v1/stock-screener?market=${market}&tickers=${encodeURIComponent(key)}`, 30_000), ...parts.map((p) => get(`/api/v1/exit-rule?market=${market}&tickers=${encodeURIComponent(p.join(','))}`, 65_000))]);
      if (!alive) return;
      if(!Array.isArray(slim?.rows)&&ex.every(x=>!x?.results))throw Error('Missing sell checks');
      const reads = new Map<string, HoldingRead>(), rows = new Map<string, any>((Array.isArray(slim?.rows)?slim.rows:[]).map((r: any) => [String(r.t).toUpperCase(), r])), exits = Object.assign({}, ...ex.map((x) => x?.results || {}));
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      for (const s of all) { const r = rows.get(s), x = exits[s]; if (!r && !x) continue;
        reads.set(s, { mc: n(r?.mc), stage: n(r?.twSt), health: n(r?.twH), weeks: n(r?.twWk), rs: n(r?.rsR), exit: x ? { status: x.status, ref: x.ref, line: n(x.refValue), vsLinePct: n(x.refPct), exitDate: x.exit?.date ?? null, at: x.at ?? null, count: x.count || 0 } : null }); }
      setH({ scope:market+':'+key, reads, builtAt: slim?.builtAt ?? null, state: Array.isArray(slim?.rows) && ex.every(x=>x?.results) ? 'ok' : 'part' });
      }catch{if(alive)setH({scope:market+':'+key,reads:new Map(),builtAt:null,state:'part'});}
      finally{reading=false;}
    };
    void update();
    const stop=pollWhenVisible(()=>void update(),10*60_000);
    const online=()=>{if(!document.hidden)void update()};
    window.addEventListener('online',online);
    return () => { alive = false; stop();window.removeEventListener('online',online); };
  }, [key, on, market]);
  return h.scope === market+':'+key ? h : { reads:new Map(), builtAt:null, state:'loading' };
}
export const usePhone = () => { const [p, setP] = useState(false); useEffect(() => { const q = window.matchMedia('(max-width: 760px)'), f = () => setP(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []); return p; };
export const sizeFor = (r: PortfolioRow, h: Health) => sizeOf(readOf(h.reads, r.symbol)?.mc) || r.cap;

export function NeedsALook({ rows, health, market = 'IN', money = fmt, onOpen = openPassport }: { rows: readonly DriverRow[]; market?: 'IN'|'US'; health: Health; money?: (n: number) => string; onOpen?: (symbol: string) => void }) {
  const [all, setAll] = useState(false);
  const [scope,setScope] = useState('');
  const [shock,setShock] = useState(-10);
  const book=useHoldingReview(market,rows,health.reads,health.state==='ok');
  const [includeReviewed,setIncludeReviewed]=useState(false);
  if (!rows.length) return null;
  const {drivers,net,priced,mixed} = bookDrivers(rows);
  const equity = rows.filter(r=>!isCashFund(r.symbol));
  const unknown = equity.filter(r=>{const h = readOf(health.reads,r.symbol);return !h?.exit || h.stage == null;});
  const sectors = [...new Set(equity.map(r=>r.sector).filter((s):s is string=>!!s && !/^unknown|^—$/i.test(s)))].sort();
  const scenario = priceScenario(rows,shock,scope.startsWith('s:')?[scope.slice(2)]:[],scope.startsWith('t:')?[scope.slice(2)]:[]);
  const ticker = (s:string)=>market==='IN'?holdingKey(s):s;
  const signed = (n:number)=>(n>0?'+':n<0?'−':'')+money(Math.abs(n));
  const bySymbol = new Map(rows.map(r=>[r.symbol,r]));
  const day = new Map(drivers.map(r=>[r.symbol,r.dayPnl]));
  const active=book.items.filter(x=>x.state!=='reviewed');
  const reviewed=book.items.filter(x=>x.state==='reviewed');
  const list=includeReviewed?[...active,...reviewed]:active;
  const actions = (symbol:string,issue?:HoldingIssue) => <span style={{display:'inline-flex',gap:12,alignItems:'center',color:'var(--mc-cyan)',fontSize:13}}>
    <a style={{color:'inherit'}} href={libraryPath(market,ticker(symbol))} onClick={e=>{
      if(!issue||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      e.preventDefault();void book.library(issue);
    }}>{issue&&book.opening===issue.key?'Opening…':'Library'}</a>
    <button type="button" style={{border:0,padding:0,background:'transparent',color:'inherit',cursor:'pointer',textDecoration:'underline',minHeight:32}}
      onClick={()=>{
        if(issue)book.remember(issue,location.pathname+location.search+location.hash);
        void openChartList(market,rows.map(r=>ticker(r.symbol)),ticker(symbol),market==='IN'?'Portfolio Book':'US Portfolio Book');
      }}>Charts</button>
  </span>;
  const risk = openRisk(rows, health.reads), at = [...health.reads.values()].map((x) => x.exit?.at).filter(Boolean).sort().at(-1);
  return (
    <section aria-label="Holdings that need a look" data-testid="needs-a-look" style={{ border: `1px solid ${list.some((x) => x.rank === 0) ? 'var(--mc-bearish)' : 'var(--mc-border-2)'}`, borderRadius: 12, padding: '10px 14px', marginBottom: 14, background: 'var(--mc-bg-2)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--mc-text-0)' }}>{health.state === 'loading' ? 'Checking your holdings…' : active.length ? `${active.length} holding${active.length === 1 ? ' needs' : 's need'} a look` : !book.snapshot?'Checking company records…':book.snapshot.partial||unknown.length || !priced ? 'Check missing coverage' : reviewed.length?'No new changes to review':'No holding needs a look'}</h2>
        <span style={{ fontSize: 12.5, color: 'var(--mc-text-3)' }}>your sell rule{at ? `, close of ${at}` : ''} · weekly stage{health.builtAt ? `, read ${new Date(health.builtAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
      </div>
      {health.state === 'part' && <div role="alert" style={{ fontSize: 13, color: 'var(--mc-warn)', marginTop: 4 }}>⚠ Part of the check could not be read. This list may be incomplete.</div>}
      {health.state !== 'loading' && !rows.some((r) => r.cmp > 0) && <div role="status" style={{ fontSize: 13, color: 'var(--mc-warn)', marginTop: 4 }}>Prices have not loaded yet, so amounts are missing.</div>}
      <div style={{fontSize:13,color:'var(--mc-text-2)',margin:'5px 0'}}>
        {market==='US'?'US listings · USD':'India · INR'} · {priced}/{rows.length} priced · Day P&amp;L {net===null?'unavailable':signed(net)} ({drivers.length}/{rows.length})
        {mixed&&' · Mixed quote dates'}
        {!mixed && drivers[0] && <> · Biggest move by value <b>{drivers[0].symbol} {signed(drivers[0].dayPnl)}</b></>}
        {rows.some(r=>r.stale||r.staleEOD) && <b style={{color:TONE.warn}}> · Includes stale quotes</b>}
      </div>
      {health.state!=='loading' && unknown.length>0 && <div style={{fontSize:13,color:TONE.warn}}>Stage or sell rule missing for {unknown.length} · {unknown.slice(0,4).map(r=>r.symbol).join(', ')}{unknown.length>4?'…':''}</div>}
      <div style={{fontSize:12.5,color:TONE.none,marginBottom:6}}>
        {!book.snapshot?'Checking Company Library…':<>{book.snapshot.at&&<>Library summary · latest document and up to two targets per company · last 30 days · fetched {new Date(book.snapshot.at).toLocaleString('en-GB')}</>}
          {book.snapshot.partial&&<span role="alert" style={{color:TONE.warn}}> Company records incomplete. <button type="button" onClick={book.repeat}>Retry</button></span>}</>}
        {book.items.length>0&&<div>Sell signals and guidance cuts first. Larger positions lead each group. Reviews stay in this browser until evidence changes or the next check.</div>}
        {reviewed.length>0&&<button type="button" aria-pressed={includeReviewed} onClick={()=>{setIncludeReviewed(v=>!v);setAll(true)}}>{includeReviewed?'Hide':'Show'} reviewed ({reviewed.length})</button>}
        {book.message&&<span role="status"> {book.message}</span>}
      </div>
      {(all ? list : list.slice(0, 5)).map((x,i) => {
        const row = bySymbol.get(x.symbol)!;
        const move = day.get(x.symbol);
        const reason = x.category;
        return <div key={x.symbol+i} style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'0 12px',borderTop:'1px solid var(--mc-border-2)',padding:'5px 0'}}>
          <button type="button" onClick={()=>onOpen(x.symbol)} style={{flex:'1 1 270px',minWidth:0,textAlign:'left',background:'transparent',border:0,padding:0,cursor:'pointer',fontSize:13.5,color:'var(--mc-text-2)',overflowWrap:'anywhere'}}>
            <b style={{color:x.rank===0?TONE.bad:TONE.warn}}>{x.symbol} · {reason}</b> · {x.why}
            <span style={{display:'block',fontSize:12.5,color:TONE.none,marginTop:3}}>
              {row.cmp>0?money(x.value)+' · '+row.weight.toFixed(1)+'%':'Price unavailable'} · Day {move==null?'—':signed(move)}
              {move!=null && row.quantity && row.quantity>0 && row.currentValue>move ? ' · '+money((row.currentValue-move)/row.quantity)+' → '+money(row.currentValue/row.quantity):''}
            </span>
          </button>
          <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',fontSize:13}}>
            {actions(x.symbol,x)}
            {x.state==='reviewed'?<button type="button" onClick={()=>book.save(x,null)}>Reopen</button>:book.ready&&
              <details><summary style={{cursor:'pointer',color:'var(--mc-cyan)'}}>Review</summary>
                <form key={x.version} style={{display:'flex',flexWrap:'wrap',gap:5}} onSubmit={e=>{e.preventDefault();book.save(x,String(new FormData(e.currentTarget).get('next')));}}>
                  <label>Next check <input required name="next" type="date" min={nextDay(book.today)} defaultValue={nextDay(book.today)}/></label>
                  <button type="submit">Mark reviewed</button>
                </form>
              </details>}
          </div>
          {x.prior&&<small style={{width:'100%',color:TONE.none}}>{x.state==='changed'?'Changed since '+x.prior.category+' review':x.state==='due'?'Review due':'Reviewed'} · {new Date(x.prior.at).toLocaleDateString()} · Check {x.prior.next}</small>}
          {x.signals.map((signal,j)=><small key={j} style={{width:'100%',overflowWrap:'anywhere',color:TONE.none}}>
            <a href={signal.url} target="_blank" rel="noopener noreferrer" style={{color:'var(--mc-cyan)'}}>Source · {signal.date}</a> {j>0?signal.description:signal.line?.quote}
          </small>)}
        </div>;
      })}
      {list.length > 5 && <button type="button" onClick={() => setAll((v) => !v)} style={{ border: 0, background: 'transparent', color: 'var(--mc-cyan)', fontWeight: 700, fontSize: 13, padding: '4px 0', cursor: 'pointer' }}>{all ? 'Show the first 5' : `Show all ${list.length}`}</button>}
      {risk && <div style={{ fontSize: 13, color: 'var(--mc-text-3)', marginTop: 6 }}>Estimated fall to sell lines for {risk.known} covered positions · <b style={{ color: 'var(--mc-text-1)' }}>{money(risk.amount)} ({risk.pct.toFixed(1)}% of covered value, including priced cash funds)</b>. Unpriced positions are excluded. A gap down can make it more.{risk.unknown.length ? ` Not included: ${risk.unknown.slice(0, 5).join(', ')}${risk.unknown.length > 5 ? ` +${risk.unknown.length - 5}` : ''}.` : ''}</div>}
      <details style={{fontSize:13,color:'var(--mc-text-2)',marginTop:8}}>
        <summary style={{cursor:'pointer',color:'var(--mc-cyan)',fontWeight:700}}>Day contributors and price scenario</summary>
        <p>Current quantities at the previous close versus latest price. Excludes flows, dividends, fees and FX moves. Unpriced holdings are omitted.</p>
        <div style={{display:'flex',flexWrap:'wrap',gap:10}}>
          <label>Apply to <select style={{maxWidth:210}} value={scope} onChange={e=>setScope(e.target.value)}>
            <option value="">All priced equities</option>
            <optgroup label="Sector">{sectors.map(s=><option key={s} value={'s:'+s}>{s}</option>)}</optgroup>
            <optgroup label="Holding">{equity.map((r,i)=><option key={i} value={'t:'+r.symbol}>{r.symbol}</option>)}</optgroup>
          </select></label>
          <label>Shock {shock}% <input type="range" min="-100" max="100" step="1" value={shock} onChange={e=>setShock(Number(e.target.value))}/></label>
        </div>
        <p role="status">{scenario?<><b>{signed(scenario.delta)}</b> on {money(scenario.base)} · {scenario.names.join(', ')}. Cash funds excluded. Holdings unchanged.</>:'No priced equity in this selection.'}</p>
        <div style={{maxHeight:220,overflowY:'auto'}}>{drivers.map((r,i)=><div key={i} style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',borderTop:'1px solid var(--mc-border-2)'}}>
          <b style={{flex:1}}>{r.symbol}</b>{signed(r.dayPnl)} {actions(r.symbol)}
        </div>)}</div>
      </details>
    </section>
  );
}

export interface CardRow { key: string; symbol: string; name: string; value: string; pnl: string | null; up: boolean; price: string; day: number | null; weight: string; size: string; read?: HoldingRead; lineNote?: string; foot: string }
/** Phone: one card a holding (the tables showed only the name without swiping). Same card for the India and the US book. */
export function HoldingCards({ rows, editing, onOpen = openPassport, onEdit, onRemove, busy, form }: { rows: CardRow[]; editing?: string | null; onOpen?: (s: string) => void; onEdit: (key: string) => void; onRemove: (key: string) => void; busy?: boolean; form?: (key: string) => React.ReactNode }) {
  const small = { border: '1px solid var(--mc-border-2)', background: 'transparent', color: 'var(--mc-text-2)', borderRadius: 8, padding: '4px 12px', fontSize: 13, fontWeight: 700 } as const;
  const faint = { color: 'var(--mc-text-4)' };
  return <div data-testid="holding-cards" style={{ display: 'grid', gap: 8 }}>{rows.map((r) => {
    const st = stageText(r.read), ln = r.lineNote ? { text: r.lineNote, tone: 'none' as const } : lineText(r.read?.exit);
    return <article key={r.key} style={{ border: '1px solid var(--mc-border-2)', borderRadius: 12, padding: '10px 12px', background: 'var(--mc-bg-2)' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', justifyContent: 'space-between' }}>
        <button type="button" onClick={() => onOpen(r.symbol)} style={{ border: 0, background: 'transparent', padding: 0, color: 'var(--mc-info)', fontWeight: 800, fontSize: 16, minHeight: 0 }}>{r.symbol}</button>
        <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--mc-text-0)' }}>{r.value}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', fontSize: 13, color: 'var(--mc-text-3)' }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
        <b style={{ color: r.pnl === null ? 'var(--mc-text-4)' : r.up ? TONE.good : TONE.bad, flex: 'none' }}>{r.pnl ?? '—'}</b>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginTop: 8, fontSize: 13, color: 'var(--mc-text-1)' }}>
        <span><small style={faint}>Price</small><br />{r.price}</span>
        <span><small style={faint}>Day</small><br /><b style={{ color: r.day === null ? 'var(--mc-text-4)' : r.day >= 0 ? TONE.good : TONE.bad }}>{r.day === null ? '—' : fmtPct(r.day)}</b></span>
        <span><small style={faint}>Weight</small><br />{r.weight}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 8, fontSize: 13, alignItems: 'center' }}>
        {r.size && capBadge(r.size)}{st.text !== '—' && <span style={{ color: TONE[st.tone] }}>{st.text}</span>}{ln.text !== '—' && <span style={{ color: TONE[ln.tone] }}>{ln.text}</span>}
        {st.text === '—' && ln.text === '—' && <span style={faint}>no stage or sell line for this name</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', fontSize: 12.5, color: 'var(--mc-text-3)' }}>
        <span style={{ flex: 1 }}>{r.foot}</span>
        <button type="button" disabled={busy} aria-expanded={form ? editing === r.key : undefined} onClick={() => onEdit(r.key)} style={small}>Edit</button>
        <button type="button" disabled={busy} onClick={() => onRemove(r.key)} aria-label={`Remove ${r.symbol}`} style={small}>Remove</button>
      </div>
      {form && editing === r.key && <table style={{ width: '100%' }}><tbody>{form(r.key)}</tbody></table>}
    </article>; })}</div>;
}
/** The India rows in that shape. */
export const cardRow = (r: PortfolioRow, h: Health): CardRow => {
  const priced = r.cmp > 0;
  return { key: r.symbol, symbol: r.symbol, name: r.company, value: priced ? fmt(r.currentValue) : 'no price', pnl: priced ? `${r.pnl >= 0 ? '+' : '-'}${fmt(Math.abs(r.pnl))} (${fmtPct(r.pnlPercent)})` : null, up: r.pnl >= 0,
    price: priced ? `₹${r.cmp.toFixed(r.cmp < 1000 ? 2 : 0)}` : '—', day: priced && r.dayKnown !== false && r.changePercent != null ? r.changePercent : null, weight: priced ? `${r.weight.toFixed(1)}%` : '—',
    size: sizeFor(r, h) ?? '', read: readOf(h.reads, r.symbol), lineNote: isCashFund(r.symbol) ? 'Cash fund' : undefined, foot: `${r.quantity} at ₹${r.entryPrice} avg · XIRR ${r.xirr == null ? "—" : r.xirr.toFixed(1) + "%"}${priced && r.dayKnown ? " · Day ₹" + Math.round(r.dayPnl).toLocaleString("en-IN") : ""}` };
};
