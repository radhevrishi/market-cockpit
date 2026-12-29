// zzz1484 — which jobs the owner paused, or switched off through a message choice "Never". Read by the scheduler (kept 60 s) and by the job list.
import { kvGet, kvGetStrict, kvSet } from './kv';
import { JOB_WORDS } from './job-words';
import { JOB_TOPIC, howOf } from './autopilot';
const KEY = 'autopilot:paused:v1';
let mem: { at: number; paused: string[]; off: string[] } | null = null;
export async function stoppedJobs(fresh = false): Promise<{ paused: string[]; off: string[] }> {
  if (!fresh && mem && Date.now() - mem.at < 60_000) return mem;
  try {
    const { autoSettings } = await import('./autopilot-server');
    const [v, s] = await Promise.all([kvGetStrict<string[]>(KEY), autoSettings()]);
    mem = { at: Date.now(), paused: Array.isArray(v) ? v.map(String).filter((n) => JOB_WORDS[n] && !JOB_WORDS[n].fixed) : [], off: Object.keys(JOB_TOPIC).filter((n) => howOf(s, JOB_TOPIC[n]) === 'never') };
  } catch { mem = { at: Date.now(), paused: mem?.paused ?? [], off: mem?.off ?? [] }; }   // unreadable: what was known before
  return mem;
}
export const isStopped = async (name: string): Promise<boolean> => { const s = await stoppedJobs(); return s.paused.includes(name) || s.off.includes(name); };
export async function pauseJob(name: string, on: boolean): Promise<boolean> {
  if (!JOB_WORDS[name] || JOB_WORDS[name].fixed) return false;
  const was = new Set((await kvGet<string[]>(KEY)) || []); if (on) was.add(name); else was.delete(name);
  await kvSet(KEY, [...was], 5 * 365 * 86_400); mem = null;
  return (await stoppedJobs(true)).paused.includes(name) === on;
}
