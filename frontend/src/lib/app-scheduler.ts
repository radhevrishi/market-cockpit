import {indiaBuildSlot,INDIA_REBUILD_WINDOW_MIN} from './screener/rebuild-schedule';
import {refreshState} from './guidance-board/refresh';
// zzz907 — APP SCHEDULER: the app runs its own scheduled jobs.
//
// Why: GitHub Actions' scheduler silently skips or delays runs (a 5 Oct outage cancelled ~10 jobs; 626 runs in a week
// where far more were scheduled), and the repo is private, so every run costs paid Actions minutes. Most scheduled
// workflows only made an HTTP call back to this app. The app runs all day on Railway, so it now calls those routes
// itself, at their slot. The workflows keep `workflow_dispatch`, so any job can still be run by hand from GitHub.
//
// Rules (see docs/SCHEDULING.md):
//   • every job has its exact UTC cron schedule(s) copied from the workflow it replaced (weekday rules in the cron)
//   • a job runs once per slot: a Redis lock per (job, slot) — taken with SET NX, so a second copy of the server during a
//     deploy cannot double-run it. Redis down → the job is skipped (fail closed), never run twice.
//   • lock TTL = the job's timeout + 2 min, shorter than the slot's window: if the server dies mid-run, the lock expires
//     and the next tick re-runs the job inside the window. On finish the lock is rewritten as "done" for the rest of the
//     window, and the heartbeat (`cron-heartbeat:row:<name>`, same name the workflow posted) is checked first — so a
//     restart never re-runs a slot that already succeeded, and a hand run from GitHub after the slot counts too.
//   • one HTTP retry after 45 s on a 5xx / network error (not for paid-AI calls: a failed answer may already have spent;
//     the next slot continues)
//   • at most 1 heavy job on the web instance; protect interactive latency; each job one at a time.
//
// Pure decision logic (cron parsing, slots, windows, due, staleness, loop rounds) is exported and unit-tested
// (src/lib/__tests__/zzz907-app-scheduler.test.ts). `startAppScheduler` is the timer, started from instrumentation.ts.

// ── cron (5 fields, UTC) ─────────────────────────────────────────────────────

interface CronSpec { min: Set<number>; hour: Set<number>; dom: Set<number>; mon: Set<number>; dow: Set<number>; domStar: boolean; dowStar: boolean }

function parseField(field: string, lo: number, hi: number, isDow = false): Set<number> | null {
  const out = new Set<number>();
  for (const part0 of field.split(',')) {
    const part = part0.trim();
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    let a = lo, b = hi;
    if (m[1] !== '*') {
      const [x, y] = m[1].split('-').map(Number);
      a = x; b = y ?? (m[2] ? hi : x);
    }
    const step = m[2] ? Number(m[2]) : 1;
    if (!(step >= 1) || a < lo || b > hi || a > b) {
      if (!(isDow && (a === 7 || b === 7) && a <= b && b <= 7)) return null;
    }
    for (let v = a; v <= b; v += step) out.add(isDow && v === 7 ? 0 : v);
  }
  return out.size ? out : null;
}

const cronCache = new Map<string, CronSpec | null>();
/** Parses a standard 5-field cron (minute hour day-of-month month day-of-week), UTC. null when not understood. */
export function parseCron(expr: string): CronSpec | null {
  if (cronCache.has(expr)) return cronCache.get(expr)!;
  const f = String(expr || '').trim().split(/\s+/);
  let spec: CronSpec | null = null;
  if (f.length === 5) {
    const min = parseField(f[0], 0, 59), hour = parseField(f[1], 0, 23), dom = parseField(f[2], 1, 31), mon = parseField(f[3], 1, 12), dow = parseField(f[4], 0, 6, true);
    if (min && hour && dom && mon && dow) spec = { min, hour, dom, mon, dow, domStar: f[2] === '*', dowStar: f[4] === '*' };
  }
  cronCache.set(expr, spec);
  return spec;
}

/** Day rule of cron: when BOTH day-of-month and day-of-week are restricted, either may match (standard cron). */
function dayMatches(c: CronSpec, y: number, m0: number, d: number): boolean {
  if (!c.mon.has(m0 + 1)) return false;
  const wd = new Date(Date.UTC(y, m0, d)).getUTCDay();
  if (c.domStar && c.dowStar) return true;
  if (c.domStar) return c.dow.has(wd);
  if (c.dowStar) return c.dom.has(d);
  return c.dom.has(d) || c.dow.has(wd);
}

/** search horizon for a slot (> 4 years, so a 29 Feb cron still resolves) */
const SEARCH_DAYS = 1500;
const sortedDesc =(s: Set<number>) => [...s].sort((a, b) => b - a);
const sortedAsc = (s: Set<number>) => [...s].sort((a, b) => a - b);

/** Latest fire time ≤ `now` (minute precision) of one cron, searching back up to SEARCH_DAYS. */
export function prevCronSlot(expr: string, now: Date): Date | null {
  const c = parseCron(expr); if (!c) return null;
  const hoursD = sortedDesc(c.hour), minsD = sortedDesc(c.min);
  const y0 = now.getUTCFullYear(), m0 = now.getUTCMonth(), d0 = now.getUTCDate();
  for (let k = 0; k <= SEARCH_DAYS; k++) {
    const day = new Date(Date.UTC(y0, m0, d0 - k));
    const y = day.getUTCFullYear(), mo = day.getUTCMonth(), d = day.getUTCDate();
    if (!dayMatches(c, y, mo, d)) continue;
    for (const h of hoursD) {
      if (k === 0 && h > now.getUTCHours()) continue;
      for (const mi of minsD) {
        if (k === 0 && h === now.getUTCHours() && mi > now.getUTCMinutes()) continue;
        return new Date(Date.UTC(y, mo, d, h, mi));
      }
    }
  }
  return null;
}

/** Earliest fire time strictly after `after` (minute precision) of one cron, searching ahead up to SEARCH_DAYS. */
export function nextCronSlot(expr: string, after: Date): Date | null {
  const c = parseCron(expr); if (!c) return null;
  const hoursA = sortedAsc(c.hour), minsA = sortedAsc(c.min);
  const t = new Date(Math.floor(after.getTime() / 60_000) * 60_000 + 60_000);   // first whole minute after
  const y0 = t.getUTCFullYear(), m0 = t.getUTCMonth(), d0 = t.getUTCDate();
  for (let k = 0; k <= SEARCH_DAYS; k++) {
    const day = new Date(Date.UTC(y0, m0, d0 + k));
    const y = day.getUTCFullYear(), mo = day.getUTCMonth(), d = day.getUTCDate();
    if (!dayMatches(c, y, mo, d)) continue;
    for (const h of hoursA) {
      if (k === 0 && h < t.getUTCHours()) continue;
      for (const mi of minsA) {
        if (k === 0 && h === t.getUTCHours() && mi < t.getUTCMinutes()) continue;
        return new Date(Date.UTC(y, mo, d, h, mi));
      }
    }
  }
  return null;
}

/** Latest slot ≤ now over several crons. */
export function prevSlot(crons: readonly string[], now: Date): Date | null {
  let best: Date | null = null;
  for (const c of crons) { const s = prevCronSlot(c, now); if (s && (!best || s > best)) best = s; }
  return best;
}
/** Earliest slot > after over several crons. */
export function nextSlot(crons: readonly string[], after: Date): Date | null {
  let best: Date | null = null;
  for (const c of crons) { const s = nextCronSlot(c, after); if (s && (!best || s < best)) best = s; }
  return best;
}

// ── jobs ────────────────────────────────────────────────────────────────────

export interface CallResult { status: number; ok: boolean; json: any; text: string; error: string | null; ms: number }
export interface CallOpts {
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
  /** one retry after 45 s on a 5xx / network error (default true). false for paid-AI calls. */
  retry?: boolean;
  /** statuses that are an ANSWER, never retried (e.g. data-watch's 503 "a check is failing") */
  noRetryStatuses?: number[];
  headers?: Record<string, string>;
}
export interface JobCtx {
  slot: Date;
  /** ms epoch after which the job must not start new requests */
  deadline: number;
  call: (path: string, opts?: CallOpts) => Promise<CallResult>;
  sleep: (ms: number) => Promise<void>;
  log: (msg: string) => void;
}
export interface JobOutcome { ok: boolean; status: number; error?: string | null }

export interface AppJob {
  /** heartbeat name (the same name the GitHub workflow posted) */
  name: string;
  /** UTC 5-field crons, copied from the workflow */
  crons: readonly string[];
  /** whole-job time budget (also sets the lock TTL) */
  timeoutMs: number;
  /** the workflow it replaced (manual fallback lives there) */
  workflow: string;
  /** human summary for /api/v1/cron/schedule (method + path); no secrets */
  does: string;
  run: (ctx: JobCtx) => Promise<JobOutcome>;
}

/** how long after its slot a job may still start; never past the next slot */
export const MAX_WINDOW_MIN = 180;
export const RETRY_DELAY_MS = 45_000;
// One heavy cron task at once in the web process. The old value 2 allowed
// overlapping PDF/AI jobs to compete with live quote, news and dashboard reads.
// Schedule slots are still queued by the existing Redis-locked scheduler.
export const MAX_CONCURRENT = 1;
// Leave >1 GB of headroom below the web process's 3 GB V8 heap limit.
// This is a protective circuit breaker, not a substitute for finding retained memory.
// zzz1380: 75% of this process's heap limit, never above 1800 MB (web heap limit is now 2304 MB → 1728 MB)
export const HEAVY_JOB_HEAP_GUARD_MB = (() => {
  try { const v8: any = (process as any).getBuiltinModule?.('node:v8'); if (!v8) return 1800; const lim = v8.getHeapStatistics().heap_size_limit / 1048576; return Math.min(1800, Math.round(lim * 0.75)); } catch { return 1800; }
})();
export function shouldDeferHeavyJob(heapUsedBytes: number, ceilingMb = HEAVY_JOB_HEAP_GUARD_MB): boolean {
  return Number.isFinite(heapUsedBytes) && heapUsedBytes >= ceilingMb * 1024 * 1024;
}
export const LOCK_PREFIX = 'appsched:v1';

const ym = (d: Date, addMonths = 0) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + addMonths, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
const MIN = 60_000;
const ok2xx = (s: number) => s >= 200 && s < 300;
const fail = (r: CallResult, what: string): JobOutcome => ({ ok: false, status: r.status, error: r.error || `${what} HTTP ${r.status}${r.text ? `: ${r.text.slice(0, 300)}` : ''}` });

/** One HTTP call; ok when 2xx. */
function http(method: 'GET' | 'POST', path: string | ((slot: Date) => string), timeoutMs: number, extra: Partial<CallOpts> = {}): (ctx: JobCtx) => Promise<JobOutcome> {
  return async (ctx) => {
    const p = typeof path === 'function' ? path(ctx.slot) : path;
    const r = await ctx.call(p, { method, timeoutMs, ...extra });
    return r.ok ? { ok: true, status: r.status } : fail(r, p.split('?')[0]);
  };
}

/** The theme board feeds the engine; when the board fails the engine still runs on the last good one. */
function rotationJob(region: 'india' | 'us'): (ctx: JobCtx) => Promise<JobOutcome> {
  return async (ctx) => {
    await ctx.call(`/api/market/theme-rotation?region=${region}&refresh=1`, { method: 'GET', timeoutMs: 120_000 });
    return http('GET', `/api/market/rotation-engine?market=${region}&refresh=1&brief=1`, 150_000)(ctx);
  };
}

// ── loop jobs: pure round decisions (mirrors of the workflows' python) ─────────

/** ai-verify.yml: up to 4 rounds; again while the server stopped on time, claims + budget remain and the queue is not empty. */
export function aiVerifyNext(left: { n: number; usd: number }, run: any): { again: boolean; n: number; usd: number } {
  const n = Math.max(left.n - Number(run?.checked || 0), 0);
  const usd = Math.max(left.usd - Number(run?.spentUsd || 0), 0);
  const again = run?.stoppedBy === 'time' && n > 0 && usd > 0.005 && Number(run?.queueAfter || 0) > 0;
  return { again, n, usd };
}
/** ai-guidance-extract.yml: up to 40 rounds within the minutes; again while stopped on time/limit, spend + documents remain and the round did something. */
export function guidanceExtractNext(leftUsd: number, run: any): { again: boolean; usd: number; done: number } {
  const done = Number(run?.attempted || 0) + Number(run?.screened || 0) + Number(run?.missingDoc || 0) + Number(run?.alreadyDone || 0);
  const usd = Math.max(leftUsd - Number(run?.spentUsd || 0), 0);
  const left = Number(run?.queued || 0) - done - Number(run?.skippedBackoff || 0);
  const again = (run?.stoppedBy === 'time' || run?.stoppedBy === 'limit') && usd > 0.02 && left > 0 && done > 0;
  return { again, usd, done };
}
/** score-ai-ledger.yml: up to 6 marking passes; stop when a pass did not run out of time. */
export function ledgerPassComplete(resp: any): boolean { return Number(resp?.skipped_for_time || 0) === 0; }
/** ai-eval.yml: red below precision 0.90 or recall 0.80. */
export function aiEvalPasses(resp: any): boolean {
  const p = resp?.precision, r = resp?.recall;
  return typeof p === 'number' && typeof r === 'number' && p >= 0.9 && r >= 0.8;
}

