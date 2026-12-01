'use client';
// zzz1316 — Theme Rotation overview: the whole board in one screen.
//   1. KPI tiles (market condition, themes above the 50-day line, verdict counts, risk flags, your holdings).
//   2. Theme map — one tile per theme, coloured by its price verdict, with 1-month move, gap to the market over
//      3 months, breadth and the research priority. Click a tile to open its evidence.
//   3. Quadrant board — where every theme sits on the rotation map (Leading / Improving / Weakening / Lagging).
// Pure display over the view model; no new data or rules.
import React, { useMemo, useState } from 'react';
import type { ThemeView, ViewModel } from '@/lib/theme-rotation/view-model';
import { TIER_LABEL } from '@/lib/theme-rotation/types';
import { T, tint, VERDICT_TONE, VERDICT_ORDER, QUAD_TONE, TIER_TONE, fmtPct } from './tokens';

type SortBy = 'priority' | 'verdict' | 'm1' | 'excess';
const QUADS = ['Leading', 'Improving', 'Weakening', 'Lagging'] as const;
const QUAD_WORD: Record<string, string> = {
  Leading: 'ahead of the market and still gaining',
  Improving: 'behind the market but gaining',
  Weakening: 'ahead of the market but losing pace',
  Lagging: 'behind the market and losing',
};

function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div style={{ background: T.card, border: `1px solid ${T.border}`, borderTop: `3px solid ${tone || T.border2}`, borderRadius: 10, padding: '9px 12px', minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, color: T.faint, letterSpacing: 0.4, textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 900, color: tone || T.text, lineHeight: 1.2, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: T.dim, marginTop: 2, lineHeight: 1.35 }}>{sub}</div> : null}
    </div>
  );
}

