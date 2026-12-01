'use client';
// zzz1310c — 📰 CAPEX NEWS (ranked). Every capex announcement the app's feeds saw (exchange filings, news, gainers events,
// Signals, concall lines), grouped into projects and ranked for the PGEL pattern: big next to the company, a new product or
// value-chain step, own cash, small / mid cap, demand already there, earlier capex that paid off, price not run yet.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { C, F } from './constants';
import { STAGE_ORDER, STAGE_WORD, sizeBucket, SOURCE_WORD, type ScoredProject, type CapexSource } from '@/lib/capex/core';
import type { CapexStage } from '@/lib/capex/extract';

type Market = 'IN' | 'US';
interface Board {
  ok: boolean; market: Market; days: number; generatedAt: string; projects: ScoredProject[]; events: number;
  history: { oldest: string | null; count: number };
  lastRun: { at: string; days: number; saved: number; bySource: Record<string, number>; notes: string[] } | null;
  sectors: string[]; error?: string;
}
const PREF_KEY = 'mc:capex-news:v1';
const SIZE_WORD = { BIG: 'Big (≥ 50% of fixed assets)', MEDIUM: 'Medium', SMALL: 'Small', UNKNOWN: 'Not known' } as const;
const BAND_WORD = { SMALL: 'Small cap', MID: 'Mid cap', LARGE: 'Large cap', UNKNOWN: 'Cap not known' } as const;
const KIND_WORD = { NEW_PRODUCT: 'New product / step', EXPANSION: 'Expansion', MAINTENANCE: 'Maintenance', UNKNOWN: 'Purpose not stated' } as const;
const FUND_WORD = { INTERNAL: 'own cash', DEBT: 'debt', EQUITY: 'new shares' } as const;

const pill = (on: boolean, col: string): React.CSSProperties => ({
  padding: '4px 10px', borderRadius: 999, fontSize: F.xs, fontWeight: 800, cursor: 'pointer', userSelect: 'none',
  border: `1px solid ${on ? col : C.line}`, color: on ? col : C.dim, background: on ? `${col}1A` : 'transparent', whiteSpace: 'nowrap',
});
const box: React.CSSProperties = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: 12 };
const scoreCol = (s: number) => (s >= 70 ? C.green : s >= 50 ? C.cyan : s >= 35 ? C.amber : C.red);
const stageCol = (s: CapexStage) => (s === 'COMMISSIONED' || s === 'RAMPING' ? C.green : s === 'UNDER_CONSTRUCTION' || s === 'LAND' ? C.cyan : s === 'BOARD_APPROVED' ? C.violet : C.dim);

function money(p: Pick<ScoredProject, 'amount' | 'amountUnit'>): string {
  if (p.amount == null) return '—';
  if (p.amountUnit === 'USD_M') return p.amount >= 1000 ? `$${(p.amount / 1000).toFixed(1)}B` : `$${Math.round(p.amount)}M`;
  return `₹${Math.round(p.amount).toLocaleString('en-IN')} Cr`;
}
function mcapTxt(m: Market, v: number | null | undefined): string {
  if (v == null) return 'cap not known';
  return m === 'IN' ? `₹${Math.round(v).toLocaleString('en-IN')} Cr` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`;
}
function capTxt(p: ScoredProject): string | null {
  const n = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (p.capFrom != null && p.capTo != null) return `${n(p.capFrom)} → ${n(p.capTo)} ${p.capUnit || ''}`.trim();
  if (p.capAdd != null) return `+${n(p.capAdd)} ${p.capUnit || ''}`.trim();
  if (p.capRatio != null) return `capacity ×${p.capRatio}`;
  return null;
}
const ago = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const h = (Date.now() - Date.parse(iso)) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))}m ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`;
};

