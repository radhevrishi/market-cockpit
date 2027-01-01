'use client';
// zzz1368 — two Home cards that replace the legacy "In play" list and the "🚀 Transform" lane:
//   • 📰 In play: last 36 h of news, owned / bench / watchlist names first, same story merged, market switch, Berlin time.
//   • 🚀 Business changing: the Transformation Radar's strict read (tier / proof state / mechanism / gates / scale), not the
//     old keyword ladder that turned a 53 bps margin line into "STRONG BUY". India only (NSE concalls).
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import NavLink from '@/components/NavLink';
import { homeNews, type Mine, type NewsMk } from '@/lib/home-news';
import { getConvictionList } from '@/lib/conviction-beats';
import { getUsConvictionList } from '@/lib/conviction-beats-us';
import {visibleUpdates} from '@/lib/visible-updates';
import { topKeywordHits, crossStreams, homeDrop, STREAM_WORD, SMALL_MID_MAX_CR, type CrossRow, type KwRow, type Slim } from '@/lib/home-concall-streams';
import { readDecisions, subscribeDecisions, type Decision } from '@/lib/decisions';   // zzz1375
import { cbMarkReader } from '@/lib/cb-decisions';
import { tgRejectState } from '@/lib/transformational/marks';

const card: CSSProperties = { border: '1px solid var(--mc-border-2)', borderRadius: 14, background: 'var(--mc-bg-1)', padding: '14px 16px', minWidth: 0 };
function Card({ title, link, linkLabel, note, children }: { title: string; link: string; linkLabel: string; note?: string; children: ReactNode }) {
  return (
    <section style={card}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: note ? 2 : 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--mc-text-1)' }}>{title}</h2>
        <NavLink href={link} style={{ marginLeft: 'auto', fontSize: 14, color: 'var(--mc-cyan)', textDecoration: 'none', whiteSpace: 'nowrap' }}>{linkLabel}</NavLink>
      </div>
      {note ? <div style={{ fontSize: 13.5, color: 'var(--mc-text-4)', marginBottom: 10, lineHeight: 1.4 }}>{note}</div> : null}
      {children}
    </section>
  );
}
const chip = (bg: string, fg: string): CSSProperties => ({ display: 'inline-block', fontSize: 12.5, fontWeight: 800, borderRadius: 999, padding: '1px 7px', background: bg, color: fg, whiteSpace: 'nowrap' });
const MINE_CHIP: Record<Exclude<Mine, null>, [string, string, string]> = {
  held: ['● Owned', 'color-mix(in srgb, var(--mc-bullish) 18%, transparent)', 'var(--mc-bullish)'],
  bench: ['🏆 Bench', 'color-mix(in srgb, #F59E0B 18%, transparent)', '#F59E0B'],
  watch: ['👁 Watchlist', 'color-mix(in srgb, var(--mc-cyan) 16%, transparent)', 'var(--mc-cyan)'],
};
const ago = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const berlinTime = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const norm = (s: string) => String(s || '').toUpperCase().replace(/\.(NS|BO)$/i, '').replace(/^(NSE|BSE|NASDAQ|NYSE):/, '').trim();

export function useMyNames(heldSet: ReadonlySet<string>) {
  const [bench, setBench] = useState<Set<string>>(new Set());
  const [watch, setWatch] = useState<Set<string>>(new Set());
  useEffect(() => {
    const b = new Set<string>();
    try { for (const e of getConvictionList()) if (e?.ticker) b.add(norm(e.ticker)); } catch { /* */ }
    try { for (const e of getUsConvictionList()) if (e?.ticker) b.add(norm(e.ticker)); } catch { /* */ }
    setBench(b);
    try { const raw = JSON.parse(localStorage.getItem('mc_watchlist_tickers') || '[]'); setWatch(new Set((Array.isArray(raw) ? raw : []).map((x: any) => norm(typeof x === 'string' ? x : x?.ticker || x?.symbol || '')).filter(Boolean))); } catch { /* */ }
  }, []);
  const heldBare = useMemo(() => new Set([...heldSet].map((k) => k.split(':')[1])), [heldSet]);
  return useCallback((t: string): Mine => { const k = norm(t); return heldBare.has(k) ? 'held' : bench.has(k) ? 'bench' : watch.has(k) ? 'watch' : null; }, [heldBare, bench, watch]);
}

