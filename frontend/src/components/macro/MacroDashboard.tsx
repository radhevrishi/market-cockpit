'use client';
// ═══════════════════════════════════════════════════════════════════════════
// MACRO CYCLE (zzz1310f) — the old RADHEV MACRO dashboard, moved into the portal.
//   /api/market/macro-cycle → FRED cycle classifier (v4.7 dual label, improved), market risk tilt, late-cycle sub-regime,
//   curve move (bull / bear steepener …), VIX term structure, indicator tiles, playbook, triggers, themes, sizing, rules.
// The equity regime comes from Market Leadership & Risk (linked, not recomputed). Nothing here is a buy or sell signal.
// ═══════════════════════════════════════════════════════════════════════════
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { MacroPayload, Tile } from '@/lib/macro/build';
import type { Check } from '@/lib/macro/playbook';
import { sizeFor, STATUS_HELP } from '@/lib/macro/playbook';
import { BLOCK_LABEL, PHASE_LABEL, type Block, type Phase } from '@/lib/macro/classify';
import { MOVE_HELP, MOVE_LABEL, type CurveMove } from '@/lib/macro/curve';
import { SUB_LABEL, TILT_HELP, TILT_LABEL, type Tilt } from '@/lib/macro/tilt';
import { T, tint } from '@/components/dashboard/theme-rotation/tokens';
import { CycleClock, LineChart, PHASE_COLOR, ScoreBar, Spark, TiltGauge } from './charts';

type P = MacroPayload & { ok: boolean; error?: string; cache?: { fred: string; market: string; fredAgeMin: number; marketAgeMin: number } };

const TONE: Record<string, string> = { good: T.up, warn: T.warn, bad: T.down, neutral: T.flat };
const TILT_TONE: Record<Tilt, string> = { SUPPORTIVE: T.up, NEUTRAL: T.flat, CAUTIOUS: T.warn, DEFENSIVE: T.down };
const STATUS_TONE: Record<string, string> = { GO: T.up, SELECTIVE: T.info, WAIT: T.warn, AVOID: T.down };
const CHECK_TONE: Record<Check['state'], string> = { met: T.up, 'not met': T.down, 'not known': T.absent, 'your check': T.info };
const TYPE_TONE: Record<string, string> = { A: '#a855f7', B: '#f59e0b', C: '#06b6d4' };
const REGIME_TONE: Record<string, string> = { STRONG_UPTREND: T.up, UPTREND_UNDER_PRESSURE: T.warn, MARKET_CORRECTION: T.down, SEVERE_CORRECTION: T.down, BEAR_MARKET: T.alarm, EARLY_RECOVERY: T.info, CONFIRMED_RECOVERY: T.up, MIXED: T.flat };
const CHECKS_KEY = 'mc:macro:my-checks:v1';

