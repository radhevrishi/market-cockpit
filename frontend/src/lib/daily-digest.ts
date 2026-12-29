// zzz1484 — the morning (07:30) and the evening message (22:15, Berlin). Built from what the other jobs stored; no AI, no new calculation.
import { kvDel, kvGet, kvSet, kvSetNX } from './kv';
import type { JobCtx, JobOutcome } from './app-scheduler';
import { berlin, digestText, isWeekend, type DigestIn, type Mk } from './autopilot';
import { autoSettings, exitCopy, readTrades } from './autopilot-server';
import { readQueue, removeQueued } from './message-queue';
const LAST = 'autopilot:digest:last:v1';
export const SITE = 'https://market-cockpit-production.up.railway.app';
/** Which message is due at this moment? The jobs run at two UTC hours because of summer time; only the right Berlin hour counts. */
export function digestDue(now: Date): 'morning' | 'evening' | null { const b = berlin(now); return b.h === 7 ? 'morning' : b.h === 22 ? 'evening' : null; }
export async function collectDigest(kind: 'morning' | 'evening', now: Date, withQueue = true): Promise<DigestIn> {
  const last = await kvGet<{ at: string }>(LAST).catch(() => null), day = 86_400_000;
  const since = Math.max(last?.at ? Date.parse(last.at) : 0, now.getTime() - 4 * day), d = berlin(now).d;
  const { getActionList } = await import('./action-list-server'), { splitRows } = await import('./action-list'), { readDecided, lastFacts } = await import('./book-watch-server');
  const [al, dec, facts, events, exits, trades, queue] = await Promise.all([
    getActionList().catch(() => null), readDecided(), Promise.all((['IN', 'US'] as Mk[]).map((m) => lastFacts(m).catch(() => []))).then((x) => x.flat()),
    import('./alerts/store').then((s) => s.listEvents({ sinceDays: 4, limit: 100 })).catch(() => []), Promise.all((['IN', 'US'] as Mk[]).map((m) => exitCopy(m).catch(() => null))),
    readTrades().catch(() => []), withQueue ? readQueue().catch(() => []) : Promise.resolve([]),
  ]);
  const movers: DigestIn['movers'] = [];
  for (const e of exits) if (e && Date.parse(e.at) > since) for (const [t, x] of Object.entries(e.by)) if (x.move && Math.abs(x.move.pct) >= 4 && Date.parse(`${x.move.d}T23:59:00Z`) > since) movers.push({ t, pct: x.move.pct });
  movers.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  // zzz1485 — the evening names a closed day ahead; Monday morning names what is old in his own data (once a week is enough)
  const days = kind === 'evening' ? await Promise.all([import('./review'), import('./nse-holidays-server').then((h) => h.warmNseHolidays()).catch(() => null)]).then(([r]) => r.holidayAhead(d)).catch(() => []) : [];
  const remind = kind === 'morning' && berlin(now).dow === 1 ? await import('./review-server').then((r) => r.reminders(now)).then((xs) => xs.map((x) => x.text)).catch(() => []) : [];
  return {
    days, remind,
    kind, d, site: SITE,
    acts: al ? splitRows(al.rows, dec as Record<string, string>).today.map((r) => ({ m: r.m, t: r.t, act: r.act, todo: r.todo })) : null,
    due: facts.filter((f) => f.kind === 'DUE' || f.kind === 'RESULT').map((f) => ({ t: f.sym, when: f.text.replace(new RegExp(`^${f.sym}[:\\s]+`), '') })),
    fired: events.filter((e) => Date.parse(e.firedAt) > since).map((e) => `${e.ticker}: ${e.message || e.condition}`), movers,
    trades: trades.filter((t) => Date.parse(`${t.d}T23:59:00Z`) > since), queue: [...queue], faults: [],
  };
}
export async function digestJob(ctx: Pick<JobCtx, 'log'>, now = new Date(), force: 'morning' | 'evening' | null = null): Promise<JobOutcome> {
  const kind = force || digestDue(now), s = await autoSettings();
  if (!kind) return { ok: true, status: 200, error: null };
  const left = await readQueue().catch(() => []), on = kind === 'morning' ? s.morning : s.evening;
  // both messages off: only what still waited from before goes out, so nothing is lost
  if (!force && ((!on && !(left.length && !s.morning && !s.evening)) || (s.weekend && isWeekend(now)))) { ctx.log(`${kind} message is off today`); return { ok: true, status: 200, error: null }; }
  const b = berlin(now), key = `autopilot:digest:sent:${b.d}:${kind}${force ? `:${now.getTime()}` : ''}`;
  if (!(await kvSetNX(key, now.toISOString(), 3 * 86_400))) return { ok: true, status: 200, error: null };
  const x = await collectDigest(kind, now), m = digestText(x);
  if (!m) { ctx.log('nothing to say'); return { ok: true, status: 200, error: null }; }
  const { notifyOwner } = await import('./owner-notify');
  const r = await notifyOwner({ ...m, topic: 'BRIEF', idempotencyKey: key });
  const ok = r.telegram === 'sent' || r.email === 'sent';
  if (!ok) { await kvDel(key).catch(() => undefined); return { ok: r.telegram === 'skipped' && r.email === 'skipped', status: 502, error: `message not delivered: ${r.errors.join(' · ').slice(0, 200)}` }; }
  await removeQueued(x.queue).catch((e) => ctx.log(`queue not emptied: ${e?.message || e}`));
  if (!force) await kvSet(LAST, { at: now.toISOString(), kind, subject: m.subject }, 30 * 86_400).catch(() => undefined);
  ctx.log(`${kind} message sent: ${m.subject}`);
  return { ok: true, status: 200, error: null };
}
