'use client';
// zzz1310e — 🧠 Intelligence: one ranking that goes through every hub (earnings, guidance, events, radars, RS, technicals, volume,
// screens, special situations, filings, Signals, smart money, themes) for India + USA. Each row shows which tabs back it, one line
// of evidence each (linked to the tab), the confluence score, vetoes and your marks. The Coverage panel lists every source and
// every hub tab with its status, so nothing is missed silently. Data: /api/v1/intelligence (lib/intelligence).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { changeFlags, type BuildChanges, type Movement } from '@/lib/intelligence/movement';
import { HUBS } from '@/lib/nav-hubs';
import { SOURCES, TAB_FEEDS, SOURCE_BY_ID, sourceIdOf } from '@/lib/intelligence/inventory';
import { LIST_ORDER, LIST_WORD, type IntelList, type IntelRow } from '@/lib/intelligence/rank';
import { FAMILY_WORD, type Family } from '@/lib/best-picks/score';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)', cyan: 'var(--mc-cyan)' };
const FAM_COL: Record<Family, string> = { EARNINGS: '#F59E0B', GUIDANCE: '#10B981', EVENT: '#A78BFA', RADAR: '#EC4899', SETUP: '#22D3EE', MOMENTUM: '#84CC16', VOLUME: '#14B8A6', THEME: '#F97316', FLOW: '#60A5FA', SCREEN: '#94A3B8' };
const LIST_COL: Record<IntelList, string> = { READY: 'var(--mc-bullish)', WATCH: 'var(--mc-warn)', TECH: 'var(--mc-cyan)', LARGE: 'var(--mc-text-4)', REJECTED: 'var(--mc-text-4)' };
const STATE_COL: Record<string, string> = { ok: 'var(--mc-bullish)', stale: 'var(--mc-warn)', failed: 'var(--mc-bearish)', empty: 'var(--mc-text-3)' };
const LS = 'mc:intelligence:v1';
const ALL_FAMS = Object.keys(FAMILY_WORD) as Family[];

function ageText(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso.length === 16 ? iso.replace(' ', 'T') + ':00Z' : iso);
  if (!Number.isFinite(t)) return iso;
  const h = (Date.now() - t) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
}

