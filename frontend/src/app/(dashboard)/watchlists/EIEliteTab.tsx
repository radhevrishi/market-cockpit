'use client';
// Moved verbatim out of page.tsx (pure refactor, no behaviour change).
import { pollWhenVisible } from '@/lib/client-fetch';
import { fetchBenchShared } from '@/lib/bench-client';
import { marketDate } from '@/lib/exchange-calendar';
import { dueEliteFilings, recentFiling, quarterFromPeriod,quarterOrder } from '@/lib/portfolio-grade-read';
import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import TickerExportToolbar from '@/components/TickerExportToolbar';
import { EI_ELITE_LS_KEY, EI_ELITE_HIDDEN_KEY } from './constants';
import { type EIEliteRow } from './types';

export function EIEliteTab() {
  const [rows, setRows] = useState<EIEliteRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [lastFetch, setLastFetch] = useState<number | null>(null);
  const [sort, setSort] = useState<{col: string; dir: 'asc'|'desc'}>({col: 'score', dir: 'desc'});
  // zzz266 — Quality Preset default ON: Sales≥20, PAT≥20, EPS≥25, OPM≥11
  const [qualityPreset, setQualityPreset] = useState(true);
  // zzz267 — time window selector; period filtered on scan result
  const [timeWindow, setTimeWindow] = useState<'all' | '7d' | '1m' | '2m' | '3m'>('all');
  const [notice,setNotice]=useState('');
  const running=useRef(false);
  const attempts = useRef<Record<string,number>>({});
  const attemptKey=EI_ELITE_LS_KEY+':checks:v1';
  const today=marketDate('IN',new Date());
  // Load from cache on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(EI_ELITE_LS_KEY);
      if (!raw) return;
      const cached = JSON.parse(raw);
      if (cached && Array.isArray(cached.rows) && typeof cached.ts === 'number') {
        setRows(cached.rows);
        setLastFetch(cached.ts);
      }
    } catch {}
  }, []);
  // zzz263 — hidden set: tickers user has manually removed (× button).
  // Never re-added by auto-sync so removals are permanent unless user restores.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(EI_ELITE_HIDDEN_KEY);
      if (raw) setHidden(new Set(JSON.parse(raw)));
    } catch {}
  }, []);
  const hiddenNow=useRef(hidden);
  useEffect(()=>{hiddenNow.current=hidden},[hidden]);
  const removeRow = useCallback((sym: string) => {
    const symUp = sym.toUpperCase();
    setHidden((prev) => {
      const next = new Set(prev); next.add(symUp);
      try { localStorage.setItem(EI_ELITE_HIDDEN_KEY, JSON.stringify(Array.from(next))); } catch {}
      return next;
    });
    setRows((prev) => {
      const next = prev.filter(r => r.symbol.toUpperCase() !== symUp);
      try { localStorage.setItem(EI_ELITE_LS_KEY, JSON.stringify({ rows: next, ts: Date.now() })); } catch {}
      return next;
    });
  }, []);
  // zzz263 — Full Screener-universe sticky sync. Mirrors what EI page does:
  // (1) fetch /api/market/quotes to get all NSE tickers (~2317)
  // (2) worker-pool through /api/market/earnings-scan in 15-ticker batches
  // (3) filter EXCELLENT+STRONG within 30 days of filing
  // (4) ADDITIVE merge — new tickers added, existing kept; nothing auto-removed
  // (5) User-hidden set persists across syncs
  const fetchElite = useCallback(async (auto=false,signal?:AbortSignal) => {
    if(running.current||signal?.aborted)return;
    running.current=true;
    const checks=new Map<string,{date:string;quarter:string}>();
    try{
    setLoading(true);setNotice('');
    setProgress('Loading Screener universe…');
    // Step 1: full stock list
    let allStocks: string[] = [];
    try {
      const bench=await fetchBenchShared();
      if(signal?.aborted)return;
      const day=marketDate('IN',new Date());
      for(const row of Array.isArray(bench?.entries)?bench.entries:[]){
        const t=String(row?.ticker||'').toUpperCase();
        const date=String(row?.filing_date||'').slice(0,10);
        if(/^[A-Z0-9&-]+$/.test(t)&&recentFiling(date,'3m',day)&&date>(checks.get(t)?.date??''))
          checks.set(t,{date,quarter:row.quarter});
      }
      if(auto){
        if(!Array.isArray(bench?.entries)||bench.stale)throw Error();
        try{
          const saved=JSON.parse(localStorage.getItem(attemptKey)||'{}');
          attempts.current=Object.fromEntries(Object.entries(saved).filter(([,at])=>Number.isFinite(at)&&day&&Date.now()-Number(at)<4*3600_000)) as Record<string,number>;
        }catch{}
        allStocks=dueEliteFilings(checks,hiddenNow.current,attempts.current,Date.now());
        if(!allStocks.length){setNotice('No dated bench entries due for another check.');return;}
      }else{
      const qres = await fetch('/api/market/quotes?market=india&fields=ticker', { cache: 'no-store',signal:AbortSignal.timeout(20000) });
      if (!qres.ok) throw new Error('Failed to load stock list');
      const qj = await qres.json();
      allStocks = (Array.isArray(qj?.stocks) ? qj.stocks : [])
        .map((s: any) => s?.ticker).filter((t: any): t is string => typeof t === 'string' && t.length > 0);
      if(!allStocks.length)throw Error();
      }
    } catch {
      setNotice('Could not read the latest names. Saved results remain visible.'); return;
    }
    // Step 2: worker-pool batched scan
    const BATCH = 15, WORKERS = auto?1:4;
    let failed=0;
    const batches: string[][] = [];
    for (let i = 0; i < allStocks.length; i += BATCH) batches.push(allStocks.slice(i, i + BATCH));
    let cursor = 0, done = 0;
    const claimNext = (): string[] | null => cursor < batches.length ? batches[cursor++] : null;
    const acc: EIEliteRow[] = [];
    const worker = async () => {
      while (!signal?.aborted) {
        const batch = claimNext();
        if (!batch) return;
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 20000);
          const url = '/api/market/earnings-scan?symbols=' + encodeURIComponent(batch.join(','));
          const r = await fetch(url, { cache: 'no-store', signal: signal?AbortSignal.any([signal,ctl.signal]):ctl.signal });
          clearTimeout(timer);
          if(!r.ok)failed++;
          if (r.ok) {
            const j = await r.json();
            const cards = Array.isArray(j?.cards) ? j.cards : Array.isArray(j?.data) ? j.data : [];
            for (const c of cards) {
              const symbol=String(c?.symbol||c?.ticker||'').toUpperCase();
              if(!batch.includes(symbol))continue;
              const hit=checks.get(symbol);
              const period=quarterFromPeriod(c?.period);
              const aligned=period&&quarterOrder(period)===quarterOrder(hit?.quarter);
              if(auto&&!aligned)continue;
              if(c.dataAge==='missing')continue;
              const grade = c?.grade || c?.tier;
              if (grade !== 'EXCELLENT' && grade !== 'STRONG') continue;
              const qs = Array.isArray(c.quarters) ? c.quarters : [];
              const lastQ = qs[qs.length - 1] || {};
              acc.push({
                symbol: (c.symbol || c.ticker || '').toUpperCase(), company: c.company || c.name || '',
                grade, score: c.totalScore ?? c.total_score ?? c.score,
                pe: c.pe, marketCapCr: c.mcap ?? c.marketCapCr ?? c.market_cap_cr,
                revenueYoy: c.revenueYoY ?? c.revenueYoy ?? c.rev_yoy_pct ?? c.sales_yoy_pct,
                patYoy: c.patYoY ?? c.patYoy ?? c.pat_yoy_pct,
                epsYoy: c.epsYoY ?? c.epsYoy ?? c.eps_yoy_pct,
                opmPct: lastQ.opm ?? c.opmPct ?? c.opm_pct,
                guidance: c.guidance, price: c.cmp ?? c.price ?? c.currentPrice,
                d1_close_pct: c.d1_close_pct ?? c.d1_pct, // zzz266: dropped priceScore fallback (was 50 default)
                filed_date: aligned?hit?.date:(c.filed_date??c.filing_date??c.resultDate), period: c.period ?? lastQ.period,
                fetched_at: new Date().toISOString(),
              });
            }
          }
        } catch {failed++;}
        done++;
        setProgress(`Scanning ${done}/${batches.length} batches (${acc.length} elite found so far)…`);
      }
    };
    await Promise.all(Array.from({length: WORKERS}, () => worker()));
    if(signal?.aborted)return;
    if(auto){
      for(const sym of allStocks)attempts.current[sym+':'+checks.get(sym)!.date]=Date.now();
      try{localStorage.setItem(attemptKey,JSON.stringify(attempts.current));}catch{}
    }
    if(failed===batches.length){setNotice('No scan results available. Keeping saved grades.');return;}
    const freshOnly=acc.filter(r=>!hiddenNow.current.has(r.symbol));
    setRows((prev) => {
      const merged = new Map<string, EIEliteRow>();
      for (const r of prev) if (!hiddenNow.current.has(r.symbol.toUpperCase())) merged.set(r.symbol.toUpperCase(), r);
      for (const r of freshOnly) {
        const prev=merged.get(r.symbol);
        if(!prev||quarterOrder(quarterFromPeriod(r.period))>=quarterOrder(quarterFromPeriod(prev.period)))merged.set(r.symbol,r);
      }
      const arr = Array.from(merged.values());

      try { localStorage.setItem(EI_ELITE_LS_KEY, JSON.stringify({ rows: arr, ts: Date.now() })); } catch {}
      return arr;
    });
    setNotice((auto?'Recent bench':'Full list')+' · '+allStocks.length+' requested · '+freshOnly.length+' qualifying'+(failed?' · '+failed+' batches unavailable':''));
    setLastFetch(Date.now());
    }finally{running.current=false;setLoading(false);setProgress(null);}
  }, []);
  useEffect(()=>{
    const ctrl=new AbortController();
    const stop=pollWhenVisible(()=>void fetchElite(true,ctrl.signal),15*60_000,{runImmediately:true,jitterMs:0});
    return ()=>{ctrl.abort();stop();};
  },[fetchElite]);
  const dated=useMemo(()=>rows.filter(r=>!hidden.has(r.symbol)&&recentFiling(r.filed_date,timeWindow,today)),[rows,timeWindow,today,hidden]);
  const sorted = useMemo(() => {
    // zzz266 — apply Quality Preset filter (Sales≥20, PAT≥20, EPS≥25, OPM≥11) before sort
    const filtered = qualityPreset
      ? dated.filter((r) => {
          const s = typeof r.revenueYoy === 'number' ? r.revenueYoy : -Infinity;
          const pt = typeof r.patYoy === 'number' ? r.patYoy : -Infinity;
          const ep = typeof r.epsYoy === 'number' ? r.epsYoy : -Infinity;
          const om = typeof r.opmPct === 'number' ? r.opmPct : -Infinity;
          return s >= 20 && pt >= 20 && ep >= 25 && om >= 11;
        })
      : dated;
    return [...filtered].sort((a: any, b: any) => {
      const av = a[sort.col], bv = b[sort.col];
      if (typeof av === 'number' && typeof bv === 'number') return sort.dir === 'asc' ? av - bv : bv - av;
      const as = String(av || ''), bs = String(bv || '');
      return sort.dir === 'asc' ? as.localeCompare(bs) : bs.localeCompare(as);
    });
  }, [dated, sort, qualityPreset]);
  const onSort = (col: string) => setSort((s) => s.col === col ? { col, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'desc' });
  const arrow = (c: string) => sort.col === c ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  const fmtPct = (v: any) => typeof v === 'number' && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}%` : '—';
  const fmtNum = (v: any) => typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '—';
  const fmtMcap = (v: any) => typeof v === 'number' && v > 0 ? (v >= 100000 ? `₹${(v/100000).toFixed(1)}L` : v >= 1000 ? `₹${(v/1000).toFixed(1)}k` : `₹${Math.round(v)}`) : '—';
  const pctCol = (v: any) => (typeof v === 'number' && v >= 0) ? 'var(--mc-bullish)' : (typeof v === 'number' ? 'var(--mc-bearish)' : 'var(--mc-text-4)');
  const excellents = dated.filter(r => r.grade === 'EXCELLENT').length;
  const strongs = dated.filter(r => r.grade === 'STRONG').length;
  // zzz268 — export toolbar respects Quality Preset filter (use sorted, not rows)
  const filteredExcellents = sorted.filter(r => r.grade === 'EXCELLENT').length;
  const filteredStrongs = sorted.filter(r => r.grade === 'STRONG').length;
  const allTickers = sorted.map(r => r.symbol);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: 'var(--mc-text-2)' }}>
          <strong style={{ color: '#8B5CF6' }}>🎖️ EI Elite</strong> · Saved EXCELLENT and STRONG results · stocks stay until removed
        </div>
        <div style={{ display: 'flex', gap: 6, fontSize: 11 }}>
          {/* zzz268 — show filtered counts when preset ON so header matches export */}
          <span style={{ padding: '2px 8px', background: 'color-mix(in srgb, #10B981 15%, transparent)', color: '#10B981', borderRadius: 4, fontWeight: 700 }}>
            EXCELLENT · {qualityPreset ? `${filteredExcellents}/${excellents}` : excellents}
          </span>
          <span style={{ padding: '2px 8px', background: 'color-mix(in srgb, #22D3EE 15%, transparent)', color: '#22D3EE', borderRadius: 4, fontWeight: 700 }}>
            STRONG · {qualityPreset ? `${filteredStrongs}/${strongs}` : strongs}
          </span>
          {qualityPreset && (
            <span style={{ padding: '2px 8px', background: 'color-mix(in srgb, #F59E0B 15%, transparent)', color: '#F59E0B', borderRadius: 4, fontWeight: 700 }}>Total · {sorted.length}</span>
          )}
        </div>
        {/* zzz266 — Quality Preset toggle, default ON */}
        <button onClick={() => setQualityPreset(v => !v)} title="Toggle Quality Preset: Sales≥20, PAT≥20, EPS≥25, OPM≥11. Same institutional gate as Conviction Beats."
          style={{ padding: '6px 12px', fontSize: 11.5, fontWeight: 800, borderRadius: 6, background: qualityPreset ? '#F59E0B' : 'none', border: '1px solid #F59E0B', color: qualityPreset ? '#0B1220' : '#F59E0B', cursor: 'pointer' }}>
          ⚡ Quality Preset {qualityPreset ? '✓ ON' : 'OFF'}
        </button>
        {/* zzz267 — Time window selector */}
        <span style={{ fontSize: 10.5, color: 'var(--mc-text-4)', fontWeight: 700, letterSpacing: '0.3px', marginLeft: 8 }}>WINDOW:</span>
        <div style={{ display: 'flex', gap: 3 }}>
          {(['all','7d', '1m', '2m', '3m'] as const).map((w) => (
            <button key={w} onClick={() => setTimeWindow(w)}
              title={w==='all'?'Include undated results':'Filter on the reported date. Excludes undated results.'}
              style={{ padding: '5px 10px', fontSize: 11, fontWeight: 700, borderRadius: 5, background: timeWindow === w ? '#22D3EE' : 'none', border: '1px solid #22D3EE', color: timeWindow === w ? '#0B1220' : '#22D3EE', cursor: 'pointer' }}>
              {w==='all'?'All':w==='7d'?'7D':w==='1m'?'30D':w==='2m'?'60D':'90D'}
            </button>
          ))}
        </div>
        <button onClick={()=>void fetchElite()} disabled={loading}
          style={{ padding: '6px 12px', fontSize: 11.5, fontWeight: 700, borderRadius: 6, background: 'none', border: '1px solid #8B5CF6', color: '#8B5CF6', cursor: loading ? 'wait' : 'pointer' }}>
          {loading ? '⏳ Fetching…' : 'Scan full list'}
        </button>
        {hidden.size > 0 && (
          <button onClick={() => {
            if (!confirm(`Restore all ${hidden.size} hidden tickers? They will be eligible for re-add on next sync.`)) return;
            setHidden(new Set());attempts.current={};try{localStorage.removeItem(attemptKey)}catch{}
            try { localStorage.removeItem(EI_ELITE_HIDDEN_KEY); } catch {}
          }} style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700, borderRadius: 6, background: 'none', border: '1px solid var(--mc-text-4)', color: 'var(--mc-text-3)', cursor: 'pointer' }}>
            ↩ Restore ({hidden.size})
          </button>
        )}
        {lastFetch && (
          <span style={{ fontSize: 10.5, color: 'var(--mc-text-4)' }}>
            Last scan · {new Date(lastFetch).toLocaleString()}
          </span>
        )}
      </div>
      <section aria-label="Elite review" style={{fontSize:13,lineHeight:1.75}}>
        <b>{sorted.length} shown · {dated.length} in window · {rows.length} saved</b>
        <div>Automatic scan · Up to 15 recent Conviction filings every 15 minutes while open. Use the full scan for other stocks.</div>
        {notice&&<div role="status">{notice}</div>}
        {sorted.slice(0,3).map(r=><div key={r.symbol}>
          <a style={{color:'var(--mc-cyan)'}} href={'/stock-sheet?market=IN&ticker='+encodeURIComponent(r.symbol)}>{r.symbol} ↗</a>
          {' · '+(r.period||'Period unavailable')+' · Sales YoY '+fmtPct(r.revenueYoy)+' · PAT YoY '+fmtPct(r.patYoy)+' · OPM '+fmtPct(r.opmPct)}
        </div>)}
      </section>
      {progress && (
        <div style={{ padding: '8px 12px', background: 'color-mix(in srgb, #8B5CF6 8%, transparent)', border: '1px solid color-mix(in srgb, #8B5CF6 25%, transparent)', borderRadius: 6, fontSize: 11.5, color: '#8B5CF6' }}>
          {progress}
        </div>
      )}
      {rows.length === 0 && !loading && (
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--mc-text-3)', background: 'var(--mc-bg-1)', border: '1px dashed var(--mc-bg-4)', borderRadius: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--mc-text-2)', marginBottom: 6 }}>No EI Elite data yet</div>
          <div style={{ fontSize: 12 }}>1. Pick a time window (7D / 1M / 2M / 3M) — smaller windows scan fewer quarters<br/>2. Click <strong>🔄 Refresh</strong> to scan the Screener universe once<br/>Subsequent visits show cached data (never auto-fetches).</div>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <TickerExportToolbar
            compact
            tickers={allTickers}
            groups={[
              // zzz268 — groups reflect filtered subset (Quality Preset ON respected)
              { label: 'EXCELLENT', emoji: '⭐', tickers: sorted.filter(r => r.grade === 'EXCELLENT').map(r => r.symbol), color: '#10B981' },
              { label: 'STRONG', emoji: '🔵', tickers: sorted.filter(r => r.grade === 'STRONG').map(r => r.symbol), color: '#22D3EE' },
            ]}
            exchange="NSE"
            filenameHint="ei-elite"
            tickerCompanyMap={sorted.reduce<Record<string, string>>((acc, r) => { if (r.symbol && r.company) acc[r.symbol.toUpperCase()] = r.company; return acc; }, {})}
          />
          <div style={{ background: 'var(--mc-bg-1)', border: '1px solid var(--mc-bg-4)', borderRadius: 10, overflow: 'auto', maxHeight: '75vh' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'ui-sans-serif, system-ui' }}>
              <thead style={{ position: 'sticky', top: 0, background: 'var(--mc-bg-1)', zIndex: 1 }}>
                <tr>
                  {[
                    ['grade', 'Grade'], ['symbol', 'Ticker'], ['company', 'Company'], ['period', 'Period'],
                    ['score', 'Score'], ['pe', 'P/E'], ['marketCapCr', 'MktCap'],
                    ['revenueYoy', 'Rev YoY'], ['patYoy', 'PAT YoY'], ['epsYoy', 'EPS YoY'], ['opmPct', 'OPM'],
                    ['filed_date', 'Filed'], ['guidance', 'Guidance']
                  ].map(([k, l]) => (
                    <th key={k} onClick={() => onSort(k)}
                      style={{ fontSize: 10, fontWeight: 800, color: 'var(--mc-text-3)', padding: '6px 8px', borderBottom: '1px solid var(--mc-bg-4)', cursor: 'pointer', textAlign: 'left', letterSpacing: '0.3px', textTransform: 'uppercase', whiteSpace: 'nowrap', userSelect: 'none' }}>
                      {l}{arrow(k)}
                    </th>
                  ))}
                  <th style={{ fontSize: 10, fontWeight: 800, color: 'var(--mc-text-3)', padding: '6px 8px', borderBottom: '1px solid var(--mc-bg-4)', textAlign: 'center' }}>·</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const gColor = r.grade === 'EXCELLENT' ? '#10B981' : '#22D3EE';
                  return (
                    <tr key={r.symbol} data-ticker={r.symbol} data-market="IN" style={{ transition: 'background 0.1s' }}
                      onMouseEnter={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'var(--mc-bg-2)'; }}
                      onMouseLeave={(ev) => { (ev.currentTarget as HTMLElement).style.background = 'transparent'; }}>
                      <td style={{ fontSize: 10, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', color: gColor, fontWeight: 800 }}>{r.grade}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', fontFamily: 'ui-monospace, monospace', fontWeight: 700 }}>{r.symbol}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', color: 'var(--mc-text-1)', maxWidth: 250, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.company}</td>
                      <td style={{ fontSize: 10.5, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', color: 'var(--mc-text-3)' }}>{r.period || '—'}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right', color: gColor, fontWeight: 700 }}>{r.score ?? '—'}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right' }}>{fmtNum(r.pe)}{typeof r.pe === 'number' ? 'x' : ''}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right', color: 'var(--mc-text-3)' }}>{fmtMcap(r.marketCapCr)}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right', color: pctCol(r.revenueYoy), fontVariantNumeric: 'tabular-nums' as any }}>{fmtPct(r.revenueYoy)}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right', color: pctCol(r.patYoy), fontVariantNumeric: 'tabular-nums' as any }}>{fmtPct(r.patYoy)}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right', color: pctCol(r.epsYoy), fontVariantNumeric: 'tabular-nums' as any }}>{fmtPct(r.epsYoy)}</td>
                      <td style={{ fontSize: 11, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'right' }}>{typeof r.opmPct === 'number' ? r.opmPct.toFixed(1) + '%' : '—'}</td>
                      <td style={{ fontSize: 10.5, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', color: 'var(--mc-text-3)' }}>{r.filed_date || '—'}</td>
                      <td style={{ fontSize: 10.5, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', color: 'var(--mc-text-3)' }}>{r.guidance || '—'}</td>
                      <td style={{ fontSize: 12, padding: '5px 8px', borderBottom: '1px solid var(--mc-bg-3)', textAlign: 'center' }}>
                        <button onClick={() => removeRow(r.symbol)} title="Remove from EI Elite (permanent unless restored)"
                          style={{ background: 'none', border: 'none', color: 'var(--mc-text-4)', cursor: 'pointer', padding: 0, fontSize: 14 }}>×</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
