'use client';
// zzz865 — every confirmed raise re-checked against 13 assertions, the bucket sum re-derived from the events. A failure is listed, never hidden.
import React from 'react';
import { R } from './gu-tokens';
import { GuFold } from './GuPanel';
import type { ScopedAudit } from '@/lib/guidance-trend-scope';

const th: React.CSSProperties = { padding: '4px 6px', textAlign: 'left', color: R.dim, fontSize: 11, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '5px 6px', verticalAlign: 'top', borderTop: `1px solid ${R.border}`, fontSize: 12 };

export function GuUpgradeAudit({ audit }: { audit?: ScopedAudit | null }) {
  if (!audit) return null;
  const rec = audit.reconciliation;
  const failed=audit.totalFailed??audit.failed.length;
  const allPass = failed === 0;
  return (
    <GuFold title="Raise audit: 13 checks on every confirmed raise" count={audit.checked} accent={allPass ? R.green : R.amber} defaultOpen={!allPass}>
      <div style={{ display: 'grid', gap: 8, fontSize: 12.5 }}>
        {audit.totalFailed!=null&&<div style={{color:R.dim}}>System audit across all stocks. Only rows matching your trend filter appear below.</div>}
        <div><b>{audit.passed} of {audit.checked}</b> confirmed raises pass all {audit.assertions.length} checks{allPass ? '.' :  `. ${failed} failed at least one check.${audit.totalFailed!=null?' '+audit.failed.length+' match your filter.':''}`}</div>
        <div style={{ color: R.dim }}>Checks: {audit.assertions.join(' · ')}.</div>
        <div>
          Reconciliation: {Object.entries(rec.buckets).map(([k, n]) => `${k} ${n}`).join(' + ')} = <b>{rec.sum}</b>
          {rec.processed != null && <> · processed {rec.processed} · <b style={{ color: rec.holds ? R.green : R.red }}>{rec.holds ? 'adds up exactly' : 'DOES NOT ADD UP'}</b></>}
        </div>
        {audit.failed.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Company</th><th style={th}>Market</th><th style={th}>Checks that failed</th></tr></thead>
              <tbody>{audit.failed.map((f) => <tr key={f.id}><td style={td}>{f.company}{f.ticker ? ` · ${f.ticker}` : ''}</td><td style={td}>{f.market}</td><td style={{ ...td, color: R.red }}>{f.failures.join(', ')}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </GuFold>
  );
}
