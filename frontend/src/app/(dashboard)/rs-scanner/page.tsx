'use client';
// zzz1310e — 💪 RS Scanner (India + USA): relative-strength rank, RS line new highs before price, rising RS, leading industry groups.
// Data: /api/v1/rs-scanner (lib/rs-scanner — the stock-screener snapshot). Small / mid by default; a missing figure shows "—"
// and never passes a preset.
import { useKept } from '@/lib/use-kept';
import { useEffect, useMemo, useState } from 'react';
import { usePhone } from '@/lib/use-phone';
import ScreenProof from '@/components/ScreenProof';
import { PRESETS, filterRows, MIN_TRADED, type RsPreset, type RsRow, type RsGroup } from '@/lib/rs-scanner/core';

const C = { bg: 'var(--mc-bg-1)', bg2: 'var(--mc-bg-2)', border: 'var(--mc-border-1)', text: 'var(--mc-text-1)', text2: 'var(--mc-text-2)', muted: 'var(--mc-text-3)', dim: 'var(--mc-text-4)', green: 'var(--mc-bullish)', red: 'var(--mc-bearish)', amber: 'var(--mc-warn)', cyan: 'var(--mc-cyan)' };
const LS = 'mc:rs-scanner:v1';
type SortK = 'rs' | 'rs1w' | 'rs4w' | 'rslD' | 'hiGap' | 'grpRank' | 'adr' | 'traded' | 'chg';
const COLS: Array<{ k: SortK | null; label: string; tip: string }> = [
  { k: null, label: 'Company', tip: 'Ticker, name, industry' },
  { k: 'rs', label: 'RS', tip: 'RS rank 1–99 in this market (3 months 40%, 6 months 30%, 1 year 30%). 99 = stronger than 99% of companies.' },
  { k: 'rs1w', label: '1W Δ', tip: 'RS rank change over 1 week (5 sessions).' },
  { k: 'rs4w', label: '4W Δ', tip: 'RS rank change over 4 weeks (20 sessions).' },
  { k: 'rslD', label: 'RS line high', tip: 'Sessions since the RS line (price ÷ index) made its 52-week high (0 = today), and how far under that high it is now.' },
  { k: 'hiGap', label: 'From 52w high', tip: '% the price is under its 52-week high.' },
  { k: null, label: 'Stage', tip: 'Weekly stage (2 = uptrend).' },
  { k: 'grpRank', label: 'Group', tip: 'Industry group rank by median RS (1 = strongest).' },
  { k: 'adr', label: 'ADR%', tip: 'Average daily range, 20 sessions.' },
  { k: 'traded', label: 'Traded / day', tip: 'Average traded value a day (₹ Cr / $ million).' },
  { k: 'chg', label: 'Today', tip: 'Last change %.' },
];
const sgn = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}`);

/** zzz1316 — say plainly which session's prices the list is built on, so a new day is visible at a glance. */
function freshness(market: 'IN' | 'US', builtAt?: string): string {
  if (!builtAt) return 'Snapshot time unknown';
  const d = new Date(builtAt);
  const tz = market === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((p) => [p.type, p.value]));
  const hm = Number(parts.hour) * 60 + Number(parts.minute);
  const open = market === 'IN' ? hm >= 555 && hm < 930 : hm >= 570 && hm < 960;
  const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun';
  const ageH = (Date.now() - d.getTime()) / 3_600_000;
  const when = `${parts.weekday} ${parts.day} ${parts.month} ${parts.hour}:${parts.minute} ${market === 'IN' ? 'IST' : 'New York'}`;
  const what = !weekend && open ? 'built during the session — prices are that moment, not the close' : 'built outside market hours — prices are the last close';
  return `Built ${when} (${ageH < 1 ? 'under an hour ago' : `${Math.round(ageH)} h ago`}) · ${what}`;
}

export default function RsScannerPage() {
  const [market, setMarket] = useState<'IN' | 'US'>('IN');
  const [preset, setPreset] = useState<RsPreset>('rsl-lead');
  const [includeLarge, setIncludeLarge] = useState(false);
  const [liquidOnly, setLiquidOnly] = useKept('mc:kept:rs-scanner:liquidOnly', true);
  const [data, setData] = useState<any>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sortK, setSortK] = useKept<SortK>('mc:kept:rs-scanner:sortK', 'rs');
  const [desc, setDesc] = useState(true);
  const [q, setQ] = useState('');

  useEffect(() => {
    try { const s = JSON.parse(localStorage.getItem(LS) || '{}'); if (s.market === 'US' || s.market === 'IN') setMarket(s.market); if (s.preset) setPreset(s.preset); if (typeof s.includeLarge === 'boolean') setIncludeLarge(s.includeLarge); } catch { /* first visit */ }
  }, []);
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify({ market, preset, includeLarge })); } catch { /* full */ } }, [market, preset, includeLarge]);
  useEffect(() => {
    let live = true; setState('loading');
    fetch(`/api/v1/rs-scanner?market=${market}`, { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (!live) return; if (j?.ok) { setData(j); setState('ready'); } else { setData(j); setState('error'); } }).catch(() => live && setState('error'));
    return () => { live = false; };
  }, [market]);

  const rows: RsRow[] = useMemo(() => {
    if (!data?.rows) return [];
    const f = filterRows(data.rows, { preset, includeLarge, minTraded: liquidOnly ? MIN_TRADED[market] : null });
    const qq = q.trim().toUpperCase();
    const g = qq ? f.filter((r) => r.t.includes(qq) || String(r.n || '').toUpperCase().includes(qq) || String(r.ind || '').toUpperCase().includes(qq)) : f;
    const v = (r: RsRow) => (r as any)[sortK] as number | null;
    const asc = sortK === 'rslD' || sortK === 'hiGap' || sortK === 'grpRank';
    return [...g].sort((a, b) => { const x = v(a), y = v(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; const d = (asc ? x - y : y - x); return desc ? d : -d; });
  }, [data, preset, includeLarge, liquidOnly, market, q, sortK, desc]);
  const counts = useMemo(() => { const m = new Map<string, number>(); if (data?.rows) for (const p of PRESETS) m.set(p.id, filterRows(data.rows, { preset: p.id, includeLarge, minTraded: liquidOnly ? MIN_TRADED[market] : null }).length); return m; }, [data, includeLarge, liquidOnly, market]);
  const groups: RsGroup[] = data?.groups || [];
  const phone = usePhone();
  const [shownN, setShownN] = useState(40);
  useEffect(() => { setShownN(40); }, [market, preset, includeLarge, liquidOnly, q, sortK, desc]);
  const withLine = useMemo(() => (data?.rows || []).filter((r: RsRow) => r.rslD != null).length, [data]);
  const chip = (on: boolean, color = C.cyan): React.CSSProperties => ({ padding: '5px 11px', borderRadius: 8, fontSize: 12.5, fontWeight: 800, cursor: 'pointer', border: `1px solid ${on ? color : C.border}`, background: on ? `color-mix(in srgb, ${color} 14%, transparent)` : 'transparent', color: on ? color : C.muted });
  const money = (v: number | null) => (v == null ? '—' : market === 'IN' ? `₹${v >= 100 ? Math.round(v) : v.toFixed(1)} Cr` : `$${v >= 100 ? Math.round(v) : v.toFixed(1)}M`);

  return (
    <div style={{ padding: '16px 20px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: C.text }}>💪 RS Scanner</h1>
        <span style={{ fontSize: 13.5, color: C.muted }}>Which companies beat the market, and which are starting to. Use it to find names; the test under each list shows what happened afterwards.</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {(['IN', 'US'] as const).map((m) => <button key={m} onClick={() => setMarket(m)} style={chip(market === m)}>{m === 'IN' ? '🇮🇳 India' : '🇺🇸 USA'}</button>)}
        </div>
      </div>
      <div className="mc-swipe-mobile" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
        {PRESETS.map((p) => <button key={p.id} title={p.hint} onClick={() => setPreset(p.id)} style={chip(preset === p.id, C.green)}>{p.label} {counts.get(p.id) ?? ''}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 12.5, color: C.text2 }}>
        <label><input type="checkbox" checked={includeLarge} onChange={(e) => setIncludeLarge(e.target.checked)} /> Include large companies ({market === 'IN' ? '₹30,000 Cr+' : '$10B+'})</label>
        <label><input type="checkbox" checked={liquidOnly} onChange={(e) => setLiquidOnly(e.target.checked)} /> Traded {market === 'IN' ? '₹1 Cr' : '$2M'}+ a day</label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find ticker, name or industry" style={{ padding: '4px 8px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5 }} />
        <span style={{ color: C.muted }}>{PRESETS.find((p) => p.id === preset)?.hint}</span>
      </div>
      {preset !== 'all' && <ScreenProof market={market} id={`rs:${preset}`} />}
      {state === 'loading' && <div style={{ marginTop: 20, color: C.muted }}>Reading the screener snapshot…</div>}
      {state === 'error' && <div style={{ marginTop: 20, color: C.red }}>Could not build the scan: {data?.error || 'no answer'}.</div>}
      {state === 'ready' && data && (
        <>
          <div style={{ marginTop: 10, fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
            <b style={{ color: C.text }}>{freshness(market, data.builtAt)}</b> · {data.rows.length} companies ranked{data.unranked ? `, ${data.unranked} without enough price history` : ''} ·
            {(() => { const all = filterRows(data.rows, { preset: 'all', includeLarge: true, minTraded: null }).length; const big = includeLarge ? 0 : data.rows.filter((r: any) => r.large).length; const kept = filterRows(data.rows, { preset: 'all', includeLarge, minTraded: liquidOnly ? MIN_TRADED[market] : null }).length; const thin = Math.max(0, all - big - kept); return kept < all ? <> {kept} in the list ({big ? `${big} large companies left out` : ''}{big && thin ? ', ' : ''}{thin ? `${thin} thinly traded left out` : ''} — see the boxes above) ·</> : null; })()}
            RS line known for {withLine} of {data.rows.length} (filled in as each company's prices are re-read; a company without it shows "—" and never passes an RS-line preset) · {data.past?.note}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10, alignItems: 'start' }}>{/* zzz1432: side by side on a computer, under each other on a phone */}
            {phone ? (
              /* zzz1439: the 11-column table needed sideways scrolling on a phone; one card a company says the same in sentences */
              <div style={{ flex: '1 1 100%', minWidth: 0, display: 'grid', gap: 8 }} data-testid="rs-cards">
                <label style={{ fontSize: 13, color: C.muted }}>Order <select value={`${sortK}|${desc ? 1 : 0}`} onChange={(e) => { const [k, d] = e.target.value.split('|'); setSortK(k as SortK); setDesc(d === '1'); }} style={{ fontSize: 14, padding: '6px 8px', borderRadius: 8, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}>
                  {COLS.filter((c) => c.k).flatMap((c) => [<option key={`${c.k}1`} value={`${c.k}|1`}>{c.label} (strongest first)</option>, <option key={`${c.k}0`} value={`${c.k}|0`}>{c.label} (weakest first)</option>])}
                </select></label>
                {rows.slice(0, shownN).map((r) => (
                  <a key={r.t} href={`/charts?m=${market}&t=${encodeURIComponent(r.t)}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', columnGap: 10, padding: 12, border: `1px solid ${C.border}`, borderRadius: 10, background: C.bg, textDecoration: 'none', color: C.text2, fontSize: 13.5, lineHeight: 1.45 }}>
                    <span style={{ minWidth: 0 }}>
                      <b style={{ color: C.text, fontSize: 15 }}>{r.t}</b>{r.rslLead && <b style={{ marginLeft: 6, fontSize: 11, color: C.green }}>LEADS PRICE</b>}{r.large && <span style={{ marginLeft: 6, fontSize: 11, color: C.dim }}>LARGE</span>}
                      <span style={{ display: 'block', color: C.muted, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.n || ''}{r.ind ? ` · ${r.ind}` : ''}</span>
                    </span>
                    <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><b style={{ fontSize: 20, color: (r.rs ?? 0) >= 80 ? C.green : (r.rs ?? 0) >= 60 ? C.cyan : C.muted }}>{r.rs ?? '—'}</b><span style={{ display: 'block', fontSize: 11.5, color: C.dim }}>RS of 99</span></span>
                    <span style={{ gridColumn: '1 / -1', marginTop: 4 }}>
                      Rank <b style={{ color: (r.rs1w ?? 0) > 0 ? C.green : (r.rs1w ?? 0) < 0 ? C.red : C.muted }}>{sgn(r.rs1w)}</b> in a week, <b style={{ color: (r.rs4w ?? 0) > 0 ? C.green : (r.rs4w ?? 0) < 0 ? C.red : C.muted }}>{sgn(r.rs4w)}</b> in four · Stage <b style={{ color: r.stage === 2 ? C.green : r.stage === 4 ? C.red : C.text2 }}>{r.stage ?? '—'}{r.stage === 2 && r.health === 0 ? ' weak' : ''}</b> · {r.hiGap == null ? 'high —' : `${r.hiGap}% from 52-week high`}
                      <span style={{ display: 'block', color: C.muted }}>RS line high {r.rslD == null ? '—' : r.rslD === 0 ? 'today' : `${r.rslD} sessions ago`} · group {r.grpRank != null ? `#${r.grpRank}` : '—'} · moves {r.adr == null ? '—' : `${r.adr.toFixed(1)}%`} a day · {money(r.traded)} traded · last <b style={{ color: (r.chg ?? 0) >= 0 ? C.green : C.red }}>{r.chg == null ? '—' : `${r.chg > 0 ? '+' : ''}${r.chg.toFixed(1)}%`}</b></span>
                    </span>
                  </a>))}
                {!rows.length && <div style={{ padding: 16, color: C.muted, border: `1px solid ${C.border}`, borderRadius: 10 }}>No company passes this preset with these filters.{preset === 'rising' && data.past?.source === 'none' ? ' The rank change is not known yet (see the note above).' : ''}</div>}
                {rows.length > shownN && <button type="button" onClick={() => setShownN((n) => n + 40)} style={{ ...chip(false), padding: 12 }}>Show 40 more ({rows.length - shownN} left)</button>}
              </div>
            ) : (
            <div style={{ flex: '3 1 540px', minWidth: 0, maxWidth: '100%', border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'auto', maxHeight: 'calc(100vh - 260px)', background: C.bg }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead><tr>{COLS.map((c) => (
                  <th key={c.label} title={c.tip} onClick={() => { if (!c.k) return; if (sortK === c.k) setDesc(!desc); else { setSortK(c.k); setDesc(true); } }}
                    style={{ textAlign: 'left', padding: 8, fontSize: 12, color: sortK === c.k ? C.cyan : C.muted, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, background: C.bg, cursor: c.k ? 'pointer' : 'default', whiteSpace: 'nowrap' }}>
                    {c.label}{sortK === c.k ? (desc ? ' ▾' : ' ▴') : ''}</th>))}</tr></thead>
                <tbody>
                  {rows.slice(0, 400).map((r) => (
                    <tr key={r.t} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: 8 }}>
                        <a href={`/charts?m=${market}&t=${encodeURIComponent(r.t)}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 900, color: C.text, textDecoration: 'none' }}>{r.t}</a>
                        {r.large && <span style={{ marginLeft: 6, fontSize: 10.5, color: C.dim }}>LARGE</span>}
                        {r.rslLead && <span title="RS line at a 52-week high before the price" style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: C.green }}>{' '}LEADS PRICE</span>}
                        <div style={{ fontSize: 11.5, color: C.muted }}>{r.n || ''}{r.ind ? ` · ${r.ind}` : ''}</div>
                      </td>
                      <td style={{ padding: 8, fontWeight: 900, color: (r.rs ?? 0) >= 80 ? C.green : (r.rs ?? 0) >= 60 ? C.cyan : C.muted }}>{r.rs ?? '—'}</td>
                      <td style={{ padding: 8, color: (r.rs1w ?? 0) > 0 ? C.green : (r.rs1w ?? 0) < 0 ? C.red : C.muted }}>{sgn(r.rs1w)}</td>
                      <td style={{ padding: 8, fontWeight: (r.rs4w ?? 0) >= 15 ? 800 : 400, color: (r.rs4w ?? 0) > 0 ? C.green : (r.rs4w ?? 0) < 0 ? C.red : C.muted }}>{sgn(r.rs4w)}</td>
                      <td style={{ padding: 8, color: r.rslD != null && r.rslD <= 5 ? C.green : C.text2 }}>{r.rslD == null ? '—' : r.rslD === 0 ? 'today' : `${r.rslD} ago`}{r.rslG != null && r.rslD !== 0 ? <span title="How far the RS line is under that high now" style={{ color: r.rslG <= -5 ? C.amber : C.dim, fontSize: 11 }}> · {Math.abs(r.rslG).toFixed(1)}% under</span> : null}</td>
                      <td style={{ padding: 8, color: C.text2 }}>{r.hiGap == null ? '—' : `${r.hiGap}%`}</td>
                      <td style={{ padding: 8, color: r.stage === 2 ? C.green : r.stage === 4 ? C.red : C.text2 }}>{r.stage ?? '—'}{r.stage === 2 && r.health === 0 ? <span style={{ color: C.amber }}> weak</span> : null}</td>
                      <td style={{ padding: 8, color: C.text2, whiteSpace: 'nowrap' }}>{r.grpRank != null ? `#${r.grpRank} (${r.grpMed})` : '—'}</td>
                      <td style={{ padding: 8, color: C.text2 }}>{r.adr == null ? '—' : `${r.adr.toFixed(1)}%`}</td>
                      <td style={{ padding: 8, color: C.text2, whiteSpace: 'nowrap' }}>{money(r.traded)}</td>
                      <td style={{ padding: 8, color: (r.chg ?? 0) >= 0 ? C.green : C.red }}>{r.chg == null ? '—' : `${r.chg > 0 ? '+' : ''}${r.chg.toFixed(1)}%`}</td>
                    </tr>))}
                  {!rows.length && <tr><td colSpan={COLS.length} style={{ padding: 16, color: C.muted }}>No company passes this preset with these filters.{preset === 'rising' && data.past?.source === 'none' ? ' The rank change is not known yet (see the note above).' : ''}</td></tr>}
                </tbody>
              </table>
              {rows.length > 400 && <div style={{ padding: 8, fontSize: 12, color: C.dim }}>Showing the first 400 of {rows.length}.</div>}
            </div>
            )}
            <div style={{ flex: '1 1 260px', minWidth: 0, border: `1px solid ${C.border}`, borderRadius: 10, background: C.bg, padding: 10 }}>
              <div style={{ fontWeight: 900, color: C.text, fontSize: 14 }}>Strongest industry groups</div>
              <div style={{ fontSize: 11.5, color: C.muted, marginBottom: 6 }}>Median RS of the group's companies (3+ companies). Large companies count here.</div>
              {groups.slice(0, 20).map((g) => (
                <div key={g.ind} style={{ display: 'flex', gap: 8, padding: '4px 0', borderBottom: `1px solid ${C.border}`, fontSize: 12.5 }}>
                  <span style={{ color: C.dim, width: 26 }}>#{g.rank}</span>
                  <span style={{ flex: 1, color: C.text2, cursor: 'pointer' }} onClick={() => setQ(g.ind)} title="Show this group's companies">{g.ind} <span style={{ color: C.dim }}>({g.n})</span>
                    <div style={{ fontSize: 11, color: C.muted }}>{g.top.join(', ')}{g.rising ? ` · ${g.rising} rising` : ''}</div></span>
                  <span style={{ fontWeight: 900, color: g.med >= 70 ? C.green : C.cyan }}>{g.med}</span>
                </div>))}
              {!groups.length && <div style={{ color: C.muted, fontSize: 12.5 }}>No industry data in this snapshot.</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
