'use client';
// zzz1192 — Conviction Analytics tab (India on /watchlists, USA on /us-conviction-beats). Reads the bench the Conviction Beats
// tab shows and answers: which themes lead, which are crowded, which are one company's story, and which names to research
// first inside each — with every score broken into named parts. Logic: lib/conviction-analytics.ts (pure).
import {AdrBadge} from '@/components/AdrBadge';
import React, { useEffect, useMemo, useState } from 'react';
import { TrendControl, useTrendGate } from '@/components/conviction/Transformations';
import {useResearchRefresh} from '@/components/conviction/useResearchRefresh';
import {marketDate} from '@/lib/exchange-calendar';
import { symbolKey } from '@/lib/transformation-rank';
import { INDIA_THEMES, US_THEMES } from '@/lib/theme-universe';
import { classifyTheme } from '@/lib/theme-classify';
import { useThemeVerdicts } from '@/lib/theme-confluence';
import { useDecisionsMap } from '@/components/CbMarkControl';
import { cbMarkReader } from '@/lib/cb-decisions';
import {
  analyseBench, industryLabel, shortlist, themeQuadrant, STANCE_META, SMALL_MID_CAP,
  type CaCompany, type CaMarket, type CaRow, type CaTheme, type CaStance,
} from '@/lib/conviction-analytics';

