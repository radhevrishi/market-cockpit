'use client';
// zzz1305 — Best Picks: the last Daily Best Picks email, the scoring behind it, a preview and a test send.
// zzz1312 — redesigned around the daily job: today's picks first as cards (every reason, entry, stop, risk), then the other
// email lists as short tables with the reason each name is there, then everything else folded away with a search. The email
// itself is one click away instead of half the screen.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FAMILY_WORD, type Family } from '@/lib/best-picks/score';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)', cyan: 'var(--mc-cyan)', violet: '#A78BFA' };
const FAM_COL: Record<string, string> = { EARNINGS: '#F59E0B', GUIDANCE: '#10B981', EVENT: '#A78BFA', RADAR: '#EC4899', SETUP: '#22D3EE', MOMENTUM: '#84CC16', VOLUME: '#14B8A6', THEME: '#F97316', FLOW: '#60A5FA', SCREEN: '#94A3B8' };
const REGIME_COL: Record<string, string> = { BULL: C.green, RECOVERY: C.green, PULLBACK: C.amber, CORRECTION: C.amber, BEAR: C.red, UNKNOWN: C.muted };
const REGIME_RULE: Record<string, string> = {
  BULL: 'up to 7 picks, any good entry', RECOVERY: 'up to 7 picks, any good entry',
  PULLBACK: 'up to 4 picks, support / retest entries only', CORRECTION: 'up to 4 picks, support / retest entries only',
  BEAR: 'no new picks', UNKNOWN: 'up to 4 picks, support / retest entries only',
};
const FRESH_COL: Record<string, string> = { NEW: C.green, 'NEW CATALYST': C.violet, UPGRADED: C.cyan, TRIGGERED: C.cyan, REPEAT: C.muted };

// The email's own lists, in reading order, with one plain line each.
const SECTIONS: Array<{ id: string; title: string; hint: string; col: string }> = [
  { id: 'STILL VALID', title: '✓ Still valid', hint: 'Sent before, still qualify, nothing new since — keep on the radar.', col: C.text2 },
  { id: 'NEAR MISS', title: '◔ Near miss', hint: 'Strong names that fail exactly one check.', col: C.violet },
  { id: 'NEW CATALYST', title: '✦ New catalyst', hint: 'A fresh catalyst (last 3 days) that is not yet a full pick.', col: C.violet },
  { id: 'REGIME HELD', title: '⏸ Held back by the market', hint: 'Would qualify, but the market regime limits new picks (or the entry is not a support entry).', col: C.amber },
  { id: 'RAN ALREADY', title: '⤴ Ran already', hint: 'Real catalyst, but the price already moved a lot — wait for a pullback.', col: C.amber },
];

interface Row {
  market: 'IN' | 'US'; ticker: string; company: string; score: number; familyCount: number; list: string;
  vetoes: string[]; warnings: string[]; excluded: string | null; breakdown: string[];
  overflow?: string | null; fresh?: string | null; held?: boolean; rewarded?: string | null; resultsOn?: string | null; quality?: string[];
  entry?: { kind: string; stop: number | null; riskPct: number | null; trigger: number | null } | null;
  rs?: number | null; stage?: number | null; mc?: number | null; chg?: number | null; px?: number | null; industry?: string | null;
  evidence?: Array<{ family: string; tool: string; points: number; line: string; date: string | null; url: string | null }>;
}

const fmtNum = (v: number) => (v >= 1000 ? Math.round(v).toLocaleString('en-IN') : v >= 100 ? v.toFixed(1) : v.toFixed(2));
const capText = (r: Row) => (r.mc == null ? null : r.market === 'IN' ? `₹${Math.round(r.mc).toLocaleString('en-IN')} Cr` : `$${(r.mc / 1000).toFixed(1)}B`);
const famWord = (f: string) => FAMILY_WORD[f as Family] || f;
/** One plain reason why a name is where it is. */
function reasonOf(r: Row): string {
  if (r.excluded) return r.excluded;
  if (r.list === 'NOT SHOWN' && r.overflow) return `qualified for “${r.overflow.toLowerCase()}”, but that list in the email is full`;
  if (r.list === 'RAN ALREADY' && r.rewarded) return `already ran: ${r.rewarded}`;
  return r.vetoes[0] || r.warnings[0] || (r.list === 'NOT SHOWN' ? 'below the cut for every email list' : '—');
}
function ageText(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return String(iso);
  const h = (Date.now() - t) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
}

