// zzz1484 — messages that wait for the morning or evening message. Written by lib/owner-notify, emptied by lib/daily-digest.
import { kvDel, kvGet, kvGetStrict, kvSet, kvSetNX } from './kv';
import type { Queued } from './autopilot';
const KEY = 'autopilot:queue:v1', LOCK = 'autopilot:queue:lock';
async function locked<T>(f: () => Promise<T>): Promise<T> {
  let got = false;
  for (let i = 0; i < 25 && !got; i++) { got = await kvSetNX(LOCK, 1, 15).catch(() => false); if (!got) await new Promise((r) => setTimeout(r, 200)); }
  if (!got) throw new Error('queue is busy');
  try { return await f(); } finally { await kvDel(LOCK).catch(() => undefined); }
}
const list = (v: unknown): Queued[] => (Array.isArray(v) ? v as Queued[] : []);
const same = (a: Queued, b: Queued) => a.at === b.at && a.topic === b.topic && a.subject === b.subject;
/** true only when the message is really stored (else the caller sends it at once) */
export async function queueMessage(q: Queued): Promise<boolean> {
  try {
    return await locked(async () => {
      const was = list(await kvGetStrict(KEY)), next = [...was.filter((x) => !(x.topic === q.topic && x.subject === q.subject && x.text === q.text)), q].slice(-60);
      await kvSet(KEY, next, 14 * 86_400);
      return list(await kvGet(KEY)).some((x) => same(x, q));
    });
  } catch { return false; }
}
export const readQueue = async (): Promise<Queued[]> => list(await kvGet(KEY));
export async function removeQueued(sent: readonly Queued[]): Promise<void> {
  if (!sent.length) return;
  await locked(async () => { const now = list(await kvGetStrict(KEY)); await kvSet(KEY, now.filter((x) => !sent.some((y) => same(x, y))), 14 * 86_400); });
}
