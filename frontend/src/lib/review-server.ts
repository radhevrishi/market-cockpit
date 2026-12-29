// zzz1485 — builds the week, month and year review (rules in lib/review) from what other parts already keep: book, prices, action list,
// noted trades, thesis check, calendars, tradebook. One result per period is kept and shown at once; the page asks for a new one.
import { kvDel, kvGet, kvSet, kvSetNX } from './kv';
import type { JobCtx, JobOutcome } from './app-scheduler';
import { berlin, type Mk } from './autopilot';
import { closeAt, closedDays, partOf, readSpan, remindersOf, reviewDue, reviewText, scoreChecks, tasksOf, type DataAge, type Line, type OpenItem, type Part, type Period, type Remind, type Review, type YearPart } from './review';

const KEY = 'review:v1:', INDEX: Record<Mk, [string, string]> = { IN: ['HDFCSML250', 'small-cap index'], US: ['IWM', 'small-cap index'] };
const MS: readonly Mk[] = ['IN', 'US'];

/** How old his own data is. Nothing here asks a broker. */
export async function dataAge(): Promise<DataAge> {
  const [us, kite, cash] = await Promise.all([
    import('./us-book-store').then(async (s) => { const r = await s.readUsBook(s.US_BOOK_OWNER); return r.error ? null : r.book.lastImport?.at ?? null; }).catch(() => null),
    import('./portfolio-durable').then(async (s) => { const b = await s.readPortfolioState('portfolio:' + (process.env.NEXT_PUBLIC_CHAT_ID ?? '5057319640')); return b.autoScope?.lastSync ?? null; }).catch(() => null),
    import('./autopilot-server').then(async (s) => { const v = await s.state('mc_portfolio_cash_positions_v1'); const x = Array.isArray(v) ? v.find((c: any) => c?.id === 'home-zerodha-cash') : null; return x?.addedAt ? new Date(x.addedAt).toISOString() : null; }).catch(() => null),
  ]);
  return { us, kite: kite ? 'login' : null, kiteLast: kite, cash };
}
export const reminders = async (now = new Date()): Promise<Remind[]> => remindersOf(await dataAge(), now);

