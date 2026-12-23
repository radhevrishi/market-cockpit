'use client';
// zzz1419 — the forensic score as a chip and as a short list of its warnings (lib/forensic-risk.ts).
import { FR_COLOR, FR_WORD, forensicTip, unreadLine, type ForensicRead } from '@/lib/forensic-risk';

export function ForensicChip({ f, label, words = true }: { f: ForensicRead; label?: string; words?: boolean }) {
  const lab = label ? <b>{label} </b> : null;
  if (f.score == null) return <span title={f.note} style={{ whiteSpace: 'nowrap' }}>{lab}<span style={{ opacity: 0.75, fontSize: '0.92em' }}>{label ? `not scored: ${f.why}` : f.why}</span></span>;
  return (
    <span title={forensicTip(f)} style={{ whiteSpace: 'nowrap' }}>{lab}
      <span style={{ display: 'inline-block', minWidth: 24, textAlign: 'center', padding: '1px 6px', borderRadius: 4, fontWeight: 800, color: '#fff', background: FR_COLOR[f.band!] }}>{f.score}</span>
      {words && <span style={{ marginLeft: 5, fontWeight: 700 }}>{FR_WORD[f.band!]}</span>}
      {words && f.later && <span data-testid="forensic-later" style={{ marginLeft: 5, fontWeight: 700, color: FR_COLOR[f.later.band] }}>→ {f.later.score} with {f.later.at}</span>}
      {words && f.partial && <span data-testid="forensic-partial" style={{ marginLeft: 5, opacity: 0.8 }}>({f.checked?.replace('/', ' of ')} checks)</span>}
    </span>
  );
}

export function ForensicPanel({ f, style }: { f: ForensicRead; style?: React.CSSProperties }) {
  return (
    <div data-testid="forensic-panel" style={{ fontSize: 12.5, lineHeight: 1.5, ...style }}>
      <div>{f.score == null ? <b>🛡 Forensic score </b> : <ForensicChip f={f} label="🛡 Forensic score" />} <span>{f.note}</span></div>
      {f.later && <div data-testid="forensic-later-line" style={{ marginTop: 3, fontWeight: 700 }}>{f.later.text}</div>}
      {f.warnings.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
        {f.warnings.map((w) => <li key={w.id}>{w.text} <span style={{ opacity: 0.7 }}>(−{w.points})</span></li>)}
      </ul>}
      {f.notes.length > 0 && <div data-testid="forensic-notes" style={{ marginTop: 3 }}><b>Also look at</b> (no points off): {f.notes.join(' · ')}</div>}
      {f.score != null && <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 2 }}>100 = no warning sign of bankruptcy. Yearly accounts{f.at ? ` to ${f.at}` : ''}, {f.checked?.replace('/', ' of ')} checks known.{unreadLine(f)} It cannot see fraud hidden in clean-looking accounts.</div>}
    </div>
  );
}