export default function BestPicksPage() {
  const [last, setLast] = useState<any>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'working' | 'error'>('loading');
  const [msg, setMsg] = useState<string>('');
  const [market, setMarket] = useState<'ALL' | 'IN' | 'US'>('ALL');
  const [showEmail, setShowEmail] = useState(false);
  const [showRest, setShowRest] = useState(false);
  const [restList, setRestList] = useState<'NOT SHOWN' | 'LEFT OUT' | 'ALL'>('NOT SHOWN');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const j = await fetch('/api/v1/cron/best-picks?last=1', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setLast(j?.last ?? null); setState('ready');
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (mode: 'dry' | 'send') => {
    if (mode === 'send' && !window.confirm('Send the Best Picks email now (a test send, even if today\'s already went out)?')) return;
    setState('working'); setMsg(mode === 'dry' ? 'Building from every source (up to a minute)…' : 'Building and sending…');
    const j = await fetch(`/api/v1/cron/best-picks?${mode === 'dry' ? 'dry=1' : 'force=1'}`, { method: 'POST', cache: 'no-store' }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
    if (!j?.ok) setMsg(`Failed: ${j?.error || j?.partial || 'no channel delivered'}`);
    else if (mode === 'send') setMsg(`Sent — email: ${j.sent?.email ?? '?'}, Telegram: ${j.sent?.telegram ?? '?'}${j.partial ? ` · partial: ${j.partial}` : ''}`);
    else setMsg(`Preview built — ${j.counts?.top ?? 0} top picks from ${j.counts?.candidates ?? 0} companies.`);
    await load();
  };

  const all: Row[] = useMemo(() => (last?.scored || []).filter((r: Row) => market === 'ALL' || r.market === market), [last, market]);
  const by = useMemo(() => { const m = new Map<string, Row[]>(); for (const r of all) { const a = m.get(r.list) || []; a.push(r); m.set(r.list, a); } return m; }, [all]);
  const top = by.get('TOP') || [];
  const addOn = by.get('ADD-ON') || [];
  const rest = useMemo(() => {
    const qq = q.trim().toUpperCase();
    return all.filter((r) => (restList === 'ALL' ? r.list === 'NOT SHOWN' || r.list === 'LEFT OUT' : r.list === restList)
      && (!qq || `${r.ticker} ${r.company} ${r.industry || ''}`.toUpperCase().includes(qq)));
  }, [all, restList, q]);
  const sources: any[] = last?.sources || [];
  const failed = sources.filter((s) => s.state === 'failed');
  const toggle = (k: string) => setOpen((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const btn = (color: string): React.CSSProperties => ({ padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 800, cursor: 'pointer', border: `1px solid ${color}`, background: `color-mix(in srgb, ${color} 14%, transparent)`, color });
  const chip = (on: boolean, color = C.cyan): React.CSSProperties => ({ padding: '4px 10px', borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: 'pointer', border: `1px solid ${on ? color : C.border}`, background: on ? `color-mix(in srgb, ${color} 14%, transparent)` : 'transparent', color: on ? color : C.muted });
  const jump = (id: string) => { try { document.getElementById(`bp-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ignore */ } };

  return (
    <div style={{ padding: '16px 20px', width: '100%', boxSizing: 'border-box' }}>
      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: C.text }}>⭐ Daily Best Picks</h1>
        <span style={{ fontSize: 13.5, color: C.muted }}>A real business catalyst plus a second independent confirmation, a healthy trend, small / mid size. Emailed weekdays 14:40 Berlin.</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button disabled={state === 'working'} onClick={() => run('dry')} style={btn(C.cyan)}>{state === 'working' ? 'Working…' : '↻ Rebuild now (no send)'}</button>
          <button disabled={state === 'working'} onClick={() => run('send')} style={btn(C.amber)}>✉ Send test email</button>
        </div>
      </div>
      {msg && <div style={{ marginTop: 8, fontSize: 13, color: msg.startsWith('Failed') ? C.red : C.text2 }}>{msg}</div>}

      {state === 'loading' ? <div style={{ marginTop: 20, color: C.muted }}>Loading the last run…</div>
        : !last ? <div style={{ marginTop: 20, color: C.muted }}>No run stored yet — press “Rebuild now”.</div>
          : (
            <>
              {/* status + regimes */}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12, alignItems: 'stretch' }}>
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '8px 12px', background: C.bg, fontSize: 12.5, color: C.text2, minWidth: 220 }}>
                  <div style={{ color: C.muted, fontSize: 11, fontWeight: 800, letterSpacing: 0.4 }}>LAST RUN</div>
                  <div style={{ fontWeight: 800, color: C.text }}>{ageText(last.at)} · {last.dry ? 'preview, not sent' : 'sent'}</div>
                  <div style={{ fontSize: 11.5, color: C.muted }}>{String(last.at).replace('T', ' ').slice(0, 16)} UTC · {last.counts?.candidates ?? (last.scored || []).length} companies scored</div>
                  {failed.length > 0 && <div style={{ fontSize: 11.5, color: C.red, marginTop: 2 }} title={failed.map((s) => `${s.label}: ${s.note || ''}`).join('\n')}>⚠ {failed.length} source{failed.length === 1 ? '' : 's'} could not be read</div>}
                </div>
                {(['IN', 'US'] as const).map((m) => { const r = last.regimes?.[m]; const k = String(r?.kind || 'UNKNOWN'); return (
                  <div key={m} style={{ border: `1px solid ${C.border}`, borderLeft: `4px solid ${REGIME_COL[k] || C.muted}`, borderRadius: 10, padding: '8px 12px', background: C.bg, fontSize: 12.5, color: C.text2, minWidth: 240, flex: '1 1 240px' }}>
                    <div style={{ color: C.muted, fontSize: 11, fontWeight: 800, letterSpacing: 0.4 }}>{m === 'IN' ? '🇮🇳 INDIA MARKET' : '🇺🇸 USA MARKET'}</div>
                    <div style={{ fontWeight: 900, color: REGIME_COL[k] || C.muted, fontSize: 15 }}>{k}</div>
                    <div style={{ fontSize: 11.5, color: C.muted }}>{[r?.vix != null ? `VIX ${r.vix}` : null, r?.above200 != null ? `${Math.round(r.above200)}% above 200-day` : null, r?.drawdownPct != null ? `${Math.abs(r.drawdownPct).toFixed(1)}% off the high` : null].filter(Boolean).join(' · ')}</div>
                    <div style={{ fontSize: 11.5, color: C.text2, marginTop: 2 }}>Rule: {REGIME_RULE[k] || REGIME_RULE.UNKNOWN}</div>
                  </div>); })}
              </div>

              {/* list counts + market filter */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
                {(['ALL', 'IN', 'US'] as const).map((m) => <button key={m} onClick={() => setMarket(m)} style={chip(market === m)}>{m === 'ALL' ? 'Both' : m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
                <span style={{ width: 10 }} />
                {[['TOP', '🎯 Picks', C.green], ['ADD-ON', '● Add to holdings', C.cyan], ...SECTIONS.map((s) => [s.id, s.title, s.col])].map(([id, label, col]) => (
                  <button key={id} onClick={() => jump(id)} style={chip(false, col)}>{label} <b style={{ color: col }}>{(by.get(id) || []).length}</b></button>))}
                <button onClick={() => { setShowRest(true); setTimeout(() => jump('REST'), 50); }} style={chip(false)}>Not in the email <b>{(by.get('NOT SHOWN') || []).length + (by.get('LEFT OUT') || []).length}</b></button>
                <button onClick={() => setShowEmail(!showEmail)} style={{ ...chip(showEmail, C.amber), marginLeft: 'auto' }}>{showEmail ? 'Hide the email' : '✉ Show the email as sent'}</button>
              </div>

              {showEmail && (
                <div style={{ marginTop: 10, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
                  <div style={{ padding: '6px 10px', fontSize: 12.5, color: '#333', borderBottom: '1px solid #e5e5e5' }}><b>{last.subject}</b></div>
                  <iframe title="Best Picks email" srcDoc={last.html} style={{ width: '100%', height: '70vh', border: 0 }} sandbox="allow-popups allow-popups-to-escape-sandbox" />
                </div>)}

              {/* today's picks */}
              <SectionHead id="TOP" title="🎯 Today's picks" hint="In the email today. Ranked by score; every reason, the entry, the stop and the risk." col={C.green} n={top.length} />
              {top.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 10 }}>{top.map((r) => <PickCard key={`${r.market}:${r.ticker}`} r={r} />)}</div>
                : <Empty text={`No new pick today${market !== 'ALL' ? ' in this market' : ''}. That is normal on quiet days or when the market regime holds picks back — see the lists below.`} />}

              {addOn.length > 0 && <>
                <SectionHead id="ADD-ON" title="● Add to what you hold" hint="You already own these, and they qualify again today." col={C.cyan} n={addOn.length} />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 10 }}>{addOn.map((r) => <PickCard key={`${r.market}:${r.ticker}`} r={r} />)}</div>
              </>}

              {/* the email's other lists */}
              {SECTIONS.map((s) => { const rows = by.get(s.id) || []; if (!rows.length) return null; return (
                <div key={s.id}>
                  <SectionHead id={s.id} title={s.title} hint={s.hint} col={s.col} n={rows.length} />
                  <RowTable rows={rows} open={open} onToggle={toggle} />
                </div>); })}

              {/* everything else */}
              <div id="bp-REST" style={{ marginTop: 18 }}>
                <button onClick={() => setShowRest(!showRest)} style={{ ...chip(showRest), fontSize: 13 }}>{showRest ? '▾' : '▸'} Not in the email — {(by.get('NOT SHOWN') || []).length} not shown, {(by.get('LEFT OUT') || []).length} left out (large, rejected)</button>
                {showRest && <div style={{ marginTop: 8 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                    {(['NOT SHOWN', 'LEFT OUT', 'ALL'] as const).map((k) => <button key={k} onClick={() => setRestList(k)} style={chip(restList === k)}>{k === 'ALL' ? 'Both' : k === 'NOT SHOWN' ? 'Not shown (failed a check)' : 'Left out (large / rejected)'}</button>)}
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find ticker, name or industry" style={{ padding: '4px 8px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5 }} />
                    <span style={{ fontSize: 12, color: C.muted }}>{rest.length} companies{rest.length > 200 ? ' — showing the first 200' : ''}</span>
                  </div>
                  <RowTable rows={rest.slice(0, 200)} open={open} onToggle={toggle} />
                </div>}
              </div>

              {/* sources */}
              <div style={{ marginTop: 18, fontSize: 12, color: C.muted, lineHeight: 1.7 }}>
                <b style={{ color: C.text2 }}>Sources read for this run:</b>{' '}
                {sources.map((s) => <span key={s.id} title={s.note || ''} style={{ marginRight: 10, whiteSpace: 'nowrap' }}><span style={{ color: s.state === 'ok' ? C.green : s.state === 'failed' ? C.red : s.state === 'stale' ? C.amber : C.muted }}>●</span> {s.label}{s.count != null ? ` ${s.count}` : ''}</span>)}
              </div>
            </>
          )}
    </div>
  );
}

function SectionHead({ id, title, hint, col, n }: { id: string; title: string; hint: string; col: string; n: number }) {
  return (
    <div id={`bp-${id}`} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', margin: '18px 0 8px', borderBottom: `2px solid ${col}`, paddingBottom: 4 }}>
      <span style={{ fontSize: 17, fontWeight: 900, color: C.text }}>{title}</span>
      <span style={{ fontSize: 13, fontWeight: 900, color: col }}>{n}</span>
      <span style={{ fontSize: 12.5, color: C.muted }}>{hint}</span>
    </div>);
}

function Empty({ text }: { text: string }) {
  return <div style={{ border: `1px dashed ${C.border}`, borderRadius: 10, padding: 14, color: C.muted, fontSize: 13 }}>{text}</div>;
}

function PickCard({ r }: { r: Row }) {
  const [more, setMore] = useState(false);
  const ev = r.evidence || [];
  const cap = capText(r);
  return (
    <div style={{ border: `1px solid ${C.border}`, borderTop: `3px solid ${r.held ? C.cyan : C.green}`, borderRadius: 10, background: C.bg, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ textAlign: 'center', minWidth: 46 }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: C.green, lineHeight: 1 }}>{r.score}</div>
          <div style={{ fontSize: 10.5, color: C.dim }}>{r.familyCount} fam.</div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <a href={`/charts?m=${r.market}&t=${encodeURIComponent(r.ticker)}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 17, fontWeight: 900, color: C.text, textDecoration: 'none' }}>{r.ticker}</a>
            <span style={{ fontSize: 12 }}>{r.market === 'IN' ? '🇮🇳' : '🇺🇸'}</span>
            {r.fresh && <span style={{ fontSize: 10.5, fontWeight: 900, color: FRESH_COL[r.fresh] || C.muted, border: `1px solid ${FRESH_COL[r.fresh] || C.border}`, borderRadius: 5, padding: '0 5px' }}>{r.fresh}</span>}
            {r.held && <span style={{ fontSize: 10.5, fontWeight: 900, color: C.cyan }}>● HELD</span>}
          </div>
          <div style={{ fontSize: 12, color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.company}{r.industry ? ` · ${r.industry}` : ''}</div>
          <div style={{ fontSize: 11.5, color: C.text2, marginTop: 2 }}>
            {[r.rs != null ? `RS ${Math.round(r.rs)}` : null, r.stage != null ? `Stage ${r.stage}` : null, cap, r.resultsOn ? `results ${r.resultsOn}` : null].filter(Boolean).join(' · ')}
            {r.chg != null && <span style={{ color: r.chg >= 0 ? C.green : C.red }}> · {r.chg > 0 ? '+' : ''}{r.chg.toFixed(1)}% today</span>}
          </div>
        </div>
      </div>
      {ev.length ? (
        <div style={{ display: 'grid', gap: 4 }}>
          {ev.map((e, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'baseline', fontSize: 12.5, lineHeight: 1.4 }}>
              <span title={famWord(e.family)} style={{ flex: '0 0 auto', fontSize: 10.5, fontWeight: 900, color: FAM_COL[e.family] || C.muted, border: `1px solid ${FAM_COL[e.family] || C.border}`, borderRadius: 5, padding: '0 5px' }}>{e.tool} +{e.points}</span>
              <span style={{ color: C.text2 }}>{e.line}{e.date ? <span style={{ color: C.dim }}> · {e.date}</span> : null}{e.url ? <> · <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>filing ↗</a></> : null}</span>
            </div>))}
        </div>)
        : <div style={{ fontSize: 12, color: C.muted }}>{r.breakdown.filter((b) => b.startsWith('+')).slice(0, 5).join(' · ') || 'Rebuild once to see the reasons here.'}</div>}
      {r.entry && (
        <div style={{ fontSize: 12.5, background: C.bg2, borderRadius: 7, padding: '5px 8px', color: C.text2 }}>
          <b style={{ color: C.text }}>Entry:</b> {r.entry.kind}
          {r.entry.trigger != null ? ` · trigger ${fmtNum(r.entry.trigger)}` : ''}
          {r.entry.stop != null ? ` · stop ${fmtNum(r.entry.stop)}` : ''}
          {r.entry.riskPct != null ? <span style={{ color: r.entry.riskPct > 10 ? C.amber : C.text2 }}> ({r.entry.riskPct.toFixed(1)}% risk)</span> : null}
        </div>)}
      {r.warnings.length > 0 && <div style={{ fontSize: 12, color: C.amber, lineHeight: 1.45 }}>{r.warnings.map((w, i) => <div key={i}>! {w}</div>)}</div>}
      <div style={{ display: 'flex', gap: 10, fontSize: 12, marginTop: 'auto', alignItems: 'center' }}>
        <a href={`/charts?m=${r.market}&t=${encodeURIComponent(r.ticker)}`} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan, textDecoration: 'none' }}>📈 Chart</a>
        <a href={`/company-lab?add=${r.market}:${encodeURIComponent(r.ticker)}`} style={{ color: C.cyan, textDecoration: 'none' }}>🔬 Company Lab</a>
        {r.quality && r.quality.length > 0 && <span style={{ color: C.muted }}>quality: {r.quality.join(', ')}</span>}
        <button onClick={() => setMore(!more)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 12 }}>{more ? 'hide scoring' : 'every point'}</button>
      </div>
      {more && <Breakdown lines={r.breakdown} />}
    </div>);
}

