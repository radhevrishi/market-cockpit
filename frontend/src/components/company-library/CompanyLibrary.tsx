'use client';
// zzz1439 — 📚 the company library list: what every company says about its own growth, with the sentence and the document behind it.
// One list for India or the USA, search over company, industry and the quoted words, and the whole record when a company is opened.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTrendGate, TrendControl } from '@/components/conviction/Transformations';
import { Commitments, type HistoryResponse } from './Commitments';
import { useAskScope } from '@/components/useAskScope';
import { openChartList } from '@/lib/command-center/chart-list';
import Link from 'next/link';
import { PhoneFold } from '@/components/PhoneFold';
import { usePhone } from '@/lib/use-phone';
import { useHeld } from '@/components/market-leadership/PerfTabs';
import { FASTER_PTS, pickLibrary, type LibEntry, type LibLine, type LibMarket, type LibShow, type LibSort } from '@/lib/company-library';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', line: 'var(--mc-border-1)', line2: 'var(--mc-border-2)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', dim: 'var(--mc-text-3)', faint: 'var(--mc-text-4)', cyan: 'var(--mc-cyan)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)' };
interface Body { ok: boolean; error?: string; builtAt: string; stockDataAt: string | null; missing: string[]; documents: number; rows: LibEntry[] }
interface Full extends HistoryResponse { missing?: string[]; entry: LibEntry | null; documents: { id: string; kind: string; date: string; url: string }[] }
const LS = 'mc:company-library:v1';
export const KIND: Record<string, string> = { TRANSCRIPT: 'Call transcript', PRESENTATION: 'Presentation', RESULTS_RELEASE: 'Results release', AGM_SPEECH: 'Annual meeting speech', OTHER_COMPANY_DOC: 'Company document' };
const METRIC: Record<string, string> = { REVENUE: 'Sales', PAT: 'Profit', EPS: 'Profit per share', EBITDA: 'Operating profit', FCF: 'Free cash flow' };
const MOVE: Record<string, { w: string; c: string }> = { RAISED: { w: '▲ raised', c: C.green }, LOWERED: { w: '▼ lowered', c: C.red }, MAINTAINED: { w: 'repeated', c: C.dim }, INITIAL: { w: 'first time', c: C.cyan } };
const day = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—');
const pct = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`);
const cap = (v: number | null, m: LibMarket) => (v == null ? '' : m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`);
const btn = (on: boolean): React.CSSProperties => ({ fontSize: 13, fontWeight: on ? 800 : 600, padding: '6px 12px', borderRadius: 999, cursor: 'pointer', whiteSpace: 'nowrap', color: on ? C.cyan : C.text2, background: on ? 'color-mix(in srgb, var(--mc-cyan) 12%, transparent)' : 'transparent', border: `1px solid ${on ? C.cyan : C.line2}` });
const th: React.CSSProperties = { textAlign: 'left', fontSize: 12, fontWeight: 700, color: C.dim, padding: '8px 10px', borderBottom: `1px solid ${C.line}`, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px', verticalAlign: 'top', borderBottom: `1px solid ${C.line}`, fontSize: 13.5, color: C.text2 };
const SHOW: { id: LibShow; w: string; tip: string }[] = [
  { id: 'guided', w: 'Has guidance', tip: 'Companies with at least one growth figure that is still valid' },
  { id: 'raised', w: '▲ Raised', tip: 'The company moved its own figure up' },
  { id: 'faster', w: '⚡ Guides faster than now', tip: `The company guides sales growth at least ${FASTER_PTS} points above its growth of the last 12 months` },
  { id: 'lowered', w: '▼ Lowered', tip: 'The company moved its own figure down' },
  { id: 'all', w: 'Everything', tip: 'Also companies where we only hold documents' },
];
const SORT: { id: LibSort; w: string }[] = [{ id: 'new', w: 'Newest first' }, { id: 'gap', w: 'Largest speed-up' }, { id: 'growth', w: 'Highest guided sales growth' }, { id: 'docs', w: 'Most documents' }, { id: 'size', w: 'Largest company' }];

export function Line({ l, full }: { l: LibLine; full?: boolean }) {
  const mv = l.move ? MOVE[l.move] : null;
  return (
    <div style={{ marginBottom: full ? 12 : 6 }}>
      <div>
        <b style={{ color: l.check ? C.dim : C.text }}>{METRIC[l.metric] || l.metric} {l.text}</b> <span style={{ color: C.dim }}>{l.period}</span>
        {mv && <span style={{ color: mv.c, fontWeight: 700, fontSize: 12.5 }}> · {mv.w}{l.before ? ` from ${l.before}` : ''}</span>}
        {l.worked && <span title="The company gave an amount, not a percentage. The growth was worked out against the last reported year." style={{ color: C.dim, fontSize: 12.5 }}> · worked out</span>}
      </div>
      {l.check && <div style={{ color: C.amber, fontSize: 12.5 }}>⚠ Do not read as growth of the company: {l.check}</div>}
      {l.quote && <div style={{ color: C.dim, fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>“{l.quote}”</div>}
      {full && <div style={{ fontSize: 12.5, color: C.faint }}>{day(l.date)} · {l.url ? <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>{l.source || 'open the document'} ↗</a> : l.source}</div>}
    </div>
  );
}

function Pace({ e }: { e: LibEntry }) {
  if (e.now == null) return <span style={{ color: C.faint }} title="No sales growth for this company in our stock data">now —</span>;
  return <span>now {pct(e.now)}{e.gap != null && <b title="Guided growth this year less the growth of the last 12 months" style={{ color: e.gap >= FASTER_PTS ? C.green : e.gap <= -FASTER_PTS ? C.red : C.text2 }}> · {e.gap > 0 ? '+' : ''}{e.gap.toFixed(0)} points</b>}</span>;
}

function Detail({ e, m, symbols }: { e: LibEntry; m: LibMarket; symbols: string[] }) {
  const [d, setD] = useState<Full | null>(null); const [err, setErr] = useState('');
  const query = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    return sp.get('ticker')?.toUpperCase() === e.t && (sp.get('market') || m).toUpperCase() === m ? sp : new URLSearchParams();
  }, [m,e.t]);
  useEffect(() => {
    if (d && (query.has('doc') || query.has('question'))) document.getElementById('commitments')?.scrollIntoView();
  }, [d, query]);

  useEffect(() => {
    let off = false; setD(null); setErr('');
    const params = new URLSearchParams({market:m,ticker:e.t});
    for (const k of ['doc','version','period','passage']) if (query.has(k)) params.set(k,query.get(k)!);
    fetch('/api/v1/company-library?'+params, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((j) => { if (!off) setD(j); }).catch((x) => { if (!off) setErr(String(x?.message || x)); });
    return () => { off = true; };
  }, [e.t, m, query]);
  const lines = d?.entry?.lines || e.lines, docs = d?.documents || [];
  const mk = m === 'IN' ? 'IN' : 'US';
  const link: React.CSSProperties = { ...btn(false), textDecoration: 'none' };
  return (
    <div data-testid="library-detail" style={{ padding: '4px 2px 8px' }}>
      <div className="mc-swipe-mobile" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" style={link} onClick={()=>openChartList(m,symbols,e.t,'Company Library')}>List in Command Center</button>
        <Link style={link} href={`/bets?market=${m}&symbol=${encodeURIComponent(e.t)}`}>Bets questions</Link>
        <Link style={link} href={`/charts?ticker=${encodeURIComponent(e.t)}&market=${mk}`}>📈 Chart</Link>
        <Link style={link} href={`/company-lab?add=${mk}:${encodeURIComponent(e.t)}`}>🔬 Company Lab</Link>
        <Link style={link} href={`/search-docs?tickers=${encodeURIComponent(e.t)}&q=${encodeURIComponent('growth guidance')}`}>🔎 Search its documents</Link>
      </div>
      {d?.missing?.length ? <p role="status">Record incomplete · {d.missing.join(', ')}</p> : null}
      {d && <Commitments data={d} query={query} market={m} ticker={e.t}/>}
      {err && <p style={{ color: C.amber, fontSize: 13 }}>The full record could not be read ({err}). Shown below is the short version.</p>}
      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
        <section>
          <h3 style={{ fontSize: 14, margin: '0 0 8px', color: C.text }}>What the company said ({lines.length})</h3>
          {lines.length ? lines.map((l, i) => <Line key={i} l={l} full />) : <p style={{ color: C.dim, fontSize: 13.5, margin: 0 }}>We hold documents, but found no growth figure in them that is still valid.</p>}
        </section>
        <section>
          <h3 style={{ fontSize: 14, margin: '0 0 8px', color: C.text }}>Documents ({d ? docs.length : e.docs})</h3>
          {!d && !err && <p style={{ color: C.dim, fontSize: 13 }}>Loading…</p>}
          {d && !docs.length && <p style={{ color: C.dim, fontSize: 13.5, margin: 0 }}>None collected yet. The figures come from the source named beside each one.</p>}
          {docs.slice(0, 40).map((x) => <div key={x.id} style={{ fontSize: 13.5, padding: '4px 0', color: C.dim }}>{day(x.date)} · <a href={x.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>{KIND[x.kind] || x.kind} ↗</a></div>)}
        </section>
      </div>
    </div>
  );
}

export default function CompanyLibrary({ onUpload }: { onUpload?: () => void }) {
  const phone = usePhone();
  const [m, setM] = useState<LibMarket>('IN'); const [show, setShow] = useState<LibShow>('guided'); const [sort, setSort] = useState<LibSort>('new');
  const [small, setSmall] = useState(true); const [mine, setMine] = useState(false); const [q, setQ] = useState('');
  const [data, setData] = useState<Partial<Record<LibMarket, Body>>>({}); const [err, setErr] = useState(''); const [open, setOpen] = useState<string | null>(null); const [n, setN] = useState(30);
  const [ready, setReady] = useState(false);
  const [edited, setEdited] = useState(false);
  const gate = useTrendGate(m);
  const [linked, setLinked] = useState('');
  const held = useHeld(m === 'IN' ? 'india' : 'us');
  useEffect(() => {
    try {
      let p; try { p = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch { p = {}; } const sp = new URLSearchParams(window.location.search);
      const mk = (sp.get('market') || p.m || 'IN').toUpperCase(); setM(mk === 'US' ? 'US' : 'IN');
      if (SHOW.some((x) => x.id === p.show)) setShow(p.show); if (SORT.some((x) => x.id === p.sort)) setSort(p.sort); if (typeof p.small === 'boolean') setSmall(p.small);
      const t = sp.get('ticker'); if (t) { setLinked(t.toUpperCase()); setQ(t.toUpperCase()); setOpen(t.toUpperCase()); }
    } catch { /* defaults */ }
    setReady(true);
  }, []);
  useEffect(() => { if (ready && edited) try { localStorage.setItem(LS, JSON.stringify({ m, show, sort, small })); } catch { /* full */ } }, [ready, edited, m, show, sort, small]);
  useEffect(() => { setN(30); }, [m, show, sort, small, mine, q, gate.enabled]);
  const load = useCallback((mk: LibMarket) => {
    setErr('');
    fetch(`/api/v1/company-library?market=${mk}`, { signal: AbortSignal.timeout(45_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: Body) => setData((o) => ({ ...o, [mk]: j }))).catch((x) => setErr(x?.name === 'TimeoutError' ? 'no answer within 45 seconds' : String(x?.message || x)));
  }, []);
  const cur = data[m];
  useEffect(() => { if (ready && !cur) load(m); }, [ready, m, cur, load]);
  const unfiltered = useMemo(() => cur?.rows || [], [cur]);
  const symbols = useMemo(() => unfiltered.map(e=>e.t), [unfiltered]);
  const all = useMemo(() => unfiltered.filter(e=>linked ? e.t===linked : gate.pass(e.t)), [unfiltered, linked, gate.pass]);
  const count = useMemo(() => { const o = {} as Record<LibShow, number>; for (const s of SHOW) o[s.id] = pickLibrary(all, { show: s.id, sort: 'new', smallMid: small, market: m }).length; return o; }, [all, small, m]);
  const rows = useMemo(() => pickLibrary(all, { q, show, sort, smallMid: small, market: m, only: mine ? held : null }), [all, q, show, sort, small, m, mine, held]);
  useAskScope(m,rows,open&&rows.some(e=>e.t===open)?open:undefined,cur?{
    label:['Company Library',q.trim()||show,!linked&&gate.enabled?'Above 200 EMA':'',!q.trim()&&small?'Small + mid':'',mine?'Only held':'',sort].filter(Boolean).join(' · '),
    asOf:cur.builtAt
  }:null);
  const toggle = (t: string) => setOpen((o) => (o === t ? null : t));
  const name = (e: LibEntry) => <><b style={{ color: C.text }}>{e.n}</b>{held.has(e.t) && <span title="You hold this" style={{ color: C.cyan, fontSize: 11, fontWeight: 900 }}> ● HELD</span>}<div style={{ color: C.faint, fontSize: 12.5 }}>{[e.t, e.ind, cap(e.mc, m)].filter(Boolean).join(' · ')}</div></>;
  const docs = (e: LibEntry) => (e.last ? <><a href={e.last.url} target="_blank" rel="noopener noreferrer" onClick={(x) => x.stopPropagation()} style={{ color: C.cyan }}>{KIND[e.last.kind] || e.last.kind} ↗</a> <span style={{ color: C.dim }}>{day(e.last.date)}{e.docs > 1 ? ` · ${e.docs} in all` : ''}</span></> : <span style={{ color: C.faint }}>none collected</span>);
  return (
    <div data-testid="company-library">
      <p style={{ margin: '0 0 12px', color: C.dim, fontSize: 14, lineHeight: 1.5, maxWidth: 900 }}>What each company says about its own growth, with its exact words and the document. Use it to see who has started to promise more than it delivers today, and to check the source before you trust a figure.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        {(['IN', 'US'] as LibMarket[]).map((x) => <button key={x} type="button" style={btn(m === x)} onClick={() => { setEdited(true); setM(x); setLinked(''); setOpen(null); }}>{x === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
        <input value={q} onChange={(e) => {setLinked(''); setQ(e.target.value)}} placeholder="Company, industry or words it said (defence, exports…)" aria-label="Search the library"
          style={{ flex: '1 1 240px', minWidth: 0, fontSize: 16, padding: '7px 12px', borderRadius: 8, border: `1px solid ${C.line2}`, background: C.bg2, color: C.text }} />
      </div>
      <TrendControl gate={gate} symbols={symbols}/>
      {linked && <p style={{ color: C.dim, fontSize: 13 }}>Linked company · EMA filter paused. <button type="button" style={btn(false)} onClick={()=>{setLinked('');setQ('');setOpen(null)}}>Return to list</button></p>}
      <PhoneFold label="Filters and order" note={`${SHOW.find((x) => x.id === show)?.w} · ${SORT.find((x) => x.id === sort)?.w}`}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {SHOW.map((s) => <button key={s.id} type="button" title={s.tip} style={btn(show === s.id)} onClick={() => {setEdited(true); setShow(s.id);}}>{s.w}{cur ? ` ${count[s.id]}` : ''}</button>)}
          <button type="button" style={btn(small)} title="India up to ₹30,000 Cr, USA up to $10B. Companies without a known size stay in." onClick={() => {setEdited(true); setSmall((v) => !v);}}>Small + mid only</button>
          {held.size > 0 && <button type="button" style={btn(mine)} onClick={() => setMine((v) => !v)}>● Only what I hold</button>}
          <select value={sort} onChange={(e) => {setEdited(true); setSort(e.target.value as LibSort);}} aria-label="Order" style={{ fontSize: 13, padding: '6px 10px', borderRadius: 8, border: `1px solid ${C.line2}`, background: C.bg2, color: C.text }}>{SORT.map((s) => <option key={s.id} value={s.id}>{s.w}</option>)}</select>
        </div>
      </PhoneFold>
      {err && <p style={{ color: C.amber }}>The library could not be read ({err}). <button type="button" style={btn(false)} onClick={() => load(m)}>Try again</button></p>}
      {!cur && !err && <p style={{ color: C.dim }}>Loading the library…</p>}
      {cur && (linked || !gate.enabled || gate.data) && <>
        <p style={{ color: C.dim, fontSize: 13, margin: '0 0 10px' }}>{rows.length} {rows.length === 1 ? 'company' : 'companies'}{q.trim() ? ` found for “${q.trim()}” (all sizes)` : ''} · {cur.documents.toLocaleString('en-GB')} documents held · read {new Date(cur.builtAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{cur.stockDataAt ? ` · growth now from stock data of ${new Date(cur.stockDataAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</p>
        {cur.missing.length > 0 && <p style={{ color: C.amber, fontSize: 13.5 }}>⚠ Not read this time: {cur.missing.join(', ')}. The list is incomplete. <button type="button" style={btn(false)} onClick={() => load(m)}>Read again</button></p>}
        {rows.length === 0 && <div style={{ padding: 24, border: `1px solid ${C.line}`, borderRadius: 10, color: C.dim }}>{q.trim() ? `No match for “${q.trim()}” with these filters. ` : 'No company passes these filters. '}{onUpload && <button type="button" style={btn(false)} onClick={onUpload}>Add a document yourself</button>}</div>}
        {rows.length > 0 && (phone ? (
          <div style={{ display: 'grid', gap: 10 }}>{rows.slice(0, n).map((e) => (
            <article key={e.t} style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, padding: 12, fontSize: 14, color: C.text2, minWidth: 0 }}>
              <div>{name(e)}</div>
              {open === e.t ? <div style={{ marginTop: 10 }}><Detail key={m+e.t} e={e} m={m} symbols={rows.map(x=>x.t)} /></div> : <>
                <div style={{ marginTop: 8 }}>{e.lines[0] ? <Line l={e.lines[0]} /> : <span style={{ color: C.dim }}>Documents only, no growth figure found</span>}</div>
                <div style={{ fontSize: 13 }}>Sales growth <Pace e={e} /></div><div style={{ fontSize: 13, marginTop: 2 }}>{docs(e)}</div></>}
              <button type="button" aria-expanded={open === e.t} style={{ ...btn(open === e.t), marginTop: 10, width: '100%' }} onClick={() => toggle(e.t)}>{open === e.t ? 'Close' : e.nLines > 1 ? `Open (${e.nLines} figures)` : 'Open'}</button>
            </article>))}</div>
        ) : (
          <div style={{ overflowX: 'auto', background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={{ ...th, width: '24%' }}>Company</th><th style={th}>What it says</th><th style={{ ...th, width: 150 }} title="Growth of the last 12 months, and how far the guided growth for this year is from it">Sales growth</th><th style={{ ...th, width: 210 }}>Newest document</th></tr></thead>
              <tbody>{rows.slice(0, n).flatMap((e) => [
                <tr key={e.t} onClick={() => toggle(e.t)} aria-expanded={open === e.t} style={{ cursor: 'pointer', background: open === e.t ? C.bg2 : undefined }}>
                  <td style={td}><button type="button" onClick={(x) => { x.stopPropagation(); toggle(e.t); }} style={{ all: 'unset', cursor: 'pointer' }}>{name(e)}</button></td>
                  <td style={td}>{e.lines.length ? <Line l={e.lines[0]} /> : <span style={{ color: C.dim }}>Documents only, no growth figure found</span>}{e.nLines > 1 && <span style={{ color: C.cyan, fontSize: 12.5 }}>+{e.nLines - 1} more</span>}</td>
                  <td style={td}><Pace e={e} /></td><td style={td}>{docs(e)}</td>
                </tr>,
                ...(open === e.t ? [<tr key={`${e.t}-d`}><td colSpan={4} style={{ ...td, background: C.bg2 }}><Detail key={m+e.t} e={e} m={m} symbols={rows.map(x=>x.t)} /></td></tr>] : []),
              ])}</tbody>
            </table>
          </div>))}
        {rows.length > n && <button type="button" style={{ ...btn(false), marginTop: 12 }} onClick={() => setN((v) => v + 50)}>Show 50 more ({rows.length - n} left)</button>}
        <p style={{ color: C.faint, fontSize: 12.5, marginTop: 14, lineHeight: 1.5 }}>Points = guided sales growth for this year less the growth of the last 12 months. A large gap late in the business year can also mean the target is far away, not that growth is speeding up. It is only shown when the company gave a figure for one full year and nothing speaks against reading it as growth of the whole company. A promise is not a result: the delivery record is on the Guidance page. Not financial advice.</p>
      </>}
    </div>
  );
}