const definitions = new Map([...INDIA_THEMES, ...US_THEMES].map(theme => [theme.id, theme]));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pct = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`);

const C = { text: 'var(--mc-text-0)', dim: 'var(--mc-text-2)', faint: 'var(--mc-text-3)', border: 'var(--mc-border-1)', bg: 'var(--mc-bg-0)', bg2: 'var(--mc-bg-2)', green: '#16A34A', red: '#DC2626', amber: '#D97706', cyan: '#0891B2', blue: '#2453C4' };
const card: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 10, background: C.bg, padding: 14 };
const h2: React.CSSProperties = { fontSize: 13, fontWeight: 900, letterSpacing: 0.3, textTransform: 'uppercase', color: C.dim, margin: '0 0 8px' };

/** Turn a bench entry (India or USA shape) into one analytics row. */
function toRow(e: any, market: CaMarket, ind: Record<string, { ind?: string; sec?: string }>): Omit<CaRow, 'themeName' | 'themeEmoji' | 'tracked' | 'tape' | 'mark'> {
  const t = tickerOf(e.ticker);
  const x = ind[t] || {};
  const sector = industryLabel(e.sector) || industryLabel(x.sec) || null;
  const industry = industryLabel(e.industry) || industryLabel(x.ind) || null;
  const region = market === 'US' ? 'us' : 'india';
  const theme = classifyTheme(sector, industry, region, t, e.company);
  // A symbol can exist on two exchanges. Do not apply a ticker override from
  // the other market when the local sector or industry points elsewhere.
  const themeId = theme && !theme.startsWith(market === 'US' ? 'us-' : 'in-')
    ? classifyTheme(sector, industry, region, null, e.company) : theme;
  const roce = market === 'US' ? num(e.roce?.pct) ?? num(e.roce) : num(e.roce);
  const cfo = market === 'US' ? num(e.cfo_to_pat_ratio) : (Array.isArray(e.annual_cfo_pat) ? num(e.annual_cfo_pat[e.annual_cfo_pat.length - 1]) : null);
  return {
    ticker: t, company: String(e.company || t), market,
    themeId,
    industry: industry || sector || null,
    tier: e.tier, engineScore: num(e.composite_score),
    salesYoY: num(e.sales_yoy_pct), profitYoY: num(e.net_profit_yoy_pct), epsYoY: num(e.eps_yoy_pct),
    opm: num(e.opm_pct), opmPrev: num(e.opm_prev_pct),
    pe: num(e.pe), roce, de: num(e.de_ratio) ?? num(e.debtToEquity), cashToProfit: cfo,
    mcap: market === 'US' ? num(e.market_cap_musd) : num(e.market_cap_cr),
    filingDate: typeof e.filing_date==='string'?e.filing_date.slice(0,10):null, sincePrint: num(e.move_pct), day1: num(e.d1_pct),
  };
}

type Bench = { market: CaMarket; entries: any[] };
const tickerOf = (ticker: unknown) => symbolKey(String(ticker || '').split('@')[0]);

function EvidenceLinks({c}:{c:CaCompany}){
  const base=(c.market==='IN'?'/watchlists?tab=conviction&':'/us-conviction-beats?')+'ticker='+encodeURIComponent(c.ticker);
  return <div style={{display:'flex',flexWrap:'wrap',gap:10,fontSize:12,marginTop:5,color:'var(--mc-info)'}}>
    <a href={base}>Result ↗</a>
    <a href={base+'&view=analytics'}>Drivers ↗</a>
    <a href={base+'&view=calls'}>Call ↗</a>
  </div>;
}

function BenchFocus({companies,picks,review}:{companies:CaCompany[];picks:CaCompany[];review:(s:string)=>void}){
  const entries:{c:CaCompany;heading:string;reason:string}[]=[];
  const add=(c:CaCompany|undefined,heading:string,reason:string)=>{
    if(c&&!entries.some(x=>x.c.ticker===c.ticker))entries.push({c,heading,reason});
  };
  const names=companies.filter(c=>c.mark!=='REJECTED');
  const lead=picks[0];
  const best=lead||names[0];
  add(best,lead?'Leading or emerging theme':'Highest company score',best?.minus[0]||'Check the next filing and the cash conversion trend.');
  const others=names.filter(c=>c!==best);
  const mismatch=others.find(c=>c.tape==='TRIM'||c.tape==='AVOID'||(c.sincePrint??0)<-15);
  add(mismatch,'Price or rotation conflict',mismatch&&mismatch.sincePrint!=null&&mismatch.sincePrint< -15?'Down '+Math.abs(mismatch.sincePrint).toFixed(1)+'% since results. Check for a new disclosure.':'Rotation rated '+mismatch?.tape+'. Check whether peers confirm earnings strength.');
  const risk=others.find(c=>c!==mismatch&&c.cashToProfit!=null&&c.cashToProfit<0.5);
  add(risk,'Check cash conversion','CFO/PAT '+risk?.cashToProfit?.toFixed(2)+'×. Check inventory and receivables.');
  const extended=others.find(c=>c!==mismatch&&c!==risk&&(c.sincePrint??0)>80);
  add(extended,'Check valuation',pct(extended?.sincePrint,1)+' since results. Recheck the earnings needed at this price.');
  if(!entries.length)return null;
  return <section aria-label="Conviction decisions" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(224px,100%),1fr))',gap:8}}>
    {entries.slice(0,3).map(({c,heading,reason},i)=><article key={c.ticker} style={{...card,borderLeft:'3px solid '+(i===0?C.cyan:C.amber),padding:10,overflowWrap:'anywhere',lineHeight:1.55,fontSize:12}}>
      <small style={{color:C.dim,fontWeight:700}}>{heading} · {c.filingDate||'Date unavailable'}</small>
      <div><button style={{fontWeight:800,fontSize:16,cursor:'pointer',color:'var(--mc-info)'}} onClick={()=>review(c.ticker)}>{c.ticker} ↓</button> · {c.score}/100 · {c.themeName}</div>
      <strong>Sales {pct(c.salesYoY,1)} · {c.profitYoY==null?'EPS':'Profit'} {pct(c.profitYoY??c.epsYoY,1)} YoY</strong>
      <div>{reason}</div>
      <EvidenceLinks c={c}/>
    </article>)}
  </section>;
}

export function ConvictionAnalytics(props: Bench) {
  const gate = useTrendGate(props.market,'conviction');
  return <ConvictionAnalyticsPanel {...props} gate={gate} />;
}

// The US bench already subscribes to this market's gate. Reuse its snapshot
// and switch so moving between tabs never introduces a second checkbox.
export function ConvictionAnalyticsPanel({ market, entries, gate }: Bench & { gate: ReturnType<typeof useTrendGate> }) {
  const region = market === 'US' ? 'us' : 'india';
  const { byId, loading: tapeLoading } = useThemeVerdicts(region);
  const decisions = useDecisionsMap();
  const markOf = useMemo(() => cbMarkReader(decisions, market), [decisions, market]);
  const [ind, setInd] = useState<Record<string, { ind?: string; sec?: string }>>({});
  const [feed, setFeed] = useState<'loading'|'partial'|'ready'>('loading');
  const [attempt, retry] = useState(0);
  const [checked,asOf]=useState('');
  const [find,search]=useState('');
  useResearchRefresh(()=>retry(n=>n+1),feed==='partial'?90000:900000);
  const [expanded, setExpanded] = useState(false);
  const [smallMid, setSmallMid] = useState(true);
  const [days, setDays] = useState<number | null>(null);
  const [hideRejected, setHideRejected] = useState(true);
  const [themeSel, setThemeSel] = useState<string | null>(null);
  const [openTheme, setOpenTheme] = useState<string | null>(null);
  const [stanceSel, setStanceSel] = useState<CaStance | null>(null);

  // one entry per company (archived quarters share a ticker — keep the newest filing)
  const latest = useMemo(() => {
    const m = new Map<string, any>();
    for (const e of entries || []) {
      const t = tickerOf(e?.ticker); if (!t) continue;
      const p = m.get(t); if (!p || String(e.filing_date || '') > String(p.filing_date || '')) m.set(t, e);
    }
    return [...m.values()];
  }, [entries]);

  // industry / sector from the stock screener (the bench rarely carries an industry, and the theme map needs one)
  const symbols = useMemo(() => latest.map(e => tickerOf(e.ticker)).sort(), [latest]);
  const tickersKey = symbols.join(',');
  useEffect(() => {
    if (!tickersKey) return;
    const controller = new AbortController();
    setFeed('loading');asOf('');
    const list = tickersKey.split(',');
    // The screener accepts at most 400 symbols. Fetch every batch so changing
    // the EMA filter does not move names into or out of an unclassified tail.
    const batches = Array.from({length: Math.ceil(list.length / 300)}, (_,i) => list.slice(i * 300, (i+1) * 300));
    void Promise.all(batches.map(async batch => {
      try {
        const res = await fetch(`/api/v1/stock-screener?market=${market}&tickers=${encodeURIComponent(batch.join(','))}`, {signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])});
        const data = res.ok ? await res.json() : null;
        return Array.isArray(data?.rows) && (!data.market || data.market === market) ? data.rows : null;
      } catch { return null; }
    })).then(parts => {
      if (controller.signal.aborted) return;
      const fields: Record<string, { ind?: string; sec?: string }> = {};
      for (const r of parts.flat()) if (r?.t) fields[tickerOf(r.t)] = { ind:r.ind, sec:r.sec };
      setInd(fields);
      if(!parts.includes(null))asOf(new Date().toLocaleString());
      else asOf('');
      setFeed(parts.includes(null) ? 'partial' : 'ready');
    });
    return () => controller.abort();
  }, [tickersKey, market, attempt]);

  const today = marketDate(market,new Date());
  const rows: CaRow[] = useMemo(() => latest.filter(e => gate.pass(tickerOf(e.ticker))).map((e) => {
    const r = toRow(e, market, ind);
    const tv = r.themeId ? byId.get(r.themeId) : undefined;
    const definition = r.themeId ? definitions.get(r.themeId) : undefined;
    const st = markOf(r.ticker).decision?.status ?? null;
    return {
      ...r,
      themeName: tv?.name || definition?.name || (r.themeId ? r.themeId.replace(/[-_]/g, ' ') : (r.industry || 'Unclassified')),
      themeEmoji: tv?.emoji || definition?.emoji || (r.themeId ? '◆' : '·'), tracked: !!r.themeId, tape: tv?.verdict ?? null,
      mark: st,
    };
  }).filter((r) => (days == null || !!r.filingDate && r.filingDate<=today && (Date.parse(today) - Date.parse(r.filingDate)) / 86_400_000 < days)
    && (!smallMid || r.mcap == null || r.mcap <= SMALL_MID_CAP[market])
    && (!hideRejected || r.mark !== 'REJECTED')), [latest, market, ind, byId, markOf, days, smallMid, hideRejected, today, gate.pass]);

  const a = useMemo(() => analyseBench(rows, today), [rows, today]);
  const sl = useMemo(() => shortlist(a.themes, { smallMidOnly: smallMid }), [a.themes, smallMid]);
  const activeStance = a.themes.some(t => t.stance === stanceSel) ? stanceSel : null;
  const themesShown = activeStance ? a.themes.filter(t => t.stance === activeStance) : a.themes;
  const selected = a.themes.find(t => t.key === themeSel);
  const names=selected?.companies??a.companies;
  const term=find.trim().toLowerCase();
  const exact=term?names.find(c=>c.ticker.toLowerCase()===term):undefined;
  const compShown=exact?[exact]:term?names.filter(c=>[c.ticker,c.company,c.themeName,c.industry].join(' ').toLowerCase().includes(term)):names;
  const reader=React.useRef<HTMLDivElement>(null);
  const focusCompany=(t:string)=>{
    setThemeSel(null);search(t);
    requestAnimationFrame(()=>reader.current?.scrollIntoView({block:'start'}));
  };
  // A filtered-out theme must not silently reselect itself when the user
  // broadens the bench again. Reset only selections that no longer exist.
  useEffect(() => {
    if (themeSel && !selected) setThemeSel(null);
    if (stanceSel && !activeStance) setStanceSel(null);
    if (openTheme && !a.themes.some(t => t.key === openTheme)) setOpenTheme(null);
  }, [themeSel, selected, stanceSel, activeStance, openTheme, a.themes]);
  const mapped = rows.filter(r => r.themeId).length;
  const unclassified = rows.length - a.themes.reduce((sum,t) => sum + t.n, 0);
  const withVerdict = rows.filter(r => !!r.tape).length;
  const checking = gate.stage.loading || (gate.enabled && !gate.data);
  const capWord = market === 'US' ? '$10B' : '₹25,000 Cr';
  const fmtCap = (v: number | null) => (v == null ? '—' : market === 'US' ? (v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`) : `₹${Math.round(v).toLocaleString('en-IN')} Cr`);
  const chip = (on: boolean, c = C.blue): React.CSSProperties => ({ cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, border: `1px solid ${on ? c : C.border}`, background: on ? `${c}18` : C.bg, color: on ? c : C.dim });

  const stanceCount = (s: CaStance) => a.themes.filter((t) => t.stance === s).length;
  const quad = (q: ReturnType<typeof themeQuadrant>) => a.themes.filter((t) => t.n >= 2 && themeQuadrant(t) === q);

  return (
    <section aria-label="Conviction Analytics" style={{ display: 'grid', gridTemplateColumns:'minmax(0, 1fr)', gap: 14, color: C.text }}>
      {/* controls */}
      <div style={{ ...card, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 10 }}>
        <b style={{ fontSize: 13 }}>📊 Conviction Analytics · {market === 'US' ? 'USA' : 'India'}</b>
        <span style={{ fontSize: 12, color: C.faint }}>{checking ? latest.length+' on the bench' : a.summary.names+' of '+latest.length+' companies after filters'}</span>
        <span style={{ flex: 1 }} />
        <button type="button" style={chip(smallMid, C.green)} onClick={() => setSmallMid((v) => !v)} title={`Market cap up to ${capWord}`}>Small & mid only</button>
        {[null, 90, 45, 30].map((d) => <button key={String(d)} type="button" style={chip(days === d)} onClick={() => setDays(d)}>{d == null ? 'All results' : `Results in ${d}d`}</button>)}
        <button type="button" style={chip(hideRejected, C.red)} onClick={() => setHideRejected((v) => !v)} title="Names you marked REJECTED in the logbook">Hide rejected</button>
      </div>

      <TrendControl gate={gate} symbols={symbols} />
      {!latest.length ? <div role="status" style={card}>No filings on this bench yet.</div>
       : checking ? <div role="status" style={card}>{gate.stage.loading?'Checking weekly stages…':gate.failed ? 'Turn off the EMA filter to analyse this bench without price data.' : 'Waiting for the EMA snapshot…'}</div>
       : !rows.length ? <div role="status" style={card}>No companies pass these filters. {gate.stage.enabled&&"Only confirmed weekly Stage 2 stocks are included. "}{gate.enabled && 'Untick Above 200 EMA to include lower prices and unverified names.'}</div>
       : <>
      <div style={{fontSize:12, color:C.dim, display:'flex', alignItems:'center', flexWrap:'wrap', gap:'4px 12px'}} aria-label="Classification coverage">
        <span><b>Theme coverage</b> · {mapped} mapped · {rows.length - mapped - unclassified} grouped by industry · {unclassified} unclassified</span>
        {checked&&<span>Industry check · {checked}</span>}
        {smallMid&&rows.some(r=>r.mcap==null)&&<span>Includes {rows.filter(r=>r.mcap==null).length} with size unknown</span>}
        {feed === 'loading' && <span role="status">Checking industries…</span>}
        {feed === 'partial' && <span role="alert">Some industry data failed to load. <button type="button" style={chip(false)} onClick={() => retry(i => i + 1)}>Retry industries</button></span>}
        {!!unclassified && <span>Unclassified names appear only in company results and overall statistics.</span>}
      </div>
      <BenchFocus companies={a.companies} picks={sl.flatMap(s=>s.picks)} review={focusCompany}/>
      {/* summary strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {[
          { k: 'Names', v: a.summary.names, sub: `${Math.round(a.summary.blockbusterShare * 100)}% BLOCKBUSTER` },
          { k: 'Themes', v: a.summary.themes, sub: `${stanceCount('LEAD')} leading · ${stanceCount('EMERGING')} emerging` },
          { k: 'Median sales', v: pct(a.summary.salesMed), sub: `profit ${pct(a.summary.profitMed)}` },
          { k: 'Median P/E', v: a.summary.peMed == null ? '—' : Math.round(a.summary.peMed), sub: 'profitable names' },
          { k: 'Rotation agrees', v: withVerdict ? a.summary.aligned : '—', sub: tapeLoading ? 'Loading rotation data…' : withVerdict ? `${a.summary.against} against · ${withVerdict} assessed` : 'No rotation verdicts' },
          { k: 'Biggest theme', v: a.summary.themes ? `${Math.round(a.summary.topThemeShare * 100)}%` : '—', sub: 'of filtered companies', warn: a.summary.topThemeShare >= 0.3 },
        ].map((x) => (
          <div key={x.k} style={{ ...card, padding: 10 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: C.faint, textTransform: 'uppercase' }}>{x.k}</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: (x as any).warn ? C.amber : C.text, fontVariantNumeric: 'tabular-nums' }}>{x.v}</div>
            <div style={{ fontSize: 11, color: C.dim }}>{x.sub}</div>
          </div>
        ))}
      </div>

      {/* research shortlist */}
      <div style={card}>
        <h2 style={h2}>Where to concentrate research</h2>
        <div style={{ fontSize: 12, color: C.dim, marginBottom: 8 }}>Leading and emerging themes, the best two or three names in each (rejected names left out). A theme cap stops one theme dominating — themes turn together. A research order, not a recommendation.</div>
        {sl.length === 0 ? <div style={{ fontSize: 13, color: C.dim }}>No research shortlist for these filters. Check individual filings and the theme coverage above.</div> : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 10 }}>
            {sl.map(({ theme: t, picks, cap }) => (
              <div key={t.key} style={{ border: `1px solid ${STANCE_META[t.stance].color}55`, borderRadius: 8, padding: 10, background: `${STANCE_META[t.stance].color}08` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <b>{t.emoji} {t.name}</b>
                  <span style={{ fontSize: 11, fontWeight: 900, color: STANCE_META[t.stance].color }}>{STANCE_META[t.stance].word} · {t.score}</span>
                </div>
                <div style={{ fontSize: 11, color: C.faint, margin: '2px 0 6px' }}>cap this theme at ~{cap}% of new money · {t.n} names</div>
                {picks.map((c) => (
                  <div key={c.ticker} title={[...c.plus.map((p) => `+ ${p}`), ...c.minus.map((m) => `− ${m}`)].join('\n')} style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 12.5, padding: '3px 0', borderTop: `1px solid ${C.border}` }}>
                    <span><button type="button" onClick={()=>focusCompany(c.ticker)} style={{cursor:'pointer',fontWeight:750,color:'var(--mc-info)'}}>{c.ticker} ↓</button> <span style={{ color: C.faint }}>{c.company.slice(0, 26)}</span>{c.mark && c.mark !== 'NEUTRAL' ? <span style={{ marginLeft: 4, fontSize: 10, fontWeight: 800, color: c.mark === 'BUY' ? C.green : C.cyan }}>{c.mark}</span> : null}</span>
                    <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{c.score}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* theme leaderboard */}
      <div style={card}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <h2 style={{ ...h2, margin: 0 }}>Themes, ranked</h2>
          <span style={{ flex: 1 }} />
          {(['LEAD', 'EMERGING', 'CROWDED', 'NEUTRAL', 'SINGLE', 'WEAK'] as CaStance[]).map((s) => stanceCount(s) > 0 && (
            <button key={s} type="button" title={STANCE_META[s].hint} style={chip(stanceSel === s, STANCE_META[s].color)} onClick={() => setStanceSel((v) => (v === s ? null : s))}>{STANCE_META[s].word} {stanceCount(s)}</button>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          {!themesShown.length && <p>No classified groups under these filters.</p>}
          <table aria-label="Themes, ranked" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ textAlign: 'left', color: C.faint, fontSize: 11, textTransform: 'uppercase' }}>
              {['Theme', 'Stance', 'Score', 'Names', 'Sales', 'Profit', 'Margins up', 'ROCE', 'Cash-backed', 'P/E', 'PEG', 'Since results', 'Tape', 'Best names'].map((h) => <th key={h} style={{ padding: '6px 8px', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {themesShown.map((t) => <ThemeRow key={t.key} t={t} open={openTheme === t.key} onOpen={() => setOpenTheme((v) => (v === t.key ? null : t.key))} onPick={() => {search('');setThemeSel((v) => (v === t.key ? null : t.key))}} picked={themeSel === t.key} />)}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 11, color: C.faint, marginTop: 6 }}>Score = breadth 22% · earnings 22% · margins 14% · quality 14% · value 14% · tape 9% · fresh prints 5%. Click a row for its parts; click the names count to list its companies below. Themes come from the same map as Theme Rotation; a name it cannot place is grouped by industry (·).</div>
      </div>

      {/* 2×2 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 10 }}>
        {([
          ['STRONG_ROOM', 'Strong earnings · price room', C.green, 'The sweet spot — broad earnings strength the market has not fully paid for.'],
          ['STRONG_PRICED', 'Strong earnings · priced', C.amber, 'Right theme, late entry. Wait for a pause or the next print.'],
          ['SOFT_ROOM', 'Softer earnings · cheap', C.cyan, 'Cheap for a reason until margins or breadth improve — watch.'],
          ['SOFT_PRICED', 'Softer earnings · priced', C.red, 'Paying up for narrow earnings — the setup to avoid.'],
        ] as const).map(([q, title, col, hint]) => (
          <div key={q} style={{ ...card, borderColor: `${col}66` }}>
            <div style={{ fontWeight: 900, color: col, fontSize: 13 }}>{title}</div>
            <div style={{ fontSize: 11, color: C.faint, marginBottom: 6 }}>{hint}</div>
            {quad(q).length === 0 ? <div style={{ fontSize: 12, color: C.dim }}>—</div> : quad(q).map((t) => <div key={t.key} style={{ fontSize: 12.5 }}>{t.emoji} {t.name} <span style={{ color: C.faint }}>({t.n})</span></div>)}
          </div>
        ))}
      </div>

      {/* companies */}
      <div ref={reader} style={{...card,scrollMarginTop:85}}>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:8}}>
          <input type="search" aria-label="Search ranked companies" placeholder="Ticker, company or theme" value={find} onChange={e=>search(e.target.value)} style={{border:'1px solid '+C.border,borderRadius:6,background:C.bg,color:C.text,maxWidth:'100%',padding:7}}/>
          {!!find&&<button style={chip(false)} onClick={()=>search('')}>Clear search</button>}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
          <h2 style={{ ...h2, margin: 0 }}>Companies, ranked {selected ? `· ${selected.name}` : ''}</h2>
          <span style={{ fontSize:12, color:C.dim }}>{compShown.length} {compShown.length === 1 ? 'company' : 'companies'} · EMA gap shows the distance from the 200-day EMA.</span>
          {selected && <button type="button" style={chip(true)} onClick={() => setThemeSel(null)}>show all ✕</button>}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table aria-label="Companies, ranked" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead><tr style={{ textAlign: 'left', color: C.faint, fontSize: 11, textTransform: 'uppercase' }}>
              {['#', 'Company', 'EMA gap', 'Theme', 'Score', 'Grade', 'Sales', 'Profit', 'Margin Δ', 'ROCE', 'P/E', 'PEG', 'Since results', 'Size', 'Why'].map((h) => <th key={h} style={{ padding: '6px 8px', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>{h}</th>)}
            </tr></thead>
            <tbody>{compShown.slice(0, expanded ? compShown.length : 80).map((c, i) => <CompanyRow market={market} key={c.ticker} c={c} gap={gate.data?.by.get(c.ticker)} i={i} fmtCap={fmtCap} />)}</tbody>
          </table>
        </div>
        {compShown.length > 80 && <button type="button" aria-expanded={expanded} style={{...chip(expanded),marginTop:8}} onClick={() => setExpanded(v => !v)}>{expanded ? 'Show top 80' : 'Show all '+compShown.length+' companies'}</button>}
      </div>

      {/* risks + discipline */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 10 }}>
        <div style={card}>
          <h2 style={h2}>Risks across the bench</h2>
          {a.summary.risks.length === 0 ? <div style={{ fontSize: 13, color: C.dim }}>No bench-wide warning.</div> : a.summary.risks.map((r) => <div key={r} style={{ fontSize: 12.5, padding: '4px 0', borderTop: `1px solid ${C.border}` }}>⚠ {r}</div>)}
        </div>
        <div style={card}>
          <h2 style={h2}>How to use this</h2>
          {[
            'A theme counts only when three or more companies print it. Two is a hint, one is a company story.',
            'Pick from Leading first, Emerging second. Crowded themes are right but late — wait for the next print or a pause.',
            'Inside a theme, prefer cash-backed profit, rising margins and a PEG near or below 1 over the biggest growth number.',
            'Two or three names per theme, and no theme above about a quarter of new money — themes rise and fall together.',
            'Before buying, write what would prove you wrong (a margin, an order, a date). Re-read it at every result.',
          ].map((r) => <div key={r} style={{ fontSize: 12.5, padding: '3px 0' }}>• {r}</div>)}
          <div style={{ fontSize: 11, color: C.faint, marginTop: 6 }}>Research priorities from filed figures — not a forecast or advice.</div>
        </div>
      </div>
      </>}
    </section>
  );
}

function ThemeRow({ t, open, onOpen, onPick, picked }: { t: CaTheme; open: boolean; onOpen: () => void; onPick: () => void; picked: boolean }) {
  const m = STANCE_META[t.stance];
  const td: React.CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  const tapeC = t.tape === 'BUY' || t.tape === 'EARLY BUY' ? C.green : t.tape === 'AVOID' || t.tape === 'TRIM' ? C.red : C.dim;
  return (
    <>
      <tr onClick={onOpen} style={{ cursor: 'pointer', background: open ? C.bg2 : undefined }}>
        <td style={{ ...td, fontWeight: 800 }}>{t.emoji} {t.name}{!t.tracked && <span style={{ color: C.faint, fontWeight: 400 }} title="Not on the Theme Rotation map — grouped by industry"> (industry)</span>}</td>
        <td style={td}><span title={m.hint} style={{ fontSize: 11, fontWeight: 900, color: m.color, border: `1px solid ${m.color}`, borderRadius: 999, padding: '1px 7px' }}>{m.word}</span></td>
        <td style={td}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><b>{t.score}</b><span style={{ width: 50, height: 5, background: C.bg2, borderRadius: 3 }}><span style={{ display: 'block', height: 5, width: `${t.score}%`, background: m.color, borderRadius: 3 }} /></span></span></td>
        <td style={td}><button type="button" onClick={(e) => { e.stopPropagation(); onPick(); }} style={{ cursor: 'pointer', border: `1px solid ${picked ? C.blue : C.border}`, background: picked ? `${C.blue}15` : C.bg, borderRadius: 6, fontWeight: 800, padding: '1px 7px', color: C.text }}>{t.n}{t.blockbusters ? ` · ${t.blockbusters}★` : ''}</button></td>
        <td style={td}>{pct(t.salesMed)}</td>
        <td style={td}>{pct(t.profitMed)}</td>
        <td style={td}>{t.marginUpShare == null ? '—' : `${Math.round(t.marginUpShare * 100)}%`}</td>
        <td style={td}>{t.roceMed == null ? '—' : `${Math.round(t.roceMed)}%`}</td>
        <td style={td}>{t.cashShare == null ? '—' : `${Math.round(t.cashShare * 100)}%`}</td>
        <td style={td}>{t.peMed == null ? '—' : Math.round(t.peMed)}</td>
        <td style={td}>{t.pegMed == null ? '—' : t.pegMed.toFixed(1)}</td>
        <td style={{ ...td, color: (t.sinceMed ?? 0) > 50 ? C.amber : C.text }}>{pct(t.sinceMed)}</td>
        <td style={{ ...td, color: tapeC, fontWeight: 700 }}>{t.tape || '—'}</td>
        <td style={{ ...td, whiteSpace: 'normal', minWidth: 160 }}>{t.companies.slice(0, 3).map((c) => c.ticker).join(', ')}</td>
      </tr>
      {open && (
        <tr><td colSpan={14} style={{ padding: '8px 12px', background: C.bg2, fontSize: 12.5 }}>
          <div style={{ marginBottom: 6 }}>{t.why.join(' · ')}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {Object.entries(t.parts).map(([k, v]) => <span key={k} style={{ fontSize: 11.5 }}><b style={{ color: v >= 60 ? C.green : v < 40 ? C.red : C.dim }}>{v}</b> {k}</span>)}
          </div>
          <div style={{ marginTop: 6, color: C.dim }}>{STANCE_META[t.stance].hint}</div>
        </td></tr>
      )}
    </>
  );
}

function CompanyRow({ c, i, gap, fmtCap, market }: { market:CaMarket; c: CaCompany; i: number; gap?: number; fmtCap: (v: number | null) => string }) {
  const [open, setOpen] = useState(false);
  const td: React.CSSProperties = { padding: '6px 8px', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  const dm = c.opm != null && c.opmPrev != null ? c.opm - c.opmPrev : null;
  const sc = c.score >= 70 ? C.green : c.score >= 55 ? C.cyan : c.score >= 40 ? C.amber : C.red;
  return (
    <>
      <tr onClick={() => setOpen((v) => !v)} style={{ cursor: 'pointer', opacity: c.mark === 'REJECTED' ? 0.5 : 1 }}>
        <td style={{ ...td, color: C.faint }}>{i + 1}</td>
        <td style={td}><button style={{fontWeight:700,cursor:'pointer'}} type="button" aria-expanded={open} onClick={e=>{e.stopPropagation();setOpen(v=>!v)}}>{c.ticker}</button> <AdrBadge ticker={c.ticker} market={market}/> <span style={{ color: C.faint }}>{c.company.slice(0, 28)}</span>{c.mark && c.mark !== 'NEUTRAL' && <span style={{ marginLeft: 4, fontSize: 10, fontWeight: 800, color: c.mark === 'BUY' ? C.green : c.mark === 'REJECTED' ? C.red : C.cyan }}>{c.mark}</span>}</td>
        <td style={{ ...td, color: gap == null ? C.faint : gap > 0 ? C.green : C.dim, fontWeight:700 }}>
          {gap == null ? 'Unverified' : gap === 0 ? 'At EMA' : Math.abs(gap) < .05 ? (gap > 0 ? '<0.05% above' : '<0.05% below') : pct(gap, 1)}
        </td>
        <td style={{ ...td, color: C.dim }}>{c.themeEmoji} {c.themeName}</td>
        <td style={td}><b style={{ color: sc }}>{c.score}</b></td>
        <td style={{ ...td, fontSize: 11, fontWeight: 800, color: c.tier === 'BLOCKBUSTER' ? C.amber : C.green }}>{c.tier}</td>
        <td style={td}>{pct(c.salesYoY)}</td>
        <td style={td}>{c.profitYoY==null&&c.epsYoY!=null?'EPS ':''}{pct(c.profitYoY ?? c.epsYoY)}</td>
        <td style={{ ...td, color: dm == null ? C.text : dm >= 0 ? C.green : C.red }}>{dm == null ? '—' : `${dm >= 0 ? '+' : ''}${dm.toFixed(1)}pt`}</td>
        <td style={td}>{c.roce == null ? '—' : `${Math.round(c.roce)}%`}</td>
        <td style={td}>{c.pe == null ? '—' : c.pe <= 0 ? 'loss' : Math.round(c.pe)}</td>
        <td style={td}>{c.peg == null ? '—' : c.peg.toFixed(1)}</td>
        <td style={{ ...td, color: (c.sincePrint ?? 0) > 80 ? C.amber : C.text }}>{pct(c.sincePrint)}</td>
        <td style={td}>{fmtCap(c.mcap)}</td>
        <td style={{ ...td, color: C.faint }}>{open ? '▲' : `${c.plus.length}+ ${c.minus.length}−`}</td>
      </tr>
      {open && (
        <tr><td colSpan={15} style={{ padding: '8px 12px', background: C.bg2, fontSize: 12.5 }}>
          <EvidenceLinks c={c}/>
          {c.plus.map((p) => <div key={p} style={{ color: C.green }}>+ {p}</div>)}
          {c.minus.map((p) => <div key={p} style={{ color: C.red }}>− {p}</div>)}
          {c.filingDate && <div style={{ color: C.faint, marginTop: 4 }}>results filed {c.filingDate}{c.industry ? ` · ${c.industry}` : ''}</div>}
        </td></tr>
      )}
    </>
  );
}
