'use client';
// zzz1450 — one line: does every India company with results have a card? The ones that do not are named with the reason (job india-coverage).
import { useQuery } from '@tanstack/react-query';

interface Row { t: string; n?: string | null; quarter?: string; day: string | null; why: string }
interface Coverage { at: string; quarter: string | null; expected: number; shown: number; waiting: Row[]; small: Row[] }
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'day not known');

export default function IndiaCoverageLine() {
  const { data } = useQuery<Coverage | null>({
    queryKey: ['india-coverage'], staleTime: 10 * 60_000,
    queryFn: async () => { const r = await fetch('/api/v1/earnings/coverage?summary=1'); const j = r.ok ? await r.json() : null; return j?.expected ? j : null; },
  });
  if (!data) return null;
  const open = data.waiting.length, checked = new Date(data.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const list = (rows: Row[]) => rows.map((r) => (
    <li key={`${r.t}${r.quarter || ''}`} style={{ overflowWrap: 'anywhere' }}><strong>{r.n || r.t}</strong>{r.n ? ` (${r.t})` : ''} · {day(r.day)} · {r.why}</li>
  ));
  return (
    <details className="mc-no-print" style={{ fontSize: 13, color: open ? 'var(--mc-warn)' : 'var(--mc-text-3)', lineHeight: 1.6, minWidth: 0, margin: '0 0 10px' }}>
      <summary style={{ cursor: 'pointer' }}>
        {open
          ? <>⚠ {data.shown.toLocaleString('en-IN')} of {data.expected.toLocaleString('en-IN')} India companies with results have a card, {open} still missing</>
          : <>✓ All {data.expected.toLocaleString('en-IN')} India companies with results out have a card</>}
        {data.quarter ? ` (${data.quarter})` : ''} · checked {checked}
      </summary>
      {open > 0 && <ul style={{ margin: '4px 0 8px', paddingLeft: 18, maxHeight: 260, overflowY: 'auto' }}>{list(data.waiting)}</ul>}
      {data.small.length > 0 && (
        <div style={{ color: 'var(--mc-text-3)' }}>
          Not in the count above: {data.small.length} small or late {data.small.length === 1 ? 'company' : 'companies'} on the results calendar without figures for this quarter. Asked again automatically.
          <ul style={{ margin: '4px 0 8px', paddingLeft: 18, maxHeight: 260, overflowY: 'auto' }}>{list(data.small)}</ul>
        </div>
      )}
    </details>
  );
}