function Breakdown({ lines }: { lines: string[] }) {
  return (
    <div style={{ fontSize: 12, lineHeight: 1.5, fontFamily: 'ui-monospace, Menlo, monospace', background: C.bg2, borderRadius: 7, padding: '6px 8px' }}>
      {lines.map((b, i) => <div key={i} style={{ color: b.startsWith('✕') ? C.red : b.startsWith('!') ? C.amber : b.startsWith('+') ? C.green : C.muted }}>{b}</div>)}
    </div>);
}

function RowTable({ rows, open, onToggle }: { rows: Row[]; open: Set<string>; onToggle: (k: string) => void }) {
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'auto', background: C.bg }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={{ color: C.muted, fontSize: 11.5, textAlign: 'left' }}>
          {['Score', 'Company', 'Strongest reason', 'Why it is here / what blocks it', 'RS · Stage'].map((h) => <th key={h} style={{ padding: '6px 8px', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const k = `${r.market}:${r.ticker}`; const isOpen = open.has(k);
            const best = (r.evidence || []).slice().sort((a, b) => b.points - a.points)[0];
            return (
              <tr key={k} onClick={() => onToggle(k)} style={{ cursor: 'pointer', borderTop: `1px solid ${C.border}`, verticalAlign: 'top' }}>
                <td style={{ padding: '6px 8px', fontWeight: 900, fontSize: 15, color: r.score >= 50 ? C.green : r.score >= 30 ? C.cyan : C.muted }}>{r.score}<div style={{ fontSize: 10.5, color: C.dim, fontWeight: 600 }}>{r.familyCount} fam.</div></td>
                <td style={{ padding: '6px 8px', minWidth: 170 }}>
                  <b style={{ color: C.text }}>{r.ticker}</b> <span style={{ fontSize: 11 }}>{r.market === 'IN' ? '🇮🇳' : '🇺🇸'}</span>{r.held ? <span style={{ fontSize: 10.5, fontWeight: 900, color: C.cyan }}> ● HELD</span> : null}
                  <div style={{ fontSize: 11.5, color: C.muted }}>{r.company}</div>
                  {isOpen && <div style={{ marginTop: 6 }}><Breakdown lines={r.breakdown} /></div>}
                </td>
                <td style={{ padding: '6px 8px', fontSize: 12.5, color: C.text2 }}>{best ? <><span style={{ color: FAM_COL[best.family] || C.muted, fontWeight: 800 }}>{best.tool}:</span> {best.line}</> : (r.breakdown.find((b) => b.startsWith('+')) || '—')}</td>
                <td style={{ padding: '6px 8px', fontSize: 12.5, color: r.vetoes.length || r.excluded ? C.red : C.amber }}>{reasonOf(r)}</td>
                <td style={{ padding: '6px 8px', fontSize: 12, color: C.text2, whiteSpace: 'nowrap' }}>{r.rs != null ? `RS ${Math.round(r.rs)}` : '—'}{r.stage != null ? ` · ${r.stage}` : ''}</td>
              </tr>);
          })}
          {!rows.length && <tr><td colSpan={5} style={{ padding: 12, color: C.muted }}>Nothing here.</td></tr>}
        </tbody>
      </table>
    </div>);
}
