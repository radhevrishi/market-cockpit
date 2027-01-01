'use client';
import { useEffect, useState } from 'react';
import { visibleUpdates } from '@/lib/visible-updates';
import { decisionJobs } from '@/lib/decision-jobs';
const stamp = (t: string | null) =>
  t
    ? new Date(t).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export default function UpdateStatus({ scope }: { scope: 'IN' | 'US' | 'BOTH' }) {
  const [rows, setRows] = useState<ReturnType<typeof decisionJobs>>([]);
  const [error, setError] = useState(false);
  const [scheduler, setScheduler] = useState(false);
  useEffect(() => {
    setRows([]);
    setError(false);
    // Fetch only after the investor opens the timing details.
    return visibleUpdates(async (signal) => {
      try {
        const r = await fetch('/api/v1/autopilot?view=jobs', {
          cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        });
        const j = r.ok ? await r.json() : null;
        if (!j?.ok || !Array.isArray(j.jobs) || !j.jobs.length) throw Error();
        if (!signal.aborted) {
          setRows(decisionJobs(scope, j.jobs));
          setScheduler(j.scheduler === true);
          setError(false);
        }
        return true;
      } catch {
        if (!signal.aborted) setError(true);
        return false;
      }
    }, 300_000);
  }, [scope]);
  return (
    <section aria-label="Automatic updates">
      <a href="/system?view=jobs">
        <strong>Automatic updates ↗</strong>
      </a>
      {error ? (
        <p role="status">Schedule unavailable. Retrying automatically.</p>
      ) : rows.length === 0 ? (
        <p>Reading schedules…</p>
      ) : (
        <>
          <p>
            {scheduler ? 'Scheduler online' : 'Scheduler not confirmed'} · Times in your time zone. A
            successful run can still have gaps in source data.
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', textAlign: 'left', fontSize: 12 }}>
              <thead>
                <tr>
                  <th>Feed</th>
                  <th>Status</th>
                  <th>Last success</th>
                  <th>Next scheduled</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th>{r.label}</th>
                    <td
                      style={{
                        color: ['Running', 'Succeeded'].includes(r.state) ? 'inherit' : 'var(--mc-warn)',
                      }}
                    >
                      {r.state}
                    </td>
                    <td>{stamp(r.last)}</td>
                    <td>{stamp(r.next)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