// ── 📰 In play ─────────────────────────────────────────────────────────────
export function NewsCard({ show, mineOf }: { show: (m: NewsMk) => boolean; mineOf: (t: string) => Mine }) {
  const [raw, setRaw] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => fetch('/api/v1/news?limit=80', { cache: 'no-store', signal: AbortSignal.timeout(25_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => { if (alive) { setRaw(Array.isArray(j) ? j : j?.articles || j?.items || []); setErr(null); } })
      .catch((e) => { if (alive) setErr(String(e?.message || e)); });
    void load();
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10 * 60_000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  const items = useMemo(() => (raw ? homeNews(raw, { now: Date.now(), show, mineOf, max: 20 }) : null), [raw, show, mineOf]);
  const shown = items ? (all ? items : items.slice(0, 8)) : null;
  const mineN = (items || []).filter((x) => x.mine).length;
  return (
    <Card title="📰 In play" link="/news" linkLabel="All news →" note={items ? `last 36 h · ${mineN ? `${mineN} on your names · ` : ''}times in Berlin` : undefined}>
      {err&&items&&<p role="status">News refresh missed. Showing the previous read.</p>}
      {err && !items ? <div style={{ fontSize: 14.5, color: 'var(--mc-warn)' }}>News could not be read ({err}).</div> : !shown ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>Reading news…</div> : shown.length === 0 ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>No market news in the last 36 hours for this market.</div> : (
        <div>
          {shown.map((n) => (
            <div key={n.id} style={{ padding: '7px 0', borderTop: '1px solid var(--mc-border-1)' }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span title={n.region === 'IN' ? 'India' : n.region === 'US' ? 'USA' : 'Global'} style={{ fontSize: 13.5 }}>{n.region === 'IN' ? '🇮🇳' : n.region === 'US' ? '🇺🇸' : '🌐'}</span>
                {n.mine ? <span style={chip(MINE_CHIP[n.mine][1], MINE_CHIP[n.mine][2])}>{MINE_CHIP[n.mine][0]}</span> : null}
                {n.tone ? <span style={chip(n.tone === 'pos' ? 'color-mix(in srgb, var(--mc-bullish) 14%, transparent)' : 'color-mix(in srgb, var(--mc-bearish) 14%, transparent)', n.tone === 'pos' ? 'var(--mc-bullish)' : 'var(--mc-bearish)')}>{n.tone === 'pos' ? '▲ positive' : '▼ negative'}</span> : null}
                {n.importance >= 0.5 ? <span style={chip('color-mix(in srgb, var(--mc-warn) 16%, transparent)', 'var(--mc-warn)')}>high impact</span> : null}
                <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--mc-text-4)', whiteSpace: 'nowrap' }} title={new Date(n.at).toISOString()}>{berlinTime(n.at)} · {ago(Date.now() - n.at)}</span>
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.35, marginTop: 2 }}>
                {n.url ? <a href={n.url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-text-1)', textDecoration: 'none' }}>{n.title}</a> : <span style={{ color: 'var(--mc-text-1)' }}>{n.title}</span>}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline', marginTop: 2, fontSize: 13.5 }}>
                {n.tickers.slice(0, 4).map((t) => (
                  <NavLink key={t} href={`/command-center?symbol=${encodeURIComponent(t)}&market=${n.region === 'US' ? 'US' : 'IN'}`} style={{ textDecoration: 'none', fontWeight: 800, color: n.mineTickers.includes(t) ? 'var(--mc-text-1)' : 'var(--mc-cyan)' }}>{t}</NavLink>
                ))}
                <span style={{ color: 'var(--mc-text-4)' }}>{n.source || ''}{n.more.length ? ` +${n.more.length} more source${n.more.length > 1 ? 's' : ''}` : ''}</span>
              </div>
              {n.impact ? <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 2, lineHeight: 1.35 }}>{n.impact.length > 170 ? `${n.impact.slice(0, 167)}…` : n.impact}</div> : null}
            </div>
          ))}
          {items && items.length > 8 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ marginTop: 6, background: 'none', border: 0, color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 14, fontWeight: 700, padding: 0 }}>{all ? 'Show fewer' : `Show all ${items.length}`}</button> : null}
        </div>
      )}
    </Card>
  );
}

