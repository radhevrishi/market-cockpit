// zzz1380 — heavy scheduled jobs run in a SEPARATE Node process (the "job worker"), started when a job is due and stopped when
// the jobs are done. Railway bills the memory the container holds; a job that reads 15 MB snapshots, SEC frames or PDFs used to
// leave the web process's heap hundreds of MB bigger for hours (V8 rarely hands memory back). In the worker that memory is gone
// the moment the process exits, and the web process — the one serving pages — stays small.
//
// How: the scheduler (still in the web process: locks, slots, heartbeats unchanged) asks the worker to run the job by name
// (POST /api/v1/ops/run-job, service key, only answered by a worker). The worker is the same server.js on JOB_WORKER_PORT
// (default 3101) with MC_ROLE=job-worker, so it has every route and library; it starts no scheduler, sampler or boot warm-up
// (instrumentation.ts), and exits by itself if the web process goes away. Idle for JOB_WORKER_IDLE_S (default 90 s) → stopped.
// If the worker cannot start, the job runs in the web process as before (never skipped). Off switch: JOB_WORKER=0.
import type { ChildProcess } from 'node:child_process';

export const IS_JOB_WORKER = process.env.MC_ROLE === 'job-worker';
const PORT = Number(process.env.JOB_WORKER_PORT) || 3101;
const IDLE_MS = Math.max(15, Number(process.env.JOB_WORKER_IDLE_S) || 90) * 1000;
const HEAP_MB = Math.max(512, Number(process.env.JOB_WORKER_HEAP_MB) || 2048);
const START_WAIT_MS = 90_000;

export interface WorkerOutcome { ok: boolean; status: number; error?: string | null }

type State = { child: ChildProcess | null; ready: Promise<boolean> | null; active: number; idle: ReturnType<typeof setTimeout> | null; startFailedAt: number; runs: number };
const G = globalThis as any;
const S: State = G.__MC_JOB_WORKER__ || (G.__MC_JOB_WORKER__ = { child: null, ready: null, active: 0, idle: null, startFailedAt: 0, runs: 0 });

/** Pure: should the scheduler hand heavy jobs to a worker process? */
export function workerWanted(env: Record<string, string | undefined> = process.env): boolean {
  return env.JOB_WORKER !== '0' && env.MC_ROLE !== 'job-worker' && env.NODE_ENV === 'production';
}

export const workerBase = () => `http://127.0.0.1:${PORT}`;

async function healthy(): Promise<boolean> {
  try { const r = await fetch(`${workerBase()}/api/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(3_000) }); return r.ok; } catch { return false; }
}

async function start(): Promise<boolean> {
  // a worker left over from before (same container) that still answers is reused
  if (await healthy()) return true;
  const { spawn } = await import('node:child_process');
  const script = process.argv[1] || 'server.js';
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, PORT: String(PORT), MC_ROLE: 'job-worker', NODE_OPTIONS: `--max-old-space-size=${HEAP_MB}` },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  S.child = child;
  child.on('exit', (code, sig) => {
    if (S.child === child) { S.child = null; S.ready = null; }
    console.log(`[job-worker] stopped (${sig || `exit ${code}`})`);
  });
  const t0 = Date.now();
  while (Date.now() - t0 < START_WAIT_MS) {
    if (!S.child || S.child !== child) return false;   // died while starting
    if (await healthy()) { console.log(`[job-worker] ready on :${PORT} in ${Math.round((Date.now() - t0) / 1000)} s (pid ${child.pid})`); return true; }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  try { child.kill('SIGKILL'); } catch { /* gone */ }
  return false;
}

function stopSoon(): void {
  if (S.idle) clearTimeout(S.idle);
  S.idle = setTimeout(() => {
    S.idle = null;
    if (S.active > 0) return;
    const c = S.child;
    S.child = null; S.ready = null;
    if (c && c.exitCode === null) { try { c.kill('SIGTERM'); } catch { /* gone */ } setTimeout(() => { try { if (c.exitCode === null) c.kill('SIGKILL'); } catch { /* gone */ } }, 15_000).unref?.(); }
  }, IDLE_MS);
  S.idle.unref?.();
}

/**
 * Run one scheduled job in the worker. Returns null when no worker could be started (the caller runs it in-process instead);
 * otherwise the job's outcome — a worker that dies during the job counts as a failed run (never re-run in the web process,
 * which could do the work twice).
 */
export async function runJobInWorker(name: string, slotIso: string, timeoutMs: number): Promise<WorkerOutcome | null> {
  if (!workerWanted()) return null;
  // after a failed start, do not try again for 10 minutes (jobs run in-process meanwhile)
  if (S.startFailedAt && Date.now() - S.startFailedAt < 10 * 60_000) return null;
  if (S.idle) { clearTimeout(S.idle); S.idle = null; }
  S.active++;
  try {
    if (!S.ready) S.ready = start();
    const ok = await S.ready;
    if (!ok) { S.ready = null; S.startFailedAt = Date.now(); console.warn('[job-worker] could not start — running the job in the web process'); return null; }
    S.startFailedAt = 0; S.runs++;
    const secret = process.env.CRON_SECRET || '';
    try {
      // zzz1436: not fetch — it gives up after 300 s, and jobs may run 40 minutes
      const { longRequest } = await import('@/lib/long-request');
      const r = await longRequest(`${workerBase()}/api/v1/ops/run-job`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-cron-secret': secret },
        body: JSON.stringify({ name, slot: slotIso }),
        timeoutMs: timeoutMs + 60_000,
      });
      let j: any = null; try { j = JSON.parse(r.text); } catch { /* not JSON */ }
      if (r.status < 200 || r.status > 299 || !j || typeof j.ok !== 'boolean') return { ok: false, status: r.status, error: `job worker HTTP ${r.status}${j?.error ? `: ${String(j.error).slice(0, 200)}` : ''}` };
      return { ok: j.ok, status: Number(j.status) || 0, error: j.error ?? null };
    } catch (e: any) {
      return { ok: false, status: 0, error: `job worker: ${String(e?.name === 'TimeoutError' ? 'timeout' : e?.message || e).slice(0, 200)}` };
    }
  } finally {
    S.active--;
    if (S.active <= 0) { S.active = 0; stopSoon(); }
  }
}

/** Resident memory of the worker (MB), for the memory samples — Railway bills both processes. null when none is running. */
export async function workerRssMb(): Promise<number | null> {
  const pid = S.child?.pid;
  if (!pid) return null;
  try {
    const { readFile } = await import('node:fs/promises');
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(await readFile(`/proc/${pid}/status`, 'utf8'));
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch { return null; }
}

export function workerStatus() {
  return { wanted: workerWanted(), running: !!S.child, pid: S.child?.pid ?? null, active: S.active, runs: S.runs, port: PORT, heapMb: HEAP_MB, idleS: IDLE_MS / 1000 };
}

/** In the worker: exit when the web process that started it is gone (no orphan holding memory). */
export function watchParent(): void {
  if (!IS_JOB_WORKER) return;
  const parent = process.ppid;
  setInterval(() => { if (process.ppid !== parent) { console.log('[job-worker] web process gone — exiting'); process.exit(0); } }, 5_000).unref?.();
}