function Tile({ v, onPick, yours }: { v: ThemeView; onPick: (id: string) => void; yours: number }) {
  const r = v.row;
  const tone = VERDICT_TONE[r.verdict || ''] || T.flat;
  const m1 = r.ret?.m1, ex = r.excess3m, br = r.breadthAbove50;
  const breakdown = v.a.flags.some((f) => f.kind === 'breakdown');
  const early = v.a.flags.some((f) => f.kind === 'early-rotation');
  return (
    <button type="button" onClick={() => onPick(r.id)} title={`${r.name} — ${r.verdict || 'no verdict'} · ${TIER_LABEL[v.a.tier]}\n${v.a.why}`}
      style={{ textAlign: 'left', cursor: 'pointer', background: tint(tone, 10), border: `1px solid ${tint(tone, 40)}`, borderLeft: `4px solid ${tone}`, borderRadius: 9, padding: '8px 10px', color: T.text, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <span style={{ fontSize: 15 }}>{r.emoji}</span>
        <span style={{ fontSize: 12.5, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{r.name}</span>
        {yours > 0 ? <span title={`${yours} of your names`} style={{ fontSize: 10, fontWeight: 900, color: T.accent }}>●{yours}</span> : null}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ fontSize: 17, fontWeight: 900, color: m1 == null ? T.faint : m1 >= 0 ? T.up : T.down }}>{fmtPct(m1)}</span>
        <span style={{ fontSize: 10.5, color: T.faint }}>1M</span>
        <span style={{ marginLeft: 'auto', fontSize: 10.5, fontWeight: 900, color: tone }}>{r.verdict || '—'}</span>
      </div>
      <div style={{ fontSize: 10.5, color: T.dim, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span title="Ahead of / behind the market over 3 months">vs mkt 3M <b style={{ color: ex == null ? T.faint : ex >= 0 ? T.up : T.down }}>{ex == null ? '—' : `${ex > 0 ? '+' : ''}${ex.toFixed(1)}`}</b></span>
        <span title="Member stocks above their 50-day line">breadth <b style={{ color: T.text }}>{br == null ? '—' : `${Math.round(br)}%`}</b></span>
      </div>
      {/* breadth bar */}
      <div style={{ height: 4, borderRadius: 3, background: tint(T.dim, 18), overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(100, br ?? 0))}%`, height: '100%', background: br == null ? 'transparent' : br >= 60 ? T.up : br >= 40 ? T.warn : T.down }} />
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 8, color: TIER_TONE[v.a.tier], border: `1px solid ${tint(TIER_TONE[v.a.tier], 45)}` }}>{TIER_LABEL[v.a.tier]}</span>
        {early ? <span style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 8, color: T.accent, border: `1px solid ${tint(T.accent, 45)}` }}>early rotation</span> : null}
        {breakdown ? <span style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 8, color: T.down, border: `1px solid ${tint(T.down, 45)}` }}>breakdown</span> : null}
      </div>
    </button>
  );
}

export function Overview({ vm, benchName, onPick, yours, holdingsTotal, heldThemes }: {
  vm: ViewModel; benchName: string; onPick: (id: string) => void; yours: (id: string) => number;
  holdingsTotal: number; heldThemes: number;
}) {
  const [sortBy, setSortBy] = useState<SortBy>('priority');
  const themes = vm.themes;
  const n = themes.length;
  const above50 = themes.filter((v) => v.row.aboveSMA50).length;
  const vc = useMemo(() => { const m: Record<string, number> = {}; for (const v of themes) { const k = v.row.verdict || '—'; m[k] = (m[k] || 0) + 1; } return m; }, [themes]);
  const s = vm.summary;
  const regimeTone = s.regime === 'risk-on' ? T.up : s.regime === 'risk-off' ? T.down : T.warn;
  const sorted = useMemo(() => {
    const arr = [...themes];
    if (sortBy === 'verdict') arr.sort((a, b) => (VERDICT_ORDER[a.row.verdict || ''] ?? 9) - (VERDICT_ORDER[b.row.verdict || ''] ?? 9) || a.rank - b.rank);
    else if (sortBy === 'm1') arr.sort((a, b) => (b.row.ret?.m1 ?? -999) - (a.row.ret?.m1 ?? -999));
    else if (sortBy === 'excess') arr.sort((a, b) => (b.row.excess3m ?? -999) - (a.row.excess3m ?? -999));
    else arr.sort((a, b) => a.rank - b.rank);
    return arr;
  }, [themes, sortBy]);
  const byQuad = useMemo(() => {
    const m = new Map<string, ThemeView[]>();
    for (const v of themes) { const q = v.row.quadrant || ''; if (!(QUADS as readonly string[]).includes(q)) continue; (m.get(q) || m.set(q, []).get(q)!).push(v); }
    for (const arr of m.values()) arr.sort((a, b) => (b.row.rsMomentum ?? 0) - (a.row.rsMomentum ?? 0));
    return m;
  }, [themes]);
  const chip = (on: boolean): React.CSSProperties => ({ fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 7, cursor: 'pointer', border: `1px solid ${on ? T.accent : T.border2}`, background: on ? tint(T.accent, 18) : 'transparent', color: on ? T.text : T.dim });

  return (
    <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        <Kpi label="Market condition" tone={regimeTone} value={s.regime ? s.regime.replace('-', ' ').toUpperCase() : '—'} sub={`vs ${benchName}`} />
        <Kpi label="Above 50-day line" value={`${above50} / ${n}`} tone={above50 / Math.max(1, n) >= 0.6 ? T.up : above50 / Math.max(1, n) >= 0.4 ? T.warn : T.down} sub={`${Math.round((above50 / Math.max(1, n)) * 100)}% of themes`} />
        <Kpi label="Buy / early buy" value={(vc.BUY || 0) + (vc['EARLY BUY'] || 0)} tone={T.up} sub={`${vc.BUY || 0} buy · ${vc['EARLY BUY'] || 0} early`} />
        <Kpi label="Hold / watch" value={(vc.HOLD || 0) + (vc.WATCH || 0)} tone={T.warn} sub={`${vc.HOLD || 0} hold · ${vc.WATCH || 0} watch`} />
        <Kpi label="Trim / avoid" value={(vc.TRIM || 0) + (vc.AVOID || 0)} tone={T.down} sub={`${s.breakdown.length} breakdown · ${s.shortBreak.length} short-term break`} />
        <Kpi label="Early rotation" value={s.early.length} tone={T.accent} sub={s.early.length ? 'needs earnings / catalysts + a second sign' : 'none this week'} />
        <Kpi label="Your names" value={holdingsTotal} tone={T.info} sub={`held, across ${heldThemes} theme${heldThemes === 1 ? '' : 's'}`} />
      </div>

      <div style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 10, padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 900 }}>Theme map</span>
          <span style={{ fontSize: 11, color: T.faint }}>colour = price verdict · bar = share of members above the 50-day line · click a tile for its evidence</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            {([['priority', 'Priority'], ['verdict', 'Verdict'], ['m1', '1M move'], ['excess', 'vs market']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setSortBy(k)} style={chip(sortBy === k)}>{l}</button>)}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}>
          {sorted.map((v) => <Tile key={v.row.id} v={v} onPick={onPick} yours={yours(v.row.id)} />)}
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 10.5, color: T.faint, marginTop: 8 }}>
          {['BUY', 'EARLY BUY', 'HOLD', 'WATCH', 'TRIM', 'AVOID'].map((k) => <span key={k}><b style={{ color: VERDICT_TONE[k] }}>■</b> {k} ({vc[k] || 0})</span>)}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
        {QUADS.map((q) => {
          const arr = byQuad.get(q) || [];
          return (
            <div key={q} style={{ background: T.card, border: `1px solid ${T.border}`, borderTop: `3px solid ${QUAD_TONE[q]}`, borderRadius: 10, padding: '9px 11px' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 900, color: QUAD_TONE[q] }}>{q}</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: T.dim }}>{arr.length}</span>
              </div>
              <div style={{ fontSize: 10.5, color: T.faint, marginBottom: 6 }}>{QUAD_WORD[q]}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {arr.length ? arr.map((v) => (
                  <button key={v.row.id} type="button" onClick={() => onPick(v.row.id)} title={`${v.row.name}: 1M ${fmtPct(v.row.ret?.m1)}`}
                    style={{ fontSize: 11, padding: '2px 8px', borderRadius: 7, cursor: 'pointer', border: `1px solid ${tint(QUAD_TONE[q], 40)}`, background: tint(QUAD_TONE[q], 10), color: T.text }}>
                    {v.row.emoji} {v.row.name}
                  </button>
                )) : <span style={{ fontSize: 11, color: T.faint }}>none</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