let run: Partial<Record<Period, Promise<Review>>> = {};
export function buildReview(p: Period, now = new Date()): Promise<Review> { return (run[p] ??= make(p, now).finally(() => { delete run[p]; })); }
async function make(p: Period, now: Date): Promise<Review> {
  const span = readSpan(p, berlin(now).d), gaps: string[] = [];
  const [{ readHeld, factsFor, thesisAlerts }, { getActionList }, { splitRows }, { readDecided }, auto, { getDailySeries }, { isCashFund }, { yieldToServer }, { nextResultsMap }] = await Promise.all([import('./thesis-check-server'), import('./action-list-server'), import('./action-list'), import('./book-watch-server'), import('./autopilot-server'), import('./chart-data'), import('./tradebook/core'), import('./screener/yield'), import('./options-ideas/server')]);
  await import('./nse-holidays-server').then((h) => h.warmNseHolidays()).catch(() => undefined);
  const closes = async (m: Mk, t: string) => (await getDailySeries(m, t, '2y').catch(() => null))?.bars.map((b) => ({ d: new Date(b.t).toISOString().slice(0, 10), c: b.c })) || [];
  const parts: Part[] = [], next: Review['next'] = [];
  for (const m of MS) {
    let held; try { held = (await readHeld(m)).held.filter((h) => !isCashFund(h.t)); } catch { gaps.push(`${m === 'IN' ? 'India' : 'US'} holdings`); continue; }
    if (!held.length) continue;
    const facts = await factsFor(m, held.map((h) => h.t)).catch(() => null), lines: Line[] = []; let i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (i < held.length) { const h = held[i++], b = await closes(m, h.t); lines.push({ t: h.t, n: facts?.by.get(h.t)?.n || h.t, qty: h.qty, p0: closeAt(b, span.from, true)?.c ?? null, p1: closeAt(b, span.to)?.c ?? null }); await yieldToServer(); } }));
    const ix = await closes(m, INDEX[m][0]), a = closeAt(ix, span.from, true), z = closeAt(ix, span.to);
    parts.push(partOf(m, lines, a && z ? (z.c / a.c - 1) * 100 : null, INDEX[m][1], z?.d ?? null));
    const cal = await nextResultsMap(m, 9).catch(() => null), own = new Set(held.map((h) => h.t)); if (!cal) gaps.push('results calendar');
    for (const [t, d] of cal || []) if (own.has(t) && d > berlin(now).d) next.push({ m, t, d });
  }
  const [al, dec, th, trades, checks, marks, age] = await Promise.all([getActionList().catch(() => null), readDecided().catch(() => ({})), thesisAlerts(now).catch(() => null), auto.readTrades().catch(() => null), auto.readChecks().catch(() => ({})), auto.marks().catch(() => null), dataAge()]);
  const partly = !!al?.ok && al.failed.length > 0; if (!al?.ok) gaps.push('action list'); else if (partly) gaps.push('part of the action list'); if (!trades) gaps.push('noted trades'); if (!marks) gaps.push('logbook');
  const rows = al?.ok ? splitRows(al.rows, dec as Record<string, string>) : null;
  const open: OpenItem[] | null = rows ? [...rows.today, ...rows.old].filter((r) => r.act !== 'WAIT').map((r) => ({ m: r.m, t: r.t, n: r.n, act: r.act, todo: r.todo })) : null;
  const cut = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10), waiting = (marks || []).filter((x) => x.status === 'WATCH' && x.d < cut).map((x) => ({ m: x.m, t: x.sym, d: x.d })).sort((a, b) => a.d.localeCompare(b.d));
  const remind = remindersOf(age, now), score = scoreChecks(checks), year = p === 'year' ? await years(span.label, gaps) : [];
  const r: Review = {
    ok: true, at: now.toISOString(), span, parts, year, trades: (trades || []).filter((t) => t.d >= span.from && t.d <= span.to), open: open || [], waiting: waiting.slice(0, 40), next: next.sort((a, b) => a.d.localeCompare(b.d) || a.t.localeCompare(b.t)), shut: closedDays(berlin(now).d, 9),
    checks: score, tasks: tasksOf({ open, broken: th && !th.failed.length ? th.alerts.length : null, partly, stale: marks ? waiting.length : null, due: next.length, remind, checks: score }), remind, gaps: [...new Set(gaps)],
  };
  await kvSet(`${KEY}${p}:${span.from}`, r, 5 * 365 * 86_400).catch(() => undefined);
  return r;
}
async function years(y: string, gaps: string[]): Promise<YearPart[]> {
  const out: YearPart[] = [], pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : v * 100);
  try {
    const { tradebookAnalytics } = await import('./tradebook/server'); let a = await tradebookAnalytics(false);
    if (a.tradeCount && (a.stale || !a.closedYear || !a.priceDate || Date.now() - Date.parse(a.priceDate) > 4 * 86_400_000)) a = await tradebookAnalytics(true);
    const w = a.byYear.find((x) => x.label.startsWith(y)), c = a.closedYear?.[y];
    if (w) out.push({ m: 'IN', pct: pc(w.xirr ?? w.simple), idx: pc(w.bench?.xirr), index: 'small-cap index', gain: w.gain, dividends: w.dividends, from: w.from, to: w.to, closed: c?.n ?? 0, won: c?.won ?? 0, best: c?.best ?? [], worst: c?.worst ?? [], note: `${a.lastDate ? `Trades up to ${a.lastDate} are in your tradebook.` : ''}${w.gain == null ? ` No result for the year: the buys of ${w.estimatedSymbols.slice(0, 4).join(', ')} are missing in the files.` : ''}`.trim() || null });
  } catch { gaps.push('India tradebook'); }
  try {
    const u = await (await import('./us-book/trades-server')).usYear(y);
    if (u) out.push({ m: 'US', pct: pc(u.w.xirr ?? u.w.simple), idx: pc(u.w.bench?.xirr), index: 'small-cap index', gain: u.w.gain, dividends: u.w.dividends, from: u.from, to: u.w.to, closed: u.closed?.n ?? 0, won: u.closed?.won ?? 0, best: u.closed?.best ?? [], worst: u.closed?.worst ?? [], note: [`Trades up to ${u.last} are on file.`, u.left.length ? `Left out, prices do not fit: ${u.left.slice(0, 6).join(', ')}.` : '', u.w.gain == null ? 'No result for the year: some shares were bought before the first statement on file.' : ''].filter(Boolean).join(' ') });
    else out.push({ m: 'US', pct: null, idx: null, index: '', gain: null, dividends: 0, from: '', to: '', closed: 0, won: 0, best: [], worst: [], note: 'No US trades on file. Drop the Interactive Brokers statement of the year on any page.' });
  } catch { gaps.push('US trades'); }
  return out;
}
/** The kept review of the period, at once; `old` = worth building again. */
export async function readReview(p: Period, now = new Date()): Promise<{ r: Review | null; old: boolean }> {
  const span = readSpan(p, berlin(now).d), r = await kvGet<Review>(`${KEY}${p}:${span.from}`).catch(() => null);
  return { r, old: !r || now.getTime() - Date.parse(r.at) > (p === 'year' ? 24 : 3) * 3_600_000 };
}

/** Sunday 17:00, the 1st of a month 09:30, 31 December 22:40, Berlin. The jobs run at two UTC hours because of summer time. */
export async function reviewJob(ctx: Pick<JobCtx, 'log'>, now = new Date(), force: Period | null = null): Promise<JobOutcome> {
  const p = force || reviewDue(berlin(now)); if (!p) return { ok: true, status: 200, error: null };
  const { autoSettings } = await import('./autopilot-server'), { howOf } = await import('./autopilot'), s = await autoSettings();
  const r = await buildReview(p, now); ctx.log(`${p} review built${r.gaps.length ? `, not readable: ${r.gaps.join(', ')}` : ''}`);
  if (howOf(s, 'review') === 'never') return { ok: true, status: 200, error: null };
  const key = `review:sent:${p}:${r.span.from}${force ? `:${now.getTime()}` : ''}`; if (!(await kvSetNX(key, now.toISOString(), 40 * 86_400))) return { ok: true, status: 200, error: null };
  const { SITE } = await import('./daily-digest'), { notifyOwner } = await import('./owner-notify');
  const x = await notifyOwner({ ...reviewText(r, SITE), topic: 'BRIEF', kind: 'review', idempotencyKey: key });
  if (x.telegram === 'sent' || x.email === 'sent') return { ok: true, status: 200, error: null };
  await kvDel(key).catch(() => undefined); return { ok: x.telegram === 'skipped' && x.email === 'skipped', status: 502, error: `message not delivered: ${x.errors.join(' · ').slice(0, 200)}` };
}