// ── 🚀 Business changing (India) ───────────────────────────────────────────
const STATE_SHORT: Record<string, [string, string]> = {
  EARNINGS_POWER: ['Earnings power', 'var(--mc-bullish)'], COMMERCIAL: ['Commercial', '#10B981'], EMERGING: ['Emerging', '#F59E0B'],
  INSUFFICIENT: ['Unproven', 'var(--mc-text-4)'], ROUTINE: ['Routine', 'var(--mc-text-4)'],
};
const CONF_RANK: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const cut = (s: unknown, n: number) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
export function TransformCard({ showIn, mineOf, entryOf }: { showIn: boolean; mineOf: (t: string) => Mine; entryOf: (t: string) => string | null }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [lookback,setLookback]=useState(60);
  useEffect(() => {
    if (!showIn) return;
    return visibleUpdates(async signal=>{
      let knownEmpty=false;
      for(const days of [60,90]){
        if(signal.aborted)return false;
        try{
          const q=days===60?'days=60&limit=80':'days=90&limit=200';
          const r=await fetch('/api/v1/concall-intel/transformation-screener?'+q,{signal:AbortSignal.any([signal,AbortSignal.timeout(30_000)])});
          const j=r.ok?await r.json():null;
          if(!Array.isArray(j?.entries)||j?.ok===false)continue;
          if(signal.aborted)return false;
          if(j.entries.length||days===90){
            setErr(null);setLookback(days);setRows(j.entries);return true;
          }
          knownEmpty=true;
        }catch{/* try the alternate window */}
      }
      if(!signal.aborted){
        if(knownEmpty){setRows([]);setLookback(60)}
        setErr(knownEmpty?'90-day history unavailable':'exchange data unavailable');
      }
      return false;
    },900_000);
  }, [showIn]);
  const list = useMemo(() => {
    const out = (rows || []).filter((e) => { const t = e?.insight?.transformation; return t && t.tier !== 'EXCLUDED' && t.state !== 'ROUTINE' && t.materiality?.level !== 'SMALL'; })
      .map((e, i) => ({ e, t: e.insight.transformation, i }));
    out.sort((a, b) => Number(b.t.tier === 'CONFIRMED') - Number(a.t.tier === 'CONFIRMED') || (CONF_RANK[a.t.confidence] ?? 3) - (CONF_RANK[b.t.confidence] ?? 3) || Number(!!mineOf(b.e.symbol)) - Number(!!mineOf(a.e.symbol)) || a.i - b.i);
    return out;
  }, [rows, mineOf]);
  if (!showIn) return null;
  const shown = all ? list : list.slice(0, 7);
  const small = (rows || []).filter((e) => e?.insight?.transformation?.materiality?.level === 'SMALL').length;
  const confirmed = list.filter((x) => x.t.tier === 'CONFIRMED').length;
  return (
    <Card title="🚀 Business changing" link="/concall-intel?tab=radar" linkLabel="Transformation Radar →"
      note={rows ? `India concalls, ${lookback} days · ${confirmed} confirmed, ${list.length - confirmed} research watch${small ? ` · ${small} too small to matter left out` : ''}` : undefined}>
      {rows&&err&&<p role="status">Last available result · {err}. Retrying automatically.</p>}
      {!rows ? <div style={{ fontSize: 14.5, color: err ? 'var(--mc-warn)' : 'var(--mc-text-4)' }}>{err ? `Could not read the radar (${err}).` : 'Reading the radar…'}</div> : list.length === 0 ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>No company shows a structural change with proof in the last 60 days.</div> : (
        <div>
          {shown.map(({ e, t }) => {
            const [stTxt, stCol] = STATE_SHORT[t.state] || [String(t.stateWord || t.state || '').split('(')[0].trim(), 'var(--mc-text-3)'];
            const gates: any[] = Array.isArray(t.gates) ? t.gates : [];
            const pass = gates.filter((g) => g.result === 'PASS').length;
            const open = gates.find((g) => g.result !== 'PASS');
            const mine = mineOf(e.symbol), entry = entryOf(e.symbol);
            const f = e.facts || {}, res = e.insight?.results;
            const filed = Date.parse(e.filing_datetime || '');
            return (
              <details key={`${e.symbol}:${e.filing_datetime}`} style={{ padding: '7px 0', borderTop: '1px solid var(--mc-border-1)' }}>
                <summary style={{ listStyle: 'none', cursor: 'pointer' }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <NavLink href={`/command-center?symbol=${encodeURIComponent(e.symbol)}&market=IN`} style={{ fontWeight: 900, fontSize: 15, color: 'var(--mc-text-1)', textDecoration: 'none' }}>{e.symbol}</NavLink>
                    <span style={{ fontSize: 13.5, color: 'var(--mc-text-3)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.company_name}</span>
                    <span style={chip(t.tier === 'CONFIRMED' ? 'color-mix(in srgb, var(--mc-bullish) 20%, transparent)' : 'var(--mc-bg-0)', t.tier === 'CONFIRMED' ? 'var(--mc-bullish)' : 'var(--mc-text-2)')}>{t.tier === 'CONFIRMED' ? '★ Confirmed' : '◔ Research watch'}</span>
                    <span style={{ ...chip('transparent', stCol), border: `1px solid ${stCol}` }}>{stTxt}</span>
                    {mine ? <span style={chip(MINE_CHIP[mine][1], MINE_CHIP[mine][2])}>{MINE_CHIP[mine][0]}</span> : null}
                    {entry ? <span style={chip('color-mix(in srgb, var(--mc-cyan) 16%, transparent)', 'var(--mc-cyan)')} title={entry}>🎯 at an entry</span> : null}
                    <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--mc-text-4)', whiteSpace: 'nowrap' }}>{pass}/{gates.length || 6} checks · {String(t.confidence || '').toLowerCase()} confidence{Number.isFinite(filed) ? ` · ${ago(Date.now() - filed)}` : ''}</span>
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--mc-text-1)', marginTop: 2, lineHeight: 1.35 }}>{t.mechanismWord ? <span style={{ color: 'var(--mc-text-3)', fontWeight: 600 }}>{t.mechanismWord}: </span> : null}{cut(t.thesis?.whatChanges, 150)}</div>
                  <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 2, lineHeight: 1.35 }}>
                    {[f.mcCr ? `₹${Math.round(f.mcCr).toLocaleString('en-IN')} Cr` : null, f.pe ? `P/E ${Number(f.pe).toFixed(0)}` : null, f.perf1Y != null ? `1Y ${f.perf1Y > 0 ? '+' : ''}${Number(f.perf1Y).toFixed(0)}%` : null,
                      res?.verdict ? `results ${String(res.verdict).toLowerCase().replace(/_/g, ' ')}` : null, t.materiality?.level && t.materiality.level !== 'UNKNOWN' ? `scale ${String(t.materiality.level).toLowerCase()}` : 'scale not stated'].filter(Boolean).join(' · ')}
                  </div>
                </summary>
                <div style={{ fontSize: 14, color: 'var(--mc-text-2)', margin: '6px 0 2px 10px', lineHeight: 1.45, display: 'grid', gap: 3 }}>
                  {t.thesis?.earningsImpact ? <div><b>Earnings impact:</b> {t.thesis.earningsImpact}</div> : null}
                  {t.thesis?.oldBusiness ? <div><b>Business today:</b> {t.thesis.oldBusiness}</div> : null}
                  {e.evidence_quote ? <div style={{ fontStyle: 'italic', color: 'var(--mc-text-3)' }}>“{cut(e.evidence_quote, 260)}”{e.quote_speaker ? ` — ${e.quote_speaker}` : ''}</div> : null}
                  {open ? <div><b>Next check:</b> {open.label}{open.note ? ` (${cut(open.note, 120)})` : ''}</div> : null}
                  {t.thesis?.nextMilestone ? <div><b>Next milestone:</b> {t.thesis.nextMilestone}</div> : null}
                  {t.thesis?.keyRisk ? <div><b>Key risk:</b> {t.thesis.keyRisk}</div> : null}
                  {e.attachment_url || e.source_url ? <a href={e.attachment_url || e.source_url} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)' }}>Open the filing →</a> : null}
                </div>
              </details>
            );
          })}
          {list.length > 7 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ marginTop: 6, background: 'none', border: 0, color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 14, fontWeight: 700, padding: 0 }}>{all ? 'Show fewer' : `Show all ${list.length}`}</button> : null}
          <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 6 }}>Research leads, not buy calls: “confirmed” needs every check to pass on one management sentence. Click a row for the quote, next check and risk.</div>
        </div>
      )}
    </Card>
  );
}

