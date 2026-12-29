// zzz1484 — the data behind the page "Automatic jobs": schedule + last runs + pause state + AI spend + last backup.
import { APP_JOBS, LIGHT_JOBS, nextSlot } from './app-scheduler';
import { kvGet, kvMGet } from './kv';
import { JOB_WORDS, orderJobs, plainError, type JobRow } from './job-words';
import { stoppedJobs } from './job-control';
export async function jobList(now = new Date()): Promise<{ jobs: JobRow[]; scheduler: boolean; ai: { spent: number; cap: number; month: string } | null; backup: string | null }> {
  const all = [...APP_JOBS.map((j) => ({ name: j.name, crons: j.crons, light: false })), ...LIGHT_JOBS.map((j) => ({ name: j.name, crons: j.crons, light: true }))];
  const [rows, stop, backup, ai] = await Promise.all([
    kvMGet<any>(all.map((j) => `cron-heartbeat:row:${j.name}`)).catch(() => [] as any[]), stoppedJobs(true), kvGet<string>('ops:last-backup-export:v1').catch(() => null),
    import('./anthropic-meter').then(async (m) => { const s = await m.readSpend(); return { spent: s.total_usd, cap: m.monthlyCapUsd(), month: s.month }; }).catch(() => null),
  ]);
  const run: string[] = (globalThis as any).__MC_JOBS_RUNNING__?.() || [];
  const jobs = all.map((j, i): JobRow => {
    const w = JOB_WORDS[j.name], r = rows[i], paused = stop.paused.includes(j.name), off = stop.off.includes(j.name);
    return { name: j.name, does: w?.does || j.name, group: w?.group || 'Checks and records', ai: !!w?.ai, fixed: !!w?.fixed || j.light, light: j.light, last: r?.last_ok_at ?? null, ok: r ? r.last_ok ?? null : null, error: r?.last_ok === false ? plainError(r.error) : null, next: paused || off ? null : nextSlot(j.crons, now)?.toISOString() ?? null, paused, off, running: run.includes(j.name) };
  });
  return { jobs: orderJobs(jobs), scheduler: typeof (globalThis as any).__MC_JOB_NOW__ === 'function', ai, backup: typeof backup === 'string' ? backup : null };
}
