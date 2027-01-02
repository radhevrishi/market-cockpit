'use client';
import {AdrBadge} from '@/components/AdrBadge';
import { DecisionStrip } from '@/components/research/DecisionStrip';
import { useResearchRefresh } from '@/components/research/useResearchRefresh';
import { focusRows, proofFocus } from '@/lib/research-decisions';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { Progression } from './Progression';
import { challengeText } from '@/lib/transformational/investigation';
import { contrast } from '@/lib/ai-screeners/scoped-proof';
import { chartVenues, openChartList } from '@/lib/command-center/chart-list';
import { useAskScope } from '@/components/useAskScope';
// zzz1396 — 🤖 AI Screeners (India + USA): screens built from the owner's documents (10-stage ladder, Story → Evidence,
// 15 transformation patterns, 5-Bagger EPS note, 100-Bagger reports + Decision Atlas, 500-Baggers study, Suresh K notes,
// sell framework). Data: /api/v1/ai-screeners (lib/ai-screeners) — the stock-screener snapshot + the Intelligence evidence.
// No model call. A missing figure is "not known" and never passes.
import { Coverage, useBusinessSelection } from '@/components/BusinessSelection';
import { selectCompanies, trendListing } from '@/lib/change-investigation';
import ListRecord from '@/components/ListRecord';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import PutScreener from '@/components/options-ideas/PutScreener';
import ResearchPanel from './ResearchPanel';
import WhyMissing from '@/components/WhyMissing';   // zzz1415
import { askWhy } from '@/lib/why-ask';
import styles from './research.module.css';
import type { Lens } from '@/lib/ai-screeners/research';
import { SCREENS, TRANSFORMS, type AsRow, type ScreenId, type ScreenResult, type Verdict } from '@/lib/ai-screeners/core';
import { readDecisions, decisionLookup, setDecision, subscribeDecisions, type Decision } from '@/lib/decisions';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)', cyan: 'var(--mc-cyan)' };
const LS = 'mc:ai-screeners:v1';
type Mkt = 'IN' | 'US';
type Tab = 'overview' | 'CV' | ScreenId | 'how' | 'PUTS' | Lens;
const researchViews = [
  { id: 'PROOF', name: 'Execution Proof', question: 'Which Indian companies have filing evidence of execution and financial results to support it?' },
  { id: 'CASH', name: 'Cash-backed Acceleration', question: 'Whose sales growth is picking up with positive cash flow and controlled debt?' },
] as const;
const VERDICT: Record<Verdict, { label: string; color: string }> = {
  BUILD: { label: 'Build', color: C.green }, ADD: { label: 'Add', color: C.cyan }, WATCH: { label: 'Watch', color: C.amber },
  EARLY: { label: 'Early', color: C.muted }, AVOID: { label: 'Avoid', color: C.red }, NA: { label: 'n/a', color: C.dim },
};
const BUY_SCREENS = SCREENS.filter((s) => s.id !== 'SD');
const ICON = Object.fromEntries(SCREENS.map((s) => [s.id, s.icon])) as Record<ScreenId, string>;
const MANUAL: Array<{ chore: string; id: ScreenId | 'CV' }> = [
  { chore: 'Reading concalls and filings to see if the business is really changing', id: 'TI' },
  { chore: 'Doing the 5-bagger EPS maths (needed growth, exit P/E, confidence) by hand', id: 'EPS' },
  { chore: 'Scoring 100-bagger candidates on the 15 criteria / 8 DNA axes', id: 'HB' },
  { chore: 'Checking each evening which strong result also has a strong chart', id: 'EM' },
  { chore: 'Following theme rotation, deals, warrants and promoter buying (Suresh-style)', id: 'RC' },
  { chore: 'Scrolling charts for long bases breaking out on volume', id: 'BB' },
  { chore: 'Reviewing every holding: hold through the noise or sell?', id: 'SD' },
  { chore: 'Cross-checking a name across several tools before acting', id: 'CV' },
];
const money = (m: Mkt, v: number | null) => (v == null ? '—' : m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`);

function Chip({ v }: { v: Verdict }) {
  const s = VERDICT[v];
  return <span style={{ border: `1px solid ${s.color}`, color: s.color, borderRadius: 4, padding: '1px 7px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{s.label}</span>;
}
function Checks({ res }: { res: ScreenResult }) {
  if (!res.checks.length) return <div style={{ color: C.muted, fontSize: 13 }}>{res.headline}</div>;
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      {res.checks.map((c) => (
        <div key={c.id} className="mc-as-check" style={{ display: 'grid', gridTemplateColumns: '18px minmax(220px, 38%) 1fr', gap: 8, fontSize: 13 }}>
          <span style={{ color: c.state === 'pass' ? C.green : c.state === 'fail' ? C.red : C.dim }}>{c.state === 'pass' ? '✓' : c.state === 'fail' ? '✗' : '?'}</span>
          <span style={{ color: C.text2 }}>{c.label}</span>
          <span style={{ color: C.muted }}>{c.why}</span>
        </div>
      ))}
      {res.missing.length > 0 && <div style={{ color: C.amber, fontSize: 12.5, marginTop: 4 }}>Next evidence to look for: {res.missing.join(' · ')}</div>}
    </div>
  );
}

/** zzz1445 — where a screen lives since the tabs were merged. One question, one place: the All-screens page links there. */
export const SCREEN_HOME: Partial<Record<ScreenId, { href: string; label: string }>> = {
  TI: { href: '/business-change?view=proof', label: 'Business Change' },
  EPS: { href: '/multibagger?tab=five', label: 'Multibagger' },
  HB: { href: '/multibagger?tab=hundred', label: 'Multibagger' },
};

/** `only` = one or two screens shown inside another tab (Business Change, Multibagger); without it, the full page. */
export default function AiScreens({ only }: { only?: ScreenId[] } = {}) {
  const scope = useBusinessSelection();
  const [market, setMarket] = useState<Mkt>(scope?.market ?? 'IN');
  const [tab, setTab] = useState<Tab>(only ? only[0] : 'overview');
  const [data, setData] = useState<Record<Mkt, any>>({ IN: null, US: null });
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [onlyPass, setOnlyPass] = useState(true);
  const [dec, setDec] = useState<Record<string, Decision>>({});
  const [book, setBook] = useState<Record<Mkt, any[] | null>>({ IN: null, US: null });

  const [ready, setReady] = useState(false);
  const research = tab === 'PROOF' || tab === 'CASH';
  const standalone = research || tab === 'PUTS';
  useEffect(() => {
    let saved: { market?: string; tab?: string } = {};
    try { saved = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch { /* ignore */ }
    const u = new URLSearchParams(location.search);
    const view = only ? only[0] : u.get('ai') || saved.tab || 'overview';
    if (['overview', 'how', 'CV', 'PUTS', ...researchViews.map(s => s.id), ...SCREENS.map(s => s.id)].includes(view)) setTab(view as Tab);
    const selected = scope?.market || u.get('market') || (u.get('ai') === 'PROOF' ? 'IN' : saved.market);
    setMarket(selected === 'US' ? 'US' : 'IN');
    setDec(readDecisions());
    setReady(true);
    return subscribeDecisions(() => setDec(readDecisions()));
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || only) return;
    try { localStorage.setItem(LS, JSON.stringify({ market, tab })); } catch { /* ignore */ }
    const url = new URL(location.href);
    url.searchParams.set('ai', tab);   // `view` belongs to the Screeners page
    url.searchParams.set('market', market);
    if (url.href !== location.href) window.history.replaceState(null, '', url.href);
  }, [market, tab, ready, only]);

  const [refresh, setRefresh] = useState(0);
  const [updating,setUpdating] = useState(false);
  const scopeKey=scope?.id??'';
  const proofOnly=only?.length===1 && only[0]==='TI';
  useResearchRefresh(ready&&!standalone?'proof:'+market+scopeKey:null,()=>setRefresh(n=>n+1),!!err,updating,15*60_000);
  useEffect(() => {
    if (!ready || standalone) return;
    const controller=new AbortController();
    const url=scopeKey ? '/api/v1/command-center/selection?view=proof&id='+encodeURIComponent(scopeKey) : `/api/v1/ai-screeners?market=${market}${proofOnly?'&view=proof':''}`;
    setUpdating(true);
    setErr(null);
    fetch(url, { cache: 'no-store', signal: AbortSignal.any([controller.signal,AbortSignal.timeout(110_000)]) })
      .then(async r=>{if(!r.ok)throw new Error('HTTP '+r.status); return r.json()})
      .then(j=>{
        if(controller.signal.aborted)return;
        if(!j?.ok||j.market!==market||!j.lists||!Array.isArray(j.lists.TI)||!Number.isFinite(j.universe))throw new Error(j?.error||'Market unavailable');
        setData(d=>({...d,[market]:{...j,scopeKey}}));
      })
      .catch(e=>{if(!controller.signal.aborted)setErr(String(e?.message||e));})
      .finally(()=>{if(!controller.signal.aborted)setUpdating(false);});
    return ()=>{controller.abort();};
  }, [market,ready,standalone,scopeKey,proofOnly,refresh]);

  // the book: India from this browser's portfolio, USA from the US book
  useEffect(() => {
    if (tab !== 'SD' || book[market]) return;
    (async () => {
      let tickers: string[] = [];
      try {
        if (market === 'IN') {
          const raw = JSON.parse(localStorage.getItem('mc_portfolio_holdings') || '[]');
          tickers = [...new Set((Array.isArray(raw) ? raw : []).filter((h: any) => h?.symbol && h.market !== 'US' && Number(h.quantity) > 0).map((h: any) => String(h.symbol).toUpperCase().replace(/-(BE|SM|ST)$/, '')))];
        } else {
          const j = await fetch('/api/v1/us-book', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
          const hs = j?.book?.holdings || j?.holdings || [];
          tickers = hs.filter((h: any) => h?.ticker && (h.listing == null || h.listing === 'US') && Number(h.quantity) > 0).map((h: any) => String(h.ticker).toUpperCase());
        }
      } catch { /* empty */ }
      const j = await fetch('/api/v1/ai-screeners', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ market, tickers }) }).then((r) => r.json()).catch(() => null);
      setBook((b) => ({ ...b, [market]: j?.rows ?? [] }));
    })();
  }, [tab, market, book]);

  const d = data[market]?.scopeKey===scopeKey ? data[market] : null;
  const rejected = (r: AsRow) => decisionLookup(dec, r.t, r.m)?.status === 'REJECTED';
  const candidates: AsRow[] = useMemo(() => {
    if (!d) return [];
    const list: AsRow[] = tab === 'CV' ? d.convergence : (BUY_SCREENS.some((s) => s.id === tab) ? d.lists[tab as ScreenId] : []) || [];
    if (!scope) return list;
    return selectCompanies(list.map(r=>({ticker:r.t, market:r.m, r})),scope).map(x=>x.r);
  }, [scope,d,tab]);
  const gate = useTrendGate(market,proofOnly?'business-change':undefined);
  const venueByTicker=useMemo(()=>chartVenues(scope??undefined),[scope]);
  const eligible = useMemo(()=>candidates.filter(r=>gate.pass(trendListing(r.t,venueByTicker,gate.stage.enabled))),[candidates,gate.pass,gate.stage.enabled,venueByTicker]);
  const rows = useMemo(() => {
    return eligible.filter((r) => !rejected(r) && (tab === 'CV' || !onlyPass || r.res[tab as ScreenId].pass));
  }, [eligible, tab, onlyPass, dec]);   // eslint-disable-line react-hooks/exhaustive-deps
  useAskScope(market,rows,undefined,tab==='TI' && d ? {
    label:'Proof · '+(scope?.label ?? 'Transformation')+(onlyPass?' · passes only':''),
    asOf:d.intelAt || d.snapshotAt,
  }:null);
  const focus=scope && candidates.find(r=>r.t===scope.selected);
  const challenge=(r:AsRow)=>r.evidence.some(e=>challengeText(e.line));
  const comparison = scope && tab==='TI' ? contrast(eligible.filter(r=>!rejected(r) && !challenge(r))) : null;
  const inspect = (row:AsRow) => {
    if(!row.res.TI.pass)setOnlyPass(false);setOpen(row.key);
    requestAnimationFrame(()=>document.getElementById('proof-'+row.t)?.scrollIntoView({block:'center'}));
  };
  const full = (k: string): AsRow | null => d?.index?.[k] ?? null;

  const focusCards=useMemo(()=>tab==='TI'?focusRows(rows.map(r=>({...proofFocus(full(r.key)??r),onClick:()=>inspect(r)}))):[],[tab,rows,d]);
  const tabBtn = (id: Tab, label: string, n?: number) => (
    <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setOpen(null); }} style={{ padding: '7px 12px', borderRadius: 6, border: `1px solid ${tab === id ? C.cyan : C.border}`, background: tab === id ? C.bg2 : 'transparent', color: tab === id ? C.text : C.text2, fontSize: 13.5, fontWeight: tab === id ? 700 : 500, cursor: 'pointer', whiteSpace: 'nowrap' }}>
      {label}{n != null ? <span style={{ color: C.muted, marginLeft: 6 }}>{n}</span> : null}
    </button>
  );
  const scr = SCREENS.find((s) => s.id === tab);

  return (
    <div style={{ padding: '16px 20px', color: C.text, fontSize: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: only ? 18 : 22, margin: 0 }}>{only ? `${scr?.icon ?? ''} ${scr?.name ?? ''}` : '🤖 AI Screeners'}</h1>
        <span style={{ color: C.muted }}>{only ? 'Small and mid companies. Every check shows its figure.' : tab === 'PUTS'
          ? 'US and India put setups · closing scan and historical evidence'
          : 'Nine screens · Execution Proof covers India only · small & mid companies · every check shows its figure'}</span>
        <span style={{ flex: 1 }} />
        {(['IN', 'US'] as Mkt[]).map((m) => (
          <button key={m} disabled={!!scope} aria-pressed={market === m} onClick={() => { setMarket(m); setOpen(null); }} style={{ padding: '6px 14px', borderRadius: 6, border: `1px solid ${market === m ? C.cyan : C.border}`, background: market === m ? C.bg2 : 'transparent', color: C.text, fontWeight: 700, cursor: 'pointer' }}>{m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>
        ))}
      </div>
      {only && only.length > 1 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '14px 0 10px' }}>
        {only.map((id) => { const s = SCREENS.find((x) => x.id === id)!; return tabBtn(s.id, `${s.icon} ${s.name}`, d?.counts?.[s.id]); })}
      </div>}
      {!only && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '14px 0 10px' }}>
        {tabBtn('overview', '🧭 Overview')}
        {tabBtn('CV', '⭐ Convergence', d?.counts?.convergence)}
        {tabBtn('PUTS', 'Long puts')}
        {researchViews.map(s => tabBtn(s.id, s.name))}
        <select className={styles.mobileMenu} aria-label="More screens" value={scr?.id || (tab === 'how' ? tab : '')}
          onChange={e => { setTab(e.target.value as Tab); setOpen(null); }}>
          <option value="" disabled>More screens and help</option>
          {SCREENS.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="how">How it works</option>
        </select>
        <div className={styles.desktopMenu}>
        {BUY_SCREENS.map((s) => tabBtn(s.id, `${s.icon} ${s.name}`, d?.counts?.[s.id]))}
        {tabBtn('SD', '🛡 Hold / Sell (your book)')}
        {tabBtn('how', '📖 How it works')}
        </div>
      </div>}
      {!only && scr && SCREEN_HOME[scr.id] && <div data-testid="ai-home" style={{ color: C.text2, fontSize: 13, marginBottom: 10 }}>
        This screen is also part of <Link href={SCREEN_HOME[scr.id]!.href} style={{ color: C.cyan, fontWeight: 700 }}>{SCREEN_HOME[scr.id]!.label}</Link>, next to the other tools that answer the same question.</div>}
      {tab === 'PUTS' && <PutScreener key={market} market={market} evidence />}
      {research && <ResearchPanel key={market + tab} market={market} view={tab} decisions={dec} india={() => setMarket('IN')} />}
      {!standalone && err && <div style={{ color: C.red, margin: '10px 0' }}>Could not load: {err}. {d?'Showing the previous snapshot. ':''}Retrying automatically. <button onClick={()=>setRefresh(n=>n+1)}>Retry</button></div>}
      {ready && !standalone && !d && !err && <div style={{ color: C.muted, padding: 20 }}>Working out the screens for {market === 'IN' ? 'India' : 'the USA'} — about 10–40 seconds the first time…</div>}
      {!standalone && d && (
        <div style={{ color: C.dim, fontSize: 12.5, marginBottom: 10 }}>
          {scope && "Selected coverage · "}{d.universe.toLocaleString()} small &amp; mid companies checked · prices {d.snapshotAt ? new Date(d.snapshotAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'} · filings &amp; events {d.intelAt ? new Date(d.intelAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not built yet'} · left out: {Object.entries(d.skipped || {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}
        </div>
      )}

      {tab === 'overview' && d && (
        <div style={{ display: 'grid', gap: 14 }}>
          <TrendControl gate={gate} symbols={BUY_SCREENS.flatMap(s=>(d.lists[s.id]||[]).map((r:AsRow)=>r.t))}/>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 10 }}>
            {researchViews.map(s => (
              <button key={s.id} onClick={() => setTab(s.id)} style={{ background: C.bg, border: '1px solid ' + C.border, borderRadius: 8, padding: 12, cursor: 'pointer', textAlign: 'left', color: C.text2 }}>
                <b style={{ display: 'block', fontSize: 15, marginBottom: 6, color: C.cyan }}>{s.name} →</b>
                {s.question}
              </button>
            ))}
            {SCREENS.map((s) => {
              const top = s.id === 'SD' ? [] : (d.lists[s.id] || []).filter((r: AsRow) => r.res[s.id].pass && gate.pass(r.t) && !rejected(r)).slice(0, 5);
              return (
                <div key={s.id} onClick={() => setTab(s.id)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, cursor: 'pointer' }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{s.icon} {s.name}{s.id !== 'SD' && <span style={{ color: C.green, marginLeft: 8 }}>{d.counts[s.id]} pass</span>}</div>
                  <div style={{ color: C.text2, fontSize: 13, margin: '4px 0 8px' }}>{s.question}</div>
                  {s.id === 'SD' ? <div style={{ color: C.muted, fontSize: 13 }}>Runs on your holdings — open to check them.</div>
                    : top.length ? top.map((r: AsRow) => (
                      <div key={r.key} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '2px 0' }}>
                        <b style={{ minWidth: 92 }}>{r.t}</b><span style={{ color: C.muted, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.res[s.id].headline}</span>
                      </div>)) : <div style={{ color: C.muted, fontSize: 13 }}>No passing company matches the filters.</div>}
                </div>
              );
            })}
          </div>
          <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>What these screens do for you</div>
            {MANUAL.map((x) => (
              <div key={x.chore} style={{ display: 'flex', gap: 10, fontSize: 13.5, padding: '3px 0' }}>
                <span style={{ minWidth: 26 }}>{x.id === 'CV' ? '⭐' : ICON[x.id]}</span><span style={{ color: C.text2, flex: 1 }}>{x.chore}</span>
                <button onClick={() => setTab(x.id)} style={{ background: 'none', border: 'none', color: C.cyan, cursor: 'pointer', fontSize: 13 }}>{x.id === 'CV' ? 'Convergence' : SCREENS.find((s) => s.id === x.id)?.name} →</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {(tab === 'CV' || BUY_SCREENS.some((s) => s.id === tab)) && d && (
        <div>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
            <div style={{ color: C.text2, flex: 1, minWidth: "min(300px,100%)" }}>
              {tab === 'CV' ? 'Companies that pass two or more of the six buy screens — independent confirmations from different evidence. Best first.' : <><b>{scr?.question}</b> <span style={{ color: C.dim }}>· based on: {scr?.source}</span></>}
            </div>
            {tab !== 'CV' && <label style={{ color: C.text2, fontSize: 13 }}><input type="checkbox" checked={onlyPass} onChange={(e) => setOnlyPass(e.target.checked)} /> passes only</label>}
          </div>
          <TrendControl gate={gate} symbols={candidates.map(r=>r.t)}/>
          {tab==='TI'&&<DecisionStrip title="Proof and exceptions"
            scope={rows.filter(r=>r.res.TI.pass).length+' passes among '+rows.length+' shown · '+eligible.filter(r=>!rejected(r)).length+' eligible in '+candidates.length+' ranked'}
            cards={focusCards} empty={onlyPass?'No passing companies shown. Inspect the remaining checks below.':'No companies pass the current filters.'}
            action={onlyPass&&!rows.length&&eligible.some(r=>!rejected(r))?<button onClick={()=>setOnlyPass(false)}>Review non-passes</button>:null}/>}
          {scope ? <Coverage available={candidates.map(r=>r.t)} visible={rows.map(r=>r.t)}
            missing="outside screen coverage" hidden="hidden by trend filters, rejection or pass threshold" />
            : <ListRecord market={market} ids={[`ai:${tab}`]} />}
          {scope && <div style={{fontSize:13,lineHeight:1.55,marginBottom:10}}>
            {Object.entries(d.excluded || {}).map(([why,names])=><details key={why}>
              <summary>{why} · {(names as string[]).length}</summary>{(names as string[]).join(', ')}
            </details>)}
            <div>All eligible selected names checked before ranking. Untick passes only to inspect weaker evidence.
              {!!d.withheld && ` ${d.withheld} dated call excerpts excluded because the current document index could not confirm them. This can change the stage.`}
              {!d.textAt && ' Company text store unavailable.'} {!d.intelAt && ' Intelligence feed unavailable.'}</div>
            {focus && !eligible.includes(focus) && <div>{focus.t} hidden by the trend filters. Review the selected filters above.</div>}
            {focus && eligible.includes(focus) && !rejected(focus) && <button type="button" onClick={()=>inspect(focus)}>Inspect {focus.t} · {focus.res.TI.pass?'passes':'below threshold'}</button>}
            {scope.selected && !focus && <div>{scope.selected} has no eligible Proof row.</div>}
            {focus && rejected(focus) && <div>{focus.t} hidden by your rejection.</div>}
            {comparison && <div>Cash check among stage 3+ names, including non-passes ·
              <button type="button" onClick={()=>inspect(comparison.lead)}>{comparison.lead.t} · {comparison.positive}</button> vs
              <button type="button" onClick={()=>inspect(comparison.counter)}>{comparison.counter.t} · {comparison.negative}</button>
            </div>}
          </div>}
          {!scope && <WhyMissing key={market} testId="ai-why" scope={`${tab}:${onlyPass}:${rows.map((r) => r.t).join()}`} style={{ marginBottom: 10 }} check={async (q) => {
            const a = await askWhy(`/api/v1/ai-screeners?market=${market}&screen=${tab}${onlyPass ? '' : '&all=1'}&why=${encodeURIComponent(q)}`);
            // your own rejects live in this browser, the server does not know them
            const mark = a.verdict === 'listed' ? decisionLookup(dec, a.t, market) : null;
            return mark?.status === 'REJECTED' ? { ...a, verdict: 'hidden' as const, headline: `${a.t} passes, but you rejected it, so it is hidden here.` }
              : a.verdict === 'listed' && !gate.pass(a.t) ? {...a,verdict:'hidden' as const,headline:a.t+' is hidden by the trend filters. Review the selected filters above.'}
              : a.verdict === 'listed' && !rows.some((r) => r.t === a.t) ? { ...a, verdict: 'hidden' as const, headline: `${a.t} is on the newest list. Reload the page to see it.` } : a;
          }} />}
          <div style={{overflowX:"auto"}}><table className="mc-as-list" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
            <thead><tr style={{ color: C.muted, textAlign: 'left', borderBottom: `1px solid ${C.border}` }}>
              <th style={{ padding: 6 }}>#</th><th>Company</th><th>{tab === 'CV' ? 'Screens passed' : 'Verdict'}</th><th>Score</th><th>Why</th><th>Also passes</th><th>Size</th><th>RS</th><th></th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const id = (tab === 'CV' ? r.passes[0] : tab) as ScreenId;
                const res = r.res[id];
                const isOpen = open === r.key;
                const dm = decisionLookup(dec, r.t, r.m);
                return [
                  <tr key={r.key} id={tab==='TI'?'proof-'+r.t:undefined} className="mc-as-row" tabIndex={0} aria-expanded={isOpen} onKeyDown={e=>{if(e.currentTarget===e.target&&(e.key==="Enter"||e.key===" ")){e.preventDefault();setOpen(isOpen?null:r.key)}}} onClick={() => setOpen(isOpen ? null : r.key)} style={{ borderBottom: `1px solid ${C.border}`, cursor: 'pointer', background: isOpen ? C.bg2 : 'transparent' }}>
                    <td style={{ padding: 6, color: C.dim }}>{i + 1}</td>
                    <td style={{ padding: 6 }}><b>{r.t}</b> {proofOnly&&<AdrBadge label ticker={r.t} market={market} exchange={venueByTicker.get(r.t)}/>}{r.held && <span style={{ color: C.green, marginLeft: 6, fontSize: 11 }}>● held</span>}{dm && <span style={{ color: C.amber, marginLeft: 6, fontSize: 11 }}>{dm.status}</span>}<div style={{ color: C.muted, fontSize: 12 }}>{r.n}{r.ind ? ` · ${r.ind}` : ''}</div></td>
                    <td style={{ padding: 6 }}>{tab === 'CV' ? <span style={{ fontSize: 15 }}>{r.passes.map((p) => ICON[p]).join(' ')} <b>{r.passes.length}</b></span> : <Chip v={res.verdict} />}</td>
                    <td style={{ padding: 6, fontWeight: 700 }}>{tab === 'CV' ? Math.round(r.passes.reduce((a, p) => a + r.res[p].score, 0) / r.passes.length) : res.score}</td>
                    <td style={{ padding: 6, color: C.text2, maxWidth: 520 }}>{tab === 'CV' ? r.passes.map((p) => `${ICON[p]} ${r.res[p].headline}`).join('  ·  ') : res.headline}{tab==='TI' && challenge(full(r.key)??r) && <div><b>Check possible contradiction before relying on this score.</b></div>}</td>
                    <td style={{ padding: 6 }}>{tab === 'CV' ? '' : r.passes.filter((p) => p !== tab).map((p) => <span key={p} title={SCREENS.find((s) => s.id === p)?.name} style={{ marginRight: 3 }}>{ICON[p]}</span>)}</td>
                    <td style={{ padding: 6, color: C.muted, whiteSpace: 'nowrap' }}>{money(r.m, r.mc)}</td>
                    <td data-l="RS" style={{ padding: 6 }}>{r.rs ?? '—'}</td>
                    <td style={{ padding: 6, color: C.dim }}>{isOpen ? '▲' : '▼'}</td>
                  </tr>,
                  isOpen && (
                    <tr key={`${r.key}-x`}><td colSpan={9} style={{ padding: '10px 14px', background: C.bg2, borderBottom: `1px solid ${C.border}` }}>
                      {(() => {
                        const f = full(r.key) || r;
                        const show: ScreenId[] = scope ? ['TI'] : tab === 'CV' ? f.passes : [tab as ScreenId, ...f.passes.filter((p) => p !== tab)];
                        return (
                          <div style={{ display: 'grid', gap: 12 }}>
                            {tab==='TI' && <Progression row={f}/>}
                            {show.map((p) => (
                              <div key={p}><div style={{ fontWeight: 700, marginBottom: 4 }}>{ICON[p]} {SCREENS.find((s) => s.id === p)?.name} — <Chip v={f.res[p].verdict} /> <span style={{ color: C.muted, fontWeight: 400 }}>{f.res[p].headline}</span></div><Checks res={f.res[p]} /></div>
                            ))}
                            {f.evidence.length > 0 && (
                              <div><div style={{ fontWeight: 700, marginBottom: 4 }}>Evidence on file</div>
                                {[...f.evidence].sort((a,b)=>(a.date || '9999').localeCompare(b.date || '9999')).map((e, k) => <div key={k} style={{ fontSize: 13, color: C.text2 }}><span style={{ color: C.dim }}>{e.date || 'Date unavailable'} · {e.tool}</span> — {e.line}
                                  {'url' in e && typeof e.url==='string' && /^https?:\/\//i.test(e.url) && <a href={e.url} style={{color:C.cyan}} target="_blank" rel="noopener noreferrer"> Original filing ↗</a>}</div>)}</div>
                            )}
                            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                              <button type="button" onClick={()=>openChartList(r.m,rows.map(o=>o.t),r.t,scope?.label ?? scr?.name ?? 'AI Screeners','/command-center',scope?.exchanges ? rows.map(o=>venueByTicker.get(o.t)) : undefined)}>Command Center</button>
                              {tab==='TI' && <Link href={`/concall-intel?tab=library&market=${r.m}&ticker=${encodeURIComponent(r.t)}`} style={{color:C.cyan}}>Review filings in Library</Link>}
                              <Link href={`/company-lab?add=${r.m}:${r.t}`} style={{ color: C.cyan }}>🔬 Company Lab</Link>
                              <Link href={`/charts?t=${r.t}&m=${r.m}`} style={{ color: C.cyan }}>📈 Chart</Link>
                              <button onClick={(e) => { e.stopPropagation(); setDecision({ symbol: r.t, market: r.m, status: 'WATCH', company: r.n, reason: `AI Screeners: ${show.map((p) => SCREENS.find((s) => s.id === p)?.name).join(', ')}` }); }} style={{ background: 'none', border: `1px solid ${C.border}`, color: C.text2, borderRadius: 4, cursor: 'pointer' }}>👁 Watch</button>
                              <button onClick={(e) => { e.stopPropagation(); setDecision({ symbol: r.t, market: r.m, status: 'REJECTED', company: r.n, reason: 'Rejected from AI Screeners' }); }} style={{ background: 'none', border: `1px solid ${C.border}`, color: C.red, borderRadius: 4, cursor: 'pointer' }}>✕ Reject</button>
                            </div>
                          </div>
                        );
                      })()}
                    </td></tr>
                  ),
                ];
              })}
            </tbody>
          </table></div>
          {!rows.length && <div style={{ color: C.muted, padding: 16 }}>No company matches the current filters{onlyPass && tab !== 'CV' ? ' — untick “passes only” to see the nearest ones' : ''}.</div>}
        </div>
      )}

      {tab === 'SD' && (
        <div>
          <div style={{ color: C.text2, marginBottom: 8 }}><b>Is the character of each holding intact?</b> Sell on a broken thesis (ROCE down <i>and</i> growth gone), heavy dilution or debt, or several weak checks — never on a price fall alone. ROCE falling while growth continues is a capex phase: hold.</div>
          {!book[market] && <div style={{ color: C.muted }}>Reading your {market === 'IN' ? 'India portfolio (this browser)' : 'US book'}…</div>}
          {book[market] && !book[market]!.length && <div style={{ color: C.muted }}>No holdings found for {market === 'IN' ? 'India in this browser' : 'the USA'}.</div>}
          {book[market] && book[market]!.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead><tr style={{ color: C.muted, textAlign: 'left', borderBottom: `1px solid ${C.border}` }}><th style={{ padding: 6 }}>Holding</th><th>Action</th><th>Checks</th></tr></thead>
              <tbody>
                {[...book[market]!].sort((a, b) => (a.res?.score ?? 101) - (b.res?.score ?? 101)).map((h: any) => (
                  <tr key={h.t} style={{ borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' }}>
                    <td style={{ padding: 6, minWidth: 150 }}><b>{h.t}</b><div style={{ color: C.muted, fontSize: 12 }}>{h.n}</div></td>
                    <td style={{ padding: 6, minWidth: 260 }}>{h.res ? <><Chip v={h.res.verdict} /> <span style={{ color: C.text2 }}>{h.res.headline}</span></> : <span style={{ color: C.dim }}>not in our data</span>}</td>
                    <td style={{ padding: 6 }}>{h.res && <Checks res={h.res} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'how' && (
        <div style={{ display: 'grid', gap: 12, maxWidth: 1100, color: C.text2, lineHeight: 1.55 }}>
          <p>Each screen reads the same data as the rest of the portal: the stock-screener figures (growth, margins, ROCE, cash flow, debt, promoter, price, stage, RS, volume, patterns) and the Intelligence evidence (strong results, guidance raises, orders, approvals, capex, events, themes, deals). Nothing is made up: a missing figure shows <b>?</b> and never passes. Rules, not a model — so every verdict can be checked line by line.</p>
          {researchViews.map(s => <div key={s.id}><b>{s.name}</b> — {s.question} Open the screen for thresholds and coverage. Excluded from Convergence.</div>)}
          {SCREENS.map((s) => <div key={s.id}><b style={{ color: C.text }}>{s.icon} {s.name}</b> — {s.question} <span style={{ color: C.dim }}>Source: {s.source}.</span></div>)}
          <div><b style={{ color: C.text }}>15 transformation patterns</b> counted by the Transformation screen: {TRANSFORMS.map((t) => t.label).join(' · ')} (perception never counts on its own).</div>
          <div><b style={{ color: C.text }}>Verdicts</b> — Build (strong, multi-point evidence) · Add (on track) · Watch (promising, more proof needed) · Early (idea stage, small or wait) · Avoid. These follow your Story → Evidence → Score → Action guide.</div>
          <div><b style={{ color: C.text }}>Limits</b> — not back-tested; the EPS path uses reported growth, not analyst forecasts; text evidence exists only for companies the Intelligence tab has read; promoter quality and moat are figure stand-ins (gross margin, ROCE), not a judgement of the people.</div>
        </div>
      )}
    </div>
  );
}
