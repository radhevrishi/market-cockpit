'use client';
export const BENCH_BATCH = 32;

// Limit mounted rows, never the data used for filtering, ranking or exports.
export function BenchMore({ total, limit, onChange }: { total: number; limit: number; onChange: (limit: number) => void }) {
  if (total <= BENCH_BATCH) return null;
  const remaining = Math.max(0, total - limit);
  return <button type="button" onClick={() => onChange(remaining ? limit + BENCH_BATCH : BENCH_BATCH)}
    style={{ display: 'block', margin: '12px auto', minHeight: 44, padding: '6px 12px', border: '1px solid var(--mc-border-2)', borderRadius: 8 }}>
    Showing {Math.min(limit, total)} of {total} · {remaining ? 'Show ' + Math.min(BENCH_BATCH, remaining) + ' more' : 'Show fewer'}
  </button>;
}