const card: React.CSSProperties = { background: T.card, border: `1px solid ${T.border}`, borderRadius: 12, padding: '14px 16px' };
const Pill = ({ c, children, title, big }: { c: string; children: React.ReactNode; title?: string; big?: boolean }) => (
  <span title={title} style={{ display: 'inline-block', fontSize: big ? 14 : 11, fontWeight: 900, padding: big ? '4px 10px' : '2px 7px', borderRadius: 6, color: c, background: tint(c, 13), border: `1px solid ${tint(c, 42)}`, whiteSpace: 'nowrap' }}>{children}</span>
);
const H2 = ({ n, children, hint }: { n: number; children: React.ReactNode; hint?: React.ReactNode }) => (
  <div style={{ margin: '26px 0 10px', display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
    <span style={{ fontSize: 11, fontWeight: 900, color: T.faint, fontFamily: T.mono }}>{String(n).padStart(2, '0')}</span>
    <span style={{ fontSize: 17, fontWeight: 900 }}>{children}</span>
    {hint ? <span style={{ fontSize: 12, color: T.faint }}>{hint}</span> : null}
  </div>
);
const Explain = ({ children }: { children: React.ReactNode }) => <div style={{ fontSize: 12.5, color: T.dim, lineHeight: 1.5, marginTop: 8 }}>{children}</div>;
const fmtD = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : d || '—');
const fmtMon = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

function useMacro(reload: number) {
  const [d, setD] = useState<P | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const j = (await (await fetch(`/api/market/macro-cycle${reload ? '?refresh=1' : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(130_000) })).json()) as P;
        if (dead) return;
        if (j.ok) { setD(j); setErr(null); } else { setErr(j.error || 'unavailable'); setTimeout(() => !dead && setTick((t) => t + 1), 30_000); }
      } catch { if (!dead) { setErr('Request timed out — retrying.'); setTimeout(() => !dead && setTick((t) => t + 1), 30_000); } }
    })();
    return () => { dead = true; };
  }, [reload, tick]);
  return { d, err };
}

export default function MacroDashboard() {
  const [reload, setReload] = useState(0);
  const { d, err } = useMacro(reload);
  if (!d) return (
    <div style={{ padding: 24, color: T.text }}>
      <h1 style={{ fontSize: 24, fontWeight: 900, margin: 0 }}>🧭 Macro Cycle</h1>
      <div style={{ ...card, marginTop: 16, color: T.dim }}>{err || 'Loading FRED and market data… the first load after a deploy can take up to a minute.'}</div>
    </div>
  );
  return <Body d={d} onRefresh={() => setReload((r) => r + 1)} />;
}

function Body({ d, onRefresh }: { d: P; onRefresh: () => void }) {
  const c = d.cycle, t = d.tilt;
  const tiltC = TILT_TONE[t.tilt];
  const phaseC = c.phase ? PHASE_COLOR[c.phase] : T.absent;
  return (
    <div style={{ padding: '18px 22px 60px', color: T.text, maxWidth: 1500, margin: '0 auto' }}>
      {/* header */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 24, fontWeight: 900, margin: 0 }}>🧭 Macro Cycle</h1>
        <span style={{ fontSize: 12.5, color: T.faint }}>Where the US business cycle is, how markets are behaving, and what usually works now.</span>
        <span style={{ marginLeft: 'auto', fontSize: 11.5, color: T.faint }}>
          FRED {d.cache ? `${d.cache.fredAgeMin} min old` : ''} · market {d.cache ? `${d.cache.marketAgeMin} min old` : ''}
          <button onClick={onRefresh} style={{ marginLeft: 10, fontSize: 11.5, padding: '3px 10px', borderRadius: 6, border: `1px solid ${T.border2}`, background: T.card2, color: T.text, cursor: 'pointer' }}>↻ Refresh</button>
        </span>
      </div>

      {/* dual label banner */}
      <div style={{ ...card, marginTop: 14, borderLeft: `5px solid ${phaseC}`, background: `linear-gradient(90deg, ${tint(phaseC, 10)}, ${T.card} 60%)` }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: T.faint, letterSpacing: 0.6 }}>TODAY&apos;S READ</div>
        <div style={{ fontSize: 26, fontWeight: 900, marginTop: 4, color: phaseC }}>{d.dual}</div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
          <Pill c={phaseC} big>{c.label}</Pill>
          <Pill c={tiltC} big title={TILT_HELP[t.tilt]}>Risk tilt: {TILT_LABEL[t.tilt]}</Pill>
          <Pill c={c.confidenceWord === 'High' ? T.up : c.confidenceWord === 'Medium' ? T.warn : T.absent} big title="How strongly one phase wins, times how many inputs were known.">Confidence {c.confidence} · {c.confidenceWord}</Pill>
          {c.transition ? <Pill c={T.warn} big>{c.transition}</Pill> : null}
          {d.sub.active ? <Pill c={T.warn} big title="Late-cycle sub-regime from live data">{SUB_LABEL[d.sub.sub]}</Pill> : null}
        </div>
        <Explain>The <b>phase</b> comes from FRED economic data and says <i>where</i> we are in the cycle. The <b>risk tilt</b> comes from market behaviour (breadth, volatility, credit, defensives) and says <i>how hard</i> to size and hedge. They can disagree — that is information, not an error.</Explain>
      </div>

      {/* hero row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginTop: 14 }}>
        <div style={{ ...card, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: 13, fontWeight: 900, alignSelf: 'flex-start' }}>Cycle clock</div>
          <CycleClock angle={c.clock} scores={c.scores} phase={c.phase} />
          <div style={{ fontSize: 12.5, color: T.dim, textAlign: 'center' }}>
            Expansion age: <b style={{ color: c.expansionMonths != null && c.avgExpansionMonths != null && c.expansionMonths > c.avgExpansionMonths ? T.warn : T.text }}>{c.expansionMonths != null ? `${c.expansionMonths} months` : 'not known'}</b>
            {c.avgExpansionMonths != null ? <> · post-war average <b>{c.avgExpansionMonths}</b> months</> : null}
          </div>
          <Explain>The hand points to the weighted mix of the four phase scores. It moves clockwise as the cycle ages. Expansion age is counted from the NBER recession flag.</Explain>
        </div>
        <div style={{ ...card, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: 13, fontWeight: 900, alignSelf: 'flex-start' }}>Risk tilt gauge</div>
          <TiltGauge score={t.score} label={TILT_LABEL[t.tilt]} color={tiltC} />
          <div style={{ fontSize: 12.5, color: T.dim, textAlign: 'center' }}>Stress score {t.score > 0 ? '+' : ''}{t.score} from {t.used} of {t.total} market factors (below −2 supportive · −2 to 1.5 neutral · 1.5 to 4 cautious · 4+ defensive)</div>
          <Explain>{TILT_HELP[t.tilt]}</Explain>
        </div>
        <div style={{ ...card }}>
          <div style={{ fontSize: 13, fontWeight: 900 }}>Phase scores</div>
          <div style={{ marginTop: 10 }}><ScoreBar shares={c.shares} phase={c.phase} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 12 }}>
            {(['early', 'mid', 'late', 'contraction'] as Phase[]).map((p) => (
              <div key={p} style={{ textAlign: 'center', padding: 6, borderRadius: 8, background: tint(PHASE_COLOR[p], c.phase === p ? 18 : 6) }}>
                <div style={{ fontSize: 10.5, color: T.faint }}>{PHASE_LABEL[p]}</div>
                <div style={{ fontSize: 18, fontWeight: 900, fontFamily: T.mono, color: PHASE_COLOR[p] }}>{c.scores[p].toFixed(1)}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14, padding: 10, borderRadius: 8, background: T.card2 }}>
            <div style={{ fontSize: 11, fontWeight: 900, color: T.faint }}>EQUITY REGIME (USA) · from Market Leadership &amp; Risk</div>
            {d.equity ? (
              <div style={{ marginTop: 4 }}>
                <Pill c={REGIME_TONE[d.equity.regime] || T.flat} big>{d.equity.label}</Pill>
                <div style={{ fontSize: 12, color: T.dim, marginTop: 6 }}>{d.equity.reasons.slice(0, 2).join(' · ')}</div>
              </div>
            ) : <div style={{ fontSize: 12, color: T.faint, marginTop: 4 }}>Not known yet — its data is still being built.</div>}
            <Link href="/market-leadership" style={{ fontSize: 12, color: T.accent, display: 'inline-block', marginTop: 6 }}>Open Market Leadership &amp; Risk →</Link>
          </div>
        </div>
      </div>

      <Evidence d={d} />
      <TiltTable d={d} />
      <Tiles tiles={d.tiles} />
      <Curve d={d} />
      <Vix d={d} />
      <Playbook d={d} />
      <Triggers d={d} />
      <Themes d={d} />
      <Sizing d={d} />
      <Rules d={d} />
      <Sources d={d} />
    </div>
  );
}

function Evidence({ d }: { d: P }) {
  const c = d.cycle;
  const blocks: Block[] = ['curve', 'credit', 'leading', 'labour', 'growth', 'rule'];
  return (
    <>
      <H2 n={1} hint="Every point the classifier gave, with the FRED series behind it.">Why this phase</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 12 }}>
        {blocks.map((k) => {
          const bs = c.bullets.filter((b) => b.block === k);
          if (!bs.length) return null;
          return (
            <div key={k} style={card}>
              <div style={{ fontSize: 13, fontWeight: 900, marginBottom: 6 }}>{BLOCK_LABEL[k]}</div>
              {bs.map((b, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, padding: '5px 0', borderTop: i ? `1px solid ${T.border}` : undefined, fontSize: 12.5, lineHeight: 1.45 }}>
                  <span style={{ color: TONE[b.tone], fontWeight: 900 }}>{b.tone === 'good' ? '▲' : b.tone === 'bad' ? '▼' : b.tone === 'warn' ? '◆' : '●'}</span>
                  <span style={{ flex: 1 }}>{b.text}
                    <span style={{ marginLeft: 6 }}>{Object.entries(b.pts).filter(([, v]) => v).map(([p, v]) => <span key={p} style={{ fontSize: 10.5, fontFamily: T.mono, color: PHASE_COLOR[p], marginRight: 5 }}>{PHASE_LABEL[p as Phase].split(' ')[0]} +{v}</span>)}</span>
                    {b.ids.length ? <span style={{ fontSize: 10, color: T.faint, marginLeft: 4 }}>{b.ids.join(' · ')}</span> : null}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {c.missing.length ? <div style={{ ...card, marginTop: 10, borderColor: tint(T.warn, 50), fontSize: 12.5 }}><b style={{ color: T.warn }}>Not known:</b> {c.missing.join(' · ')}. These inputs were left out — the classifier did not guess them.</div> : null}
      {d.missingSeries.length ? <div style={{ fontSize: 11.5, color: T.faint, marginTop: 6 }}>Series that could not be fetched this time: {d.missingSeries.join(' · ')}</div> : null}
    </>
  );
}

function TiltTable({ d }: { d: P }) {
  return (
    <>
      <H2 n={2} hint="Market behaviour. It changes your size, not the phase.">Risk tilt factors</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        {d.tilt.factors.map((f) => (
          <div key={f.key} style={{ ...card, borderLeft: `4px solid ${f.pts == null ? T.absent : TONE[f.tone]}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 900 }}>{f.label}</span>
              <span style={{ fontSize: 11, fontFamily: T.mono, color: f.pts == null ? T.absent : f.pts > 0 ? T.down : f.pts < 0 ? T.up : T.flat }}>{f.pts == null ? 'not counted' : `${f.pts > 0 ? '+' : ''}${f.pts}`}</span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 900, marginTop: 4 }}>{f.value}</div>
            <div style={{ fontSize: 12, color: T.dim, marginTop: 3 }}>{f.text}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function Tiles({ tiles }: { tiles: Tile[] }) {
  const groups = useMemo(() => ['All', ...Array.from(new Set(tiles.map((x) => x.group)))], [tiles]);
  const [g, setG] = useState('All');
  const [open, setOpen] = useState<string | null>(null);
  const shown = tiles.filter((x) => g === 'All' || x.group === g);
  const sel = tiles.find((x) => x.key === open) || null;
  return (
    <>
      <H2 n={3} hint="Click a tile for its 2-year chart. z = how unusual today is versus the last 5 years (±2 = rare).">Live indicators</H2>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {groups.map((x) => <button key={x} onClick={() => setG(x)} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${g === x ? T.accent : T.border2}`, background: g === x ? tint(T.accent, 15) : T.card, color: g === x ? T.accent : T.dim, fontWeight: 800 }}>{x}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: 10 }}>
        {shown.map((x) => {
          const col = TONE[x.tone];
          return (
            <button key={x.key} onClick={() => setOpen(open === x.key ? null : x.key)} title={x.note || x.label} style={{ ...card, textAlign: 'left', cursor: 'pointer', color: T.text, borderTop: `3px solid ${x.value == null ? T.absent : col}`, outline: open === x.key ? `2px solid ${T.accent}` : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 900, color: T.dim }}>{x.label}</span>
                {x.z != null ? <span style={{ fontSize: 10.5, fontFamily: T.mono, fontWeight: 900, color: Math.abs(x.z) >= 2 ? T.down : Math.abs(x.z) >= 1 ? T.warn : T.faint }}>z {x.z >= 0 ? '+' : ''}{x.z.toFixed(1)}</span> : null}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6, marginTop: 4 }}>
                <div>
                  <div style={{ fontSize: 22, fontWeight: 900, fontFamily: T.mono, color: x.value == null ? T.absent : T.text }}>{x.display}</div>
                  <div style={{ fontSize: 11, fontFamily: T.mono, color: T.faint }}>{x.chgDisplay} <span>({x.chgWindow})</span></div>
                </div>
                <Spark v={x.spark} color={x.value == null ? T.absent : col} w={96} h={36} zero={x.unit === 'pp'} />
              </div>
              <div style={{ fontSize: 11.5, color: col, fontWeight: 800, marginTop: 4 }}>{x.status}</div>
              <div style={{ fontSize: 10, color: T.faint, marginTop: 2 }}>{x.source} · {fmtD(x.asOf)}</div>
            </button>
          );
        })}
      </div>
      {sel ? (
        <div style={{ ...card, marginTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{sel.label} — last 2 years</b><button onClick={() => setOpen(null)} style={{ background: 'none', border: 'none', color: T.faint, cursor: 'pointer' }}>✕</button></div>
          <LineChart x={sel.sparkD} sets={[{ name: sel.label, color: T.accent, v: sel.spark }]} zero={sel.unit === 'pp'} fmtX={fmtMon} fmtY={(n) => (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2))} />
          {sel.note ? <Explain>{sel.note}</Explain> : null}
        </div>
      ) : null}
    </>
  );
}

function Curve({ d }: { d: P }) {
  const [win, setWin] = useState<'now' | 'month'>('now');
  const r = d.curve[win];
  const pts = d.curve.points;
  const vColor = r.verdict === 'good' ? T.up : r.verdict === 'bad' ? T.down : r.verdict === 'mixed' ? T.warn : T.flat;
  const moves: CurveMove[] = ['bull_steepener', 'bear_steepener', 'bull_flattener', 'bear_flattener'];
  return (
    <>
      <H2 n={4} hint="The shape of US Treasury yields, and WHY it is changing.">Yield curve</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 12 }}>
        <div style={card}>
          <div style={{ fontSize: 13, fontWeight: 900 }}>Curve shape: now vs 3 months and 1 year ago</div>
          <LineChart x={pts.map((p) => p.m)} sets={[{ name: 'Now', color: T.accent, v: pts.map((p) => p.now) }, { name: '3 months ago', color: T.warn, v: pts.map((p) => p.m3), dash: '5 4' }, { name: '1 year ago', color: T.faint, v: pts.map((p) => p.y1), dash: '2 3' }]} unit="%" h={200} />
          <Explain>Normal curves slope up: long loans pay more. When short yields are above long ones (inverted), the market expects rate cuts — usually because it expects a slowdown.</Explain>
        </div>
        <div style={card}>
          <div style={{ fontSize: 13, fontWeight: 900 }}>10Y − 2Y and 10Y − 3M, last 10 years</div>
          <LineChart x={d.curve.spreads.d} sets={[{ name: '10Y − 2Y', color: T.accent, v: d.curve.spreads.s2s10 }, { name: '10Y − 3M', color: T.info, v: d.curve.spreads.s3m10 }]} unit="pp" zero shadeBelowZero={0} fmtX={fmtMon} h={200} />
          <Explain>Red shading = the 10Y−2Y spread was below zero (inverted). The danger zone is often when it climbs back above zero.</Explain>
        </div>
      </div>
      <div style={{ ...card, marginTop: 12, borderLeft: `5px solid ${vColor}` }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 900 }}>Curve move:</span>
          <Pill c={vColor} big>{r.label}</Pill>
          <span style={{ fontSize: 12, fontFamily: T.mono, color: T.dim }}>2Y {r.d2 == null ? '—' : `${r.d2 >= 0 ? '+' : ''}${Math.round(r.d2 * 100)}bp`} · 10Y {r.d10 == null ? '—' : `${r.d10 >= 0 ? '+' : ''}${Math.round(r.d10 * 100)}bp`} · spread {r.dSpread == null ? '—' : `${r.dSpread >= 0 ? '+' : ''}${Math.round(r.dSpread * 100)}bp`}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
            {(['month', 'now'] as const).map((w) => <button key={w} onClick={() => setWin(w)} style={{ fontSize: 11.5, padding: '3px 9px', borderRadius: 6, cursor: 'pointer', border: `1px solid ${win === w ? T.accent : T.border2}`, background: win === w ? tint(T.accent, 15) : T.card, color: win === w ? T.accent : T.dim }}>{w === 'month' ? '1 month' : '3 months'}</button>)}
          </span>
        </div>
        <div style={{ fontSize: 14, marginTop: 8, lineHeight: 1.5 }}>{r.text}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, marginTop: 12 }}>
          {moves.map((m) => (
            <div key={m} style={{ padding: 8, borderRadius: 8, background: r.move === m ? tint(vColor, 14) : T.card2, border: `1px solid ${r.move === m ? vColor : T.border}` }}>
              <div style={{ fontSize: 12, fontWeight: 900 }}>{MOVE_LABEL[m]}</div>
              <div style={{ fontSize: 11.5, color: T.dim }}>{MOVE_HELP[m]}</div>
            </div>
          ))}
        </div>
        <Explain>Same steepening, opposite trades: a bull steepener into a healthy economy is risk-on; a bull steepener coming out of an inversion, or a bear steepener driven by real yields, is a warning.</Explain>
      </div>
    </>
  );
}

function Vix({ d }: { d: P }) {
  const v = d.vix;
  const r = v.ratioNow;
  const col = r == null ? T.absent : r >= 1 ? T.down : r >= 0.9 ? T.warn : T.up;
  return (
    <>
      <H2 n={5} hint="What options traders expect for S&P 500 swings over different horizons.">VIX term structure</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 12 }}>
        <div style={card}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><span style={{ fontSize: 13, fontWeight: 900 }}>Curve: 9 days → 6 months</span><Pill c={col}>{r == null ? 'not known' : `VIX ÷ VIX3M = ${r.toFixed(2)}`}</Pill></div>
          <LineChart x={v.points.map((p) => p.label)} sets={[{ name: 'Now', color: col, v: v.points.map((p) => p.now) }, { name: '1 month ago', color: T.faint, v: v.points.map((p) => p.m1), dash: '4 4' }]} h={190} fmtY={(n) => n.toFixed(1)} />
          <Explain>{v.state} Normally the line slopes up (contango): the far future is less certain. When short-term VIX is above longer-term (backwardation), fear is about right now.</Explain>
        </div>
        <div style={card}>
          <div style={{ fontSize: 13, fontWeight: 900 }}>VIX ÷ VIX 3-month, last year</div>
          <LineChart x={v.ratio.d} sets={[{ name: 'Ratio', color: T.accent, v: v.ratio.v }]} h={190} fmtX={fmtMon} />
          <Explain>Above 1.0 = stress. Spikes above 1 have often marked short-term lows in stocks once they reverse; staying above 1 means the stress is not over.</Explain>
        </div>
      </div>
    </>
  );
}

function Playbook({ d }: { d: P }) {
  const [p, setP] = useState<Phase>(d.cycle.phase || 'mid');
  const g = d.playbook.phases.find((x) => x.phase === p)!;
  const col = PHASE_COLOR[p];
  const subOrder = Object.entries(d.sub.scores).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return (
    <>
      <H2 n={6} hint="Rough historical averages (US, since 1945). Not a forecast.">Cycle playbook</H2>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {d.playbook.phases.map((x) => <button key={x.phase} onClick={() => setP(x.phase)} style={{ fontSize: 13, fontWeight: 900, padding: '6px 14px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${p === x.phase ? PHASE_COLOR[x.phase] : T.border2}`, background: p === x.phase ? tint(PHASE_COLOR[x.phase], 16) : T.card, color: p === x.phase ? PHASE_COLOR[x.phase] : T.dim }}>{PHASE_LABEL[x.phase]}{d.cycle.phase === x.phase ? ' · now' : ''}</button>)}
      </div>
      <div style={{ ...card, borderTop: `4px solid ${col}` }}>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13 }}>
          <span>Typical length <b>{g.duration}</b></span><span>S&amp;P 500 <b>{g.spx}</b></span>
        </div>
        <div style={{ fontSize: 13.5, color: T.dim, marginTop: 6 }}>{g.feel}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 12 }}>
          <div><div style={{ fontSize: 12, fontWeight: 900, color: T.up }}>WHAT USUALLY WORKS</div><ul style={{ margin: '6px 0 0 18px', fontSize: 13, lineHeight: 1.55 }}>{g.buy.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><div style={{ fontSize: 12, fontWeight: 900, color: T.down }}>WHAT TO AVOID</div><ul style={{ margin: '6px 0 0 18px', fontSize: 13, lineHeight: 1.55 }}>{g.avoid.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, fontSize: 12 }}>
          <span style={{ color: T.faint }}>Overweight:</span>{g.sectorsOver.map((s) => <Pill key={s} c={T.up}>{s}</Pill>)}
          <span style={{ color: T.faint, marginLeft: 8 }}>Underweight:</span>{g.sectorsUnder.map((s) => <Pill key={s} c={T.down}>{s}</Pill>)}
        </div>
        <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: T.card2, fontSize: 12.5 }}>💡 {g.lesson}</div>
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 900, margin: '16px 0 8px' }}>Late-cycle sub-regimes {d.sub.active ? <Pill c={T.warn}>live: {SUB_LABEL[d.sub.sub]}</Pill> : <span style={{ fontSize: 12, color: T.faint, fontWeight: 400 }}>(not active — the cycle is not late and markets are not cautious; scores shown for reference)</span>}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 10 }}>
        {subOrder.map((k) => {
          const s = d.playbook.subs.find((x) => x.sub === k)!;
          const on = d.sub.sub === k;
          return (
            <div key={k} style={{ ...card, border: `1px solid ${on ? T.warn : T.border}`, background: on ? tint(T.warn, 7) : T.card }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b style={{ fontSize: 13 }}>{SUB_LABEL[k as keyof typeof SUB_LABEL]}</b><span style={{ fontFamily: T.mono, fontSize: 12, color: on ? T.warn : T.faint }}>{d.sub.scores[k as keyof typeof d.sub.scores]}</span></div>
              <div style={{ fontSize: 12, color: T.dim, marginTop: 4 }}><b>Looks like:</b> {s.signature}. <b>Markets:</b> {s.behaviour}. <b>Risk:</b> {s.risk}.</div>
              <div style={{ fontSize: 12, marginTop: 6 }}><span style={{ color: T.up, fontWeight: 900 }}>Trade:</span> {s.trade.join(' · ')}</div>
              <div style={{ fontSize: 12 }}><span style={{ color: T.down, fontWeight: 900 }}>Avoid:</span> {s.avoid.join(' · ')}</div>
              {d.sub.reasons[k as keyof typeof d.sub.reasons].length ? <div style={{ fontSize: 11, color: T.faint, marginTop: 6 }}>Live evidence: {d.sub.reasons[k as keyof typeof d.sub.reasons].join('; ')}</div> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

function CheckRow({ c, mine, onToggle }: { c: Check; mine?: boolean; onToggle?: () => void }) {
  const state = c.state === 'your check' ? (mine ? 'met' : 'your check') : c.state;
  const col = CHECK_TONE[state as Check['state']];
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 0', borderTop: `1px solid ${T.border}` }}>
      {c.state === 'your check' ? <input type="checkbox" checked={!!mine} onChange={onToggle} style={{ marginTop: 3 }} aria-label={c.label} /> : <span style={{ color: col, fontWeight: 900, width: 14 }}>{state === 'met' ? '✓' : state === 'not met' ? '✗' : '?'}</span>}
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 12.5, fontWeight: 800 }}>{c.label} <span style={{ fontSize: 10.5, color: col, fontWeight: 900, marginLeft: 4 }}>{state === 'your check' ? 'YOUR CHECK' : state.toUpperCase()}</span></div>
        <div style={{ fontSize: 11.5, color: T.dim }}>{c.value} <span style={{ color: T.faint }}>· {c.source}</span></div>
      </div>
    </div>
  );
}

function useMyChecks() {
  const [m, setM] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setM(JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}')); } catch { /* none */ } }, []);
  const toggle = (k: string) => setM((x) => { const n = { ...x, [k]: !x[k] }; try { localStorage.setItem(CHECKS_KEY, JSON.stringify(n)); } catch { /* full */ } return n; });
  return { m, toggle };
}

function Triggers({ d }: { d: P }) {
  const { m, toggle } = useMyChecks();
  const a = d.triggers.a, b = d.triggers.b, av = d.triggers.avoid;
  const aMet = a.filter((x) => x.state === 'met').length;
  const bMet = b.filter((x) => x.state === 'met' || (x.state === 'your check' && m[x.key])).length;
  return (
    <>
      <H2 n={7} hint="Hard conditions before sizing up. Live checks fill themselves; company checks are yours (saved in this browser).">Entry triggers</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 12 }}>
        <div style={{ ...card, borderTop: `4px solid ${TYPE_TONE.A}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Type A · liquidity themes</b><Pill c={aMet === 4 ? T.up : T.down}>{aMet}/4 — needs ALL 4</Pill></div>
          {a.map((x) => <CheckRow key={x.key} c={x} />)}
          <Explain>If one breaks, cut the size at once.</Explain>
        </div>
        <div style={{ ...card, borderTop: `4px solid ${TYPE_TONE.B}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Type B · capex / scarcity themes</b><Pill c={bMet >= 3 ? T.up : T.warn}>{bMet}/4 — needs 3</Pill></div>
          {b.map((x) => <CheckRow key={x.key} c={x} mine={m[x.key]} onToggle={() => toggle(x.key)} />)}
          <Explain>These can work even when the macro is getting worse — if the orders are real.</Explain>
        </div>
        <div style={{ ...card, borderTop: `4px solid ${av.inZone ? T.down : T.flat}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Avoid zone</b><Pill c={av.inZone ? T.down : T.up}>{av.inZone ? 'ON' : 'off'} · {av.hits}/4{av.known < 4 ? ` (${4 - av.known} not known)` : ''}</Pill></div>
          {av.checks.map((x) => <CheckRow key={x.key} c={x} />)}
          <Explain>3 or more = do not size aggressively. This is the rolling-slowdown signature.</Explain>
        </div>
      </div>
    </>
  );
}

function Themes({ d }: { d: P }) {
  const [type, setType] = useState<'all' | 'A' | 'B' | 'C'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const order: Record<string, number> = { GO: 0, SELECTIVE: 1, WAIT: 2, AVOID: 3 };
  const list = d.themes.filter((t) => type === 'all' || t.type === type).sort((a, b) => order[a.read.status] - order[b.read.status] || a.name.localeCompare(b.name));
  const counts = d.themes.reduce<Record<string, number>>((a, t) => { a[t.read.status] = (a[t.read.status] || 0) + 1; return a; }, {});
  return (
    <>
      <H2 n={8} hint="Status is worked out from today's phase, the triggers above and the risk tilt.">Theme types &amp; the 25 themes</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10 }}>
        {(['A', 'B', 'C'] as const).map((k) => (
          <button key={k} onClick={() => setType(type === k ? 'all' : k)} style={{ ...card, textAlign: 'left', cursor: 'pointer', color: T.text, borderTop: `4px solid ${TYPE_TONE[k]}`, outline: type === k ? `2px solid ${TYPE_TONE[k]}` : 'none' }}>
            <div style={{ fontWeight: 900, color: TYPE_TONE[k] }}>{d.playbook.types[k].name}</div>
            <div style={{ fontSize: 12, color: T.dim, marginTop: 4 }}>{d.playbook.types[k].why}</div>
            <div style={{ fontSize: 12, marginTop: 4 }}><b>Needs:</b> {d.playbook.types[k].needs}</div>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '10px 0', flexWrap: 'wrap', fontSize: 12 }}>
        {(['GO', 'SELECTIVE', 'WAIT', 'AVOID'] as const).map((s) => <span key={s} title={STATUS_HELP[s]}><Pill c={STATUS_TONE[s]}>{s} {counts[s] || 0}</Pill></span>)}
        <span style={{ color: T.faint }}>{type === 'all' ? 'Click a type card to filter.' : `Showing Type ${type} only.`}</span>
      </div>
      <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ textAlign: 'left', color: T.faint, fontSize: 11 }}>{['Theme', 'Type', 'Status', 'Best in', 'Avoid in', 'Why'].map((h) => <th key={h} style={{ padding: '8px 10px', borderBottom: `1px solid ${T.border}` }}>{h}</th>)}</tr></thead>
          <tbody>
            {list.map((t) => (
              <React.Fragment key={t.id}>
                <tr onClick={() => setOpen(open === t.id ? null : t.id)} style={{ cursor: 'pointer', borderBottom: `1px solid ${T.border}`, background: open === t.id ? T.card2 : undefined }}>
                  <td style={{ padding: '7px 10px', fontWeight: 800 }}>{open === t.id ? '▾' : '▸'} {t.name}</td>
                  <td style={{ padding: '7px 10px' }}><Pill c={TYPE_TONE[t.type]}>{t.type}</Pill></td>
                  <td style={{ padding: '7px 10px' }}><Pill c={STATUS_TONE[t.read.status]} title={STATUS_HELP[t.read.status]}>{t.read.status}</Pill></td>
                  <td style={{ padding: '7px 10px', color: T.dim }}>{t.best.map((p) => PHASE_LABEL[p as Phase].split(' ')[0]).join(', ')}</td>
                  <td style={{ padding: '7px 10px', color: T.dim }}>{t.avoidIn.length ? t.avoidIn.map((p) => PHASE_LABEL[p as Phase].split(' ')[0]).join(', ') : '—'}</td>
                  <td style={{ padding: '7px 10px', color: T.dim }}>{t.read.reasons.join('; ')}</td>
                </tr>
                {open === t.id ? (
                  <tr><td colSpan={6} style={{ padding: '8px 14px 12px', background: T.card2 }}>
                    <div style={{ fontSize: 12.5, marginBottom: 6 }}>{t.note}</div>
                    <div style={{ fontSize: 11.5, color: T.faint, marginBottom: 4 }}>Example names (market cap from the stock-screener snapshot; small and mid caps first, large caps for reference only):</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {t.examples.map((e) => (
                        <span key={e.mkt + e.t} title={e.name || ''} style={{ fontSize: 12, padding: '3px 8px', borderRadius: 6, border: `1px solid ${e.size === 'small/mid' ? tint(T.up, 50) : T.border}`, opacity: e.size === 'large' ? 0.6 : 1 }}>
                          <b>{e.t}</b> <span style={{ color: T.faint }}>{e.mkt === 'IN' ? '🇮🇳' : '🇺🇸'} {e.cap == null ? 'cap not known' : e.mkt === 'US' ? `$${(e.cap / 1000).toFixed(1)}B` : `₹${Math.round(e.cap).toLocaleString('en-IN')} Cr`} · {e.size}</span>
                        </span>
                      ))}
                    </div>
                  </td></tr>
                ) : null}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Sizing({ d }: { d: P }) {
  const [id, setId] = useState(d.themes[0]?.id || '');
  const [conv, setConv] = useState(6);
  const th = d.themes.find((t) => t.id === id);
  const s = th ? sizeFor(th.read.alignment, d.cycle.confidence, d.tilt.tilt, conv) : null;
  const bands: Array<[string, string]> = [['High conviction, aligned', '8–12%'], ['Medium, partial alignment', '4–6%'], ['Low / mixed, tactical', '1–3%'], ['Misaligned', '0%']];
  return (
    <>
      <H2 n={9} hint="Size by the regime, not by the story.">Regime-weighted sizing</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12 }}>
        <div style={card}>
          <label style={{ fontSize: 12, color: T.faint }}>Theme</label>
          <select value={id} onChange={(e) => setId(e.target.value)} style={{ width: '100%', marginTop: 4, padding: 6, borderRadius: 6, background: T.card2, color: T.text, border: `1px solid ${T.border2}` }}>
            {d.themes.map((t) => <option key={t.id} value={t.id}>{t.name} · Type {t.type} · {t.read.status}</option>)}
          </select>
          <label style={{ fontSize: 12, color: T.faint, display: 'block', marginTop: 12 }}>Your conviction: <b style={{ color: T.text }}>{conv}/10</b></label>
          <input type="range" min={1} max={10} value={conv} onChange={(e) => setConv(+e.target.value)} style={{ width: '100%' }} aria-label="Conviction" />
          {s ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 34, fontWeight: 900, fontFamily: T.mono, color: s.pct === 0 ? T.down : T.up }}>{s.pct}%</div>
              <div style={{ height: 10, borderRadius: 5, background: T.card2, position: 'relative', marginTop: 4 }}>
                <div style={{ position: 'absolute', left: `${(s.band[0] / 12) * 100}%`, width: `${((s.band[1] - s.band[0]) / 12) * 100}%`, top: 0, bottom: 0, background: tint(T.up, 40), borderRadius: 5 }} />
                <div style={{ position: 'absolute', left: `calc(${(s.pct / 12) * 100}% - 2px)`, width: 4, top: -3, bottom: -3, background: T.text, borderRadius: 2 }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: T.faint }}><span>0%</span><span>12%</span></div>
              <div style={{ fontSize: 12.5, color: T.dim, marginTop: 8 }}>{s.text}</div>
            </div>
          ) : null}
        </div>
        <div style={card}>
          <div style={{ fontSize: 13, fontWeight: 900 }}>The sizing table</div>
          <table style={{ width: '100%', fontSize: 12.5, marginTop: 6, borderCollapse: 'collapse' }}>
            <tbody>{bands.map(([k, v]) => <tr key={k} style={{ borderTop: `1px solid ${T.border}`, background: s?.tier === k ? tint(T.accent, 12) : undefined }}><td style={{ padding: '6px 4px' }}>{k}</td><td style={{ padding: '6px 4px', fontFamily: T.mono, fontWeight: 900 }}>{v}</td></tr>)}</tbody>
          </table>
          <Explain>Alignment comes from the theme status above (GO = aligned, SELECTIVE = partial, WAIT / AVOID = misaligned). High needs a regime confidence of 55+. A cautious market tilt cuts the band by a quarter, a defensive one by half. Today: confidence {d.cycle.confidence}, tilt {TILT_LABEL[d.tilt.tilt].toLowerCase()}.</Explain>
        </div>
      </div>
    </>
  );
}

function Rules({ d }: { d: P }) {
  return (
    <>
      <H2 n={10}>Golden rules</H2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 }}>
        {d.playbook.rules.map((r) => (
          <div key={r.n} style={card}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}><span style={{ fontFamily: T.mono, fontWeight: 900, color: T.accent }}>{String(r.n).padStart(2, '0')}</span><b style={{ fontSize: 13 }}>{r.title}</b></div>
            <div style={{ fontSize: 12.5, color: T.dim, marginTop: 4 }}>{r.text}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function Sources({ d }: { d: P }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <H2 n={11} hint="Every input, where it comes from and how fresh it is.">Data sources</H2>
      <button onClick={() => setOpen(!open)} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 6, border: `1px solid ${T.border2}`, background: T.card, color: T.text, cursor: 'pointer' }}>{open ? 'Hide' : 'Show'} the {d.sources.length} sources</button>
      {open ? (
        <div style={{ ...card, marginTop: 8, padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead><tr style={{ color: T.faint, textAlign: 'left' }}>{['Series', 'What', 'From', 'Latest'].map((h) => <th key={h} style={{ padding: '6px 10px' }}>{h}</th>)}</tr></thead>
            <tbody>{d.sources.map((s) => <tr key={s.from + s.id} style={{ borderTop: `1px solid ${T.border}` }}><td style={{ padding: '5px 10px', fontFamily: T.mono }}>{s.id}</td><td style={{ padding: '5px 10px' }}>{s.label}</td><td style={{ padding: '5px 10px' }}>{s.from}</td><td style={{ padding: '5px 10px', color: s.asOf ? T.text : T.down }}>{s.asOf ? fmtD(s.asOf) : 'not known'}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
      <div style={{ fontSize: 11.5, color: T.faint, marginTop: 10 }}>FRED data is refreshed every 6 hours, market data every 30 minutes. Nothing on this page is a buy or sell signal.</div>
    </>
  );
}