export default function IntelligencePage() {
  const [last, setLast] = useState<any>(null);
  const [building, setBuilding] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const [market, setMarket] = useState<'ALL' | 'IN' | 'US'>('ALL');
  const [lists, setLists] = useState<Set<IntelList>>(new Set(['READY', 'WATCH']));
  const [fams, setFams] = useState<Set<Family>>(new Set());
  const [hub, setHub] = useState('');
  const [heldOnly, setHeldOnly] = useState(false);
  const [newOnly, setNewOnly] = useState(false);
  const [q, setQ] = useState('');
  const [showCov, setShowCov] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const j = await fetch('/api/v1/intelligence', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) { setState('error'); setMsg(j?.error || 'could not read the stored ranking'); return; }
    setLast(j.last); setBuilding(!!j.building); setState('ready');
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(LS) || '{}'); if (s.market) setMarket(s.market); if (Array.isArray(s.lists) && s.lists.length) setLists(new Set(s.lists)); } catch { /* first visit */ } }, []);
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify({ market, lists: [...lists] })); } catch { /* full */ } }, [market, lists]);

  const rebuild = async () => {
    setBuilding(true); setMsg('Reading every source (one to three minutes)…');
    const j = await fetch('/api/v1/intelligence?refresh=1', { method: 'POST', cache: 'no-store' }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
    setMsg(j?.ok ? `Rebuilt in ${Math.round((j.tookMs || 0) / 1000)} s.` : `Rebuild failed: ${j?.error || 'no answer'}`);
    setBuilding(false); await load();
  };

  const rows: IntelRow[] = last?.rows || [];
  const base = useMemo(() => rows.filter((r) => (market === 'ALL' || r.market === market)
    && (!fams.size || [...fams].every((f) => r.families.includes(f)))
    && (!hub || r.hubs.includes(hub))
    && (!heldOnly || r.held) && (!newOnly || r.isNew)
    && (!q.trim() || `${r.ticker} ${r.company} ${r.industry || ''}`.toUpperCase().includes(q.trim().toUpperCase()))), [rows, market, fams, hub, heldOnly, newOnly, q]);
  const changes: BuildChanges | undefined = last?.changes;
  const [focus,setFocus] = useState<keyof ReturnType<typeof changeFlags>|null>(null);
  const scope = useMemo(() => base.filter((r) => lists.has(r.list)), [base, lists]);
  const match = (key: keyof ReturnType<typeof changeFlags>) =>
    scope.filter(r => changeFlags(r,changes?.moves[r.key])[key]);
  const shown = changes && focus ? match(focus) : scope;
  // zzz1312 — the daily short list: READY, strong confluence, and a chart entry that can be acted on today
  // (not "extended — wait", risk 1–12%). The full lists stay below.
  // zzz1315 — each market gets its own places (up to 8 each), best score first, so one market never crowds out the other
  const today = useMemo(() => {
    const per = (m: 'IN' | 'US') => rows.filter((r) => r.market === m && actionable(r)).sort((a, b) => b.score - a.score).slice(0, market === 'ALL' ? 8 : 12);
    return (market === 'ALL' ? [...per('IN'), ...per('US')] : per(market)).sort((a, b) => b.score - a.score);
  }, [rows, market]);
  const listCount = useMemo(() => { const m = new Map<IntelList, number>(); for (const r of base) m.set(r.list, (m.get(r.list) || 0) + 1); return m; }, [base]);
  const hubs = useMemo(() => [...new Set(rows.flatMap((r) => r.hubs))].sort(), [rows]);
  const sources: any[] = last?.sources || [];
  const statusOf = (id: string): any[] => sources.filter((s) => sourceIdOf(s.id) === id);
  const covBad = sources.filter((s) => s.state === 'failed').length;
  const chip = (on: boolean, color = C.cyan): React.CSSProperties => ({ padding: '4px 10px', borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: 'pointer', border: `1px solid ${on ? color : C.border}`, background: on ? `color-mix(in srgb, ${color} 14%, transparent)` : 'transparent', color: on ? color : C.muted });
  const toggle = <T,>(s: Set<T>, v: T) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  return (
    <div style={{ padding: '16px 20px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: C.text }}>🧠 Intelligence</h1>
        <span style={{ fontSize: 13.5, color: C.muted }}>Every tab in one ranking. A name needs evidence from two or more independent families, one of them a real business catalyst.</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {last && <span style={{ fontSize: 12.5, color: C.muted }}>Built {ageText(last.at)} · {Math.round((last.tookMs || 0) / 1000)} s</span>}
          <button disabled={building} onClick={rebuild} style={chip(true, C.cyan)}>{building ? 'Building…' : '↻ Rebuild now'}</button>
          <button onClick={() => setShowCov(!showCov)} style={chip(showCov || covBad > 0, covBad ? C.red : C.green)}>Coverage {sources.length ? `${sources.length - covBad}/${sources.length} read` : ''}</button>
        </div>
      </div>
      {msg && <div style={{ marginTop: 6, fontSize: 12.5, color: msg.startsWith('Rebuild failed') ? C.red : C.text2 }}>{msg}</div>}
      {state === 'loading' && <div style={{ marginTop: 20, color: C.muted }}>Loading the last ranking…</div>}
      {state === 'error' && <div style={{ marginTop: 20, color: C.red }}>{msg}</div>}
      {state === 'ready' && !last && <div style={{ marginTop: 20, color: C.muted }}>No ranking stored yet — press “Rebuild now” (it is also built after each market close).</div>}
      {state === 'ready' && last && (
        <>
          {/* regime */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            {(['IN', 'US'] as const).map((m) => { const r = last.regimes?.[m]; return (
              <div key={m} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 10px', fontSize: 12.5, color: C.text2, background: C.bg }}>
                <b>{m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</b> market: <b style={{ color: r?.kind === 'BULL' || r?.kind === 'RECOVERY' ? C.green : r?.kind === 'BEAR' ? C.red : C.amber }}>{r?.kind || 'not known'}</b>
                {r?.vix != null ? ` · VIX ${r.vix}` : ''}{r?.above200 != null ? ` · ${Math.round(r.above200)}% above 200-day` : ''}
              </div>); })}
          </div>

          {showCov && <Coverage sources={sources} statusOf={statusOf} rsPast={last.rsPast} />}

          {today.length > 0 && <TodayList rows={today} onOpen={(k) => { setOpen(toggle(open, k)); setTimeout(() => { try { document.getElementById(`intel-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* ignore */ } }, 50); }} />}

          {/* filters */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
            {(['ALL', 'IN', 'US'] as const).map((m) => <button key={m} onClick={() => setMarket(m)} style={chip(market === m)}>{m === 'ALL' ? 'Both' : m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
            <span style={{ width: 10 }} />
            {LIST_ORDER.map((l) => <button key={l} title={LIST_WORD[l]} onClick={() => setLists(toggle(lists, l))} style={chip(lists.has(l), LIST_COL[l])}>{l === 'TECH' ? 'Technical only' : l.charAt(0) + l.slice(1).toLowerCase()} {listCount.get(l) || 0}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, alignItems: 'center', fontSize: 12.5, color: C.text2 }}>
            <span style={{ color: C.muted }}>Must include:</span>
            {ALL_FAMS.map((f) => <button key={f} onClick={() => setFams(toggle(fams, f))} style={chip(fams.has(f), FAM_COL[f])}>{FAMILY_WORD[f]}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 6, alignItems: 'center', fontSize: 12.5, color: C.text2 }}>
            <select value={hub} onChange={(e) => setHub(e.target.value)} style={{ padding: '4px 6px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}>
              <option value="">Any tab</option>{hubs.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
            <label><input type="checkbox" checked={heldOnly} onChange={(e) => setHeldOnly(e.target.checked)} /> Held only</label>
            <label><input type="checkbox" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} /> New since the last build</label>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find ticker, name or industry" style={{ padding: '4px 8px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5 }} />
            <span style={{ color: C.muted }}>{shown.length} shown</span>
          </div>

          <details data-testid="idea-changes" style={{marginTop:10,fontSize:13,lineHeight:1.6,color:C.text2}}>
            <summary style={{cursor:'pointer',fontWeight:700}}>What changed since the previous ranking{changes ? ' · '+match('any').length+' changes in view' : ''}</summary>
            {changes ? <>
              {changes.before!=null&&<div style={{color:C.amber}}>Stale or failed feeds · {changes.before} before, {changes.after} now. Newly ready is withheld. Check source coverage before interpreting changes.</div>}
              <div>Compared with {new Date(changes.at).toLocaleString()} · {changes.matched} matched across both markets.
                Filters below respect the lists above. A missing signal can reflect changed coverage. Check the source dates before acting.</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:6,marginBlock:6}}>
                {([['ready','Newly ready'],['risk','Lost support or blocked'],['broader','Added evidence families'],['any','All changes']] as const).map(([k,label])=>
                  <button key={k} aria-pressed={focus===k} disabled={k==='ready'&&changes.before!=null&&focus!==k} onClick={()=>setFocus(focus===k?null:k)} style={chip(focus===k)}>{label} · {k==='ready'&&changes.before!=null?'—':match(k).length}</button>)}
              </div>
            </> : <div>A comparison needs two saved rankings. It appears automatically after the next comparable build.</div>}
          </details>
          {changes && focus && <button onClick={()=>setFocus(null)} style={chip(true)}>Clear change filter · {shown.length} matches</button>}
          {/* rows */}
          <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
            {shown.slice(0, 300).map((r) => { const isOpen = open.has(r.key); return (
              <div key={r.key} id={`intel-${r.key}`} style={{ border: `1px solid ${C.border}`, borderLeft: `4px solid ${LIST_COL[r.list]}`, borderRadius: 8, padding: '8px 12px', background: C.bg }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 22, fontWeight: 900, color: r.score >= 50 ? C.green : r.score >= 30 ? C.cyan : C.muted, minWidth: 38 }} title="Confluence score: best item per family (each family capped), +5 for RS 70+ and +5 for Rule of 40 / ROCE, × 1.15 when 3+ families agree">{r.score}</span>
                  <a href={`/charts?m=${r.market}&t=${encodeURIComponent(r.ticker)}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 16, fontWeight: 900, color: C.text, textDecoration: 'none' }}>{r.ticker}</a>
                  <span style={{ fontSize: 12 }}>{r.market === 'IN' ? '🇮🇳' : '🇺🇸'}</span>
                  <span style={{ fontSize: 13, color: C.muted }}>{r.company}{r.industry ? ` · ${r.industry}` : ''}</span>
                  {r.held && <span style={{ fontSize: 11, fontWeight: 900, color: C.green }}>● HELD</span>}
                  {r.watch && <span style={{ fontSize: 11, fontWeight: 900, color: C.cyan }}>👁 WATCH</span>}
                  {r.isNew && <span style={{ fontSize: 11, fontWeight: 900, color: '#A78BFA' }}>NEW</span>}
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: LIST_COL[r.list] }}>{r.list === 'TECH' ? 'TECHNICAL ONLY' : r.list}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 12, color: C.muted }}>
                    {r.familyCount} famil{r.familyCount === 1 ? 'y' : 'ies'}{r.rs != null ? ` · RS ${Math.round(r.rs)}` : ''}{r.stage != null ? ` · Stage ${r.stage}` : ''}
                    {r.chg != null ? <span style={{ color: r.chg >= 0 ? C.green : C.red }}> · {r.chg > 0 ? '+' : ''}{r.chg.toFixed(1)}%</span> : null}
                    {' · '}<a href={`/company-lab?add=${r.market}:${encodeURIComponent(r.ticker)}`} style={{ color: C.cyan, textDecoration: 'none' }}>Company Lab</a>
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 3, marginTop: 6 }}>
                  {changes?.moves[r.key] && <MoveLine row={r} move={changes.moves[r.key]} />}
                  {r.evidence.map((e, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12.5 }}>
                      <a href={e.href || '#'} title={`${FAMILY_WORD[e.family]} · open ${e.tool}`} style={{ flex: '0 0 auto', padding: '1px 8px', borderRadius: 6, fontSize: 11.5, fontWeight: 800, textDecoration: 'none', color: FAM_COL[e.family], border: `1px solid ${FAM_COL[e.family]}`, background: `color-mix(in srgb, ${FAM_COL[e.family]} 12%, transparent)` }}>{e.tool} +{e.points}</a>
                      <span style={{ color: C.text2 }}>{e.line}{e.date ? <span style={{ color: C.dim }}> · {e.date}</span> : null}{e.url ? <> · <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>filing ↗</a></> : null}</span>
                    </div>))}
                </div>
                {(r.vetoes.length > 0 || r.warnings.length > 0 || r.excluded) && (
                  <div style={{ marginTop: 5, fontSize: 12, lineHeight: 1.5 }}>
                    {r.excluded && <div style={{ color: C.dim }}>⊘ {r.excluded}</div>}
                    {r.vetoes.map((v, i) => <div key={`v${i}`} style={{ color: C.red }}>✕ {v}</div>)}
                    {r.warnings.map((w, i) => <div key={`w${i}`} style={{ color: C.amber }}>! {w}</div>)}
                  </div>)}
                <div style={{ marginTop: 4, fontSize: 12, color: C.muted, cursor: 'pointer' }} onClick={() => setOpen(toggle(open, r.key))}>
                  {isOpen ? '▾' : '▸'} {r.entry ? `Entry: ${r.entry.kind}${r.entry.stop != null ? ` · stop ${r.entry.stop.toFixed(2)}` : ''}${r.entry.riskPct != null ? ` (${r.entry.riskPct.toFixed(1)}% risk)` : ''}` : 'Entry: no plan from the chart'}{r.quality.length ? ` · quality: ${r.quality.join(', ')}` : ''}
                </div>
                {isOpen && <div style={{ fontSize: 12, color: C.text2, marginTop: 4 }}>
                  {r.resultsOn ? `Next results ${r.resultsOn}. ` : ''}Market cap {r.mc == null ? 'not known' : r.market === 'IN' ? `₹${Math.round(r.mc).toLocaleString('en-IN')} Cr` : `$${(r.mc / 1000).toFixed(1)}B`}. Families: {r.families.map((f) => FAMILY_WORD[f]).join(', ')}.
                </div>}
              </div>); })}
            {!shown.length && <div style={{ color: C.muted, padding: 12 }}>No company matches these filters.</div>}
            {shown.length > 300 && <div style={{ color: C.dim, fontSize: 12 }}>Showing the first 300 of {shown.length}.</div>}
          </div>
        </>
      )}
    </div>
  );
}

