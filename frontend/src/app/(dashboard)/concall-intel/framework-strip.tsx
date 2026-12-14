'use client';
// zzz1375 — the owner's three frameworks on every Transformation Radar card (lib/transformation-framework):
// the 10-stage inflection ladder, the Story → Evidence checklist total with its action band, and how many of the
// 15 transformation patterns are under way at once — plus the validation line (revenue growth · margin · cash
// conversion · incremental ROIC · valuation). Additive: the card's tier, checks and ranking are unchanged.
import type { TransformScreenEntry } from './types';
import { TF, TFM } from './constants';
import { EVIDENCE_BANDS, EVIDENCE_CHECKLIST, LADDER, PATTERN_BY_KEY, frameworkOf } from '@/lib/transformation-framework';

const RS = { label: 11.5, small: 12.5 } as const;
const VCOL: Record<string, string> = { PASS: '#10B981', FAIL: '#EF4444', UNKNOWN: '#94A3B8' };

export function FrameworkStrip({ e }: { e: TransformScreenEntry }) {
  const f = frameworkOf(e as any);
  const band = EVIDENCE_BANDS[f.evidence.shown];
  const raw = EVIDENCE_BANDS[f.evidence.band];
  const st = f.stage;
  return (
    <div data-testid="radar-framework" style={{ marginTop: 14, border: `1px solid ${TF.border}`, borderRadius: 10, padding: '11px 14px', background: TF.card2, display: 'grid', gap: 10 }}>
      <div style={{ fontSize: RS.label, fontWeight: 900, letterSpacing: '0.6px', color: TF.dim }}>YOUR FRAMEWORK READ</div>

      {/* 1 — the ladder */}
      <div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: RS.small, color: TF.text2 }}>
          <b style={{ color: TF.text, fontSize: 14 }}>Stage {st.stage}/10 · {st.name}</b>
          {st.sweet ? <span style={{ fontWeight: 900, color: '#10B981' }}>✅ sweet spot (3–7)</span> : <span style={{ color: TF.dim }}>{st.stage < 3 ? 'before the sweet spot' : 'past the sweet spot'}</span>}
          <span>· {st.phase} · risk <b>{st.risk.toLowerCase()}</b> · reward <b>{st.reward.toLowerCase()}</b></span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(11, minmax(0, 1fr))', gap: 2, marginTop: 6 }} aria-label={`Inflection ladder: stage ${st.stage} of 10`}>
          {LADDER.map((l) => {
            const reached = l.stage <= st.stage;
            const sweet = l.stage >= 3 && l.stage <= 7;
            return (
              <div key={l.stage} title={`Stage ${l.stage} · ${l.name}: ${l.what}${sweet ? ' (sweet spot)' : ''}`}
                style={{ height: 8, borderRadius: 3, background: reached ? (sweet ? '#10B981' : l.stage < 3 ? '#F59E0B' : '#0EA5E9') : 'transparent',
                  border: `1px solid ${sweet ? 'color-mix(in srgb, #10B981 55%, transparent)' : TF.border}`, outline: l.stage === st.stage ? `2px solid ${TF.text}` : 'none' }} />
            );
          })}
        </div>
        <div style={{ fontSize: RS.label, color: TF.muted, marginTop: 4 }}>{st.note} <span style={{ color: TF.dim }}>Stage is read from the strongest proof in the document.</span></div>
      </div>

      {/* 2 — Story → Evidence */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '0 0 auto', textAlign: 'center', minWidth: 74, border: `1px solid ${band.color}`, borderRadius: 8, padding: '5px 8px', background: `color-mix(in srgb, ${band.color} 12%, transparent)` }}
          title={`Story → Evidence: ${f.evidence.total} of the 11 checklist items have realised proof in management's own words. Highest item reached: ${f.evidence.peak}/11${f.evidence.peakLabel ? ` (${f.evidence.peakLabel})` : ''}.\n\n${EVIDENCE_CHECKLIST.map((c, i) => `${i + 1}. ${c}`).join('\n')}`}>
          <div style={{ fontSize: 20, fontWeight: 900, color: band.color, ...TFM }}>{f.evidence.total}<span style={{ fontSize: 12, color: TF.dim }}>/11</span></div>
          <div style={{ fontSize: 10.5, color: TF.dim, fontWeight: 800 }}>EVIDENCE</div>
        </div>
        <div style={{ flex: '1 1 240px', fontSize: RS.small, color: TF.text2, lineHeight: 1.5 }}>
          <div><b style={{ color: band.color }}>{band.meaning}</b> · <span style={{ color: TF.text }}>framework action: <b>{band.action}</b></span></div>
          <div style={{ color: TF.muted }}>Highest proof: {f.evidence.peak}/11{f.evidence.peakLabel ? ` — ${f.evidence.peakLabel}` : ''}.{f.evidence.heldBack ? ` Held back from “${raw.action}” (${raw.range}): ${f.evidence.heldBack}.` : ''}</div>
        </div>
      </div>

      {/* 3 — the 15 patterns at once */}
      <div style={{ fontSize: RS.small, color: TF.text2, lineHeight: 1.5 }}>
        <b style={{ color: f.simultaneous.band === 'MULTI' ? '#10B981' : f.simultaneous.band === 'TWO' ? '#EAB308' : TF.muted }}>
          {f.simultaneous.band === 'MULTI' ? '🔥 ' : ''}{f.simultaneous.word}
        </b>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
          {f.simultaneous.keys.map((k) => {
            const m = PATTERN_BY_KEY[k];
            const hits = e.patterns.find((p) => p.key === k)?.hits ?? 0;
            return m ? (
              <span key={k} title={`#${m.n} ${m.name}\nEarly signal: ${m.signal}\nEarnings driver: ${m.driver}\nHistorical case: ${m.example} (a business case, not a return backtest)\nMentions in this document: ${hits}`}
                style={{ fontSize: RS.label, fontWeight: 800, borderRadius: 6, padding: '2px 7px', border: '1px solid color-mix(in srgb, #10B981 45%, transparent)', color: TF.text }}>
                {String(m.n).padStart(2, '0')} {m.name} <span style={{ color: TF.dim }}>×{hits}</span>
              </span>
            ) : null;
          })}
          {f.simultaneous.passing.length > 0 && (
            <span style={{ fontSize: RS.label, color: TF.dim }} title="Mentioned once only — not counted as a change under way">
              single mentions: {f.simultaneous.passing.map((k) => PATTERN_BY_KEY[k]?.name || k).join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* validation */}
      <div style={{ fontSize: RS.small, color: TF.text2 }}>
        <b>Validation {f.validation.pass}/{f.validation.known || 0}</b>{f.validation.known < 5 ? <span style={{ color: TF.dim }}> ({5 - f.validation.known} not known)</span> : null}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
          {f.validation.checks.map((c) => (
            <span key={c.key} title={c.text} style={{ fontSize: RS.label, borderRadius: 6, padding: '2px 7px', border: `1px solid color-mix(in srgb, ${VCOL[c.result]} 50%, transparent)`, color: TF.text2 }}>
              <b style={{ color: VCOL[c.result] }}>{c.result === 'PASS' ? '✓' : c.result === 'FAIL' ? '✗' : '?'}</b> {c.label}: {c.text}
            </span>
          ))}
        </div>
      </div>
      <div style={{ fontSize: RS.label, color: TF.dim }}>Framework read of one document plus the screener figures. Research guide, not a buy call — confirm each point in the filing.</div>
    </div>
  );
}