async function aiVerifyJob(ctx: JobCtx): Promise<JobOutcome> {
  let left = { n: 100, usd: 1.5 };   // workflow defaults for a scheduled run (inputs limit=100, max_usd=1.50)
  for (let round = 1; round <= 4; round++) {
    if (Date.now() >= ctx.deadline) break;
    const r = await ctx.call(`/api/v1/ai-verify?limit=${left.n}&maxUsd=${left.usd.toFixed(4)}`, { method: 'POST', timeoutMs: 75_000, retry: false });
    if (r.status !== 200) return fail(r, 'ai-verify');
    const nx = aiVerifyNext(left, r.json?.run);
    ctx.log(`round ${round}: checked=${r.json?.run?.checked ?? '?'} stoppedBy=${r.json?.run?.stoppedBy ?? '?'} queueAfter=${r.json?.run?.queueAfter ?? '?'}`);
    left = { n: nx.n, usd: nx.usd };
    if (!nx.again) break;
  }
  return { ok: true, status: 200 };
}

const EXTRACT_MINUTES = 20, EXTRACT_USD = 0.25, EXTRACT_LIMIT = 40;   // zzz915: $0.40 a run (was 1.20); the route also enforces a daily ceiling
/** zzz928: the run cap for one hourly job — $2 while the one-off extra allowance is active (the route still enforces the day
 *  budget + allowance left, so this is only an upper bound), otherwise the normal $0.25. */
export function extractRunUsd(status: any): number {
  const a = status?.allowance;
  if (a && a.active === true && Number(a.leftUsd) > 0) return 2;
  // zzz1140 — the run cap follows the owner's daily ceiling (GUIDANCE_EXTRACT_DAILY_USD): a twelfth of it per hourly run, between
  // $0.25 and $2, so a raised day budget is actually reachable (at a fixed $0.25 a run, 24 runs could never spend more than $6).
  // The route still stops at the day ceiling and the monthly cap.
  const day = Number(status?.dailyCapUsd);
  return Number.isFinite(day) && day > 0 ? Math.min(2, Math.max(EXTRACT_USD, day / 12)) : EXTRACT_USD;
}
async function guidanceExtractJob(ctx: JobCtx): Promise<JobOutcome> {
  const end = Math.min(ctx.deadline, Date.now() + EXTRACT_MINUTES * MIN);
  const st = await ctx.call('/api/v1/guidance-extract', { timeoutMs: 30_000, retry: false });
  let usd = extractRunUsd(st.json), total = 0;
  if (usd > EXTRACT_USD) ctx.log(`extra allowance active: left $${Number(st.json?.allowance?.leftUsd).toFixed(2)} until ${st.json?.allowance?.until}`);
  for (let round = 1; round <= 60; round++) {
    if (Date.now() >= end) break;
    const r = await ctx.call(`/api/v1/guidance-extract?limit=${EXTRACT_LIMIT}&maxUsd=${usd.toFixed(4)}`, { method: 'POST', timeoutMs: 75_000, retry: false });
    if (r.status !== 200) return fail(r, 'guidance-extract');
    // zzz928: another reader (a hand-run workflow) holds the run lock — wait and try again instead of ending the job
    if (r.json?.run?.stoppedBy === 'locked') { await ctx.sleep(20_000); continue; }
    const nx = guidanceExtractNext(usd, r.json?.run);
    usd = nx.usd; total += nx.done;
    if (!nx.again) break;
  }
  ctx.log(`documents handled: ${total} (usd left of the run cap: ${usd.toFixed(2)})`);
  return { ok: true, status: 200 };
}

const betsJob = (m: 'IN' | 'US') => async (ctx: JobCtx): Promise<JobOutcome> => {
  const a = await (await import('./bets-server')).buildBets(m, ctx.deadline - 60_000);
  ctx.log(`${m} ${a.session}: ${a.scored} companies, ${a.charts} charts, ${a.counts.buy} buy, ${a.counts.pass} pass${a.failed.length ? `, not read: ${a.failed.join(', ')}` : ''}`);
  return { ok: true, status: 200 };
};
const betsReviewJob = (m: 'IN' | 'US') => async (ctx: JobCtx): Promise<JobOutcome> => {
  const a = await (await import('./bets-overall-server')).autoReview(m); ctx.log(`${m} ${a.note}`);
  return a.ok ? { ok: true, status: 200 } : { ok: false, status: 500, error: a.note };
};
const listRecordJob = (m: 'IN' | 'US') => async (ctx: JobCtx): Promise<JobOutcome> => {
  const get = async (path: string) => { const r = await ctx.call(path, { timeoutMs: 90_000 }); return r.ok ? r.json : null; };
  const x = await (await import('./list-record-server')).runListRecord(m, get, ctx.deadline - 10_000);
  ctx.log(`list record ${m} ${x.day}: ${x.added} names added, ${x.filled} results filled, ${x.open} left for the next run${x.failed.length ? `; not read: ${x.failed.join(', ')}` : ''}`);
  return x.failed.length ? { ok: false, status: 206, error: x.failed.join(', ') } : { ok: true, status: 200 };
};

