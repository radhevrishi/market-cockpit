'use client';
// zzz1484 — every automatic job in plain words: what it does, when it ran, when it runs next, run now, pause.
import { useEffect, useMemo, useState } from 'react';
import NavLink from '@/components/NavLink';
import type { JobRow } from '@/lib/job-words';
const API = '/api/v1/autopilot';
type Data = { jobs: JobRow[]; scheduler: boolean; ai: { spent: number; cap: number; month: string } | null; backup: string | null };
const post = (b: unknown) => fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(30_000) }).then((r) => r.json()).catch(() => null);
const dim = { color: 'var(--mc-text-3, #5b6472)', fontSize: 14 } as const, btn = { padding: '7px 12px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' } as const;
const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);
const RUN: Record<string, string> = { started: 'Started. The new time appears here when it is done.', running: 'It is running already.', busy: 'Another big job is running. Try again in a few minutes.', unknown: 'This job cannot be started by hand.', off: 'The clock for jobs is switched off on this server.' };
export default function JobList() {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState(false), [msg, setMsg] = useState<Record<string, string>>({}), [ask, setAsk] = useState(''), [q, setQ] = useState('');
  const load = async () => { const j = await fetch(`${API}?view=jobs`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch(() => null); if (j?.ok) { setD(j); setErr(false); } else setErr(true); };
  useEffect(() => { void load(); const i = setInterval(() => { if (!document.hidden) void load(); }, 20_000); return () => clearInterval(i); }, []);
  const rows = useMemo(() => (d?.jobs || []).filter((j) => !q || `${j.does} ${j.group} ${j.name}`.toLowerCase().includes(q.toLowerCase())), [d, q]);
  if (!d) return <div style={{ padding: 20, fontSize: 15 }}>{err ? 'The list could not be read. It tries again by itself.' : 'Loading…'}</div>;
  const say = (n: string, t: string) => setMsg((m) => ({ ...m, [n]: t }));
  const run = async (j: JobRow) => { if (j.ai && ask !== j.name) { setAsk(j.name); return say(j.name, 'This job can cost AI money, always inside its own daily limit. Press again to start it.'); } setAsk(''); say(j.name, 'Starting…'); const r = await post({ action: 'job-run', name: j.name }); say(j.name, RUN[r?.state] || 'It could not be started. Try again in a moment.'); void load(); };
  const pause = async (j: JobRow) => { say(j.name, 'Saving…'); const r = await post({ action: 'job-pause', name: j.name, on: !j.paused }); say(j.name, !r?.ok ? 'Not saved. Try again in a moment.' : j.paused ? 'It runs again from its next time.' : 'Paused. It stays off until you switch it on again.'); void load(); };
  const bad = d.jobs.filter((j) => j.ok === false && !j.paused && !j.off).length, stopped = d.jobs.filter((j) => j.paused || j.off).length;
  const head = (j: JobRow) => (j.paused || j.off ? 'Paused' : j.ok === false ? 'Last run failed' : j.group);
  return (
    <div style={{ padding: '4px 20px 30px', maxWidth: 1200 }} data-testid="job-list">
      <p style={{ fontSize: 16, margin: '6px 0 4px' }}><b>{bad ? `${bad} of ${d.jobs.length} jobs failed in their last run.` : `All ${d.jobs.length} jobs are fine.`}</b>{stopped ? ` ${stopped} paused.` : ''}{d.scheduler ? '' : ' The clock is switched off on this server.'}</p>
      <p style={{ ...dim, margin: '0 0 12px' }}>{d.ai ? `AI cost this month: $${d.ai.spent.toFixed(2)} of $${d.ai.cap.toFixed(0)}. ` : 'AI cost could not be read. '}{d.backup ? `Your data was last fetched for the nightly backup on ${at(d.backup)}. ` : 'The time of the nightly backup appears here after its next run. '}Times are Kassel time. <NavLink href="/alerts-center?view=auto"><span style={{ textDecoration: "underline" }}>Choose which messages reach you</span></NavLink></p>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a job" aria-label="Find a job" style={{ fontSize: 16, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--mc-border-1, #c5cddb)', background: 'transparent', color: 'inherit', width: 'min(100%, 320px)' }} />
      {rows.map((j, i) => (
        <div key={j.name}>
          {(!i || head(rows[i - 1]) !== head(j)) && <h2 style={{ fontSize: 17, margin: '20px 0 2px' }}>{head(j)}</h2>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--mc-border-1, #e1e6ee)' }}>
            <div style={{ flex: '1 1 340px', minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 650 }}>{j.does}{j.ai ? <span style={{ ...dim, fontWeight: 600 }}> (can cost AI money)</span> : null}</div>
              <div style={dim}>{j.running ? 'Running now' : j.last ? `Last good run ${at(j.last)}` : 'No run noted yet'} · {j.off ? 'off, because its message is set to Never' : j.paused ? 'paused' : `next ${at(j.next) || 'not planned'}`}</div>
              {j.error && !j.paused && !j.off ? <div style={{ fontSize: 14, color: 'var(--mc-down, #b42318)' }}>{j.error}</div> : null}
              {msg[j.name] ? <div role="status" style={{ fontSize: 14, fontWeight: 700 }}>{msg[j.name]}</div> : null}
            </div>
            {j.light ? <span style={dim}>runs all the time</span> : <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={btn} disabled={j.running} onClick={() => void run(j)}>{j.running ? 'Running…' : ask === j.name ? 'Yes, run it' : 'Run now'}</button>
              {j.fixed ? <span style={{ ...dim, alignSelf: 'center' }}>always on</span> : j.off ? null : <button type="button" style={btn} onClick={() => void pause(j)}>{j.paused ? 'Switch on' : 'Pause'}</button>}
            </div>}
          </div>
        </div>
      ))}
    </div>
  );
}