/** zzz1312 — READY, score 55+, entry not "wait", risk 1–12%: the names worth looking at first today. */
const TODAY_MIN_SCORE = 55;
function actionable(r: IntelRow): boolean {
  if (r.list !== 'READY' || r.score < TODAY_MIN_SCORE || !r.entry) return false;
  if (/wait/i.test(r.entry.kind)) return false;
  const k = r.entry.riskPct;
  return k == null || (k >= 1 && k <= 12);
}
function TodayList({ rows, onOpen }: { rows: IntelRow[]; onOpen: (key: string) => void }) {
  return (
    <div style={{ marginTop: 12, border: `1px solid ${C.green}`, borderRadius: 10, background: C.bg, padding: '10px 12px' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 900, color: C.text, fontSize: 15 }}>🎯 Look at these first today</span>
        <span style={{ fontSize: 12, color: C.muted }}>Ready names with score {TODAY_MIN_SCORE}+ and a chart entry you can act on now (not extended, stop 1–12% away). Click a name for the full evidence.</span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 6 }}>
        <thead><tr style={{ color: C.muted, fontSize: 11.5, textAlign: 'left' }}>
          <th style={{ padding: '4px 6px' }}>Score</th><th style={{ padding: '4px 6px' }}>Company</th><th style={{ padding: '4px 6px' }}>Strongest reason</th>
          <th style={{ padding: '4px 6px' }}>Entry</th><th style={{ padding: '4px 6px' }}>Stop / risk</th><th style={{ padding: '4px 6px' }}>RS</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => { const top = [...r.evidence].sort((a, b) => b.points - a.points)[0]; return (
            <tr key={r.key} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }} onClick={() => onOpen(r.key)}>
              <td style={{ padding: '5px 6px', fontWeight: 900, color: C.green, fontSize: 15 }}>{r.score}</td>
              <td style={{ padding: '5px 6px', whiteSpace: 'nowrap' }}>
                <b style={{ color: C.text }}>{r.ticker}</b> <span style={{ fontSize: 11 }}>{r.market === 'IN' ? '🇮🇳' : '🇺🇸'}</span>
                {r.held && <span style={{ fontSize: 10.5, fontWeight: 900, color: C.green }}> ● HELD</span>}
                {r.isNew && <span style={{ fontSize: 10.5, fontWeight: 900, color: '#A78BFA' }}> NEW</span>}
                <div style={{ fontSize: 11, color: C.muted }}>{r.familyCount} families · {r.industry || ''}</div>
              </td>
              <td style={{ padding: '5px 6px', color: C.text2 }}>{top ? <><span style={{ color: FAM_COL[top.family], fontWeight: 800 }}>{top.tool}:</span> {top.line}</> : '—'}</td>
              <td style={{ padding: '5px 6px', color: C.text2 }}>{r.entry?.kind || '—'}</td>
              <td style={{ padding: '5px 6px', color: C.text2, whiteSpace: 'nowrap' }}>{r.entry?.stop != null ? r.entry.stop.toFixed(2) : '—'}{r.entry?.riskPct != null ? ` (${r.entry.riskPct.toFixed(1)}%)` : ''}</td>
              <td style={{ padding: '5px 6px', color: C.text2 }}>{r.rs != null ? Math.round(r.rs) : '—'}</td>
            </tr>); })}
        </tbody>
      </table>
    </div>
  );
}