/** zzz1166 — save the transformational events of every stored gainers session (KV reads, no AI), then the AI read for the strongest. */
export function sessionDatesBack(now: Date, days = 14): string[] {
  const out: string[] = [];
  for (let i = 0; i <= days; i++) {
    const d = new Date(now.getTime() - i * 86_400_000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
async function transformationalJob(ctx: JobCtx): Promise<JobOutcome> {
  let saved = 0;
  // zzz1168 — a research view is heavy (seconds of server time each): a past session is archived ONCE (marked in Redis); only
  // today and the previous two days are re-read each run, spaced out so the site stays fast.
  const { kvGet, kvSet } = await import('./kv');
  const dates = sessionDatesBack(ctx.slot);
  for (const market of ['IN', 'US'] as const) {
    for (const [i, d] of dates.entries()) {
      if (Date.now() >= ctx.deadline) break;
      const mark = `transformational:archived:v3:${market}:${d}`;
      if (i > 2 && await kvGet(mark).catch(() => null)) continue;
      const r = await ctx.call(`/api/v1/ai-gainers/research?market=${market}&date=${d}&archive=1&lite=1`, { timeoutMs: 60_000, retry: false });
      saved += Number(r.json?.archived || 0);
      if (r.ok && r.json?.viewBuilt) await kvSet(mark, 1, 30 * 86_400).catch(() => undefined);
      await ctx.sleep(5_000);
    }
  }
  for (const market of ['IN', 'US'] as const) {
    if (Date.now() >= ctx.deadline) break;
    const r = await ctx.call('/api/v1/transformational/ai', { method: 'POST', timeoutMs: 65_000, retry: false, body: { auto: true, market, sinceDays: 3 } });
    ctx.log(`${market}: AI reads ${r.json?.read ?? '?'}${r.json?.note ? ` (${r.json.note})` : ''}`);
  }
  // zzz1233 — settle the "Needs verification" rows (criteria, then the filing + AI check, ≤ 80 AI checks a day)
  if (Date.now() < ctx.deadline) {
    const v = await ctx.call('/api/v1/transformational/verify', { method: 'POST', timeoutMs: 170_000, retry: false, body: {} });
    ctx.log(`verified: ${v.json?.decided ?? '?'} (accepted ${v.json?.accepted ?? '?'}, rejected ${v.json?.rejected ?? '?'}, not verifiable ${v.json?.unverifiable ?? '?'}, pending ${v.json?.pending ?? '?'})`);
  }
  if (Date.now() < ctx.deadline) try { const t = await (await import('./transformational/track')).buildBoardTrack(); ctx.log(`track record: ${t.markets.map((m) => `${m.market} ${m.n} (${m.excess})`).join(', ')}`); } catch (e: any) { ctx.log(`track record skipped: ${String(e?.message || e).slice(0, 120)}`); }   // zzz1410
  // zzz1442 — AI Daily Gainers: moves of the stored names after 5 / 20 sessions (free daily prices)
  for (const m of ['IN', 'US'] as const) if (Date.now() < ctx.deadline) try { const g = await (await import('./gainers-after')).fillAfter(m, ctx.deadline - 5_000); ctx.log(`gainers after ${m}: ${g ? `${g.rows.length} names, ${g.all[0].n} finished 5 sessions, ${g.all[1].n} finished 20` : 'nothing stored yet'}`); } catch (e: any) { ctx.log(`gainers after ${m} skipped: ${String(e?.message || e).slice(0, 120)}`); }
  ctx.log(`transformational events saved: ${saved}`);
  return { ok: true, status: 200 };
}

async function scoreLedgerJob(ctx: JobCtx): Promise<JobOutcome> {
  for (const region of ['us', 'india']) {   // warm both decks so the ledger records without a reader (failure never blocks marking)
    if (Date.now() >= ctx.deadline) break;
    const r = await ctx.call(`/api/v1/ai/desk?region=${region}`, { timeoutMs: 280_000, retry: false });
    ctx.log(`desk ${region}: HTTP ${r.status || 'error'}`);
  }
  let any200 = false, last: CallResult | null = null, marked = 0;
  for (let pass = 1; pass <= 6; pass++) {
    if (Date.now() >= ctx.deadline) break;
    const r = await ctx.call('/api/v1/ai/ledger?score=1', { timeoutMs: 280_000, retry: false });
    last = r;
    if (r.status !== 200) { await ctx.sleep(20_000); continue; }
    any200 = true; marked += Number(r.json?.marked || 0);
    if (ledgerPassComplete(r.json)) break;
    await ctx.sleep(10_000);
  }
  ctx.log(`newly marked: ${marked}`);
  return any200 ? { ok: true, status: 200 } : fail(last || { status: 0, ok: false, json: null, text: '', error: 'no pass ran', ms: 0 }, 'ai/ledger');
}

async function newsFeedJob(ctx: JobCtx): Promise<JobOutcome> {
  await ctx.call('/api/v1/news/refresh', { method: 'POST', timeoutMs: 60_000, retry: false });   // invalidate (best effort)
  const r = await ctx.call('/api/v1/news?market=all', { timeoutMs: 90_000 });                   // scrape + repopulate (must succeed)
  await ctx.call('/api/v1/news/in-play', { timeoutMs: 60_000, retry: false });                    // warm in-play (best effort)
  return r.status === 200 ? { ok: true, status: 200 } : fail(r, '/api/v1/news');
}

async function moversJob(ctx: JobCtx): Promise<JobOutcome> {
  // 2xx OR 4xx ends a market (4xx = the route answered); 5xx / network → the one retry
  let bad: CallResult | null = null;
  for (const market of ['india', 'us']) {
    const r = await ctx.call(`/api/market/quotes?market=${market}&refresh=1&view=summary&limit=1&fields=ticker`, { timeoutMs: 90_000 });
    if (!(r.status >= 200 && r.status < 500)) bad = r;
  }
  return bad ? fail(bad, 'market/quotes') : { ok: true, status: 200 };
}

async function guidanceUpgradesJob(ctx: JobCtx): Promise<JobOutcome> {
  let bad: CallResult | null = null;
  for (const w of ['30D', '120D']) {
    const r = await ctx.call(`/api/v1/guidance-upgrades?window=${w}&market=ALL&force=1&brief=1`, { timeoutMs: 100_000 });
    if(r.ok&&r.json?.ok!==true)bad={...r,ok:false,status:503,error:'No confirmation of saved '+w+' guidance'};
    else if (!r.ok) bad = r;
  }
  const u = await ctx.call('/api/v1/guidance-universe?market=ALL&force=1', { timeoutMs: 100_000 });
  if (!u.ok) bad = u;
  // archive events + AI extractions into Postgres (continue-on-error in the workflow: never decides the outcome)
  const a = await ctx.call('/api/v1/intel-archive', { method: 'POST', timeoutMs: 130_000 });
  ctx.log(`intel-archive HTTP ${a.status || 'error'}`);
  return bad ? fail(bad, 'guidance-upgrades') : { ok: true, status: 200 };
}

/** zzz1429 — the Raise board of both markets, after the hourly guidance refresh. Prices are read once per finished session, estimates once a day. */
async function guidanceBoardJob(ctx: JobCtx): Promise<JobOutcome> {
  let bad: CallResult | null = null;
  for (const m of ['us', 'in']) {
    const r = await ctx.call(`/api/v1/guidance-board?market=${m}&refresh=1&brief=1`, { timeoutMs: 7 * MIN, retry: false });
    ctx.log(`${m}: ${JSON.stringify(r.json?.checks ?? r.json?.error ?? r.status)}`);
    if (!r.ok) bad = r;
    else {
      const status=refreshState({sourceAt:r.json?.sourceAt,builtAt:r.json?.builtAt},Date.now());
      if(status.warning)bad={...r,ok:false,status:503,error:m+' guidance · '+status.warning};
    }
  }
  // One warm-up on the existing schedule. Never delay or retry the board for a partial NSE file.
  if(ctx.deadline-Date.now()>60_000&&!(await (await import('./ops-controls')).optionalPaused('external'))){
    const scan=await ctx.call('/api/v1/hidden-strength?brief=1',{timeoutMs:55_000,retry:false});
    ctx.log('Hidden Strength '+scan.status+' · '+(scan.json?.asOf??'pending'));
  }
  return bad ? fail(bad, 'guidance-board') : { ok: true, status: 200 };
}

async function bookWatchJob(ctx: JobCtx): Promise<JobOutcome> {
  await ctx.call('/api/v1/cron/refresh-bench', { timeoutMs: 60_000, retry: false });   // pre-warm the server bench first
  return http('GET', '/api/v1/cron/book-watch', 90_000)(ctx);
}

async function dataWatchJob(ctx: JobCtx): Promise<JobOutcome> {
  try{
    const {budgetWarnings}=await import('./budget-warnings');
    ctx.log('AI spend check · '+await budgetWarnings());
  }catch{ctx.log('AI spend check unavailable');}
  // 503 = the watch ran and a CHECK is failing (already on Telegram + the route's own heartbeat) — an answer, not an outage
  const r = await ctx.call('/api/v1/cron/data-watch?x=1', { timeoutMs: 780_000, noRetryStatuses: [503] });
  if (r.status === 200 || r.status === 503) return { ok: true, status: r.status, error: r.status === 503 ? 'ran; failing checks reported' : null };
  return fail(r, 'data-watch');
}

async function aiEvalJob(ctx: JobCtx): Promise<JobOutcome> {
  const r = await ctx.call('/api/v1/ai-eval?run=1', { timeoutMs: 300_000, retry: false });
  if (!r.ok) return fail(r, 'ai-eval');
  if (!aiEvalPasses(r.json)) return { ok: false, status: r.status, error: `guidance extractor below the bar: precision ${r.json?.precision} recall ${r.json?.recall} (need ≥0.90 / ≥0.80)` };
  return { ok: true, status: r.status };
}

async function resultsPdfJob(ctx: JobCtx): Promise<JobOutcome> {
  const r = await ctx.call('/api/v1/results-pdf?max_items=40&max_usd=0.30', { method: 'POST', timeoutMs: 400_000, retry: false });
  return r.status === 200 ? { ok: true, status: 200 } : fail(r, 'results-pdf');
}

// daily-research.yml (gainers-us, portfolio) — the same steps as .github/scripts/daily-research.mjs. gainers-in stays on
// GitHub: it pre-fetches screener.in pages from GitHub's network (screener.in does not answer the app's host).
async function gainersJob(ctx: JobCtx, market: 'US'): Promise<JobOutcome> {
  const scan = await ctx.call(`/api/v1/ai-gainers?market=${market}&limit=15&fresh=1`, { timeoutMs: 120_000 });
  if (!scan.ok || !scan.json) return fail(scan, 'ai-gainers');
  const scanned: any[] = Array.isArray(scan.json.scanned) ? scan.json.scanned : [];
  if (!scanned.length) { ctx.log('no gainers list was read — nothing researched'); return { ok: true, status: 200 }; }
  const rows = scanned.map((g) => ({ ticker: g.ticker, company: g.company, move_pct: g.move_pct, volume: g.volume ?? null, price: g.price ?? null, market_cap: g.market_cap ?? null, perf: g.perf ?? null, filed_result: !!g.matched }));
  let last: any = null;
  for (let i = 0; i < 30; i++) {
    if (Date.now() >= ctx.deadline) break;
    const j = await ctx.call('/api/v1/ai-gainers/research', { method: 'POST', timeoutMs: 110_000, retry: false, body: { market, rows: i === 0 ? rows : [], budget_ms: 40_000, ...(i === 0 ? { reprocess: true } : {}) } });
    if (!j.ok || !j.json) { await ctx.sleep(10_000); continue; }
    last = j.json;
    if (!last.remaining || last.researched_now === 0) break;
  }
  for (let k = 0; k < 3 && last && Object.values(last.findings || {}).some((f: any) => f?.status === 'source_failed'); k++) {
    if (Date.now() >= ctx.deadline) break;
    await ctx.sleep(20_000 * (k + 1));
    const j = await ctx.call('/api/v1/ai-gainers/research', { method: 'POST', timeoutMs: 110_000, retry: false, body: { market, rows: [], budget_ms: 40_000, retry_failed: true } });
    if (!j.ok || !j.json) break;
    last = j.json;
  }
  ctx.log(`board ${rows.length} names · model reads today ${last?.model_reads ?? '?'}`);
  return { ok: true, status: 200 };
}

async function portfolioJob(ctx: JobCtx, days = 7): Promise<JobOutcome> {
  const st = await ctx.call('/api/v1/book/state', { timeoutMs: 30_000 });
  if (!st.ok || !st.json) return fail(st, 'book/state');
  const all: string[] = (st.json?.book?.tickers || []).filter((t: any) => t.held || t.benched).map((t: any) => String(t.ticker).toUpperCase());
  const india = all.filter((t) => /^[A-Z0-9&.\-]{1,24}$/.test(t) && !t.includes('.US'));
  if (!india.length) { ctx.log('book is empty or unreadable'); return { ok: true, status: 200 }; }
  const rr = await ctx.call(`/api/v1/thesis/recent-reporters?days=${days}&tickers=${encodeURIComponent(india.join(','))}`, { timeoutMs: 90_000 });
  if (!rr.ok || !rr.json) return fail(rr, 'thesis/recent-reporters');
  const reported: any[] = Array.isArray(rr.json.reported) ? rr.json.reported : [];
  let read = 0, failed = 0;
  for (const r of reported) {
    if (Date.now() >= ctx.deadline) break;
    const t = String(r.ticker || '').toUpperCase();
    const fd = String(r.reported_at || r.filing_date || '').slice(0, 10);
    const q = `/api/v1/india/ai-summary?ticker=${encodeURIComponent(t)}${/^\d{4}-\d{2}-\d{2}$/.test(fd) ? `&filing_date=${fd}` : ''}&mode=incremental&ocr=1`;
    const j = await ctx.call(q, { timeoutMs: 170_000, retry: false });
    if (!j.ok || !j.json) failed++;
    else if (j.json.skipped) { /* nothing new */ }
    else if (j.json.ok) read++;
    else failed++;
    await ctx.sleep(2_000);
  }
  ctx.log(`${india.length} holdings · ${reported.length} reported · ${read} read · ${failed} failed`);
  return { ok: true, status: 200 };
}

/**
 * zzz1256 — US Portfolio Catalysts never moved: every US ledger said "last updated 2026-09-24" on 11 Nov. Cause: nothing looked for
 * new SEC filings unless someone clicked "Check for new evidence" in the browser (/api/v1/us-thesis/check-all existed but no job called
 * it). This is that check, on a schedule: EDGAR is asked for 10-Q / 10-K / 8-K 2.02 filings not yet on file for every US book + bench
 * name, in resumable batches. DISCOVERY ONLY — no model is called, no AI money is spent; a name with a new filing turns NEW EVIDENCE
 * AVAILABLE on the page. Reading it (the Haiku summary) stays one click, as before.
 */
export async function usEvidenceCheckJob(ctx: JobCtx): Promise<JobOutcome> {
  let offset = 0, checked = 0, failed = 0, rounds = 0;
  const withNew: string[] = [];
  while (rounds < 12 && ctx.deadline - Date.now() > 90_000) {
    rounds++;
    const r = await ctx.call(`/api/v1/us-thesis/check-all?offset=${offset}&limit=60`, { timeoutMs: Math.min(270_000, ctx.deadline - Date.now() - 5_000), retry: false });
    if (!r.ok || !r.json?.ok) return rounds === 1 ? fail(r, 'us-thesis/check-all') : { ok: failed < checked, status: r.status || 0, error: 'a later batch failed' };
    checked += Number(r.json.checked) || 0;
    failed += Number(r.json.failed) || 0;
    withNew.push(...(Array.isArray(r.json.with_new_evidence) ? r.json.with_new_evidence : []));
    if (r.json.next_offset == null || r.json.next_offset <= offset) break;
    offset = r.json.next_offset;
  }
  ctx.log(`${checked} US names checked · ${failed} could not be checked · new SEC evidence: ${withNew.length ? withNew.join(', ') : 'none'}`);
  // zzz1259 — the summary read for names with new evidence (Haiku, owner-approved, own USD ceiling — lib/us-thesis/auto-read)
  if (withNew.length && ctx.deadline - Date.now() > 240_000) {
    try {
      const kv = await import('./kv');
      await (await import('./us-thesis/auto-read')).runAutoRead(withNew, {
        call: ctx.call, deadline: ctx.deadline, log: ctx.log,
        kv: { get: (k) => kv.kvGet(k), set: (k, v, ttl) => kv.kvSet(k, v, ttl), setNX: (k, v, ttl) => kv.kvSetNX(k, v, ttl), del: (k) => kv.kvDel(k), incrByFloat: (k, by, ttl) => kv.kvIncrByFloat(k, by, ttl) },
      });
    } catch (e: any) { ctx.log(`auto-read could not run: ${String(e?.message || e).slice(0, 160)}`); }
  }
  return { ok: checked > 0 && failed <= Math.ceil(checked / 2), status: 200, error: checked === 0 ? 'no names checked' : null };
}

// ── the job list (schedules copied from the workflows; keep docs/SCHEDULING.md in step) ─────────────────────────

const BRIDGE = 'vercel-cron-bridge.yml';
const BOOK = 'book-watch.yml';
function screenerBuildJob(market: 'IN' | 'US'): (ctx: JobCtx) => Promise<JobOutcome> {
  return async (ctx) => {
    if (await (await import('./screener/external-runner')).shouldDeferToExternal(market)) {
      return { ok: true, status: 200, error: 'A recent completed GitHub build is available; Railway stays ready as fallback' };
    }
    return http('POST', `/api/v1/cron/build-screener?market=${market}`, 840_000)(ctx);
  };
}
export const APP_JOBS: readonly AppJob[] = [
  // vercel-cron-bridge.yml — POST for /api/v1/* and /api/market/*, GET for /api/bot/* (their POST is the Telegram webhook)
  { name: 'refresh-earnings-calendar', crons: ['7 1 * * *'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/refresh-earnings-calendar', run: http('POST', '/api/v1/cron/refresh-earnings-calendar', 240_000) },
  { name: 'intelligence-compute', crons: ['7 4 * * 1-5', '7 7 * * 1-5', '7 10 * * 1-5', '37 12 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'POST /api/market/intelligence/compute', run: http('POST', '/api/market/intelligence/compute', 240_000) },
  // zzz1289 — Theme Cycle history (long daily histories, falls of 15%+): rebuilt once a day after each market's close.
  { name: 'theme-cycle-in', crons: ['23 11 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'GET /api/market/theme-cycle?region=india&refresh=1', run: http('GET', '/api/market/theme-cycle?region=india&refresh=1', 150_000) },
  // zzz1291 — Market Leadership regime-change alert: rebuild the payload after each close and tell the owner once when the regime changes.
  { name: 'leadership-regime-in', crons: ['13 11 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/market-leadership/regime-watch (India regime vs last on file → notifyOwnerOnce ALERTS)', run: async (ctx) => (await import('./market-leadership/regime-watch')).regimeWatchJob(ctx, 'IN') },
  { name: 'leadership-regime-us', crons: ['43 21 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/market-leadership/regime-watch (USA regime vs last on file → notifyOwnerOnce ALERTS)', run: async (ctx) => (await import('./market-leadership/regime-watch')).regimeWatchJob(ctx, 'US') },
  // zzz1428 — book alerts as push notices: India after its close; USA in the Kassel morning (the close is at 22:00 there).
  { name: 'book-watch-in', crons: ['47 11 * * 1-5', '47 15 * * 1-5'], timeoutMs: 5 * MIN, workflow: BRIDGE, does: 'in-process: lib/book-watch-server (new sell signals and results due on India holdings → push, each once; no AI)', run: async (ctx) => (await import('./book-watch-server')).bookWatchJob(ctx, 'IN') },
  { name: 'book-watch-us', crons: ['10 6 * * 2-6', '52 14 * * 1-5', '35 20 * * 1-5'], timeoutMs: 5 * MIN, workflow: BRIDGE, does: 'in-process: lib/book-watch-server (new sell signals and results due on US holdings → push, each once; no AI)', run: async (ctx) => (await import('./book-watch-server')).bookWatchJob(ctx, 'US') },
  // zzz1483 — autopilot: automatic price alerts at the sell line / planned price, trades noted, old decisions checked (rules only, no AI).
  // Both DMA screens share a single email per exchange session. Rechecks allow for late bars and quiet hours.
  { name: 'dma-support-brief-in', crons: ['18 12-17 * * 1-5'], timeoutMs: 3 * MIN, workflow: BRIDGE, does: 'in-process: India support email after the close', run: async (ctx) => (await import('./command-center/support-job')).supportJob(ctx, 'IN') },
  { name: 'dma-support-brief-us', crons: ['18 23 * * 1-5', '18 0-3 * * 2-6', '18 5-9 * * 1-6'], timeoutMs: 3 * MIN, workflow: BRIDGE, does: 'in-process: US support email after the close or after quiet hours', run: async (ctx) => (await import('./command-center/support-job')).supportJob(ctx, 'US') },
  // Separate delivery slots and receipts keep provider retries independent.
  { name: 'ipo-vwap-mail-in', crons: ['24 12-17 * * 1-5'], timeoutMs: 3 * MIN, workflow: BRIDGE, does: 'in-process: India IPO VWAP email after the close', run: async (ctx) => (await import('./command-center/support-job')).ipoMailJob(ctx, 'IN') },
  { name: 'ipo-vwap-mail-us', crons: ['24 23 * * 1-5', '24 0-3 * * 2-6', '24 5-9 * * 1-6'], timeoutMs: 3 * MIN, workflow: BRIDGE, does: 'in-process: US IPO VWAP email after the close or after quiet hours', run: async (ctx) => (await import('./command-center/support-job')).ipoMailJob(ctx, 'US') },
  // zzz1484 — two UTC hours each because of summer time; lib/daily-digest acts only at 07 and 22 o'clock Berlin
  { name: 'daily-digest', crons: ['30 5,6 * * 1-5', '15 20,21 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/daily-digest (morning message 07:30 and evening message 22:15 Berlin, from stored data; no AI)', run: async (ctx) => (await import('./daily-digest')).digestJob(ctx) },
  // zzz1485 — two UTC hours each because of summer time; lib/review.reviewDue acts only at the right Berlin hour
  { name: 'reviews', crons: ['0 15,16 * * 0', '30 7,8 1 * *', '40 21 31 12 *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'in-process: lib/review-server (week review Sunday 17:00, month review on the 1st, year review on 31 December, Berlin; no AI)', run: async (ctx) => (await import('./review-server')).reviewJob(ctx) },
  { name: 'autopilot-in', crons: ['12 3 * * 1-5', '11 12 * * 1-5'], timeoutMs: 9 * MIN, workflow: BRIDGE, does: 'in-process: lib/autopilot-server (automatic price alerts for India holdings and awaited names, trades noted, old decisions checked; no AI)', run: async (ctx) => (await import('./autopilot-server')).autopilotJob(ctx, 'IN') },
  { name: 'autopilot-us', crons: ['41 13 * * 1-5', '33 5 * * 2-6'], timeoutMs: 9 * MIN, workflow: BRIDGE, does: 'in-process: lib/autopilot-server (automatic price alerts for US holdings and awaited names, trades noted, old decisions checked; no AI)', run: async (ctx) => (await import('./autopilot-server')).autopilotJob(ctx, 'US') },
  // zzz1424 — Rotation & Leadership: after each close the theme board first, then the scores, daily feed, lists and track record built on it.
  { name: 'rotation-engine-in', crons: ['37 11 * * 1-5', '52 14 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/market/theme-rotation?region=india&refresh=1, then /api/market/rotation-engine?market=india&refresh=1 (no AI)', run: rotationJob('india') },
  { name: 'rotation-engine-us', crons: ['17 23 * * 1-5', '19 3 * * 2-6'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/market/theme-rotation?region=us&refresh=1, then /api/market/rotation-engine?market=us&refresh=1 (no AI)', run: rotationJob('us') },
  { name: 'theme-cycle-us', crons: ['53 21 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'GET /api/market/theme-cycle?region=us&refresh=1', run: http('GET', '/api/market/theme-cycle?region=us&refresh=1', 150_000) },
  { name: 'strategic-hires', crons: ['43 11,15 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/strategic-hires-server (zzz1354 — reads up to 60 new NSE appointment PDFs from the filing archive; no AI)', run: async () => {
    const { strategicHires } = await import('./strategic-hires-server');
    const v = await strategicHires({ force: true, readBudget: 60, timeMs: 150_000 });
    console.log('[strategic-hires]', v.counts.senior, 'senior hires, read', v.counts.readNow, 'now,', v.counts.waiting, 'waiting', v.note || '');
    return { ok: v.ok, status: v.ok ? 200 : 503, error: v.ok ? null : v.note || null };
  } },
  { name: 'macro-warm', crons: ['7 22 * * 1-5'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'GET /api/market/macro-cycle?refresh=1 (zzz1310f — FRED + market data for /macro)', run: http('GET', '/api/market/macro-cycle?refresh=1', 150_000) },
  { name: 'earnings-guidance-ingest', crons: ['15 4 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'POST /api/market/earnings-guidance/ingest', run: http('POST', '/api/market/earnings-guidance/ingest', 240_000) },
  { name: 'movers-alert', crons: ['35 4 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/bot/movers-alert?mode=full', run: http('GET', '/api/bot/movers-alert?mode=full', 240_000) },
  { name: 'watchlist-alert', crons: ['50 4 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/bot/watchlist-alert?mode=full', run: http('GET', '/api/bot/watchlist-alert?mode=full', 240_000) },
  { name: 'eo-blockbuster-morning', crons: ['30 5 * * *'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/bot/eo-blockbuster-alert', run: http('GET', '/api/bot/eo-blockbuster-alert', 240_000) },
  { name: 'eo-blockbuster-evening', crons: ['30 15 * * *'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'GET /api/bot/eo-blockbuster-alert', run: http('GET', '/api/bot/eo-blockbuster-alert', 240_000) },
  { name: 'prewarm-earnings', crons: ['7 3 * * *', '7 6 * * *', '7 11 * * *', '7 14 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/prewarm-earnings', run: http('POST', '/api/v1/cron/prewarm-earnings', 240_000) },
  { name: 'prewarm-us-earnings', crons: ['20 1 * * 2-6', '40 1 * * 2-6', '20 5 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/prewarm-us-earnings?sessions=30', run: http('POST', '/api/v1/cron/prewarm-us-earnings?sessions=30', 240_000) },
  { name: 'refresh-us-bench', crons: ['45 5 * * *'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/refresh-us-bench', run: http('POST', '/api/v1/cron/refresh-us-bench', 240_000) },
  { name: 'refresh-guidance', crons: ['10 13 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/refresh-guidance', run: http('POST', '/api/v1/cron/refresh-guidance', 240_000) },
  { name: 'archive-to-postgres', crons: ['30 19 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/archive-to-postgres?months=2&ahead=1', run: http('POST', '/api/v1/cron/archive-to-postgres?months=2&ahead=1', 240_000) },
  // zzz897: the month comes from the SLOT's date, never the clock (a run after midnight UTC on the 1st still ingests the month that just ended)
  { name: 'hub-ingest', crons: ['7 18 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'POST /api/market/earnings?ingest=1&force=1&month=<slot month>', run: http('POST', (s) => `/api/market/earnings?ingest=1&force=1&month=${ym(s)}`, 240_000) },
  { name: 'hub-ingest-next', crons: ['15 18 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'POST /api/market/earnings?ingest=1&force=1&month=<slot month + 1>', run: http('POST', (s) => `/api/market/earnings?ingest=1&force=1&month=${ym(s, 1)}`, 240_000) },
  // zzz938 — our own stock screener (USA): Nasdaq list + SEC figures + Yahoo prices, after the US close on weekdays
  { name: 'build-screener-us', crons: ['45 14,18,22 * * 1-5', '45 2 * * 2-6'], timeoutMs: 15 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/build-screener?market=US (Railway fallback when external runner is enabled)', run: screenerBuildJob('US') },
  // zzz1423 — new screener fields reach the USA within the hour after a deploy, not at its next slot (does nothing when up to date)
  { name: 'screener-fill-us', crons: ['35 * * * *'], timeoutMs: 15 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/build-screener?market=US, only when the stored snapshot was written by older code (lib/screener/rows-version)', run: async (ctx) => {
    if (!(await (await import('./screener/rows-version')).snapshotOutdated('US'))) return { ok: true, status: 200 };
    return http('POST', '/api/v1/cron/build-screener?market=US', 840_000, { retry: false })(ctx);
  } },
  // The 90-day concall scan needs heavy upstream fetches when Redis windows expire. Run hourly rather than three times/hour so page navigation isn't competing with repeated 85s rebuilds.
  // zzz1212 — Transformation Radar coverage: read the next ≤150 unread transcripts / investor presentations / results documents
  // (newest first) so coverage reaches the whole window instead of the newest 80; every result is stored per document.
  { name: 'radar-coverage', crons: ['7 * * * *'], timeoutMs: 3 * MIN, workflow: BRIDGE, does: 'GET /api/v1/concall-intel/transformation-screener?days=90&coverage=1 (reads the next unread concall documents into the radar)', run: http('GET', '/api/v1/concall-intel/transformation-screener?days=90&limit=1&coverage=1', 120_000) },
  // Daily rolling coverage including closed days, plus bounded trading and close-file refreshes.
  { name: 'build-screener-in', crons: ['5 2 * * *', '45 3 * * 1-5', '15,45 4-9 * * 1-5', '5,25,45 10-13 * * 1-5', '5 15 * * 1-5', '45 16 * * 1-5'], timeoutMs: 15 * MIN, workflow: BRIDGE, does: 'POST /api/v1/cron/build-screener?market=IN (Railway fallback when external runner is enabled)', run: screenerBuildJob('IN') },
  // book-watch.yml — all GET
  { name: 'refresh-bench', crons: ['4 3 * * *'], timeoutMs: 4 * MIN, workflow: BOOK, does: 'GET /api/v1/cron/refresh-bench', run: http('GET', '/api/v1/cron/refresh-bench', 90_000) },
  { name: 'book-watch', crons: ['30 5 * * 1-5', '4 12 * * 1-5', '4 15 * * 1-6'], timeoutMs: 5 * MIN, workflow: BOOK, does: 'GET /api/v1/cron/refresh-bench, then GET /api/v1/cron/book-watch', run: bookWatchJob },
  { name: 'eo-bb-evening', crons: ['30 13 * * *'], timeoutMs: 4 * MIN, workflow: BOOK, does: 'GET /api/bot/eo-blockbuster-alert', run: http('GET', '/api/bot/eo-blockbuster-alert', 90_000) },
  { name: 'user-alerts', crons: ['45 4-9 * * 1-5', '45 15 * * 1-5', '45 19 * * 1-5'], timeoutMs: 4 * MIN, workflow: BOOK, does: 'GET /api/v1/cron/user-alerts', run: http('GET', '/api/v1/cron/user-alerts', 90_000) },
  // single-purpose workflows
  { name: 'refresh-movers', crons: ['30 3 * * 1-5', '30 5 * * 1-5', '30 7 * * 1-5', '2 9 * * 1-5', '15 10 * * 1-5', '45 10 * * 1-5', '30 11 * * 1-5', '30 12 * * 1-5', '30 13 * * 1-5', '30 15 * * 1-5'], timeoutMs: 6 * MIN, workflow: 'refresh-movers.yml', does: 'GET /api/market/quotes?market=india|us&refresh=1', run: moversJob },
  { name: 'refresh-news-feed', crons: ['9 * * * *'], timeoutMs: 6 * MIN, workflow: 'refresh-news-feed.yml', does: 'POST /api/v1/news/refresh, GET /api/v1/news?market=all, GET /api/v1/news/in-play', run: newsFeedJob },
  // A blocked RSS/SEC refresh must not occupy the single heavy-job slot for ~3.5 minutes with a doomed retry.
  // The next 15-minute slot retries naturally; SWR keeps the last-good feed for readers.
  { name: 'refresh-special-situations', crons: ['*/15 3-12 * * 1-5', '11 13-23 * * *', '11 0-2 * * *'], timeoutMs: 90_000, workflow: 'refresh-special-situations.yml', does: 'GET /api/v1/special-situations/feed?refresh=1&view=counts', run: http('GET', '/api/v1/special-situations/feed?refresh=1&view=counts', 60_000, { retry: false }) },
  { name: 'refresh-guidance-upgrades', crons: ['10 * * * *'], timeoutMs: 12 * MIN, workflow: 'refresh-guidance-upgrades.yml', does: 'GET /api/v1/guidance-upgrades (30D, 120D), GET /api/v1/guidance-universe, POST /api/v1/intel-archive', run: guidanceUpgradesJob },
  { name: 'guidance-board', crons: ['28 * * * *'], timeoutMs: 15 * MIN, workflow: BRIDGE, does: 'GET /api/v1/guidance-board?refresh=1 for the USA and India (Raise board, no AI)', run: guidanceBoardJob },
  { name: 'daily-summary', crons: ['30 16 * * 1-5'], timeoutMs: 4 * MIN, workflow: 'daily-summary.yml', does: 'POST /api/v1/cron/daily-summary', run: http('POST', '/api/v1/cron/daily-summary', 60_000) },
  { name: 'data-watch', crons: ['30 5 * * *', '30 10 * * 1-5', '30 14 * * 1-5'], timeoutMs: 15 * MIN, workflow: 'data-watch.yml', does: 'GET /api/v1/cron/data-watch (heals what it can)', run: dataWatchJob },
  { name: 'ai-verify', crons: ['35 * * * *'], timeoutMs: 8 * MIN, workflow: 'ai-verify.yml', does: 'POST /api/v1/ai-verify, up to 4 rounds (100 claims, $1.50 a run)', run: aiVerifyJob },
  { name: 'ai-guidance-extract', crons: ['50 * * * *'], timeoutMs: 23 * MIN, workflow: 'ai-guidance-extract.yml', does: 'POST /api/v1/guidance-extract, rounds for up to 20 min (a twelfth of GUIDANCE_EXTRACT_DAILY_USD a run, $0.25–$2; up to $2 a run while a zzz928 extra allowance is active)', run: guidanceExtractJob },
  // zzz1211: a second slot in the Indian results evening (17:20–00:20 IST)
  // zzz1221 — every 20 min while Indian companies file (09:30–23:30 IST), hourly otherwise
  { name: 'results-pdf', crons: ['20 * * * *', '0,40 4-17 * * 1-6'], timeoutMs: 7 * MIN, workflow: 'results-pdf.yml', does: 'POST /api/v1/results-pdf?max_items=40&max_usd=0.30', run: resultsPdfJob },
  { name: 'score-ai-ledger', crons: ['20 2 * * *'], timeoutMs: 25 * MIN, workflow: 'score-ai-ledger.yml', does: 'GET /api/v1/ai/desk (us, india), then GET /api/v1/ai/ledger?score=1 up to 6 passes', run: scoreLedgerJob },
  { name: 'ai-eval', crons: ['41 3 * * 1'], timeoutMs: 6 * MIN, workflow: 'ai-eval.yml', does: 'GET /api/v1/ai-eval?run=1 (fails below precision 0.90 / recall 0.80)', run: aiEvalJob },
  { name: 'daily-research-gainers-us', crons: ['30 21 * * 1-5'], timeoutMs: 45 * MIN, workflow: 'daily-research.yml', does: 'US gainers: GET /api/v1/ai-gainers, POST /api/v1/ai-gainers/research rounds', run: (ctx) => gainersJob(ctx, 'US') },
  { name: 'daily-research-portfolio', crons: ['13 14 * * *'], timeoutMs: 45 * MIN, workflow: 'daily-research.yml', does: 'GET /api/v1/book/state, /api/v1/thesis/recent-reporters, /api/v1/india/ai-summary per reporter', run: (ctx) => portfolioJob(ctx) },
  // zzz911 — India earnings alerts moved from Claude scheduled tasks into the app (rules only, no AI; lib/india-earnings-alert).
  // App-only jobs (no workflow ever ran them); the manual button lives in book-watch.yml like the other owner alerts.
  { name: 'in-earnings-alert', crons: ['27 4-16 * * 1-6'], timeoutMs: 3 * MIN, workflow: BOOK, does: 'GET /api/v1/cron/india-earnings-alert (new Blockbuster/Strong preset passers, sent once each)', run: http('GET', '/api/v1/cron/india-earnings-alert', 90_000) },
  { name: 'in-earnings-eod', crons: ['37 15 * * 1-5'], timeoutMs: 3 * MIN, workflow: BOOK, does: 'GET /api/v1/cron/india-earnings-eod (evening check-in, always one message)', run: http('GET', '/api/v1/cron/india-earnings-eod', 90_000) },
  // zzz912 — was two Claude scheduled tasks (US hours every 2 h, late after-close sweep 20:00–22:00 ET). Rules only, no AI.
  { name: 'us-earnings-watch', crons: ['7 11-23/2 * * 1-5', '7 0-2 * * 2-6'], timeoutMs: 27 * MIN, workflow: 'us-earnings-watch.yml', does: 'GET /api/v1/cron/us-earnings-watch (graded-us → US Quality Preset, under $30B → one ranked alert of new names)', run: http('GET', '/api/v1/cron/us-earnings-watch', 12 * MIN) },
  // zzz963 — lowered-outlook check on US BLOCKBUSTER/STRONG rows (filing text free; AI web search ≤ US_GUIDE_CHECK_DAILY_USD a day).
  { name: 'us-evidence-check', crons: ['23 13 * * 1-5', '37 21 * * 1-5', '17 23 * * 1-5'], timeoutMs: 40 * MIN, workflow: BRIDGE, does: 'GET /api/v1/us-thesis/check-all (EDGAR discovery for every US book + bench name, no model; new 10-Q / 10-K / 8-K 2.02 → NEW EVIDENCE AVAILABLE; zzz1259 then reads ≤ 8 such names with Haiku within US_AUTO_READ_DAILY_USD, default $0.30 a day)', run: usEvidenceCheckJob },   // zzz1256 — before the US open, after the close (10-Q / releases land 20:00–22:00 UTC) and late
  { name: 'us-guide-check', crons: ['37 13-23/2 * * 1-5', '37 1 * * 2-6'], timeoutMs: 6 * MIN, workflow: 'us-earnings-watch.yml', does: 'in-process: lib/us-guide-check runUsGuideChecks (top-tier US rows of the last 6 sessions; filing text, then AI web search within the daily ceiling)', run: async () => {
    const r = await (await import('./us-guide-check')).runUsGuideChecks({ budgetMs: 5 * MIN });
    console.log('[us-guide-check]', JSON.stringify(r));
    return { ok: true, status: 200 };
  } },
  // zzz1166 — Transformational Gainers: each stored gainers session (≤ 14 days back) is saved to the 60-day board, then the
  // strongest new events get the AI multibagger read (≤ 12 a call, ≤ 60 a day in total).
  { name: 'inflection-radar', crons: ['11 2,8,14,20 * * *'], timeoutMs: 5 * MIN, workflow: BRIDGE, does: 'in-process: lib/inflection/server inflectionRadar(force) — industry news searches + archive → abnormal-signal scores; by hand: GET /api/v1/inflection-radar?force=1', run: async () => {   // zzz1235
    const r = await (await import('./inflection/server')).inflectionRadar(true);
    console.log('[inflection-radar]', r.industries.map((i) => `${i.id}:${i.top}`).join(' '));
    return { ok: true, status: 200 };
  } },
  // zzz1310c — Capex Tracker news: capex sightings from the app's own feeds (NSE / BSE filing windows, news archive, gainers
  // CAPACITY events, Signals, Transformation Radar lines) → Postgres capex_event. No AI; ≤ 12 filing PDFs read a run.
  // First run backfills 120 days of filings + 180 days of news. By hand: POST /api/v1/capex?run=1.
  // zzz1330e — India filing archive for Command Center Events (NSE whole-exchange day lists → Postgres filing_archive; back-fills a year)
  { name: 'filing-archive-in', crons: ['37 4,7,10,13,16 * * 1-5', '37 2 * * 0,6'], timeoutMs: 9 * MIN, workflow: BRIDGE, does: 'in-process: lib/command-center/filing-archive runFilingArchive (today + 2 days, then back-fill to 365 days)', run: async () => {
    const r = await (await import('./command-center/filing-archive')).runFilingArchive(6 * MIN);
    console.log('[filing-archive-in]', r.days.length, 'days', r.stored, 'stored', r.notes.slice(0, 4).join(' | '));
    // zzz1368 — rows carrying another company's filing line (the 1 Dec L&T leak) are removed from every store
    const purged = await (await import('./filing-leak-server')).purgeLeakedFilings();
    if (purged.transformational + purged.intel + purged.archive) console.log('[filing-archive-in] removed other companies\' filings', JSON.stringify(purged));
    return { ok: r.ok, status: r.ok ? 200 : 503, error: r.ok ? null : r.notes[0] || null };
  } },
  { name: 'capex-news', crons: ['19 4,10,16 * * *'], timeoutMs: 9 * MIN, workflow: BRIDGE, does: 'in-process: lib/capex/server collectCapex (filings + news + gainers + signals + radar → capex_event); by hand: POST /api/v1/capex?run=1', run: async () => {
    const r = await (await import('./capex/server')).collectCapex({ budgetMs: 7 * MIN });
    console.log('[capex-news]', r.days, 'days', JSON.stringify(r.bySource), r.notes.join(' | '));
    return { ok: r.ok, status: 200 };
  } },
  // zzz1441 — cards graded on parent-only figures are graded again on the group's figures (stored pages only, no outside calls, no AI)
  { name: 'india-basis-check', crons: ['35 14 * * *', '5 16 * * *', '50 1 * * *'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'in-process: lib/india-basis-server repairIndiaBasis (graded days of the last 80 days against the stored group accounts)', run: async () => {
    const r = await (await import('./india-basis-server')).repairIndiaBasis();
    console.log('[india-basis-check]', r.sessions, 'sessions', r.changed.length, 'cards corrected', JSON.stringify(r.count), JSON.stringify(r.changed.slice(0, 40)), 'bench', JSON.stringify(r.bench));
    return { ok: r.ok, status: r.ok ? 200 : 500 };   // zzz1454 — a run that could judge nothing is a failure, not a success
  } },
  // zzz1450 — no India result missing: cards on the wrong day are moved, companies with figures and no card are graded and added
  { name: 'india-coverage', crons: ['25 3,8,12,15,18,21 * * *'], timeoutMs: 20 * MIN, workflow: BRIDGE, does: 'in-process: lib/india-coverage-server runIndiaCoverage (graded days against the stock list, the results calendar and the filing archive; GET graded?cover=1 in eights)', run: async (ctx) => {
    const r = await (await import('./india-coverage-server')).runIndiaCoverage(async (p) => { const a = await ctx.call(p, { method: 'GET', timeoutMs: 3 * MIN, retry: false }); return a.ok ? a.json : null; }, { budgetMs: 15 * MIN });
    console.log('[india-coverage]', r.quarter, r.shown, 'of', r.expected, 'shown, moved', r.moved, 'added', r.added.length, 'waiting', r.waiting.length, 'small', r.small.length, r.notes.join(' | '));
    return { ok: r.expected > 0, status: 200 };
  } },
  // zzz1442 — US cards still on press-release figures (or under a note / preferred symbol) graded again from the 10-Q data (SEC only, no AI)
  { name: 'us-final-grades', crons: ['40 5 * * 2-6'], timeoutMs: 20 * MIN, workflow: BRIDGE, does: 'in-process: lib/us-final-grades-server refreshFinals (bench + last 60 graded-us sessions; GET graded-us?tickers= in fours)', run: async (ctx) => {
    const r = await (await import('./us-final-grades-server')).refreshFinals(async (p) => (await ctx.call(p, { method: 'GET', timeoutMs: 3 * MIN, retry: false })).json, { budgetMs: 15 * MIN });
    console.log('[us-final-grades]', r.looked, 'sessions', r.wanted, 'wanted', JSON.stringify(r.updated.slice(0, 40)));
    return { ok: true, status: 200 };
  } },
  // zzz1364 — India earnings track record: grades vs the later share move (NSE daily files, no AI) → KV eo-track:v2:IN
  { name: 'eo-track-record', crons: ['5 14 * * 1-5'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'in-process: lib/eo-track-record-server buildTrackRecordIn (graded sessions × NSE bhav ratios); by hand: GET /api/v1/earnings/track-record?run=1', run: async () => {
    const r = await (await import('./eo-track-record-server')).buildTrackRecordIn({ budgetMs: 8 * MIN });
    console.log('[eo-track-record]', r.sessions, 'sessions', r.priced, 'priced of', r.events, 'missing days', r.daysMissing.length);
    return { ok: r.sessions > 0, status: 200 };
  } },
  // zzz1410 — the same record for the USA: ~2,000 daily price series, so once a week (Saturday); Sunday is the second try
  { name: 'eo-track-record-us', crons: ['25 6 * * 6', '25 6 * * 0'], timeoutMs: 25 * MIN, workflow: BRIDGE, does: 'in-process: lib/eo-track-record-server buildTrackRecordUs (saved graded-us sessions × daily bars; free, no AI)', run: async (ctx) => {
    const m = await import('./eo-track-record-server');
    const last = await m.readTrackRecord('US');
    if (last && Date.now() - Date.parse(last.at) < 2 * 86_400_000) return { ok: true, status: 200 };
    const r = await m.buildTrackRecordUs(async (d) => (await ctx.call(`/api/v1/earnings/graded-us?date=${d}&days=1&cache_only=1`, { method: 'GET', timeoutMs: 40_000, retry: false })).json, { budgetMs: 18 * MIN });
    ctx.log(`${r.priced} priced of ${r.events}, ${r.unreadSessions} without prices`);
    return { ok: r.priced > 0, status: 200 };
  } },
  { name: 'transformational-archive', crons: ['17 3 * * 2-6', '23 12 * * 1-5', '43 13 * * 1-5', '27 17 * * 1-5', '47 23 * * 1-5'],   // zzz1188/1189 — + 17:53 / 19:13 / 22:57 IST: today's India gainers (swept from 16:20 IST, sometimes finishing late evening) reach the board the same day
    timeoutMs: 12 * MIN, workflow: 'daily-research.yml', does: 'GET /api/v1/ai-gainers/research?archive=1&lite=1 for the stored sessions of the last 14 days (IN + US), then POST /api/v1/transformational/ai {auto} per market', run: transformationalJob },
  // zzz913 — Daily Gainers Brief (was a Claude scheduled task). Logic in lib/gainers-brief.ts (loaded lazily: no import edit here).
  // zzz1248 — + 14:41 / 17:41 UTC (20:11 / 23:11 IST; the research treats the session as today only until midnight IST):
  // one missed slot no longer loses the day
  { name: 'gainers-in-backup', crons: ['41 11,14,17 * * 1-5'], timeoutMs: 40 * MIN, workflow: 'daily-research.yml', does: 'GET /api/v1/ai-gainers/research?market=IN; only when GitHub’s gainers-in sweep is missing or stalled: GET /api/v1/ai-gainers?market=IN, POST /api/v1/ai-gainers/research rounds (no re-process)', run: async (ctx) => (await import('./gainers-brief')).gainersInBackupJob(ctx) },
  { name: 'gainers-brief-in', crons: ['57 11 * * 1-5', '37 12 * * 1-5', '31 13 * * 1-5'], timeoutMs: 4 * MIN, workflow: 'gainers-brief.yml', does: 'POST /api/v1/cron/gainers-brief?final=0 (sends when the sweep is complete); the 13:31 slot sends with final=1 (PARTIAL when incomplete)', run: async (ctx) => (await import('./gainers-brief')).gainersBriefJob(ctx) },
  // zzz1055 — FII / DII flows: NSE provisional every 15 min 13:00–15:30 UTC until today's row is in (no NSE call after that),
  // NSDL confirmed figure + new fortnight sector report at 15:30 / 17:45 / 04:20 UTC, history backfill in small chunks.
  // Crons = lib/fii-dii/schedule FII_DII_CRONS (a test keeps them equal). By hand: POST /api/v1/fii-dii?run=1 (service key).
  { name: 'fii-dii', crons: ['0,15,30,45 13-14 * * 1-5', '0,15,30 15 * * 1-5', '45 17 * * 1-5', '20 4 * * 1-5', '55 0-11,16-23 * * *', '55 12-15 * * 0,6'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/fii-dii/job fiiDiiJob (NSE fiidiiTradeReact → fii_dii_daily; NSDL daily + fortnight sector reports; NSE participant OI; Nifty closes; hourly :55 backfill slots until history is complete)', run: async (ctx) => (await import('./fii-dii/job')).fiiDiiJob(ctx) },
  // zzz1301 — Options Ideas: scan the optionable universe after each close (USA: liquid ≥ $2B names; India: NSE F&O stocks),
  // live chains for the best ideas, then grade the live track record. In-process, no AI.
  { name: 'options-ideas-us', crons: ['52 21 * * 1-5'], timeoutMs: 25 * MIN, workflow: BRIDGE, does: 'in-process: lib/options-ideas/server runScan(US) + gradeLog (setups, grades, option plans → KV options-ideas:v1:scan:US; track record options-ideas:v1:log)', run: async () => {
    const m = await import('./options-ideas/server'); const s = await m.runScan('US'); await m.gradeLog();
    return s.scanned > 0 ? { ok: true, status: 200 } : { ok: false, status: 503, error: 'no company could be read' };
  } },
  { name: 'options-ideas-in', crons: ['27 11 * * 1-5'], timeoutMs: 25 * MIN, workflow: BRIDGE, does: 'in-process: lib/options-ideas/server runScan(IN) + gradeLog (NSE F&O stocks)', run: async () => {
    const m = await import('./options-ideas/server'); const s = await m.runScan('IN'); await m.gradeLog();
    return s.scanned > 0 ? { ok: true, status: 200 } : { ok: false, status: 503, error: 'no company could be read' };
  } },
  // zzz1301e — near the close, re-read the live option chains for the stored A+ / A ideas (real bid / ask, OI, spread).
  // 09:41 UTC = 15:11 IST (India); 19:41 / 20:41 UTC = ~20 min before the US close in summer / winter time.
  { name: 'options-ideas-chains', crons: ['41 9 * * 1-5', '41 19,20 * * 1-5'], timeoutMs: 10 * MIN, workflow: BRIDGE, does: 'in-process: lib/options-ideas/server refreshChains (09:41 UTC India, 19:41 / 20:41 UTC USA)', run: async (ctx) => {
    const m = await import('./options-ideas/server'); const r = await m.refreshChains(ctx.slot.getUTCHours() < 12 ? 'IN' : 'US');
    return { ok: true, status: 200, error: r.refreshed ? null : 'no stored A+ / A ideas to refresh' };
  } },
  // zzz1259 — Choke-Point Themes refreshed weekly (owner approved 11 Nov; it had last run 2 Nov because it only ran on a click).
  // Sunday 05:10 UTC; skipped when the last report is under 4 days old; at most 2 attempts a ISO week (a failed run keeps the last good report).
  { name: 'choke-themes-weekly', crons: ['10 5 * * 0', '10 5 * * 1'],   // zzz1262: Monday = the second try when Sunday's run failed (skipped when the report is fresh)
    timeoutMs: 15 * MIN, workflow: BRIDGE, does: 'in-process: lib/choke-themes/run runChoke (one stronger-model run; skipped if the report is < 4 days old; ≤ 2 attempts a week; runChoke keeps its own limit of 6 runs a day)', run: async (ctx) => (await import('./choke-themes/weekly')).chokeWeeklyJob(ctx) },
  // zzz914 — owner briefs moved in from Claude scheduled tasks (they needed the owner's Mac awake; the book is on the server now).
  // Morning conviction brief: 04:29 UTC Mon–Fri (≈06:30 Berlin). Thesis watch: 02:15 UTC Mon–Fri (≈07:45 IST). The route sends
  // once per day; a run that composed but could not deliver (no channel set up) reports ok=false so the heartbeat shows it.
  // zzz1305 — the Daily Best Picks email: every Tier-1 source + confirmation, confluence-ranked, once a weekday at 13:40 UTC (14:40 Berlin):
  // India has closed and been processed, US results are out, 50 min before the US open. No AI. Not retried (send-once key guards a re-send).
  { name: 'best-picks', crons: ['40 13 * * 1-5'], timeoutMs: 4 * MIN, workflow: 'owner-briefs.yml', does: 'POST /api/v1/cron/best-picks (stored data only, no AI)', run: async (ctx) => (await import('./owner-briefs/job')).ownerBriefJob(ctx, '/api/v1/cron/best-picks', false) },
  // zzz1310e — the Intelligence tab: one ranking over every hub's stock source (Best Picks collector + RS, technicals, screens,
  // special situations, filings, Signals, deals, theme radars). Stored data only, no AI. After the US close + build, after the India
  // close + options scan, and mid-day.
  // zzz1341 — the whole-market Next Cupid scan (owner, 8 Dec): every small / mid grower read with the Next Cupid rules; new strong
  // names (≥ 75, or +15 after a new quarter) sent once. India after the overnight results / screener re-reads and again midday;
  // USA after its evening results. Stored data only, no AI.
  { name: 'next-cupid-in', crons: ['13 2 * * 2-6', '13 12 * * 1-5'], timeoutMs: 12 * MIN, workflow: BRIDGE, does: 'in-process: lib/transformational/next-cupid-scan (India) → KV next-cupid:v1:scan:IN', run: async (ctx) => (await import('./transformational/next-cupid-scan')).nextCupidScanJob(ctx, 'IN') },
  { name: 'next-cupid-us', crons: ['43 23 * * 1-5'], timeoutMs: 12 * MIN, workflow: BRIDGE, does: 'in-process: lib/transformational/next-cupid-scan (USA) → KV next-cupid:v1:scan:US', run: async (ctx) => (await import('./transformational/next-cupid-scan')).nextCupidScanJob(ctx, 'US') },
  // zzz1409b — each company's own text for the Transformation Inflection screen, after the US scan stored the night's 8-K sentences
  // zzz1443 — the names of J-Curve, AI Screeners, Multibagger, Warrants and Inflection are stored after each session and measured later
  { name: 'list-record-in', crons: ['36 17 * * 1-5'], timeoutMs: 14 * MIN, workflow: BRIDGE, does: 'in-process: lib/list-record-server (names on each list + prices afterwards, no AI) → KV list-record:v1:IN', run: listRecordJob('IN') },
  { name: 'list-record-us', crons: ['33 4 * * 2-6'], timeoutMs: 14 * MIN, workflow: BRIDGE, does: 'in-process: lib/list-record-server → KV list-record:v1:US', run: listRecordJob('US') },
  // zzz1490 — Multibagger Bets: after the session's snapshot and before the list record that stores its names
  { name: 'bets-in', crons: ['8 14 * * 1-5'], timeoutMs: 14 * MIN, workflow: BRIDGE, does: 'in-process: lib/bets-server (stored data + daily prices, no AI) → KV bets:v2:IN', run: betsJob('IN') },
  { name: 'bets-us', crons: ['8 4 * * 2-6'], timeoutMs: 14 * MIN, workflow: BRIDGE, does: 'in-process: lib/bets-server → KV bets:v2:US', run: betsJob('US') },
  { name: 'bets-review-in', crons: ['26,56 14 * * 1-5'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'in-process: lib/bets-overall-server, one AI review of the new list per session (≤ $0.25, monthly cap)', run: betsReviewJob('IN') },
  { name: 'bets-review-us', crons: ['26,56 4 * * 2-6'], timeoutMs: 6 * MIN, workflow: BRIDGE, does: 'in-process: lib/bets-overall-server, one AI review of the new list per session (≤ $0.25, monthly cap)', run: betsReviewJob('US') },
  { name: 'ai-screen-text', crons: ['24 1 * * 2-6', '49 13 * * 1-5'], timeoutMs: 20 * MIN, workflow: BRIDGE, does: 'in-process: lib/ai-screeners/text-store (stored text only, no AI) → KV ai-screen-text:v1:<market>', run: async (ctx) => (await import('./ai-screeners/text-store')).textStoreJob(ctx) },
  { name: 'intelligence', crons: ['47 2 * * 2-6', '53 11 * * 1-5', '21 16 * * 1-5'], timeoutMs: 5 * MIN, workflow: BRIDGE, does: 'POST /api/v1/intelligence?refresh=1 (lib/intelligence/run: stored data only, no AI → KV intelligence-tab:v1:latest)', run: async (ctx) => {
    const r = await ctx.call('/api/v1/intelligence?refresh=1', { method: 'POST', timeoutMs: 230_000, retry: false });
    ctx.log(`counts ${JSON.stringify(r.json?.counts ?? {})}`);
    return r.ok && r.json?.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, error: r.json?.error || r.error || `HTTP ${r.status}` };
  } },
  // zzz1310e — the daily RS record (rank per company) for the RS Scanner's rank change, after each market's snapshot build.
  { name: 'rs-history-in', crons: ['7 12 * * 1-5'], timeoutMs: 2 * MIN, workflow: BRIDGE, does: 'in-process: lib/rs-scanner/server recordRsHistory(IN) → KV rs-hist:v1:IN:<date>', run: async () => {
    const r = await (await import('./rs-scanner/server')).recordRsHistory('IN');
    return r.ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: r.error || null };
  } },
  { name: 'rs-history-us', crons: ['7 23 * * 1-5'], timeoutMs: 2 * MIN, workflow: BRIDGE, does: 'in-process: lib/rs-scanner/server recordRsHistory(US) → KV rs-hist:v1:US:<date>', run: async () => {
    const r = await (await import('./rs-scanner/server')).recordRsHistory('US');
    return r.ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: r.error || null };
  } },
  { name: 'conviction-catalyst-brief', crons: ['29 4 * * 1-5'], timeoutMs: 4 * MIN, workflow: 'owner-briefs.yml', does: 'POST /api/v1/cron/conviction-catalyst-brief (rules + stored research; AI only for new names, ≤ $0.05 a run)', run: async (ctx) => (await import('./owner-briefs/job')).ownerBriefJob(ctx, '/api/v1/cron/conviction-catalyst-brief', false) },
  // zzz1051 — document search: index new company documents (Postgres full text) and add meaning vectors within SEARCH_EMBED_DAILY_USD
  // (default $0.10 a UTC day). In-process; paid calls are never retried by the scheduler.
  // zzz1179 — the news feed keeps a few days; this keeps 180 (theme pulse, momentum). Reads the saved feed only, no outside fetch.
  { name: 'news-archive', crons: ['41 * * * *'], timeoutMs: 4 * MIN, workflow: BRIDGE, does: 'in-process: lib/news/archive archiveNews (saved news feed → Postgres news_archive, 180 days)', run: async () => {
    const r = await (await import('./news/archive')).archiveNews();
    return r.ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: r.error || null };
  } },
  { name: 'doc-search-index', crons: ['33 * * * *'], timeoutMs: 12 * MIN, workflow: BRIDGE, does: 'in-process: lib/doc-search/store runIndexJob (new documents → passages; embeddings within the daily ceiling); by hand: POST /api/v1/search?index=1', run: async () => {
    const r = await (await import('./doc-search/store')).runIndexJob({ budgetMs: 9 * MIN });
    console.log('[doc-search-index]', JSON.stringify({ ...r, byLevel: r.byLevel }));
    return r.ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: r.error || r.why };
  } },
  { name: 'portfolio-thesis-watch', crons: ['15 2 * * 1-5'], timeoutMs: 4 * MIN, workflow: 'owner-briefs.yml', does: 'POST /api/v1/cron/portfolio-thesis-watch (stored research only, no AI, no price)', run: async (ctx) => (await import('./owner-briefs/job')).ownerBriefJob(ctx, '/api/v1/cron/portfolio-thesis-watch', true) },
];

/**
 * zzz1054 — LIGHT jobs: in-process work that runs every minute (or nearly) and must not cost Redis commands each time.
 * They take no Redis slot lock (the job claims its own minute in Postgres, so two server copies never both run it), do not
 * count toward MAX_CONCURRENT, and post their heartbeat at most every `heartbeatEveryMin` minutes (or at once when ok flips).
 * They are not in APP_JOBS (whose lock / window rules are for slot jobs) but are shown by /api/v1/cron/schedule.
 */
export interface LightJob {
  name: string;
  crons: readonly string[];
  heartbeatEveryMin: number;
  does: string;
  run: () => Promise<JobOutcome>;
}
export const LIGHT_JOBS: readonly LightJob[] = [
  { name: 'allocation-breadth', crons: ['*/5 * * * *'], heartbeatEveryMin: 60,
    does: 'in-process: TradingView session breadth for the US paper allocation alert',
    run: async () => (await import('./allocation-breadth-server')).checkAllocationBreadth() },
  // zzz1455 — the season's results of both markets in one list, kept current without opening a page (lib/results-book-server)
  { name: 'results-book', crons: ['3-59/10 * * * *'], heartbeatEveryMin: 60,
    does: 'in-process: lib/results-book-server (graded days written since the last pass, prices around results, change log, both Conviction Beats server lists; no AI)',
    run: async () => (await import('./results-book-server')).resultsBookJob() },
  // zzz1470 — backup for NSE's results list: its public RSS feed of results filings (08:00–00:50 India time, every 5 minutes, the feed holds only ~20 entries; one small file per new filing)
  { name: 'nse-results-feed', crons: ['3-59/5 2-18 * * *', '18 19 * * *'], heartbeatEveryMin: 60,
    does: 'in-process: lib/nse-results-feed collectResultsFeed (NSE RSS "Integrated Filing - Financials" → KV nse-results:v1:day:<day>; no AI)',
    run: async () => {
      const [{ collectResultsFeed }, kv] = await Promise.all([import('./nse-results-feed'), import('./kv')]);
      // the durable read fails loudly: a stored day must never be overwritten because it could not be read
      const r = await collectResultsFeed({ get: (k) => kv.kvGetDurable(k), set: async (k, v, ttl) => { await kv.kvSet(k, v, ttl); } });
      if (r.stored || r.error) console.log('[nse-results-feed]', r.items, 'in the feed', r.stored, 'stored', r.waiting, 'waiting', r.error || '');
      return { ok: !r.error, status: r.error ? 503 : 200, error: r.error };
    } },
  { name: 'home-ema-reclaims', crons: ['* * * * *'], heartbeatEveryMin: 15,
    does: 'in-process: scheduled Home EMA reclaims during regular trading, plus completed-bar recovery for older snapshots',
    run: async () => (await import('./home-ema-reclaims-server')).runReclaims() },
  // price alerts (lib/alerts/engine): every minute Mon–Fri UTC + Saturday 00:00–01:59 UTC (US Friday after-hours); the job
  // returns at once (a clock test, no I/O) when neither NSE nor the US extended session is open.
  { name: 'price-alerts', crons: ['* * * * 1-5', '* 0-1 * * 6'], heartbeatEveryMin: 15,
    does: 'in-process: lib/alerts/engine runPriceAlerts (active alerts × live quotes; Postgres only, no Redis in the loop)',
    run: async () => {
      const r = await (await import('./alerts/engine')).runPriceAlerts();
      if (r.fired || r.error) console.log('[price-alerts]', JSON.stringify(r));
      return r.ok ? { ok: true, status: 200, error: r.skipped || null } : { ok: false, status: 503, error: r.error || 'failed' };
    } },
  // zzz1230 — key-value store upkeep (lib/kv-maintenance): deletes expired keys and, until finished, copies the keys still held in
  // Upstash into Postgres (budgeted 120 s a run). Postgres only once the copy is done.
  { name: 'kv-maintenance', crons: ['*/5 * * * *'], heartbeatEveryMin: 60,
    does: 'in-process: lib/kv-maintenance runKvMaintenance (expired-key sweep + one-time Upstash → Postgres copy)',
    run: async () => {
      const r: any = await (await import('./kv-maintenance')).runKvMaintenance();
      if (r.pages || r.error) console.log('[kv-maintenance]', JSON.stringify(r));
      return r.ok ? { ok: true, status: 200, error: r.skipped || null } : { ok: false, status: 503, error: r.error || 'failed' };
    } },
  // zzz1063 — price-alert DELIVERY from the Postgres outbox (lib/alerts/delivery deliverDue): Telegram / email / phone push with
  // retries (1, 5, 15, 60, 60 min), every minute of every day so retries finish outside market hours too. Reads Postgres only when
  // something is due (earliest due time kept in memory; a full look every 5 min). No Redis; SKIP LOCKED keeps server copies apart.
  { name: 'alert-delivery', crons: ['* * * * *'], heartbeatEveryMin: 60,
    does: 'in-process: lib/alerts/delivery deliverDue (price_alert_outbox → Telegram / email / Web Push; Postgres only, no Redis)',
    run: async () => {
      const r = await (await import('./alerts/delivery')).deliverDue();
      if (r.claimed || r.error) console.log('[alert-delivery]', JSON.stringify(r));
      return r.ok ? { ok: true, status: 200, error: r.skipped || null } : { ok: false, status: 503, error: r.error || 'failed' };
    } },
  // zzz1059 — US Top Movers prewarm (lib/us-movers-server prewarmUsMovers): builds the home panel's answer in this process's
  // memory 5 + 20 min after the NYSE close and at 09:45 ET, so the owner never waits for a ~35 s cold build. The crons cover
  // EDT and EST and early closes; usMoversPrewarmDue decides on the ET clock and every other minute returns at once (no I/O).
  // No Redis: the result lives in memory; the heartbeat is posted at most every 30 min.
  // crons = lib/us-movers US_MOVERS_PREWARM_CRONS (a test keeps them equal; no static import here)
  { name: 'us-movers-prewarm', crons: ['5,20 17,18,20,21 * * 1-5', '45 13,14 * * 1-5'], heartbeatEveryMin: 30,
    does: 'in-process: lib/us-movers-server prewarmUsMovers (US scanner + SEC + news + on-demand results grades → memory cache, both modes)',
    run: async () => {
      if (!(await import('./us-movers')).usMoversPrewarmDue(new Date())) return { ok: true, status: 200, error: 'not a prewarm minute' };
      const r = await (await import('./us-movers-server')).prewarmUsMovers();
      console.log('[us-movers-prewarm]', JSON.stringify(r));
      return r.ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: r.error || 'build failed' };
    } },
];

/** Workflows that keep their GitHub schedule, and why (shown by /api/v1/cron/schedule and docs/SCHEDULING.md). */
export const GITHUB_SCHEDULED: ReadonlyArray<{ workflow: string; why: string }> = [
  { workflow: 'daily-research.yml (gainers-in only)', why: 'pre-fetches screener.in pages from GitHub’s network into KV; screener.in does not answer the app host' },
  { workflow: 'scrape-*.yml (13 workflows)', why: 'fetch NSE / BSE / Screener / Yahoo / Trendlyne / news sites from GitHub IPs — those sources block Railway' },
  { workflow: 'edgar-guidance-backfill.yml', why: 'repo script reading SEC EDGAR at a fair-access rate and writing KV directly' },
  { workflow: 'backup-user-data.yml', why: 'the backup must live OFF the app (encrypted GitHub artifact, 90 days)' },
  { workflow: 'ci.yml, deploy-workers.yml', why: 'run on push (tests / build / Cloudflare deploy), not on a clock' },
  { workflow: 'ai-guidance-backlog.yml, refresh-movers-live.yml', why: 'manual only (no schedule)' },
];

// ── pure decisions ──────────────────────────────────────────────────────────

/** Weekday holidays leave the daily coverage slot as the last actual
 * India build. Manual owner actions go straight to runOne, as before. */
export function lastJobSlot(job:Pick<AppJob,'name'|'crons'>,now:Date):Date|null {
  const slot=prevSlot(job.crons,now);
  return slot && job.name==='build-screener-in' && !indiaBuildSlot(slot)
    ? prevCronSlot(job.crons[0],now) : slot;
}

/** How long after `slot` the job may still start: up to the next slot, at most MAX_WINDOW_MIN. */
export function slotWindowMs(job: Pick<AppJob, 'crons'> & {name?:string}, slot: Date): number {
  const nx = nextSlot(job.crons, slot);
  const cap = (job.name==='build-screener-in'?INDIA_REBUILD_WINDOW_MIN:MAX_WINDOW_MIN) * MIN;
  return nx ? Math.min(cap, nx.getTime() - slot.getTime()) : cap;
}
/** Lock TTL (seconds): the job's time budget (incl. the one 45 s retry) + 2 min of slack for the heartbeat. */
export function lockTtlSec(job: Pick<AppJob, 'timeoutMs'>): number {
  return Math.ceil((job.timeoutMs + 2 * MIN) / 1000);
}
export const lockKeyFor = (name: string, slot: Date) => `${LOCK_PREFIX}:${name}:${slot.toISOString().slice(0, 16)}`;

export interface DueSlot { job: AppJob; slot: Date; windowEnds: Date; lockKey: string }
/**
 * Pure: the job's current slot if it still needs a run now. `lastOkIso` = the heartbeat's last success.
 * Due when: the latest slot ≤ now is still inside its window, and no success has been recorded at/after the slot.
 */
export function dueSlot(job: AppJob, now: Date, lastOkIso: string | null | undefined): DueSlot | null {
  const slot = lastJobSlot(job, now);
  if (!slot) return null;
  const win = slotWindowMs(job, slot);
  if (now.getTime() - slot.getTime() >= win) return null;
  const ok = lastOkIso ? Date.parse(String(lastOkIso)) : NaN;
  if (Number.isFinite(ok) && ok >= slot.getTime()) return null;   // already succeeded in this slot (app run, or a hand run from GitHub)
  return { job, slot, windowEnds: new Date(slot.getTime() + win), lockKey: lockKeyFor(job.name, slot) };
}

/** Pure: the retry rule for one HTTP call (attempt 1 → may retry once). */
export function shouldRetry(status: number, attempt: number, opts: Pick<CallOpts, 'retry' | 'noRetryStatuses'> = {}): boolean {
  if (attempt >= 2 || opts.retry === false) return false;
  if (opts.noRetryStatuses?.includes(status)) return false;
  return status === 0 || status >= 500;
}

/** Pure: should the lock row read after a failed SET NX settle this slot (never run it here)? */
export function lockSettlesSlot(lockValue: unknown): boolean {
  const v: any = typeof lockValue === 'string' ? (() => { try { return JSON.parse(lockValue); } catch { return null; } })() : lockValue;
  return !!v && v.state === 'done';
}

/** Longest gap between consecutive slots over the next `days` days (hours). */
export function maxGapHours(crons: readonly string[], from: Date, days = 15): number {
  let t = prevSlot(crons, from) || from;
  const end = from.getTime() + days * 24 * 3600_000;
  let gap = 0;
  for (let i = 0; i < 5000 && t.getTime() < end; i++) {
    const n = nextSlot(crons, t);
    if (!n) break;
    gap = Math.max(gap, n.getTime() - t.getTime());
    t = n;
  }
  return gap / 3600_000;
}
/**
 * Heartbeat staleness for a scheduled job: silence longer than the longest normal gap between its slots + 6 h of slack
 * is trouble. Never stricter than the global threshold (`baseHours`), so a weekly job is not stale after 25 h while an
 * hourly job keeps the old 25 h alarm. null when the name is not an app job.
 */
const gapMemo = new Map<string, number>();
export function staleAfterHoursFor(name: string, baseHours: number, now: Date, jobs: ReadonlyArray<Pick<AppJob, 'name' | 'crons'>> = [...APP_JOBS, ...LIGHT_JOBS]): number | null {
  const job = jobs.find((j) => j.name === name);
  if (!job) return null;
  const memoKey = `${job.crons.join('|')}@${now.toISOString().slice(0, 13)}`;
  let gap = gapMemo.get(memoKey);
  if (gap === undefined) { gap = maxGapHours(job.crons, now); if (gapMemo.size > 500) gapMemo.clear(); gapMemo.set(memoKey, gap); }
  return Math.max(baseHours, Math.ceil(gap + 6));
}

// ── the runner ──────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function makeCall(base: string, secret: string, deadline: number, log: (m: string) => void) {
  return async function call(path: string, opts: CallOpts = {}): Promise<CallResult> {
    let last: CallResult = { status: 0, ok: false, json: null, text: '', error: 'not started', ms: 0 };
    for (let attempt = 1; attempt <= 2; attempt++) {
      const left = deadline - Date.now();
      if (left <= 1_000) { last = { ...last, error: last.error === 'not started' ? 'job time budget used' : last.error }; break; }
      const t0 = Date.now();
      try {
        const method = opts.method || 'GET';
        const headers = { 'content-type': 'application/json', 'x-cron-secret': secret, 'x-mc-key': secret, 'x-app-scheduler': '1', ...(opts.headers || {}) };
        const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
        const limit = Math.min(opts.timeoutMs || 90_000, left);
        let r: { status: number }, text: string;
        const { longRequest, LONG_REQUEST_MS } = await import('./long-request');
        if (limit > LONG_REQUEST_MS && base.startsWith('http://')) {
          // zzz1436: fetch gives up after 300 s without an answer
          const a = await longRequest(base + path, { method, headers, body, timeoutMs: limit });
          r = a; text = a.text;
        } else {
          const f = await fetch(base + path, { method, headers, body, signal: AbortSignal.timeout(limit), cache: 'no-store' });
          r = f; text = await f.text().catch(() => '');
        }
        let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
        last = { status: r.status, ok: ok2xx(r.status), json, text: ok2xx(r.status) ? '' : text.slice(0, 500), error: null, ms: Date.now() - t0 };
      } catch (e: any) {
        last = { status: 0, ok: false, json: null, text: '', error: String(e?.name === 'TimeoutError' ? 'timeout' : e?.message || e).slice(0, 200), ms: Date.now() - t0 };
      }
      if (!shouldRetry(last.status, attempt, opts)) break;
      if (deadline - Date.now() < RETRY_DELAY_MS + 5_000) break;
      log(`${path.split('?')[0]} → ${last.status || last.error}; retrying once in 45 s`);
      await sleep(RETRY_DELAY_MS+Math.floor(Math.random()*2500));
    }
    return last;
  };
}

let started = false;
const running = new Set<string>();
/** slot (ISO minute) per job that this process knows is settled (done here, done elsewhere, or succeeded) */
const settled = new Map<string, string>();
let lastHeapGuardWarningAt = 0;
/** zzz1248 — when the heap guard started blocking heavy jobs (0 = not blocking) */
let heapBlockedSince = 0;
/** zzz1248 — the guard blocked every heavy job from ~22:00 UTC 9 Nov to 16:00 UTC 10 Nov (heap stuck at 2.7–2.8 GB with no job
 *  running): 18 hours without the India gainers sweep, earnings calendar, alerts or briefs. A heap that stays above the guard this
 *  long with nothing running is retained memory that will not come back; restarting is the only cure. Pure. */
export const HEAP_STUCK_RESTART_MIN = 20;
export const SELF_RESTART_GAP_MIN = 180;
export function shouldSelfRestart(blockedSinceMs: number, nowMs: number, heavyRunning: number, lastRestartMs: number | null): boolean {
  return blockedSinceMs > 0 && nowMs - blockedSinceMs >= HEAP_STUCK_RESTART_MIN * MIN && heavyRunning === 0
    && (lastRestartMs == null || nowMs - lastRestartMs >= SELF_RESTART_GAP_MIN * MIN);
}
const SELF_RESTART_KEY = 'ops:self-restart:v1';

async function postHeartbeat(base: string, name: string, out: JobOutcome): Promise<void> {
  await fetch(`${base}/api/v1/cron/heartbeat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, phase: 'end', ok: out.ok, exit_code: out.status || null, error: out.ok ? (out.error || null) : (out.error || `app-scheduler HTTP ${out.status}`).slice(0, 480) }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

async function runOne(d: DueSlot, base: string, secret: string): Promise<void> {
  const { kvSet } = await import('./kv');
  const job = d.job, slotIso = d.slot.toISOString().slice(0, 16);
  const t0 = Date.now();
  const log = (m: string) => console.log(`[app-scheduler] ${job.name} ${slotIso}Z: ${m}`);
  let out: JobOutcome;
  try {
    // zzz1196: memory before / after each heavy job (system-status → memory.heavyJobs)
    const { withJobMemory } = await import('./mem-sampler');
    // zzz1380 — the job runs in the separate worker process (its memory is returned when the worker stops); in-process only
    // when no worker could be started
    const { runJobInWorker } = await import('./job-worker');
    let viaWorker = false;
    out = await withJobMemory(job.name, async () => {
      const w = await runJobInWorker(job.name, d.slot.toISOString(), job.timeoutMs);
      if (w) { viaWorker = true; return w; }
      return job.run({ slot: d.slot, deadline: t0 + job.timeoutMs, call: makeCall(base, secret, t0 + job.timeoutMs, log), sleep, log });
    });
    if (viaWorker) log('ran in the job worker');
  } catch (e: any) {
    out = { ok: false, status: 0, error: `job threw: ${String(e?.message || e).slice(0, 200)}` };
  }
  log(`${out.ok ? 'ok' : 'FAILED'} (HTTP ${out.status || 'error'}) in ${Math.round((Date.now() - t0) / 1000)}s${out.error ? ` — ${out.error.slice(0, 160)}` : ''}`);
  await postHeartbeat(base, job.name, out);
  // hold the slot as done for the rest of its window (no second run after a failure — the next slot is the retry)
  const holdSec = Math.max(60, Math.ceil((d.windowEnds.getTime() - Date.now()) / 1000) + 60);
  await kvSet(d.lockKey, { state: 'done', ok: out.ok, status: out.status, at: new Date().toISOString() }, holdSec).catch(() => {});
  settled.set(job.name, slotIso);
}

/** zzz1380 — the job worker's side: run one scheduled job by name, its own calls going to the worker's own server. */
export async function runJobHere(name: string, slotIso: string, base: string, secret: string): Promise<JobOutcome> {
  if(await (await import('./ops-controls')).optionalPaused('jobs'))return {ok:false,status:503,error:'Scheduled jobs paused'};
  const job = APP_JOBS.find((j) => j.name === name);
  if (!job) return { ok: false, status: 404, error: `no job ${name}` };
  const slot = new Date(slotIso);
  const t0 = Date.now();
  const log = (m: string) => console.log(`[job-worker] ${name} ${slotIso.slice(0, 16)}Z: ${m}`);
  try {
    return await job.run({ slot: Number.isFinite(slot.getTime()) ? slot : new Date(), deadline: t0 + job.timeoutMs, call: makeCall(base, secret, t0 + job.timeoutMs, log), sleep, log });
  } catch (e: any) {
    return { ok: false, status: 0, error: `job threw: ${String(e?.message || e).slice(0, 200)}` };
  }
}

const lightHb = new Map<string, { at: number; ok: boolean }>();
/** Pure: post a light job's heartbeat now? (first run, ok flipped, or the interval passed) */
export function lightHeartbeatDue(last: { at: number; ok: boolean } | undefined, ok: boolean, nowMs: number, everyMin: number): boolean {
  return !last || last.ok !== ok || nowMs - last.at >= everyMin * MIN;
}
async function runLight(job: LightJob, slotIso: string, base: string): Promise<void> {
  let out: JobOutcome;
  try { out = await job.run(); } catch (e: any) { out = { ok: false, status: 0, error: `job threw: ${String(e?.message || e).slice(0, 200)}` }; }
  if (lightHeartbeatDue(lightHb.get(job.name), out.ok, Date.now(), job.heartbeatEveryMin)) {
    lightHb.set(job.name, { at: Date.now(), ok: out.ok });
    await postHeartbeat(base, job.name, out);
  }
  settled.set(job.name, slotIso);
}

/** One scheduler pass (timer only; never on a request path). */
let lastSecondLook = 0;
/** zzz1482: failed and missed jobs run again by themselves (rules: lib/job-second-try.ts). One at a time, looked at every 5 minutes. */
async function secondTries(now: Date, base: string, secret: string): Promise<void> {
  if (now.getTime() - lastSecondLook < 5 * MIN) return;
  if ([...running].some((n) => !LIGHT_JOBS.some((l) => l.name === n)) || shouldDeferHeavyJob(process.memoryUsage().heapUsed)) return;
  lastSecondLook = now.getTime();
  const { kvMGet, kvGet, kvSet, kvSetNX } = await import('./kv');
  const { secondTry } = await import('./job-second-try');
  const rows = await kvMGet<any>(APP_JOBS.map((j) => `cron-heartbeat:row:${j.name}`));
  const stop = await (await import('./job-control')).stoppedJobs();
  for (let i = 0; i < APP_JOBS.length; i++) {
    const job = APP_JOBS[i];
    const slot = lastJobSlot(job, now);
    if (!slot || stop.paused.includes(job.name) || stop.off.includes(job.name)) continue;
    // Avoid the general eight-hour replay after a missed closing build.
    if (job.name==='build-screener-in' && now.getTime()-slot.getTime()>=slotWindowMs(job,slot)) continue;
    const base0 = { name: job.name, slot, next: nextSlot(job.crons, slot), windowMs: slotWindowMs(job, slot), row: rows[i] || null, now };
    if (!secondTry({ ...base0, tries: 0 }).go) continue;
    const againKey = `${lockKeyFor(job.name, slot)}:again`;
    const tries = Number(await kvGet<number>(againKey).catch(() => 9)) || 0;
    const v = secondTry({ ...base0, tries });
    if (!v.go) continue;
    const lockKey = `${againKey}:${v.n}`;
    if (!(await kvSetNX(lockKey, { state: 'running', at: now.toISOString(), pid: process.pid }, lockTtlSec(job)))) continue;
    await kvSet(againKey, v.n, 2 * 86_400).catch(() => {});
    console.log(`[app-scheduler] ${job.name}: ${v.why} at ${slot.toISOString().slice(0, 16)}Z, try ${v.n + 1}`);
    running.add(job.name);
    void runOne({ job, slot, windowEnds: new Date(now.getTime() + 60 * MIN), lockKey }, base, secret)
      .catch((e) => console.warn('[app-scheduler] second try failed', e)).finally(() => running.delete(job.name));
    return;
  }
}

async function tick(base: string, secret: string): Promise<void> {
  const now = new Date();
  const {optionalPaused}=await import('./ops-controls');
  if(await optionalPaused('readOnly'))return;
  // zzz1054 — light jobs first: no Redis at all (their own Postgres claim prevents double runs)
  for (const lj of LIGHT_JOBS) {
    if (running.has(lj.name)) continue;
    const s = prevSlot(lj.crons, now);
    if (!s || now.getTime() - s.getTime() >= MIN) continue;
    const slotIso = s.toISOString().slice(0, 16);
    if (settled.get(lj.name) === slotIso) continue;
    settled.set(lj.name, slotIso);
    running.add(lj.name);
    void runLight(lj, slotIso, base).catch((e) => console.warn('[app-scheduler] light run failed', e)).finally(() => running.delete(lj.name));
  }
  const { kvMGet, kvSetNX, kvGet, isRedisAvailable } = await import('./kv');
  if (!isRedisAvailable()) return;   // no lock store → never run (fail closed)
  if(await optionalPaused('jobs'))return;
  // candidates: jobs with a slot inside its window that this process has not settled yet (no Redis call otherwise)
  const { stoppedJobs } = await import('./job-control');
  const stop = await stoppedJobs();   // zzz1484: paused by the owner, or its message is set to never
  const cands = APP_JOBS.filter((j) => {
    if (stop.paused.includes(j.name) || stop.off.includes(j.name)) return false;
    if (running.has(j.name)) return false;
    const s = lastJobSlot(j, now);
    if (!s || now.getTime() - s.getTime() >= slotWindowMs(j, s)) return false;
    return settled.get(j.name) !== s.toISOString().slice(0, 16);
  });
  if (!cands.length) { await secondTries(now, base, secret); return; }
  // Do not start another PDF / AI / full-feed task when the web process is close
  // to its V8 heap ceiling. Leave the slot unclaimed so it can run on a later tick.
  // Minute-level price alerts and delivery above still execute normally.
  let heapUsedBytes = process.memoryUsage().heapUsed;
  // zzz1255 — heapUsed counts dead objects until V8 collects; an idle process may not collect for a long time.
  // Collect first (at most every 5 min) so the guard only holds jobs for memory that is really kept.
  if (shouldDeferHeavyJob(heapUsedBytes)) {
    const { forceFullGc } = await import('./force-gc');
    const g = forceFullGc();
    if (g) {
      console.log(`[app-scheduler] memory guard: full collection ${g.beforeMb} MB → ${g.afterMb} MB`);
      heapUsedBytes = process.memoryUsage().heapUsed;
    }
  }
  if (!shouldDeferHeavyJob(heapUsedBytes)) heapBlockedSince = 0;
  else if (!heapBlockedSince) heapBlockedSince = Date.now();
  if (shouldDeferHeavyJob(heapUsedBytes)) {
    // zzz1248 — stuck above the guard with nothing running: restart the process (Railway starts it again) so jobs run again
    const heavyRunning = [...running].filter((n) => !LIGHT_JOBS.some((l) => l.name === n)).length;
    const last = await kvGet<{ at?: string }>(SELF_RESTART_KEY).catch(() => null);
    const lastMs = last?.at ? Date.parse(last.at) : null;
    if (shouldSelfRestart(heapBlockedSince, Date.now(), heavyRunning, Number.isFinite(lastMs as number) ? lastMs : null)) {
      const mb = Math.round(heapUsedBytes / 1048576);
      console.error(`[app-scheduler] heap stuck at ${mb} MB for ${Math.round((Date.now() - heapBlockedSince) / MIN)} min with no job running — restarting the process so scheduled jobs can run`);
      const { kvSet } = await import('./kv');
      await kvSet(SELF_RESTART_KEY, { at: new Date().toISOString(), heapMb: mb, blockedMin: Math.round((Date.now() - heapBlockedSince) / MIN) }, 30 * 86_400).catch(() => {});
      setTimeout(() => process.exit(1), 2_000);
      return;
    }
    if (Date.now() - lastHeapGuardWarningAt >= 10 * MIN) {
      lastHeapGuardWarningAt = Date.now();
      console.warn(`[app-scheduler] memory guard: deferring heavy jobs at ${Math.round(heapUsedBytes / 1048576)} MB heap (limit ${HEAVY_JOB_HEAP_GUARD_MB} MB); light alert jobs remain active`);
    }
    return;
  }
  const rows = await kvMGet<{ last_ok_at?: string | null }>(cands.map((j) => `cron-heartbeat:row:${j.name}`));
  for (let i = 0; i < cands.length; i++) {
    const job = cands[i];
    const d = dueSlot(job, now, rows[i]?.last_ok_at || null);
    if (!d) { const s = lastJobSlot(job, now); if (s) settled.set(job.name, s.toISOString().slice(0, 16)); continue; }
    if ([...running].filter((n) => !LIGHT_JOBS.some((l) => l.name === n)).length >= MAX_CONCURRENT) return;   // the rest waits for a later tick (still inside its window); light jobs do not count
    const got = await kvSetNX(d.lockKey, { state: 'running', at: new Date().toISOString(), pid: process.pid }, lockTtlSec(job));
    if (!got) {
      // taken: by another copy that is running it (wait), by a finished run (settle), or Redis failed (skip, retry next tick)
      const v = await kvGet(d.lockKey).catch(() => null);
      if (lockSettlesSlot(v)) settled.set(job.name, d.slot.toISOString().slice(0, 16));
      continue;
    }
    running.add(job.name);
    void runOne(d, base, secret).catch((e) => console.warn('[app-scheduler] run failed', e)).finally(() => running.delete(job.name));
  }
}

/** Starts the 1-minute scheduler. Needs CRON_SECRET (the jobs check it) and Redis (the lock). Off with APP_SCHEDULER=0. */
export function startAppScheduler(): void {
  if (started) return;
  if (process.env.APP_SCHEDULER === '0' || process.env.BACKSTOP_SCHEDULER === '0') { console.log('[app-scheduler] disabled by env'); return; }
  const secret = process.env.CRON_SECRET || '';
  if (!secret) { console.warn('[app-scheduler] not started: CRON_SECRET is not set'); return; }
  started = true;
  const port = parseInt(process.env.PORT || '', 10) || 3000;
  const base = `http://127.0.0.1:${port}`;
  let busy = false;
  const safeTick = async () => {
    if (busy) return; busy = true;
    try { await tick(base, secret); } catch (e) { console.warn('[app-scheduler] tick failed', e); } finally { busy = false; }
  };
  // zzz1484 — "Run now" on the job page: the route is another bundle, so it finds this function on globalThis
  (globalThis as any).__MC_JOB_NOW__ = (name: string): 'started' | 'running' | 'busy' | 'unknown' => {
    const job = APP_JOBS.find((j) => j.name === name);
    if (!job) return 'unknown';
    if (running.has(name)) return 'running';
    if ([...running].filter((n) => !LIGHT_JOBS.some((l) => l.name === n)).length >= MAX_CONCURRENT || shouldDeferHeavyJob(process.memoryUsage().heapUsed)) return 'busy';
    const now = new Date();
    running.add(name);
    void runOne({ job, slot: now, windowEnds: new Date(now.getTime() + 5 * MIN), lockKey: `${LOCK_PREFIX}:${name}:hand` }, base, secret).catch((e) => console.warn('[app-scheduler] run by hand failed', e)).finally(() => running.delete(name));
    return 'started';
  };
  (globalThis as any).__MC_JOBS_RUNNING__ = () => [...running];
  // first pass 90 s after start (let the server warm up), then every minute
  setTimeout(() => { void safeTick(); setInterval(() => { void safeTick(); }, MIN).unref?.(); }, 90_000).unref?.();
  console.log(`[app-scheduler] started: ${APP_JOBS.length} jobs + ${LIGHT_JOBS.length} light (every-minute) jobs`);
}
