'use client';
// zzz1316 — 🏆 Best ranked: one list that ranks every company across all the Capex Tracker lenses
// (capex score + stage, multibagger DNA, forensics, verdict, capex news, turnaround). Rule in lib/capex/summary-rank.ts.
import { useMemo, useState } from 'react';
import { C, F } from './constants';
import { summaryRank } from '@/lib/capex/summary-rank';
import { useCapexNewsHits } from './CapexNews';

type IntelLike = { s: { name: string; industry: string; sector: string; final: number; decision: string; decisionColor: string; entryShort: string; entryColor: string; stage: string }; mb: { score: number; grade: string; color: string }; fx: { score: number; grade: string; color: string; flags: string[] }; verdict: { call: string; color: string; composite: number; veto: boolean; why: string }; ta: { grade: string; phase: string; phaseLabel: string } | null };

const TIER = { TOP: { w: 'Top', c: '#22C55E' }, GOOD: { w: 'Good', c: '#22D3EE' }, WATCH: { w: 'Watch', c: '#F59E0B' }, OUT: { w: 'Weak', c: '#94A3B8' } } as const;

export function SummaryTab({ intel, onOpenTab }: { intel: IntelLike[]; onOpenTab: (tab: string) => void }) {
  const names = useMemo(() => intel.map((it) => it.s.name), [intel]);
  const hits = useCapexNewsHits(names);
  const [showOut, setShowOut] = useState(false);
  const [q, setQ] = useState('');
  const rows = useMemo(() => intel.map((it) => {
    const ps = hits?.get(it.s.name) || [];
    const best = ps.reduce<(typeof ps)[number] | null>((a, p) => (!a || p.score > a.score ? p : a), null);
    const r = summaryRank({
      composite: it.verdict.composite, veto: it.verdict.veto, call: it.verdict.call,
      decision: it.s.decision, entryShort: it.s.entryShort, stage: it.s.stage,
      mbScore: it.mb.grade === 'NR' ? null : it.mb.score, fxGrade: it.fx.grade,
      newsScore: best ? best.score : null, taGrade: it.ta?.grade ?? null, taPhase: it.ta?.phase ?? null,
    });
    return { it, r, news: best };
  }).sort((a, b) => (b.r.overall ?? -1) - (a.r.overall ?? -1)), [intel, hits]);
  const counts = useMemo(() => { const m: Record<string, number> = { TOP: 0, GOOD: 0, WATCH: 0, OUT: 0 }; for (const x of rows) m[x.r.tier]++; return m; }, [rows]);
  const shown = rows.filter((x) => (showOut || x.r.tier !== 'OUT') && (!q || `${x.it.s.name} ${x.it.s.industry}`.toLowerCase().includes(q.toLowerCase())));
  const top = rows.filter((x) => x.r.tier === 'TOP').slice(0, 6);
  const box = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: '10px 12px' } as const;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={box}>
        <div style={{ fontSize: F.lg, fontWeight: 900 }}>🏆 Best ranked — every lens in one list</div>
        <div style={{ fontSize: F.sm, color: C.dim, marginTop: 4, lineHeight: 1.5 }}>
          Starts from the fused <b>Verdict</b> (capex quality × timing 40% · multibagger DNA 35% · forensics 25%), then adds fresh <b>capex news</b> (up to +10),
          an open <b>buy window</b> (+4) and a clean <b>turnaround</b> in inflection / re-rating (+3); Stage F costs 6. A forensic veto or missing figures never rank.
          {hits ? '' : ' Capex news still loading…'}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {(['TOP', 'GOOD', 'WATCH', 'OUT'] as const).map((t) => <span key={t} style={{ fontSize: F.xs, fontWeight: 800, padding: '3px 10px', borderRadius: 12, color: TIER[t].c, border: `1px solid ${TIER[t].c}66` }}>{TIER[t].w} ({t === 'TOP' ? '75+' : t === 'GOOD' ? '62–74' : t === 'WATCH' ? '50–61' : 'under 50 / blocked'}) · {counts[t]}</span>)}
        </div>
      </div>

      {top.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
          {top.map(({ it, r, news }, i) => (
            <div key={it.s.name} style={{ ...box, borderLeft: `4px solid ${TIER.TOP.c}` }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ color: C.dim, fontWeight: 800 }}>#{i + 1}</span>
                <span style={{ fontSize: F.md, fontWeight: 900 }}>{it.s.name}</span>
                <span style={{ marginLeft: 'auto', fontSize: 22, fontWeight: 900, color: TIER.TOP.c }}>{r.overall}</span>
              </div>
              <div style={{ fontSize: F.xs, color: C.dim }}>{it.s.industry || it.s.sector}</div>
              <div style={{ fontSize: F.xs, marginTop: 6, color: it.verdict.color, fontWeight: 800 }}>{it.verdict.call}</div>
              <div style={{ fontSize: F.xs, color: C.body, marginTop: 4, lineHeight: 1.45 }}>{r.reasons.join(' · ')}{news ? ` · news: ${news.product || news.kind} (${news.lastDate})` : ''}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ ...box, padding: 0, overflowX: 'auto' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px', flexWrap: 'wrap' }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search company / industry" style={{ background: C.bg, color: C.body, border: `1px solid ${C.line}`, borderRadius: 6, padding: '4px 8px', fontSize: F.sm }} />
          <label style={{ fontSize: F.xs, color: C.body, cursor: 'pointer' }}><input type="checkbox" checked={showOut} onChange={(e) => setShowOut(e.target.checked)} /> show weak / blocked ({counts.OUT})</label>
          <span style={{ fontSize: F.xs, color: C.dim }}>{shown.length} shown · open a lens:</span>
          {[['board', 'Scoreboard'], ['multibagger', 'Multibagger'], ['forensics', 'Forensics'], ['turnaround', 'Turnaround'], ['verdict', 'Verdict']].map(([k, l]) => <span key={k} onClick={() => onOpenTab(k)} style={{ fontSize: F.xs, color: C.cyan, cursor: 'pointer' }}>{l} →</span>)}
        </div>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: F.sm }}>
          <thead><tr style={{ color: C.dim, fontSize: F.xs, textAlign: 'left', borderBottom: `1px solid ${C.line}` }}>
            {['#', 'Company', 'Overall', 'Verdict', 'Capex', 'Entry', 'Multibagger', 'Forensic', 'News', 'Turnaround', 'Why'].map((h) => <th key={h} style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {shown.slice(0, 300).map(({ it, r, news }, i) => (
              <tr key={it.s.name} style={{ borderBottom: `1px solid ${C.line}` }}>
                <td style={{ padding: '6px 8px', color: C.dim }}>{i + 1}</td>
                <td style={{ padding: '6px 8px' }}><b>{it.s.name}</b><div style={{ fontSize: 10.5, color: C.dim }}>{it.s.industry || it.s.sector}</div></td>
                <td style={{ padding: '6px 8px' }}>{r.overall == null ? <span style={{ color: C.dim }} title={r.blocked || ''}>— {r.blocked}</span> : <b style={{ fontSize: 16, color: TIER[r.tier].c }}>{r.overall}</b>}</td>
                <td style={{ padding: '6px 8px', color: it.verdict.color, fontWeight: 800, whiteSpace: 'nowrap' }}>{it.verdict.call}</td>
                <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}><b>{it.s.final}</b> <span style={{ color: it.s.decisionColor, fontSize: F.xs }}>{it.s.decision}</span></td>
                <td style={{ padding: '6px 8px', color: it.s.entryColor, fontSize: F.xs, whiteSpace: 'nowrap' }}>{it.s.stage && it.s.stage !== '—' ? `Stage ${it.s.stage} · ` : ''}{it.s.entryShort}</td>
                <td style={{ padding: '6px 8px', color: it.mb.color, whiteSpace: 'nowrap' }}>{it.mb.grade === 'NR' ? '—' : `${it.mb.grade} ${it.mb.score}`}</td>
                <td style={{ padding: '6px 8px', color: it.fx.color, whiteSpace: 'nowrap' }} title={it.fx.flags.join('\n')}>{it.fx.grade === 'NR' ? '—' : `${it.fx.grade} ${it.fx.score}`}</td>
                <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }} title={news ? `${news.lastDate} · ${news.product || news.kind}` : 'no capex announcement in 2 years'}>{news ? news.score : '—'}</td>
                <td style={{ padding: '6px 8px', fontSize: F.xs, whiteSpace: 'nowrap' }}>{it.ta && it.ta.grade !== 'NR' ? `${it.ta.grade} · ${it.ta.phaseLabel}` : '—'}</td>
                <td style={{ padding: '6px 8px', fontSize: F.xs, color: C.body, minWidth: 260 }}>{r.overall == null ? it.verdict.why : r.reasons.join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
