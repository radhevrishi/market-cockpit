'use client';
// zzz1310a — Company Lab forensic score: the table badge and the card's 🔍 Forensic tab (lib/company-lab/forensic.ts).
import { R, tint } from '@/components/special-situations/radar-tokens';
import { FAMILY_LABEL, type FFamily, type ForensicReport } from '@/lib/company-lab/forensic';

export const FORENSIC_C: Record<string, string> = { CLEAN: R.green, WATCH: R.cyan, CONCERN: R.amber, 'RED FLAG': R.red, 'NOT ENOUGH DATA': R.faint };
const ST = { pass: { c: R.green, m: '✓', t: 'PASS' }, warn: { c: R.amber, m: '⚠', t: 'WARN' }, fail: { c: R.red, m: '✗', t: 'FAIL' }, unknown: { c: R.faint, m: '?', t: 'NOT KNOWN' } } as const;

export function ForensicBadge({ f, big }: { f: ForensicReport | undefined; big?: boolean }) {
  if (!f) return <span style={{ color: R.faint }} title="No forensic read on this card yet — press Refresh">—</span>;
  const c = FORENSIC_C[f.grade];
  const tip = [`Forensic ${f.score ?? '—'} · ${f.grade} · ${f.known} of ${f.total} checks known`, ...f.reasons, ...f.notes].join('\n');
  if (f.score == null) return <span title={tip} style={{ color: R.faint, fontSize: 12 }}>not enough data</span>;
  return <span title={tip} style={{ fontWeight: 900, fontSize: big ? 15 : 13.5, color: c, whiteSpace: 'nowrap' }}>{f.score} <span style={{ fontSize: big ? 12 : 11, padding: '0 5px', borderRadius: 5, border: `1px solid ${c}` }}>{f.grade}</span></span>;
}

const ORDER: FFamily[] = ['cash', 'wc', 'manip', 'income', 'capital', 'debt', 'owners', 'distress'];

export function ForensicPanel({ f }: { f: ForensicReport | undefined }) {
  if (!f) return <div style={{ fontSize: 13, color: R.faint }}>No forensic read on this card yet — press 🔄 Refresh to read it again.</div>;
  const c = FORENSIC_C[f.grade];
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ border: `1px solid ${tint(c, 55)}`, borderRadius: 8, padding: '8px 12px', background: tint(c, 6), display: 'grid', gap: 4 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 14 }}>Forensic score</b>
          <ForensicBadge f={f} big />
          <span style={{ fontSize: 12.5, color: R.dim }}>{f.known} of {f.total} checks could be worked out{f.lender ? ' · lender' : ''}</span>
          <span style={{ fontSize: 12, color: R.faint }}>100 = clean · CLEAN 75+ · WATCH 60–74 · CONCERN 40–59 · RED FLAG under 40</span>
        </div>
        {f.reasons.length ? <div style={{ fontSize: 13, lineHeight: 1.5 }}>{f.reasons.map((r) => <div key={r}>{r}</div>)}</div> : null}
        {f.notes.map((n) => <div key={n} style={{ fontSize: 12.5, color: R.amber }}>ⓘ {n}</div>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 10 }}>
        {ORDER.map((fam) => {
          const cs = f.checks.filter((x) => x.family === fam);
          if (!cs.length) return null;
          return (
            <div key={fam} style={{ border: `1px solid ${f.severe.includes(fam) ? R.red : R.border}`, borderRadius: 8, padding: '6px 10px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 900, letterSpacing: '0.5px', color: f.severe.includes(fam) ? R.red : R.faint, marginBottom: 4 }}>{FAMILY_LABEL[fam].toUpperCase()}{f.severe.includes(fam) ? ' · SERIOUS' : ''}</div>
              {cs.map((x) => (
                <div key={x.id} title={x.why} style={{ fontSize: 13, lineHeight: 1.45, padding: '2px 0', opacity: x.avail ? 1 : 0.7 }}>
                  <span style={{ color: ST[x.state].c, fontWeight: 900 }}>{ST[x.state].m} {ST[x.state].t}</span> <b>{x.label}</b>
                  <div style={{ color: R.dim, fontSize: 12.5 }}>{x.value}{!x.avail ? ' (left out of the coverage count)' : ''}</div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {f.beneish && (
        <div style={{ fontSize: 12.5, color: R.dim, lineHeight: 1.5 }}>
          <b style={{ color: R.text }}>Beneish inputs ({f.beneish.years}):</b>{' '}
          {Object.entries(f.beneish.idx).map(([k, v]) => <span key={k} style={{ marginRight: 10 }}>{k} {v == null ? <span style={{ color: R.faint }}>not known</span> : v}</span>)}
          <span style={{ color: R.faint }}> · 1.0 = no change. DSRI receivables, GMI gross margin, AQI asset quality, SGI sales growth, DEPI depreciation, SGAI overheads, LVGI leverage, TATA accruals.</span>
        </div>
      )}
      <div style={{ border: `1px dashed ${R.border}`, borderRadius: 8, padding: '6px 10px' }}>
        <div style={{ fontSize: 11.5, fontWeight: 900, letterSpacing: '0.5px', color: R.faint, marginBottom: 4 }}>A FORENSIC ANALYST WOULD STILL CHECK BY HAND (NOT KNOWN — NOT IN OUR DATA)</div>
        {f.byHand.map((b) => <div key={b.label} style={{ fontSize: 13 }}><span style={{ color: R.faint, fontWeight: 900 }}>?</span> <b>{b.label}</b> <span style={{ color: R.dim }}>— {b.why}</span></div>)}
      </div>
    </div>
  );
}
