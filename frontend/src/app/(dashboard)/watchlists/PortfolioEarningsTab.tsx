'use client';
// zzz283 — Portfolio Earnings tab. For each ticker in the user's watchlist,
// shows the latest graded earnings entry (BLOCKBUSTER/STRONG/MIXED/AVOID) with
// score, filing date, quarter, and a click-through to the full card in
// /earnings-opportunities. Analytics row across the top summarises the tier
// mix so an investor can see at a glance "how is my book grading this season".
//
// Data source: /api/v1/portfolio/earnings-grades (backed by the search:idx:v2
// KV index) — one request returns grades for every portfolio ticker.

import { useEffect, useMemo, useRef, useState } from 'react';
import {pollWhenVisible} from '@/lib/client-fetch';
import {gradeTickers,gradeKey,validGradeCache,validTier,provisionalGrade,quarterOrder} from '@/lib/portfolio-grade-read';

type Tier = 'BLOCKBUSTER' | 'STRONG' | 'MIXED' | 'AVOID';

type GradeEntry = {
  ticker: string;
  company: string;
  filing_date: string;
  tier: Tier; estimated?:boolean; rev_yoy?:number; pat_yoy?:number;
  sector?: string | null;
  market_cap_cr?: number | null;
  quarter?: string | null;
  composite_score?: number | null;
  pead_score?: number | null; // zzz294 — from earnings-scan priceScore
};



// zzz315 — retuned to match /portfolio Analytics palette (zzz310).
// MIXED used to be red-on-brown which read as "broken"; now amber-on-dark.
const TIER_STYLE: Record<Tier, { bg: string; fg: string; border: string; icon: string; label: string }> = {
  BLOCKBUSTER: { bg: '#3F2A0A', fg: '#FCD34D', border: '#F59E0B', icon: 'BB', label: 'BLOCKBUSTER' },
  STRONG:      { bg: '#052E1A', fg: '#86EFAC', border: '#22C55E', icon: 'ST', label: 'STRONG' },
  MIXED:       { bg: '#3B2E0A', fg: '#FDE68A', border: '#EAB308', icon: 'MX', label: 'MIXED' },
  AVOID:       { bg: '#3F0F0F', fg: '#FCA5A5', border: '#DC2626', icon: 'AV', label: 'AVOID' },
};

const TIER_ORDER: Record<string, number> = { BLOCKBUSTER: 4, STRONG: 3, MIXED: 2, AVOID: 1 };