export default function CapexNews() {
  const [market, setMarket] = useState<Market>('IN');
  const [days, setDays] = useState(365);
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [stages, setStages] = useState<Set<CapexStage>>(new Set());
  const [sizes, setSizes] = useState<Set<string>>(new Set());
  const [bands, setBands] = useState<Set<string>>(new Set(['SMALL', 'MID', 'UNKNOWN']));
  const [kinds, setKinds] = useState<Set<string>>(new Set());
  const [sector, setSector] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [runMsg, setRunMsg] = useState<string | null>(null);
  const [journey, setJourney] = useState<{ ticker: string; projects: ScoredProject[] | null; error?: string } | null>(null);
  const [limit, setLimit] = useState(60);
  // zzz1313 — one row per company (its best project) by default; the others are counted on the row
  const [perCompany, setPerCompany] = useState(true);

  useEffect(() => {
    try { const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); if (p.market === 'US' || p.market === 'IN') setMarket(p.market); if (Number(p.days) > 0) setDays(Number(p.days)); } catch { /* defaults */ }
  }, []);
  useEffect(() => { try { localStorage.setItem(PREF_KEY, JSON.stringify({ market, days })); } catch { /* private mode */ } }, [market, days]);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`/api/v1/capex?market=${market}&days=${days}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
      const j: Board = await r.json();
      if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setBoard(j);
    } catch (e: any) { setErr(String(e?.message || e)); } finally { setLoading(false); }
  }, [market, days]);
  useEffect(() => { load(); }, [load]);

  const collect = async () => {
    setRunMsg('Collecting from filings, news, gainers, signals and concalls… (can take a few minutes)');
    try {
      const r = await fetch('/api/v1/capex?run=1', { method: 'POST', signal: AbortSignal.timeout(300_000) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setRunMsg(`Done ${new Date().toLocaleTimeString()}: ${j.saved} sightings saved (${Object.entries(j.bySource || {}).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}). ${(j.notes || []).join(' · ')}`);
      load();
    } catch (e: any) { setRunMsg(`Could not collect: ${String(e?.message || e)}`); }
  };

  const openJourney = async (ticker: string) => {
    setJourney({ ticker, projects: null });
    try {
      const r = await fetch(`/api/v1/capex?market=${market}&ticker=${encodeURIComponent(ticker)}`, { cache: 'no-store' });
      const j = await r.json();
      setJourney({ ticker, projects: j.ok ? j.projects : [], error: j.ok ? undefined : j.error });
    } catch (e: any) { setJourney({ ticker, projects: [], error: String(e?.message || e) }); }
  };

  const toggle = <T,>(set: Set<T>, v: T, fn: (s: Set<T>) => void) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); fn(n); };

  // zzz1311 — click a column title to sort; click again to flip
  const [sortBy, setSortBy] = useState<{ k: string; d: 1 | -1 }>({ k: 'Score', d: -1 });
  const STAGE_N: Record<string, number> = { ANNOUNCED: 1, BOARD_APPROVED: 2, LAND: 3, UNDER_CONSTRUCTION: 4, COMMISSIONED: 5, RAMPING: 6 };
  const sortVal = (p: any, k: string): number | string | null => {
    switch (k) {
      case 'Company': return String(p.ticker || '');
      case 'Project': return String(p.product || p.kind || '');
      case 'Amount · size': return p.sizePct ?? (p.amount != null ? p.amount / 1e6 : null);
      case 'Stage': return STAGE_N[p.stage] ?? 0;
      case 'Paid by': return String((p.funding || []).join(',') || 'zz');
      case 'Latest': return String(p.lastDate || '');
      case 'Score': return p.score;
      default: return null;
    }
  };
  const rows0 = useMemo(() => {
    const all = board?.projects || [];
    const ql = q.trim().toLowerCase();
    return all.filter((p) => (!stages.size || stages.has(p.stage))
      && (!sizes.size || sizes.has(sizeBucket(p)))
      && (!bands.size || bands.has(p.band))
      && (!kinds.size || kinds.has(p.kind))
      && (!sector || p.facts.sector === sector)
      && (!ql || `${p.ticker} ${p.company} ${p.product || ''} ${p.location || ''}`.toLowerCase().includes(ql)));
  }, [board, stages, sizes, bands, kinds, sector, q]);
  const moreOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of rows0) m.set(`${p.market}:${p.ticker}`, (m.get(`${p.market}:${p.ticker}`) || 0) + 1);
    return m;
  }, [rows0]);
  const rows = useMemo(() => {
    let out = rows0;
    if (perCompany) {   // best project of each company (rows0 is in score order from the server)
      const seen = new Set<string>();
      out = out.filter((p) => { const k = `${p.market}:${p.ticker}`; if (seen.has(k)) return false; seen.add(k); return true; });
    }
    if (sortBy.k === 'Score' && sortBy.d === -1) return out;   // the server order: ranked first, then score
    return [...out].sort((a, b) => {
      const x = sortVal(a, sortBy.k), y = sortVal(b, sortBy.k);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(String(y)) : (x as number) - (y as number)) * sortBy.d;
    });
  }, [rows0, sortBy, perCompany]);   // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const all = board?.projects || [];
    return { total: all.length, ranked: all.filter((p) => p.ranked).length, strong: all.filter((p) => p.ranked && p.score >= 70).length };
  }, [board]);

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ ...box, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: F.md, fontWeight: 900, color: C.orange }}>📰 Capex news — ranked</span>
        <span style={{ fontSize: F.sm, color: C.body }}>Many 100-baggers started with a capex announcement (PG Electroplast, 2021). Big plant next to the company, new product, own cash, demand already there, price not run yet = high score.</span>
        <span style={{ flex: 1 }} />
        {(['IN', 'US'] as Market[]).map((m) => <span key={m} onClick={() => setMarket(m)} style={pill(market === m, C.cyan)}>{m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</span>)}
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ background: C.panel2, color: C.txt, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: F.xs, padding: '3px 6px' }}>
          {[90, 180, 365, 730].map((d) => <option key={d} value={d}>last {d} days</option>)}
        </select>
        <span onClick={load} style={pill(false, C.blue)}>↻ Reload</span>
        <span onClick={collect} style={pill(false, C.orange)} title="Read the feeds now (owner only). The scheduled job does this 3 times a day.">⤓ Collect now</span>
      </div>
      {runMsg && <div style={{ fontSize: F.sm, color: C.teal }}>{runMsg}</div>}

      {board && (
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: F.sm, color: C.body }}>
          <span><b style={{ color: C.txt }}>{counts.total}</b> projects from <b style={{ color: C.txt }}>{board.events}</b> sightings</span>
          <span><b style={{ color: C.green }}>{counts.strong}</b> small / mid caps score 70+</span>
          <span>history on file since <b style={{ color: C.txt }}>{board.history.oldest || '—'}</b> ({board.history.count} sightings)</span>
          <span>last collected {ago(board.lastRun?.at)}{board.lastRun ? ` · ${Object.entries(board.lastRun.bySource).map(([k, v]) => `${k} ${v}`).join(' · ')}` : ' — not yet (the job runs 3× a day; or press Collect now)'}</span>
        </div>
      )}
      {board?.lastRun?.notes?.length ? <div style={{ fontSize: F.xs, color: C.dim }}>Last run notes: {board.lastRun.notes.join(' · ')}</div> : null}

      <div style={{ ...box, display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: F.xs, color: C.dim, width: 92 }}>STAGE</span>
          {STAGE_ORDER.map((s) => <span key={s} onClick={() => toggle(stages, s, setStages)} style={pill(stages.has(s), stageCol(s))}>{STAGE_WORD[s]}</span>)}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: F.xs, color: C.dim, width: 92 }}>SIZE vs CO.</span>
          {(['BIG', 'MEDIUM', 'SMALL', 'UNKNOWN'] as const).map((s) => <span key={s} onClick={() => toggle(sizes, s, setSizes)} style={pill(sizes.has(s), C.amber)}>{SIZE_WORD[s]}</span>)}
          <span style={{ fontSize: F.xs, color: C.dim, width: 60, marginLeft: 10 }}>CAP</span>
          {(['SMALL', 'MID', 'LARGE', 'UNKNOWN'] as const).map((s) => <span key={s} onClick={() => toggle(bands, s, setBands)} style={pill(bands.has(s), C.violet)}>{BAND_WORD[s]}</span>)}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: F.xs, color: C.dim, width: 92 }}>PURPOSE</span>
          {(['NEW_PRODUCT', 'EXPANSION', 'MAINTENANCE', 'UNKNOWN'] as const).map((s) => <span key={s} onClick={() => toggle(kinds, s, setKinds)} style={pill(kinds.has(s), C.green)}>{KIND_WORD[s]}</span>)}
          <select value={sector} onChange={(e) => setSector(e.target.value)} style={{ marginLeft: 10, background: C.panel2, color: C.txt, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: F.xs, padding: '3px 6px' }}>
            <option value="">All sectors</option>
            {(board?.sectors || []).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <label style={{ fontSize: F.xs, color: C.body, display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer' }} title="Show only each company's best project; the others are counted on its row"><input type="checkbox" checked={perCompany} onChange={(e) => setPerCompany(e.target.checked)} /> one row per company</label>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search company / product / place" style={{ background: C.panel2, color: C.txt, border: `1px solid ${C.line}`, borderRadius: 6, fontSize: F.xs, padding: '4px 8px', minWidth: 220 }} />
          <span onClick={() => { setStages(new Set()); setSizes(new Set()); setBands(new Set(['SMALL', 'MID', 'UNKNOWN'])); setKinds(new Set()); setSector(''); setQ(''); }} style={pill(false, C.dim)}>Clear filters</span>
          <span style={{ fontSize: F.xs, color: C.dim }}>showing {rows.length} of {counts.total} · large caps hidden by default (they are never ranked at the top)</span>
        </div>
      </div>

      {loading && !board && <div style={{ ...box, color: C.body }}>Loading capex projects…</div>}
      {err && <div style={{ ...box, color: C.red }}>Could not load: {err} <span onClick={load} style={pill(false, C.blue)}>Retry</span></div>}
      {board && !board.projects.length && (
        <div style={{ ...box, color: C.body, fontSize: F.sm, lineHeight: 1.6 }}>
          No capex sightings stored for {market === 'IN' ? 'India' : 'the USA'} yet. The collector runs at 09:49, 15:49 and 21:49 IST; its first run reads 120 days of NSE / BSE filings and 180 days of the news archive.
          {' '}Press <b>Collect now</b> to run it at once.
        </div>
      )}

      {rows.length > 0 && (
        <div style={{ ...box, padding: 0, overflowX: 'auto' }}>
          <table className="cxt" style={{ width: '100%', borderCollapse: 'collapse', fontSize: F.sm }}>
            <thead>
              <tr style={{ color: C.dim, fontSize: F.xs, textAlign: 'left' }}>
                {['#', 'Company', 'Project', 'Amount · size', 'Stage', 'Paid by', 'Score', 'Latest', 'Why'].map((h) => { const can = h !== '#' && h !== 'Why'; const on = sortBy.k === h; return <th key={h} onClick={can ? () => setSortBy((s) => (s.k === h ? { k: h, d: s.d === 1 ? -1 : 1 } : { k: h, d: h === 'Company' || h === 'Project' || h === 'Paid by' ? 1 : -1 })) : undefined} title={can ? 'Click to sort · click again to flip' : undefined} style={{ padding: '8px 8px', borderBottom: `1px solid ${C.line}`, cursor: can ? 'pointer' : 'default', color: on ? C.txt : undefined, whiteSpace: 'nowrap' }}>{h}{on ? (sortBy.d === -1 ? ' ↓' : ' ↑') : can ? ' ⇅' : ''}</th>; })}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((p, i) => {
                const isOpen = open === p.key;
                const plus = [...p.factors].filter((f) => f.points > 0).sort((a, b) => b.points / b.max - a.points / a.max).slice(0, 2);
                const minus = p.penalties.slice(0, 1);
                return (
                  <Fragment key={p.key}>
                    <tr className="cxr" onClick={() => setOpen(isOpen ? null : p.key)} style={{ cursor: 'pointer', borderBottom: `1px solid ${C.line}`, opacity: p.ranked ? 1 : 0.7 }}>
                      <td style={{ padding: '7px 8px', color: C.dim }}>{p.ranked ? i + 1 : '—'}</td>
                      <td style={{ padding: '7px 8px' }}>
                        <div style={{ fontWeight: 900, color: C.txt }}>{p.ticker}</div>
                        <div style={{ fontSize: F.xs, color: C.body, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.company}</div>
                        <div style={{ fontSize: F.xs, color: C.dim }}>{BAND_WORD[p.band]} · {mcapTxt(p.market, p.facts.mcap)}</div>
                        {perCompany && (moreOf.get(`${p.market}:${p.ticker}`) || 1) > 1 && <div onClick={(e) => { e.stopPropagation(); setPerCompany(false); setQ(p.ticker); }} style={{ fontSize: F.xs, color: C.cyan, cursor: 'pointer' }} title="Show every project of this company">+{(moreOf.get(`${p.market}:${p.ticker}`) || 1) - 1} more project{(moreOf.get(`${p.market}:${p.ticker}`) || 1) === 2 ? '' : 's'} →</div>}
                      </td>
                      <td style={{ padding: '7px 8px', maxWidth: 280 }}>
                        <div style={{ color: C.txt }}>{p.product || KIND_WORD[p.kind]}</div>
                        <div style={{ fontSize: F.xs, color: C.dim }}>{[KIND_WORD[p.kind], capTxt(p), p.location].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                        <div style={{ color: C.txt, fontWeight: 800 }}>{money(p)}</div>
                        <div style={{ fontSize: F.xs, color: C.dim }}>{p.sizePct != null ? (p.sizePct >= 300 ? `${(p.sizePct / 100).toFixed(p.sizePct >= 1000 ? 0 : 1)}× ${p.sizeBase}` : `${p.sizePct}% of ${p.sizeBase}`) : 'size vs company not known'}</div>
                      </td>
                      <td style={{ padding: '7px 8px' }}>
                        <span style={{ color: stageCol(p.stage), fontWeight: 800 }}>{STAGE_WORD[p.stage]}</span>
                        {p.commissioning && <div style={{ fontSize: F.xs, color: C.dim }}>target {p.commissioning}</div>}
                        {p.delays > 0 && <div style={{ fontSize: F.xs, color: C.red }}>⚠ {p.delays} delay report{p.delays === 1 ? '' : 's'}</div>}
                      </td>
                      <td style={{ padding: '7px 8px', fontSize: F.xs, color: C.body }}>{p.funding.length ? p.funding.map((f) => FUND_WORD[f]).join(' + ') : 'not stated'}</td>
                      <td style={{ padding: '7px 8px', minWidth: 90 }}>
                        <div style={{ fontWeight: 900, color: scoreCol(p.score), fontSize: F.md }}>{p.score}</div>
                        <div style={{ height: 4, background: C.line, borderRadius: 2 }}><div style={{ width: `${p.score}%`, height: 4, background: scoreCol(p.score), borderRadius: 2 }} /></div>
                      </td>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', fontSize: F.xs }}>
                        <div style={{ color: C.txt }}>{p.lastDate}</div>
                        <div style={{ color: C.dim }}>{p.sources.map((s) => SOURCE_WORD[s as CapexSource]).join(' · ')}</div>
                      </td>
                      <td style={{ padding: '7px 8px', fontSize: F.xs, color: C.body, maxWidth: 340 }}>
                        {plus.map((f) => <div key={f.id}>✓ {f.why}</div>)}
                        {minus.map((f) => <div key={f.id} style={{ color: C.red }}>✗ {f.why}</div>)}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={9} style={{ padding: 12, background: C.panel2, borderBottom: `1px solid ${C.line}` }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(320px, 1fr)', gap: 14 }}>
                            <div>
                              <div style={{ fontSize: F.xs, color: C.dim, fontWeight: 800, marginBottom: 4 }}>SCORE · {p.score} / 100</div>
                              <table style={{ width: '100%', fontSize: F.xs, borderCollapse: 'collapse' }}>
                                <tbody>
                                  {p.factors.map((f) => (
                                    <tr key={f.id} style={{ borderBottom: `1px solid ${C.line}` }}>
                                      <td style={{ padding: '3px 4px', color: C.txt, whiteSpace: 'nowrap' }}>{f.name}</td>
                                      <td style={{ padding: '3px 4px', color: f.known ? scoreCol((f.points / f.max) * 100) : C.dim, whiteSpace: 'nowrap', fontWeight: 800 }}>{f.points} / {f.max}</td>
                                      <td style={{ padding: '3px 4px', color: f.known ? C.body : C.dim }}>{f.why}</td>
                                    </tr>
                                  ))}
                                  {p.penalties.map((f) => (
                                    <tr key={f.id} style={{ borderBottom: `1px solid ${C.line}` }}>
                                      <td style={{ padding: '3px 4px', color: C.red, whiteSpace: 'nowrap' }}>{f.name}</td>
                                      <td style={{ padding: '3px 4px', color: C.red, fontWeight: 800 }}>{f.points}</td>
                                      <td style={{ padding: '3px 4px', color: C.body }}>{f.why}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              {p.kind === 'MAINTENANCE' && <div style={{ fontSize: F.xs, color: C.dim, marginTop: 4 }}>Maintenance capex is capped at 30.</div>}
                              {!p.ranked && <div style={{ fontSize: F.xs, color: C.dim, marginTop: 4 }}>Large cap: capped at 45 and listed after every small / mid cap.</div>}
                            </div>
                            <div>
                              <div style={{ fontSize: F.xs, color: C.dim, fontWeight: 800, marginBottom: 4 }}>SIGHTINGS (newest first)</div>
                              {p.events.map((e) => (
                                <div key={e.id} style={{ fontSize: F.xs, padding: '4px 0', borderBottom: `1px solid ${C.line}` }}>
                                  <span style={{ color: C.dim }}>{e.date} · {SOURCE_WORD[e.source]}{e.pdf ? ' · PDF read' : ''} · </span>
                                  <span style={{ color: stageCol(e.facts.stage) }}>{STAGE_WORD[e.facts.stage]}{e.facts.planned ? ' (plan)' : ''}</span>
                                  <div style={{ color: C.body }}>{e.headline}</div>
                                  {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>source ↗</a>}
                                </div>
                              ))}
                              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                                <span onClick={(ev) => { ev.stopPropagation(); openJourney(p.ticker); }} style={pill(false, C.orange)}>🧭 Capex journey of {p.ticker}</span>
                                <Link href={`/company-lab?add=${encodeURIComponent(p.ticker)}`} style={{ ...pill(false, C.cyan), textDecoration: 'none' }}>🧪 Company Lab</Link>
                                <Link href={`/charts?t=${encodeURIComponent(p.ticker)}&m=${p.market}`} style={{ ...pill(false, C.blue), textDecoration: 'none' }}>📈 Chart</Link>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {rows.length > limit && <div style={{ padding: 10 }}><span onClick={() => setLimit(limit + 60)} style={pill(false, C.blue)}>Show 60 more ({rows.length - limit} left)</span></div>}
        </div>
      )}

      {journey && (
        <div style={{ ...box, borderColor: C.orange }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ fontWeight: 900, color: C.orange }}>🧭 Capex journey — {journey.ticker}</span>
            <span style={{ fontSize: F.xs, color: C.dim }}>every project on file, oldest first. Did each one reach production, and did the sales follow?</span>
            <span style={{ flex: 1 }} />
            <span onClick={() => setJourney(null)} style={pill(false, C.dim)}>Close</span>
          </div>
          {!journey.projects && <div style={{ color: C.body, fontSize: F.sm }}>Loading…</div>}
          {journey.error && <div style={{ color: C.red, fontSize: F.sm }}>{journey.error}</div>}
          {journey.projects && !journey.projects.length && !journey.error && <div style={{ color: C.body, fontSize: F.sm }}>No capex on file for this company.</div>}
          {journey.projects?.map((p) => (
            <div key={p.key} style={{ borderLeft: `3px solid ${stageCol(p.stage)}`, padding: '6px 10px', margin: '6px 0' }}>
              <div style={{ fontSize: F.sm, color: C.txt, fontWeight: 800 }}>{p.firstDate} → {p.lastDate} · {p.product || KIND_WORD[p.kind]} · {money(p)}{capTxt(p) ? ` · ${capTxt(p)}` : ''} · <span style={{ color: stageCol(p.stage) }}>{STAGE_WORD[p.stage]}</span> · score {p.score}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {[...p.events].reverse().map((e) => (
                  <span key={e.id} title={e.headline} style={{ fontSize: F.xs, color: C.body, border: `1px solid ${C.line}`, borderRadius: 6, padding: '2px 6px' }}>
                    {e.date} · {STAGE_WORD[e.facts.stage]} · {SOURCE_WORD[e.source]}{e.url ? <> · <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>↗</a></> : null}
                  </span>
                ))}
              </div>
            </div>
          ))}
          {journey.projects && journey.projects[0]?.facts?.netBlock3y != null && (
            <div style={{ fontSize: F.xs, color: C.dim }}>Fixed assets now ₹{Math.round(journey.projects[0].facts.netBlock || 0).toLocaleString('en-IN')} Cr vs ₹{Math.round(journey.projects[0].facts.netBlock3y || 0).toLocaleString('en-IN')} Cr three years back · sales growth {journey.projects[0].facts.salesCagr3y ?? 'not known'}% a year.</div>
          )}
        </div>
      )}
    </div>
  );
}

// zzz1311 — keeps the upload tabs (Scoreboard, Decision Board, Multibagger, Turnaround, Forensics, Concall, Verdict …) in sync with
// the capex news: for every company you loaded, its latest capex projects and their score, with a link to the news tab.
const normName = (n: string) => String(n || '').toLowerCase().replace(/\b(ltd|limited|pvt|private|corp(?:oration)?|inc|company|co|the|india|industries|industry)\b/g, '').replace(/[^a-z0-9]/g, '');
/** zzz1316 — capex-news score per loaded company (best project), shared by the strip and the Summary tab. */
export function useCapexNewsHits(names: string[]): Map<string, ScoredProject[]> | null {
  const [board, setBoard] = useState<Board | null>(null);
  useEffect(() => {
    if (!names.length) return;
    let live = true;
    fetch('/api/v1/capex?market=IN&days=730', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (live && j?.ok) setBoard(j); }).catch(() => undefined);
    return () => { live = false; };
  }, [names.length]);
  return useMemo(() => {
    if (!board) return null;
    const want = new Map(names.map((n) => [normName(n), n]));
    const hits = new Map<string, ScoredProject[]>();
    for (const p of board.projects) {
      const k = [normName(p.company), normName(p.ticker)].find((x) => want.has(x));
      if (k) hits.set(want.get(k)!, [...(hits.get(want.get(k)!) || []), p]);
    }
    return hits;
  }, [board, names]);
}

/** zzz1316 — one compact line: the 12 loaded companies with the best capex news; the rest folded. Companies with no news are only counted. */
export function CapexNewsStrip({ names, onOpen }: { names: string[]; onOpen?: () => void }) {
  const hits = useCapexNewsHits(names);
  const [all, setAll] = useState(false);
  if (!names.length || !hits) return null;
  const ranked = [...hits.entries()].map(([n, ps]) => ({ n, ps, best: ps.reduce<ScoredProject>((a, p) => (p.score > a.score ? p : a), ps[0]) }))
    .sort((a, b) => b.best.score - a.best.score);
  const shown = all ? ranked : ranked.slice(0, 12);
  return (
    <div style={{ ...box, padding: '8px 12px', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: F.sm }}>
      <b style={{ color: C.orange }}>📰 Capex news:</b>
      <span style={{ color: C.dim }}>{ranked.length} of {names.length} companies have a capex announcement in 2 years · best first</span>
      {shown.map(({ n, ps, best }) => (
        <span key={n} onClick={onOpen} title={ps.map((p) => `${p.lastDate} · ${STAGE_WORD[p.stage]} · ${p.product || KIND_WORD[p.kind as keyof typeof KIND_WORD] || ''} · score ${p.score}`).join('\n')}
          style={{ cursor: onOpen ? 'pointer' : 'default', padding: '2px 8px', borderRadius: 999, border: `1px solid ${scoreCol(best.score)}`, color: scoreCol(best.score), whiteSpace: 'nowrap' }}>
          {n} <b>{best.score}</b>{ps.length > 1 ? <span style={{ color: C.dim }}> ×{ps.length}</span> : null}
        </span>
      ))}
      {ranked.length > 12 ? <span onClick={() => setAll(!all)} style={{ cursor: 'pointer', color: C.cyan, fontWeight: 700 }}>{all ? 'show fewer' : `+${ranked.length - 12} more`}</span> : null}
    </div>
  );
}