function Coverage({ sources, statusOf, rsPast }: { sources: any[]; statusOf: (id: string) => any[]; rsPast: Record<string, string | null> | undefined }) {
  const cell = (s: any) => (
    <span key={s.id} title={s.note || ''} style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
      <b style={{ color: STATE_COL[s.state] || C.muted }}>{s.note === 'not available yet' ? 'not available yet' : s.state}</b>
      {s.id.endsWith('-IN') ? ' IN' : s.id.endsWith('-US') ? ' US' : ''}{s.count != null ? ` · ${s.count}` : ''}{s.asOf ? ` · ${ageText(s.asOf)}` : ''}
    </span>);
  return (
    <div style={{ marginTop: 10, border: `1px solid ${C.border}`, borderRadius: 10, background: C.bg, padding: 10 }}>
      <div style={{ fontWeight: 900, color: C.text }}>Coverage — every source read for this build</div>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 6 }}>ok = read · empty = read, nothing qualified · stale = older than expected · failed = could not be read (adds nothing; error on hover). Count = evidence items found.</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <tbody>
          {SOURCES.map((s) => { const st = statusOf(s.id); return (
            <tr key={s.id} style={{ borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' }}>
              <td style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}><a href={s.href} style={{ color: C.cyan, textDecoration: 'none', fontWeight: 700 }}>{s.label}</a></td>
              <td style={{ padding: '4px 6px' }}>{st.length ? st.map(cell) : <span style={{ color: C.red }}>not read in this build</span>}</td>
              <td style={{ padding: '4px 6px', color: C.muted }}>{s.what}{st.find((x) => x.note && x.state !== 'failed' && x.note !== 'not available yet') ? <div style={{ color: C.dim }}>{st.filter((x) => x.note && x.state !== 'failed').map((x) => x.note).join(' · ')}</div> : null}</td>
            </tr>); })}
        </tbody>
      </table>
      {rsPast && <div style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>RS rank change — India: {rsPast.IN || 'not read'} · USA: {rsPast.US || 'not read'}</div>}
      <div style={{ fontWeight: 900, color: C.text, marginTop: 12 }}>Every hub tab, and how it feeds this ranking</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, marginTop: 4 }}>
        <tbody>
          {HUBS.flatMap((h) => h.tabs.map((t) => {
            const f = TAB_FEEDS[t.href];
            const st = (f?.sources || []).flatMap((id) => statusOf(id));
            const bad = st.some((x) => x.state === 'failed');
            return (
              <tr key={`${h.id}${t.href}`} style={{ borderBottom: `1px solid ${C.border}` }}>
                <td style={{ padding: '3px 6px', color: C.dim, whiteSpace: 'nowrap' }}>{h.icon} {h.label}</td>
                <td style={{ padding: '3px 6px', whiteSpace: 'nowrap' }}><a href={t.href} style={{ color: C.text2, textDecoration: 'none' }}>{t.label}</a></td>
                <td style={{ padding: '3px 6px', color: !f ? C.red : bad ? C.red : f.sources.length ? C.green : C.muted }}>
                  {!f ? 'not mapped' : f.sources.length ? f.sources.map((id) => SOURCE_BY_ID.get(id)?.label || id).join(' + ') : 'not a stock source'}
                  {bad ? ' — a source failed' : ''}
                </td>
                <td style={{ padding: '3px 6px', color: C.muted }}>{f?.note || ''}</td>
              </tr>);
          }))}
        </tbody>
      </table>
    </div>
  );
}

function MoveLine({row,move}:{row:IntelRow;move:Movement}) {
  const info = [
    move.from!==row.list && move.from+' → '+row.list,
    move.score!==row.score && 'Score '+move.score+' → '+row.score,
    move.newBlock && 'New block · '+move.reason,
    move.cleared && (move.uncertain?'Block no longer reported · verify coverage':'Previous blocks cleared'),
    move.gained.length>0 && 'Added '+move.gained.map(f=>FAMILY_WORD[f]).join(', '),
    move.lost.length>0 && 'No longer shown · '+move.lost.map(f=>FAMILY_WORD[f]).join(', '),
  ].filter(Boolean);
  return <div style={{fontSize:12.5,lineHeight:1.6,color:changeFlags(row,move).risk?C.amber:C.text2}}>
    <strong>Since last build</strong> · {info.join(' · ')} · <a style={{color:C.cyan}} href={'/command-center?view=calls&market='+row.market+'&ticker='+encodeURIComponent(row.ticker)}>Check the call →</a>
  </div>;
}