// ── zzz1372 — 🔎 Concall signals: Top keyword hits + cross-stream convergence (Concall Intelligence › Analytics) ──
export function ConcallStreamsCard({ showIn, mineOf, entryOf, onCross }: { showIn: boolean; mineOf: (t: string) => Mine; entryOf: (t: string) => string | null; onCross?: (m: Map<string, string[]>) => void }) {
  const [data, setData] = useState<{ kw: KwRow[]; cross: CrossRow[]; failed: number; blocked:string } | null>(null);
  const [slim, setSlim] = useState<Map<string, Slim>>(new Map());
  const [showOut, setShowOut] = useState(false);
  useEffect(() => {
    if (!showIn) return;
    return visibleUpdates(async signal=>{
      const get = (u: string) => fetch(u, { signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [w,b,k]=await Promise.all([
        get('/api/v1/concall-intel/warrant-feed?days=30&threshold=0'),
        get('/api/v1/concall-intel/live-feed?days=30&bullishOnly=1&fields=symbol,company_name'),
        get('/api/v1/concall-intel/keyword-watch?days=30'),
      ]);
      if(signal.aborted)return false;
      const blocked=[b?.sources?.nse==='NSE_BLOCKED'?'NSE':'',b?.sources?.bse==='BSE_BLOCKED'?'BSE':''].filter(Boolean).join(' and ');
      const failed=[w,b,k].filter(x=>!x||x.ok===false||x.fetch_status?.state==='FAILED'||x.cacheStatus==='CACHE_WARMING').length;
      setData({ kw: topKeywordHits(k), cross: crossStreams(w,b,k),failed,blocked });
      return failed===0;
    },900_000);
  }, [showIn]);
  // market value + moving averages for the small / mid and extended checks (own effect: setData must not cancel it)
  useEffect(() => {
    if (!data) return;
    const ts = [...new Set([...data.kw.slice(0, 60), ...data.cross.slice(0, 120)].map((x) => x.symbol))].filter((t) => !/^\d+$/.test(t));
    if (!ts.length) return;
    let alive = true;
    fetch(`/api/v1/stock-screener?market=IN&tickers=${encodeURIComponent(ts.join(','))}`, { signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { if (alive && Array.isArray(j?.rows)) setSlim(new Map(j.rows.map((x: any) => [String(x.t).toUpperCase(), x]))); });
    return () => { alive = false; };
  }, [data]);
  const keep = useCallback(<T extends { symbol: string }>(rows: T[]) => {
    const kept: T[] = [], out: { r: T; why: string }[] = [];
    for (const r of rows) { const d = homeDrop(slim.get(r.symbol)); if (d && mineOf(r.symbol) !== 'held') out.push({ r, why: d.why }); else kept.push(r); }
    return { kept, out };
  }, [slim, mineOf]);
  const kw = useMemo(() => keep(data?.kw || []), [data, keep]);
  const cross = useMemo(() => keep(data?.cross || []), [data, keep]);
  useEffect(() => {
    if (!onCross || !data) return;
    onCross(new Map(cross.kept.map((c) => [c.symbol, c.streams.map((s) => STREAM_WORD[s])])));
  }, [cross, data, onCross]);
  if (!showIn) return null;
  const tag = (t: string) => {
    const mine = mineOf(t), entry = entryOf(t);
    return <>{mine ? <span style={chip(MINE_CHIP[mine][1], MINE_CHIP[mine][2])}>{MINE_CHIP[mine][0]}</span> : null}{entry ? <span style={chip('color-mix(in srgb, var(--mc-cyan) 16%, transparent)', 'var(--mc-cyan)')} title={entry}>🎯 at an entry</span> : null}</>;
  };
  const mcOf = (t: string) => { const m = Number(slim.get(t)?.mc); return m > 0 ? `₹${Math.round(m).toLocaleString('en-IN')} Cr` : null; };
  const row = (key: string, t: string, company: string, right: ReactNode, sub: string) => (
    <div key={key} style={{ padding: '6px 0', borderTop: '1px solid var(--mc-border-1)' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <NavLink href={`/command-center?symbol=${encodeURIComponent(t)}&market=IN`} style={{ fontWeight: 900, fontSize: 15, color: 'var(--mc-text-1)', textDecoration: 'none' }}>{t}</NavLink>
        <span style={{ fontSize: 13.5, color: 'var(--mc-text-3)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{company !== t ? company : ''}</span>
        {tag(t)}
        <span style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap' }}>{right}</span>
      </div>
      <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>
    </div>
  );
  const outN = kw.out.length + cross.out.length;
  const head = (s: string) => <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--mc-text-2)', margin: '8px 0 2px', textTransform: 'uppercase', letterSpacing: 0.3 }}>{s}</div>;
  return (
    <Card title="🔎 Concall signals" link="/concall-intel?tab=analytics" linkLabel="Concall Analytics →"
      note={data ? `India filings, 30 days · small / mid only (≤ ₹${SMALL_MID_MAX_CR.toLocaleString('en-IN')} Cr), extended names left out${data.failed ? ` · ${data.failed} of 3 feeds did not answer` : ''}` : undefined}>
      {!data ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>Reading warrants, bullish concalls and the keyword watch…</div> : (
        <div>
          {(data.failed>0||data.blocked)&&<p role="status" style={{color:'var(--mc-warn)'}}>Partial coverage · {data.blocked ? data.blocked+' filings unavailable. ' : ''}Checking again automatically.</p>}
          {!data.failed&&!data.blocked&&cross.kept.length === 0 && kw.kept.length === 0 ? <div style={{ fontSize: 14, color: 'var(--mc-text-4)', padding: '4px 0' }}>Nothing on small / mid names right now — no name in two streams and no keyword hit.</div> : null}
          {cross.kept.length ? head(`Seen in 2+ streams (${cross.kept.length})`) : null}
          {cross.kept.length === 0 ? null
            : cross.kept.slice(0, 8).map((c) => row(`x-${c.symbol}`, c.symbol, c.company,
              <span style={{ color: c.count >= 3 ? 'var(--mc-bullish)' : '#F59E0B' }}>×{c.count}</span>,
              [c.streams.map((s) => STREAM_WORD[s]).join(' + '), mcOf(c.symbol)].filter(Boolean).join(' · ')))}
          {kw.kept.length ? head('Top keyword hits') : null}
          {kw.kept.length === 0 ? null
            : kw.kept.slice(0, 10).map((k, i) => row(`k-${k.symbol}`, k.symbol, k.company,
              <span style={{ color: 'var(--mc-warn)' }} title="keyword hits in the filing">{k.hits} hits</span>,
              [`#${i + 1}`, k.groups.slice(0, 3).join(' · ') || k.keywords.slice(0, 3).join(', '), mcOf(k.symbol)].filter(Boolean).join(' · ')))}
          {outN ? (
            <div style={{ marginTop: 8, fontSize: 13.5, color: 'var(--mc-text-4)' }}>
              {outN} left out (large or extended) ·{' '}
              <button type="button" onClick={() => setShowOut((v) => !v)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 13.5, fontWeight: 700 }}>{showOut ? 'hide' : 'show'}</button>
              {showOut ? <div style={{ marginTop: 4, lineHeight: 1.5 }}>{[...cross.out, ...kw.out.filter((o) => !cross.out.some((c) => c.r.symbol === o.r.symbol))].map((o) => `${o.r.symbol} (${o.why})`).join(' · ')}</div> : null}
            </div>
          ) : null}
          <details style={{ marginTop: 8, fontSize: 13.5, color: 'var(--mc-text-3)' }}>
            <summary style={{ cursor: 'pointer', color: 'var(--mc-text-4)' }}>ⓘ How to read this</summary>
            <div style={{ marginTop: 4, lineHeight: 1.45 }}>
              The three streams are separate: a warrant filing, a concall the radar reads as bullish, and a filing that matches your keyword watch.
              A name in 2 or 3 of them has wider evidence, not a higher chance of going up. Keyword hits count matched words in one filing; a high
              count means the filing talks a lot about your themes. Check the chart and the latest results before acting. Names in 2+ streams that
              are also at an entry count as one more tool on “New names at an entry”.
            </div>
          </details>
        </div>
      )}
    </Card>
  );
}

// ── zzz1375: 🏔️ Long-runway special situations · 🧬 Best transformational gainers ─────────────────
// Both read slim server answers (/api/v1/home/long-runway, /api/v1/home/tg-best) that run the full pages' own logic.
const capTxt = (m: string, v: number | null) => (v == null ? 'size n/a' : m === 'US' ? (v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`) : `₹${Math.round(v).toLocaleString('en-IN')} Cr`);
const flag = (m: string) => (m === 'IN' ? '🇮🇳' : m === 'US' ? '🇺🇸' : '🌐');
const PRI_COLOR: Record<string, string> = { VERY_HIGH: 'var(--mc-bullish)', HIGH: '#10B981', MEDIUM: '#F59E0B', LOW: 'var(--mc-text-4)' };
const CH_COLOR: Record<string, string> = { HIGH: 'var(--mc-bullish)', MEDIUM: '#F59E0B', LOW: 'var(--mc-text-4)', UNLIKELY: 'var(--mc-text-4)' };

function useSlim(url: string, on: boolean) {
  const [j, setJ] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    return visibleUpdates(async signal=>{
      try{
        const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(90_000)])});
        const data=r.ok?await r.json():null;
        if(!data?.ok||!Array.isArray(data.rows))throw Error('Feed unavailable');
        if(!signal.aborted){setJ(data);setErr(null)}
        return true;
      }catch{
        if(!signal.aborted)setErr('Refresh missed. Retrying automatically');
        return false;
      }
    },900_000);
  },[url,on]);
  return { j, err };
}

export function LongRunwayCard({ show, mineOf }: { show: (m: NewsMk) => boolean; mineOf: (t: string) => Mine }) {
  const on = show('IN') || show('US');
  const { j, err } = useSlim('/api/v1/home/long-runway', on);
  const [all, setAll] = useState(false);
  const rows: any[] = useMemo(() => (j?.rows || []).filter((r: any) => r.region === 'GLOBAL' ? true : show(r.region as NewsMk)), [j, show]);
  if (!on) return null;
  const shown = all ? rows : rows.slice(0, 6);
  return (
    <Card title="🏔️ Long-runway special situations" link="/special-situations?tab=radar" linkLabel="Special Situations →"
      note={j ? `Events that can change a business for a year or more — Event Radar reads first, then companies' own NSE filings of a lasting kind (120 days) · small & mid${j.largeLeftOut ? ` · ${j.largeLeftOut} large left out` : ''} · click a row for details` : undefined}>
      {j&&err&&<p role="status">Showing the previous read · {err}.</p>}
      {!j ? <div style={{ fontSize: 14.5, color: err ? 'var(--mc-warn)' : 'var(--mc-text-4)' }}>{err ? `Could not read Special Situations (${err}).` : 'Reading the Event Radar… (the first read after a restart takes up to a minute)'}</div>
        : rows.length === 0 ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>No confirmed special situation with a runway of a year or more right now for this market.{j.mix ? ` The radar read ${j.confirmed} confirmed events; most state no term, so their duration is not established.` : ''}</div> : (
        <div>
          {shown.map((r) => {
            const mine = mineOf(r.ticker);
            const at = Date.parse(r.publishedAt || '');
            return (
              <details key={`${r.region}:${r.ticker}`} style={{ padding: '7px 0', borderTop: '1px solid var(--mc-border-1)' }}>
                <summary style={{ listStyle: 'none', cursor: 'pointer' }}>
                  {/* zzz1386 — line 1: who; line 2: what (kind + clean event); line 3: how solid / how long, small */}
                  <div style={{ display: 'flex', gap: 7, alignItems: 'baseline', minWidth: 0 }}>
                    <span style={{ fontSize: 13.5 }}>{flag(r.region)}</span>
                    <NavLink href={`/command-center?symbol=${encodeURIComponent(r.ticker)}&market=${r.region === 'US' ? 'US' : 'IN'}`} style={{ fontWeight: 900, fontSize: 15.5, color: 'var(--mc-text-1)', textDecoration: 'none', flexShrink: 0 }}>{r.ticker}</NavLink>
                    <span style={{ fontSize: 13.5, color: 'var(--mc-text-3)', minWidth: 0, overflowWrap: 'anywhere' }}>{r.company && r.company !== r.ticker ? r.company : ''}</span>
                    {mine ? <span style={{ ...chip(MINE_CHIP[mine][1], MINE_CHIP[mine][2]), flexShrink: 0 }}>{MINE_CHIP[mine][0]}</span> : null}
                    <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--mc-text-4)', whiteSpace: 'nowrap', flexShrink: 0 }}>{capTxt(r.region, r.mcap)}{Number.isFinite(at) ? ` · ${ago(Date.now() - at)}` : ''}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginTop: 4 }}>
                    <span style={{ ...chip(r.procedural ? 'transparent' : 'color-mix(in srgb, var(--mc-cyan) 13%, transparent)', r.procedural ? 'var(--mc-text-3)' : 'var(--mc-cyan)'), border: r.procedural ? '1px dashed var(--mc-border-2)' : undefined, flexShrink: 0, fontWeight: 800 }}>{r.kind}</span>
                    <span style={{ fontSize: 14.5, fontWeight: 600, color: r.procedural ? 'var(--mc-text-3)' : 'var(--mc-text-1)', lineHeight: 1.4 }}>{cut(r.event, 150) || '—'}</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 3, lineHeight: 1.4 }}>
                    {r.tier === 'FILED'
                      ? <>📄 company&apos;s own NSE filing · term not stated{r.procedural ? ' · procedural step' : ''}</>
                      : <><span style={{ color: PRI_COLOR[r.priorityKey] || 'var(--mc-text-3)', fontWeight: 700 }}>{r.priority} priority</span> · {r.evidence} evidence · <span title={r.durationEvidence || ''}>⏳ {r.tier === 'MULTI_YEAR' || r.tier === 'LASTING_KIND' ? '' : '1–2 yrs · '}{r.duration}</span></>}
                    {r.why ? <> · {cut(r.why, 150)}</> : null}
                  </div>
                </summary>
                <div style={{ fontSize: 14, color: 'var(--mc-text-2)', margin: '6px 0 2px 10px', lineHeight: 1.45, display: 'grid', gap: 3 }}>
                  <div><b>Category:</b> {r.bucket}{r.stage ? ` · stage ${r.stage}` : ''}</div>
                  {r.durationEvidence ? <div><b>Why it can run long:</b> {r.durationEvidence}</div> : null}
                  {r.next ? <div><b>Next proof:</b> {r.next}</div> : null}
                  {r.breaks?.length ? <div><b>What breaks it:</b> {r.breaks.join(' · ')}</div> : null}
                  <div style={{ display: 'flex', gap: 12 }}>
                    {r.feedEventId ? <NavLink href={`/special-situations?tab=all&event=${encodeURIComponent(r.feedEventId)}`} style={{ color: 'var(--mc-cyan)' }}>Open the event →</NavLink> : null}
                    {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--mc-cyan)' }}>{r.tier === 'FILED' ? 'Filing →' : 'Source →'}</a> : null}
                    {r.tier === 'FILED' ? <NavLink href={`/command-center?symbol=${encodeURIComponent(r.ticker)}&market=IN`} style={{ color: 'var(--mc-cyan)' }}>All events →</NavLink> : null}
                  </div>
                </div>
              </details>
            );
          })}
          {rows.length > 6 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ marginTop: 6, background: 'none', border: 0, color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 14, fontWeight: 700, padding: 0 }}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}
          <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 6 }}>A filing says what was decided, not how big it is — open it. Research leads, not buy calls; price is not used.{j.ageMin ? ` Read ${j.ageMin} min ago.` : ''}</div>
        </div>
      )}
    </Card>
  );
}