export default function PortfolioEarningsTab({tickers:propTickers=[],watchlist=false}:{tickers?:string[];watchlist?:boolean}={}) {
  const cacheKey=watchlist?'mc:watchlist-grades:v5':'mc:portfolio-earnings-tab:v5';
  const tickers=gradeTickers(propTickers);
  const scope=tickers.join(',');
  const [issue,setIssue]=useState('');
  const [tick,setTick]=useState(0);
  const force=useRef(false);
  const refresh=()=>{force.current=true;setTick(n=>n+1)};
  const [grades, setGrades] = useState<Record<string, GradeEntry | null>>({});
  const [loading, setLoading] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<'tier' | 'filing' | 'score' | 'ticker'>('tier');
  const [tierFilter, setTierFilter] = useState<'all' | Tier | 'NONE'>('all');
  const [quarterFilter, setQuarterFilter] = useState<string>('all'); // zzz294

  // zzz285 — prefer explicit tickers prop (from /portfolio holdings), fall back to
  // watchlist-tickers localStorage. Lets one component serve both entry points.
  useEffect(()=>{
    if(!scope){setGrades({});setLoading(false);return;}
    const names=scope.split(',');
    const ctrl=new AbortController();
    const cache=()=>{
      try{return JSON.parse(localStorage.getItem(cacheKey)||'null')}catch{return null;}
    };
    let reading=false;
    const run=async(manual=false)=>{
      if(ctrl.signal.aborted||reading)return;
      const previous=cache();
      if(previous?.grades&&Array.isArray(previous.tickers)&&previous.tickers.join(',')===scope){
        if(validGradeCache(previous,names)){
          setGrades(previous.grades);setRefreshedAt(previous.ts);setIssue('');
          if(!manual)return;
        }
      }
      reading=true;setLoading(true);
      try{
        const symbols=[...new Set(names.map(gradeKey))];
        const fetched=async(url:string,ms:number)=>{
          const r=await fetch(url,{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(ms)])});
          if(!r.ok)throw Error('HTTP '+r.status);
          return r.json();
        };
        const results:Record<string,GradeEntry|null>={};
        const slim=new Map<string,any>();
        let partial=false;
        for(let i=0;i<symbols.length&&!ctrl.signal.aborted;i+=150){
          const group=symbols.slice(i,i+150);
          const csv=encodeURIComponent(group.join(','));
          const [grades,extra]=await Promise.all([
            fetched(`/api/v1/portfolio/earnings-grades?tickers=${csv}&scan=0`,20000),
            fetched(`/api/v1/stock-screener?market=IN&tickers=${csv}`,10000).catch(()=>null)
          ]);
          if(!grades?.results||ctrl.signal.aborted)throw Error();
          if(grades.unread_sessions?.length)partial=true;
          for(const row of Array.isArray(extra?.rows)?extra.rows:[])slim.set(row.t,row);
          for(const name of names){
            const key=gradeKey(name);
            if(!group.includes(key))continue;
            const g=grades.results[key];
            results[name]=g&&validTier(g.tier)&&g.ticker===key?{...g,sector:g.sector||slim.get(key)?.sec}:null;
          }
        }
        if(ctrl.signal.aborted)return;
        setGrades({...results});
        setRefreshedAt(Date.now());
        // Dated grades appear first. Scan the current period separately,
        // two batches at a time, and only use estimates for newer quarters.
        const cards=new Map<string,any>();
        for(let i=0;i<symbols.length&&!ctrl.signal.aborted;i+=24){
          const batches=[symbols.slice(i,i+12),symbols.slice(i+12,i+24)].filter(a=>a.length);
          await Promise.all(batches.map(async group=>{
            try{
              const response=await fetched('/api/market/earnings-scan?symbols='+encodeURIComponent(group.join(',')),45000);
              if(!Array.isArray(response.cards))throw Error();
              for(const c of response.cards) if(group.includes(c?.symbol))cards.set(c.symbol,c);
            }catch{partial=true;}
          }));
        }
        if(ctrl.signal.aborted)return;
        for(const name of names){
          const key=gradeKey(name),c=cards.get(key),g=results[name];
          const estimate=provisionalGrade(c);
          if(!estimate||g&&(!quarterOrder(g.quarter)||quarterOrder(g.quarter)>=quarterOrder(estimate.quarter)))continue;
          results[name]={ticker:key,company:c.company||slim.get(key)?.n||key,sector:slim.get(key)?.sec||g?.sector,...estimate};
        }
        const ts=Date.now();
        setGrades(results);setRefreshedAt(ts);
        setIssue(partial?'Some reports could not be read. Showing available evidence and retrying automatically.':'');
        if(!partial)try{localStorage.setItem(cacheKey,JSON.stringify({ts,grades:results,tickers:names}));}catch{}
      }catch{if(!ctrl.signal.aborted)setIssue('Could not update grades. Retrying while open.');}
      finally{reading=false;if(!ctrl.signal.aborted)setLoading(false);}
    };
    setGrades(old=>Object.fromEntries(names.map(t=>[t,old[t]??null])));
    void run(force.current);
    force.current=false;
    const stop=pollWhenVisible(()=>void run(),5*60_000);
    const online=()=>{if(!document.hidden)void run();};
    window.addEventListener('online',online);
    return ()=>{stop();ctrl.abort();window.removeEventListener('online',online);};
  },[scope,tick,cacheKey]);

  useEffect(()=>setQuarterFilter('all'),[scope]);
  const rows = useMemo(() => tickers.map(t => ({ ticker: t, grade: grades[t] || null })), [tickers, grades]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { BLOCKBUSTER: 0, STRONG: 0, MIXED: 0, AVOID: 0, NONE: 0 };
    for (const r of rows) {
      if (r.grade && r.grade.tier) c[r.grade.tier] = (c[r.grade.tier] || 0) + 1;
      else c.NONE++;
    }
    return c;
  }, [rows]);

  const total = tickers.length || 1;

  const sectorBreakdown = useMemo(() => {
    const bySector: Record<string, Record<string, number>> = {};
    for (const r of rows) {
      const sec = r.grade?.sector || 'Uncategorised';
      if (!bySector[sec]) bySector[sec] = { BLOCKBUSTER: 0, STRONG: 0, MIXED: 0, AVOID: 0, NONE: 0, TOTAL: 0 };
      const tier = r.grade?.tier || 'NONE';
      bySector[sec][tier] = (bySector[sec][tier] || 0) + 1;
      bySector[sec].TOTAL = (bySector[sec].TOTAL || 0) + 1;
    }
    return Object.entries(bySector).sort((a, b) => b[1].TOTAL - a[1].TOTAL);
  }, [rows]);

  // zzz294 — unique quarters across portfolio, sorted newest first
  const quartersInPortfolio = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) if (r.grade?.quarter) set.add(r.grade.quarter);
    const rank = (s: string) => { const m = /Q(\d)\s+FY(\d+)/.exec(s); return m ? parseInt(m[2]) * 10 + parseInt(m[1]) : 0; };
    return Array.from(set).sort((a, b) => rank(b) - rank(a));
  }, [rows]);
  const filtered = useMemo(() => {
    let out = tierFilter === 'all' ? rows : rows.filter(r => (tierFilter === 'NONE' ? !r.grade : r.grade?.tier === tierFilter));
    if (quarterFilter !== 'all') out = out.filter(r => r.grade?.quarter === quarterFilter);
    return out;
  }, [rows, tierFilter, quarterFilter]);

  const sorted = useMemo(() => {
    const s = [...filtered];
    s.sort((a, b) => {
      if (sortBy === 'tier') {
        return (TIER_ORDER[b.grade?.tier || ''] || 0) - (TIER_ORDER[a.grade?.tier || ''] || 0);
      }
      if (sortBy === 'filing') return (b.grade?.filing_date || '').localeCompare(a.grade?.filing_date || '');
      if (sortBy === 'score') return (b.grade?.composite_score || 0) - (a.grade?.composite_score || 0);
      return a.ticker.localeCompare(b.ticker);
    });
    return s;
  }, [filtered, sortBy]);

  const openInEO = (ticker: string, filing_date: string) => {
    try {
      window.location.href = filing_date?`/earnings-opportunities?date=${encodeURIComponent(filing_date)}#eo-card-${encodeURIComponent(ticker)}`:`/stock-sheet?market=IN&ticker=${encodeURIComponent(ticker)}`;
    } catch {}
  };

  const clearFilter = () => setTierFilter('all');
  const confirmed=filtered.filter(r=>r.grade&&!r.grade.estimated);
  const provisional=filtered.filter(r=>r.grade?.estimated);
  const weak=confirmed.filter(r=>r.grade?.tier==='AVOID'||r.grade?.tier==='MIXED')
    .sort((a,b)=>TIER_ORDER[a.grade!.tier]-TIER_ORDER[b.grade!.tier]||String(b.grade!.filing_date).localeCompare(a.grade!.filing_date));
  const top=confirmed.filter(r=>r.grade?.tier==='BLOCKBUSTER'||r.grade?.tier==='STRONG')
    .sort((a,b)=>(b.grade!.composite_score??-1)-(a.grade!.composite_score??-1));

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--mc-text-1)', margin: 0 }}>Portfolio Earnings Grades</h2>
          <p style={{ fontSize: 12, color: 'var(--mc-text-3)', margin: '4px 0 0 0' }}>
            India · {watchlist?'Watchlist (bare symbols treated as NSE)':'Portfolio holdings'} · automatic checks every 15 minutes while open · ≈ marks growth estimates.
            {propTickers.length>tickers.length&&<> {propTickers.length-tickers.length} duplicate or unsupported listings excluded.</>}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {refreshedAt && (
            <span style={{ fontSize: 10, color: 'var(--mc-text-4)' }}>refreshed {new Date(refreshedAt).toLocaleTimeString()}</span>
          )}
          <button onClick={refresh} disabled={loading || !tickers.length} style={{
            padding: '6px 12px', background: 'var(--mc-bg-2)', border: '1px solid var(--mc-border-1)',
            borderRadius: 6, color: 'var(--mc-text-2)', cursor: loading ? 'wait' : 'pointer', fontSize: 12, fontWeight: 700,
            opacity: loading || !tickers.length ? 0.5 : 1,
          }}>{loading ? 'Refreshing...' : 'Refresh'}</button>
        </div>
      </div>

      <section aria-label="Results to review" style={{padding:12,border:'1px solid var(--mc-border-2)',borderRadius:9,marginBottom:12,lineHeight:1.75,fontSize:13}}>
        <b>Results to review · {confirmed.length} graded · {provisional.length} estimated · {filtered.length-confirmed.length-provisional.length} unavailable</b>
        {([['Check risk',weak],['Review strength',top]] as const).map(([label,list])=>list.length>0&&<div key={label}>
          {label} · {list.slice(0,3).map(({ticker,grade:g})=><button type="button" key={ticker} style={{padding:'3px 6px',fontSize:12,color:'var(--mc-cyan)',background:'transparent',border:0,cursor:'pointer'}}
          onClick={()=>openInEO(g!.ticker,g!.filing_date)}>{ticker} · {g!.tier} {g!.composite_score??''} · {g!.quarter} ↗</button>)}
        </div>)}
        {issue&&<div role="alert" style={{color:'var(--mc-warn)'}}>{issue}</div>}
      </section>
      <div style={{fontSize:12,marginBottom:8,color:'var(--mc-text-3)'}}>Tier totals for all quarters include ≈ estimates.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(115px,1fr))', gap: 8, marginBottom: 16 }}>
        {(['BLOCKBUSTER','STRONG','MIXED','AVOID'] as Tier[]).map(tier => {
          const style = TIER_STYLE[tier];
          const n = counts[tier] || 0;
          const pct = Math.round((n / total) * 100);
          const active = tierFilter === tier;
          const disabled = n === 0;
          return (
            <button key={tier}
              onClick={() => { if (!disabled) setTierFilter(active ? 'all' : tier); }}
              disabled={disabled}
              title={disabled ? `No ${style.label} holdings` : (active ? `Click again to clear ${style.label} filter` : `Show only the ${n} ${style.label} holding${n === 1 ? '' : 's'}`)}
              style={{
                padding: 12, background: style.bg,
                border: (active ? '2px solid ' : '1px solid ') + style.border, borderRadius: 8,
                cursor: disabled ? 'default' : 'pointer', textAlign: 'left',
                opacity: disabled ? 0.78 : 1,
                boxShadow: active ? `0 0 0 2px ${style.border}55` : 'none',
                transition: 'box-shadow 120ms',
              }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: style.fg, marginBottom: 4, letterSpacing: '0.4px' }}>{style.label}{active && ' ✓'}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: style.fg, lineHeight: 1 }}>{n}</div>
              <div style={{ fontSize: 10, color: style.fg, marginTop: 4 }}>{pct}% of {watchlist?'watchlist':'portfolio'}</div>
            </button>
          );
        })}
        {(() => {
          const noneCount = counts.NONE || 0;
          const activeN = tierFilter === 'NONE';
          const disabledN = noneCount === 0;
          return (<button
            onClick={() => { if (!disabledN) setTierFilter(activeN ? 'all' : 'NONE'); }}
            disabled={disabledN}
            title={disabledN ? 'No NO GRADE holdings' : (activeN ? 'Click again to clear NO GRADE filter' : `Show only the ${noneCount} NO GRADE holding${noneCount === 1 ? '' : 's'}`)}
            style={{
              padding: 12, background: '#1F2937',
              border: (activeN ? '2px solid ' : '1px solid ') + '#475569', borderRadius: 8,
              cursor: disabledN ? 'default' : 'pointer', textAlign: 'left',
              opacity: disabledN ? 0.78 : 1,
              boxShadow: activeN ? '0 0 0 2px #47556955' : 'none',
              transition: 'box-shadow 120ms',
            }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8', marginBottom: 4, letterSpacing: '0.4px' }}>NO GRADE{activeN && ' ✓'}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#94A3B8', lineHeight: 1 }}>{noneCount}</div>
            <div style={{ fontSize: 10, color: '#cbd5e1', marginTop: 4 }}>{Math.round((noneCount / total) * 100)}% unavailable</div>
          </button>);
        })()}
      </div>

      {/* zzz294 — quarter filter chip row */}
      {quartersInPortfolio.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--mc-text-4)', letterSpacing: '0.4px', marginRight: 4 }}>QUARTER:</span>
          <button onClick={() => setQuarterFilter('all')} style={{
            padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700,
            background: quarterFilter === 'all' ? 'var(--mc-cyan)' : 'var(--mc-bg-2)',
            color: quarterFilter === 'all' ? '#000' : 'var(--mc-text-3)',
            border: '1px solid var(--mc-border-1)', cursor: 'pointer',
          }}>All</button>
          {quartersInPortfolio.map(q => {
            const active = quarterFilter === q;
            const count = rows.filter(r => r.grade?.quarter === q).length;
            return (
              <button key={q} onClick={() => setQuarterFilter(active ? 'all' : q)} style={{
                padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                background: active ? 'var(--mc-cyan)' : 'var(--mc-bg-2)',
                color: active ? '#000' : 'var(--mc-text-2)',
                border: '1px solid var(--mc-border-1)', cursor: 'pointer',
              }}>{q} <span style={{ opacity: 0.6, fontFamily: 'ui-monospace, monospace', fontSize: 9 }}>{count}</span></button>
            );
          })}
        </div>
      )}
      {tierFilter !== 'all' && (
        <div style={{ marginBottom: 10 }}>
          <button onClick={clearFilter} style={{ fontSize: 11, color: 'var(--mc-cyan)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
            × Clear filter ({tierFilter})
          </button>
        </div>
      )}

      {/* Sector rollup */}
      {sectorBreakdown.length > 0 && (
        <details style={{ marginBottom: 16, background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 8, padding: '10px 12px' }}>
          <summary style={{ fontSize: 11, fontWeight: 800, color: 'var(--mc-text-3)', cursor: 'pointer', letterSpacing: '0.4px' }}>
            SECTOR ROLLUP · {sectorBreakdown.length} sector{sectorBreakdown.length !== 1 ? 's' : ''}
          </summary>
          <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
            {sectorBreakdown.map(([sec, c]) => (
              <div key={sec} style={{ display: 'grid', gridTemplateColumns: '1fr repeat(5, 60px) 60px', gap: 6, alignItems: 'center', fontSize: 11, padding: '4px 0', borderBottom: '1px solid var(--mc-border-1)' }}>
                <div style={{ color: 'var(--mc-text-2)', fontWeight: 700 }}>{sec}</div>
                <div style={{ textAlign: 'right', color: TIER_STYLE.BLOCKBUSTER.fg }}>{c.BLOCKBUSTER || 0}</div>
                <div style={{ textAlign: 'right', color: TIER_STYLE.STRONG.fg }}>{c.STRONG || 0}</div>
                <div style={{ textAlign: 'right', color: TIER_STYLE.MIXED.fg }}>{c.MIXED || 0}</div>
                <div style={{ textAlign: 'right', color: TIER_STYLE.AVOID.fg }}>{c.AVOID || 0}</div>
                <div style={{ textAlign: 'right', color: 'var(--mc-text-4)' }}>{c.NONE || 0}</div>
                <div style={{ textAlign: 'right', color: 'var(--mc-text-2)', fontWeight: 700 }}>{c.TOTAL || 0}</div>
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr repeat(5, 60px) 60px', gap: 6, fontSize: 9, color: 'var(--mc-text-4)', marginTop: 2 }}>
              <div>SECTOR</div><div style={{ textAlign: 'right' }}>BB</div><div style={{ textAlign: 'right' }}>ST</div>
              <div style={{ textAlign: 'right' }}>MX</div><div style={{ textAlign: 'right' }}>AV</div>
              <div style={{ textAlign: 'right' }}>NONE</div><div style={{ textAlign: 'right' }}>TOTAL</div>
            </div>
          </div>
        </details>
      )}

      {tickers.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--mc-text-4)', border: '1px dashed var(--mc-border-1)', borderRadius: 8 }}>
          {watchlist?'Add NSE symbols to My Watchlist to see their grades here.':'No supported Indian holdings to review.'}
        </div>
      ) : !sorted.length ? (
        <div style={{padding:14}}>No reports match these filters. <button onClick={()=>{setTierFilter('all');setQuarterFilter('all')}}>Clear filters</button></div>
      ) : (
        <div style={{ background: 'var(--mc-bg-1)', border: '1px solid var(--mc-border-1)', borderRadius: 8, containerType:'inline-size', overflowX:'auto' }}>
          <style>{`
            .mc-grade-row > div {min-width:0;overflow-wrap:anywhere}
            @container (max-width: 760px) {
              .mc-grade-sort { display:flex!important;flex-wrap:wrap;gap:12px }
              .mc-grade-sort > div:nth-child(2),.mc-grade-sort > div:nth-child(5),.mc-grade-sort > div:nth-child(7){display:none}
              .mc-grade-sort::before{content:'SORT'}
              .mc-grade-row {grid-template-columns: minmax(0,1fr) minmax(110px,1fr)!important;gap:7px}
              .mc-grade-row > div:nth-child(2){grid-column:1/-1;grid-row:2}
              .mc-grade-row > div:nth-child(3){text-align:right}
              .mc-grade-row > div:nth-child(5){text-align:right}
              .mc-grade-row > div:nth-child(6){text-align:left!important}
              .mc-grade-row > div:nth-child(6)::before{content:'Score  ';font-weight:400}
              .mc-grade-row > div:nth-child(7)::before{content:'PEAD  ';font-weight:400}
            }
          `}</style>
          <div className="mc-grade-sort" style={{ display: 'grid', gridTemplateColumns: '110px 1fr 120px 110px 100px 70px 70px',
              background: 'var(--mc-bg-2)', padding: '8px 12px', fontSize: 10, fontWeight: 800,
              color: 'var(--mc-text-3)', letterSpacing: '0.5px', borderBottom: '1px solid var(--mc-border-1)' }}>
            <div style={{ cursor: 'pointer' }} onClick={() => setSortBy('ticker')}>TICKER {sortBy === 'ticker' && '↑'}</div>
            <div>COMPANY / SECTOR</div>
            <div style={{ cursor: 'pointer' }} onClick={() => setSortBy('tier')}>TIER {sortBy === 'tier' && '↓'}</div>
            <div style={{ cursor: 'pointer' }} onClick={() => setSortBy('filing')}>FILING {sortBy === 'filing' && '↓'}</div>
            <div>QUARTER</div>
            <div style={{ cursor: 'pointer', textAlign: 'right' }} onClick={() => setSortBy('score')}>SCORE {sortBy === 'score' && '↓'}</div>
            <div style={{ textAlign: 'right' }} title="PEAD (price score post-earnings)">PEAD</div>
          </div>
          {sorted.map(({ ticker, grade }) => {
            const style = grade ? TIER_STYLE[grade.tier] : null;
            return (
              <div key={ticker} className="mc-grade-row" style={{
                display: 'grid', gridTemplateColumns: '110px 1fr 120px 110px 100px 70px 70px',
                padding: '10px 12px', fontSize: 12, borderBottom: '1px solid var(--mc-border-1)',
                alignItems: 'center',
              }}>
                <div style={{ fontWeight: 700, color: 'var(--mc-cyan)' }}>{ticker}</div>
                <div style={{ color: 'var(--mc-text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {grade?.company || <span style={{ color: 'var(--mc-text-4)' }}>—</span>}
                  {grade?.sector && (<span style={{ color: 'var(--mc-text-4)', fontSize: 10, marginLeft: 8 }}>· {grade.sector}</span>)}
                </div>
                <div>
                  {grade && style ? (
                    <button onClick={() => openInEO(grade.ticker, grade.filing_date)} title={(grade as any).estimated ? `Not graded yet — estimated from the ${grade.quarter} figures: revenue ${(grade as any).rev_yoy != null ? `${(grade as any).rev_yoy > 0 ? '+' : ''}${(grade as any).rev_yoy}%` : '—'}, profit ${(grade as any).pat_yoy != null ? `${(grade as any).pat_yoy > 0 ? '+' : ''}${(grade as any).pat_yoy}%` : '—'} vs a year ago.${(grade as any).prev ? ` Last graded: ${(grade as any).prev}.` : ''}` : 'Open card in Earnings Opportunities'} style={{
                      background: style.bg, border: `1px solid ${style.border}`, color: style.fg,
                      padding: '4px 10px', borderRadius: 4, fontSize: 10, fontWeight: 800,
                      cursor: 'pointer', letterSpacing: '0.4px',
                    }}>{(grade as any).estimated ? `≈ ${style.label}` : style.label}</button>
                  ) : (
                    <span style={{ color: 'var(--mc-text-4)', fontSize: 10, fontWeight: 700 }}>NO GRADE</span>
                  )}
                </div>
                <div style={{ color: 'var(--mc-text-3)', fontSize: 11 }}>{grade?.filing_date || ((grade as any)?.estimated ? <span style={{ fontStyle: 'italic' }} title="Results are out but this day has not been graded yet">not graded yet</span> : '—')}</div>
                <div style={{ color: 'var(--mc-text-3)', fontSize: 11 }}>{grade?.quarter || '—'}</div>
                <div style={{ textAlign: 'right', color: 'var(--mc-text-2)', fontWeight: 700 }}>{grade?.composite_score ?? ((grade as any)?.estimated ? <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--mc-text-4)' }}>{(grade as any).rev_yoy != null ? `R ${Math.round((grade as any).rev_yoy)}% · P ${Math.round((grade as any).pat_yoy ?? 0)}%` : '—'}</span> : '—')}</div>
                <div style={{ textAlign: 'right', fontWeight: 700, fontSize: 11 }}>{(() => {
                  const real = (grade as any)?.pead_score;
                  const proxy = (grade as any)?.pead_proxy;
                  if (typeof real === 'number') {
                    const color = real >= 70 ? 'var(--mc-bullish)' : real >= 50 ? 'var(--mc-warn)' : 'var(--mc-text-3)';
                    return <span style={{ color }}>{real}</span>;
                  }
                  if (typeof proxy === 'number') {
                    return <span title="Proxy PEAD from earnings-scan fundamentals score (real PEAD unavailable — ticker not in graded pipeline)" style={{ color: 'var(--mc-text-4)', fontStyle: 'italic', fontWeight: 500 }}>≈{proxy}</span>;
                  }
                  return <span style={{ color: 'var(--mc-text-4)' }}>—</span>;
                })()}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