export function TgBestCard({ show, mineOf }: { show: (m: NewsMk) => boolean; mineOf: (t: string) => Mine }) {
  const on = show('IN') || show('US');
  const { j, err } = useSlim('/api/v1/home/tg-best', on);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  useEffect(() => { const load = () => setDecisions(readDecisions()); load(); return subscribeDecisions(load); }, []);
  const [all, setAll] = useState(false);
  const [since, setSince] = useState<Record<string, any>>({});
  const { rows, rejected } = useMemo(() => {
    let rej = 0;
    const out = (j?.rows || []).filter((r: any) => show(r.market as NewsMk)).filter((r: any) => {
      const d = cbMarkReader(decisions, r.market)(r.ticker).decision;
      if (tgRejectState(d?.status, d?.date, r.latestSession) === 'hidden') { rej++; return false; }
      return true;
    });
    return { rows: out as any[], rejected: rej };
  }, [j, show, decisions]);
  const shown = all ? rows : rows.slice(0, 6);
  const keys = useMemo(() => shown.map((r) => `${r.key}:${r.firstSession}`), [shown]);
  useEffect(() => {
    const want = keys.filter((k) => !(k in since));
    if (!want.length) return;
    let alive = true;
    fetch('/api/v1/transformational/since', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys: want }), signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((x) => { if (alive) setSince((p) => { const n = { ...p }; for (const k of want) n[k] = x?.moves?.[k] ?? null; return n; }); });
    return () => { alive = false; };
  }, [keys]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return null;
  return (
    <Card title="🧬 Best transformational gainers" link="/transformational-gainers" linkLabel="Transformational Gainers →"
      note={j ? `60 days · strong events only, small & mid, US quality · ranked by multibagger potential (rules + AI) · ${j.companies} on the board${rejected ? ` · ${rejected} you rejected hidden` : ''}` : undefined}>
      {j&&err&&<p role="status">Showing the previous read · {err}.</p>}
      {!j ? <div style={{ fontSize: 14.5, color: err ? 'var(--mc-warn)' : 'var(--mc-text-4)' }}>{err ? `Could not read the board (${err}).` : 'Reading the board…'}</div>
        : rows.length === 0 ? <div style={{ fontSize: 14.5, color: 'var(--mc-text-4)' }}>No strong transformational event on the board for this market.</div> : (
        <div>
          {shown.map((r) => {
            const mine = mineOf(r.ticker);
            const sa = since[`${r.key}:${r.firstSession}`];
            return (
              <NavLink key={r.key} href={`/transformational-gainers`} style={{ display: 'block', padding: '7px 0', borderTop: '1px solid var(--mc-border-1)', textDecoration: 'none', color: 'inherit' }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13.5 }}>{flag(r.market)}</span>
                  <span style={{ fontWeight: 900, fontSize: 15, color: 'var(--mc-text-1)' }}>{r.ticker}</span>
                  <span style={{ fontSize: 13.5, color: 'var(--mc-text-3)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.company}</span>
                  <span style={{ ...chip('transparent', CH_COLOR[r.chance.label]), border: `1px solid ${CH_COLOR[r.chance.label]}` }} title={`Multibagger potential ${r.chance.score}/100 (${r.chance.from})`}>{r.chance.label === 'HIGH' ? 'High' : r.chance.label === 'MEDIUM' ? 'Medium' : r.chance.label === 'LOW' ? 'Low' : 'Unlikely'} potential · {r.chance.score}</span>
                  {r.strength === 'TRANSFORMATIONAL' ? <span style={chip('color-mix(in srgb, var(--mc-bullish) 16%, transparent)', 'var(--mc-bullish)')}>Transformational</span> : null}
                  {r.cupid != null && r.cupid >= 65 ? <span style={chip('color-mix(in srgb, #A78BFA 18%, transparent)', '#A78BFA')} title="Next Cupid score">Cupid {r.cupid}</span> : null}
                  {r.pgel != null && r.pgel >= 60 ? <span style={chip('color-mix(in srgb, #A78BFA 18%, transparent)', '#A78BFA')} title="Next PGEL score">PGEL {r.pgel}</span> : null}
                  {mine ? <span style={chip(MINE_CHIP[mine][1], MINE_CHIP[mine][2])}>{MINE_CHIP[mine][0]}</span> : null}
                  <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--mc-text-4)', whiteSpace: 'nowrap' }}>{capTxt(r.market, r.marketCap)} · {r.events} event{r.events === 1 ? '' : 's'} · last {r.latestSession.slice(5)}</span>
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--mc-text-1)', marginTop: 2, lineHeight: 1.35 }}>{cut(r.whatChanged || r.headline, 170)}</div>
                <div style={{ fontSize: 13.5, color: 'var(--mc-text-3)', marginTop: 2 }}>
                  {[r.theme, r.durationYears ? `lasts ~${r.durationYears} yr` : null].filter(Boolean).join(' · ')}
                  {' · '}{sa === undefined ? 'since added: …' : sa == null || !sa.sessions ? 'since added: —' : <>since added ({r.firstSession.slice(5)}): <b style={{ color: sa.pct >= 0 ? 'var(--mc-bullish)' : 'var(--mc-bearish)' }}>{sa.pct >= 0 ? '+' : ''}{Number(sa.pct).toFixed(1)}%</b></>}
                </div>
              </NavLink>
            );
          })}
          {rows.length > 6 ? <button type="button" onClick={() => setAll((v) => !v)} style={{ marginTop: 6, background: 'none', border: 0, color: 'var(--mc-cyan)', cursor: 'pointer', fontSize: 14, fontWeight: 700, padding: 0 }}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}
          <div style={{ fontSize: 13, color: 'var(--mc-text-4)', marginTop: 6 }}>Same filters and order as the board's default view. Research leads, not buy calls.</div>
        </div>
      )}
    </Card>
  );
}
