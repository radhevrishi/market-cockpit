// zzz1483 — runs the autopilot (rules in lib/autopilot): keeps the automatic price alerts, notes trades, checks old decisions.
// One run per market. Reads what other pages already read (sell rule, entry plan, action list); logs counts only, never tickers.
import { kvDel, kvGet, kvGetStrict, kvSet, kvSetNX } from './kv';
import { AGES, AUTO, BACK_DAYS, BACK_MAX, WAIT_MAX, backLine, checksOf, diffAlerts, fallAlert, howOf, isAuto, kindOf, readSettings, sellLine, toExtend, tradesOf, waitLine, type AutoSettings, type AutoTrade, type BookCopy, type Check, type ExitLine, type Mk, type Wanted } from './autopilot';
import type { JobCtx, JobOutcome } from './app-scheduler';

const SET = 'autopilot:settings:v1', GONE = 'autopilot:gone:v1', BOOK = 'autopilot:book:v1:', EXITS = 'autopilot:exits:v1:', TRADES = 'autopilot:trades:v1', CHECKS = 'autopilot:checks:v1', LAST = 'autopilot:last:v1:', YEARS = 5 * 365 * 86_400;
let mem: { at: number; v: AutoSettings } | null = null;
/** Settings, kept 30 seconds. Unreadable store = the defaults, never "everything off". */
export async function strictAutoSettings() { return readSettings(await kvGetStrict(SET)); }
export async function autoSettings(): Promise<AutoSettings> {
  if (mem && Date.now() - mem.at < 30_000) return mem.v;
  try {
    let raw = await kvGetStrict<any>(SET);
    // the older switch "off" for notices about the book keeps its meaning until he chooses here
    if (!raw && (await kvGetStrict<string>('book-watch:mode:v1')) === 'off') raw = { topics: { 'act-out': 'never', 'act-in': 'never', result: 'never', due: 'never' } };
    mem = { at: Date.now(), v: readSettings(raw) };
  } catch { return mem?.v ?? readSettings(null); }
  return mem.v;
}
export async function saveAutoSettings(raw: unknown): Promise<AutoSettings> { const v = readSettings(raw); await kvSet(SET, v, YEARS); mem = { at: Date.now(), v: readSettings(await kvGetStrict(SET)) }; if (JSON.stringify(mem.v) !== JSON.stringify(v)) throw new Error('not saved'); return v; }

/** He deleted an automatic alert by hand: it does not come back. */
export async function noteDeleted(id: string): Promise<void> { if (!isAuto(id)) return; const g = (await kvGet<Record<string, string>>(GONE)) || {}; g[id] = new Date().toISOString(); await kvSet(GONE, g, YEARS); }
export async function bringBack(): Promise<number> { const n = Object.keys((await kvGet<Record<string, string>>(GONE)) || {}).length; await kvDel(GONE); return n; }

export type ExitCopy = Record<string, ExitLine & { move: { pct: number; d: string } | null }>;
export const exitCopy = (m: Mk): Promise<{ at: string; by: ExitCopy } | null> => kvGet(EXITS + m);
export async function readTrades(): Promise<AutoTrade[]> { const v = await kvGet<AutoTrade[]>(TRADES); return Array.isArray(v) ? v : []; }
export async function readChecks(): Promise<Record<string, Check[]>> { return (await kvGet<Record<string, Check[]>>(CHECKS)) || {}; }
export interface Mark { sym: string; m: Mk; status: string; d: string }
export const markKey = (x: Mark) => `mark:${x.m}:${x.sym}:${x.status}:${x.d}`;
export async function state(key: 'mc:decisions:v1' | 'mc_watchlist_tickers' | 'mc_portfolio_cash_positions_v1'): Promise<unknown> { const [{ getUserState }, { vaultValue }] = await Promise.all([import('./user-state-store'), import('./owner-briefs/common')]); const r = await getUserState(key); return r ? vaultValue(r.value) : null; }
export async function marks(): Promise<Mark[]> {
  const v = await state('mc:decisions:v1'), xs: any[] = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
  return xs.filter((x) => x?.symbol && x.status && x.date).map((x) => ({ sym: String(x.symbol).toUpperCase(), m: x.market === 'US' ? 'US' : 'IN', status: String(x.status), d: String(x.date).slice(0, 10) }));
}

export async function autopilotJob(ctx: Pick<JobCtx, 'log' | 'deadline'>, m: Mk): Promise<JobOutcome> {
  const s = await autoSettings(), now = new Date(), gaps: string[] = [], left = () => ctx.deadline - Date.now();
  const [{ readHeld, factsFor }, { exitReadOf, sessionState }, { isCashFund }, { yieldToServer }, { readTwice }, { marketDate }, store] = await Promise.all([import('./thesis-check-server'), import('./exit-rule-server'), import('./tradebook/core'), import('./screener/yield'), import('./read-twice'), import('./exchange-calendar'), import('./alerts/store')]);
  let held; try { held = (await readHeld(m)).held; } catch { return { ok: false, status: 503, error: 'holdings could not be read' }; }
  const today = marketDate(m, now), st = sessionState(m, now), own = new Set(held.map((h) => h.t)), facts = await factsFor(m, held.map((h) => h.t)).catch(() => null);
  const nameOf = (t: string) => facts?.by.get(t)?.n || t;

  // 1. trades: the book against its copy from the last run
  const plan = await (await import('./action-list-server')).getActionList().catch(() => null), { ACT_WORD } = await import('./action-list');
  const said = new Map((plan?.ok ? [...plan.rows, ...plan.watch] : []).filter((r) => r.m === m).map((r) => [r.t, `${ACT_WORD[r.act]}: ${r.todo}`.slice(0, 220)]));
  const by: Record<string, { q: number; p: number | null; n?: string; s?: string }> = {};
  for (const h of held) by[h.t] = { q: h.qty, p: facts?.by.get(h.t)?.f.px ?? null, n: nameOf(h.t), s: said.get(h.t) };
  let trades: AutoTrade[] = [], saved = true;
  try {
    const was = await kvGetStrict<BookCopy & { by: typeof by }>(BOOK + m);
    trades = tradesOf(m, was, by, today, (t) => was?.by[t]?.s ?? said.get(t) ?? null);
    if (trades.length) { const old = await kvGetStrict<AutoTrade[]>(TRADES), ids = new Set(trades.map((t) => t.id)); await kvSet(TRADES, [...trades, ...(Array.isArray(old) ? old : []).filter((t) => !ids.has(t.id))].slice(0, 1_500), YEARS); }
    if (held.length) await kvSet(BOOK + m, { at: now.toISOString(), by }, YEARS);
  } catch { saved = false; gaps.push('trade log not saved'); }
  const log = await readTrades().catch(() => []);

  // 2. sell rule of every holding (and of names sold in the last half year)
  const copy: ExitCopy = {}, cutoff = new Date(now.getTime() - BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const sold = [...new Map(log.filter((t) => t.m === m && t.k === 'OUT' && t.d >= cutoff && !own.has(t.t)).map((t) => [t.t, t])).values()].slice(0, BACK_MAX);
  const read = async (ts: readonly string[], n: (t: string) => string) => readTwice(ts, async (xs) => { const miss: string[] = []; for (const t of xs) { if (left() < 60_000) { miss.push(t); continue; } const r = await exitReadOf(m, t, st).catch(() => null); if (!r) miss.push(t); else copy[t] = { m, t, n: n(t), status: r.status, ref: r.ref === 'EMA50' ? '50-day line' : r.ref ? '200-day line' : null, refValue: r.refValue, level: r.level, px: r.live ?? r.close ?? null, move: r.move }; await yieldToServer(); } return miss; });
  const stocks = held.filter((h) => !isCashFund(h.t)).map((h) => h.t), missHeld = await read(stocks, nameOf), missSold = await read(sold.map((t) => t.t), (t) => sold.find((x) => x.t === t)?.n || t);
  if (missHeld.length) gaps.push(`sell rule unread for ${missHeld.length} of ${stocks.length}`);
  await kvSet(EXITS + m, { at: now.toISOString(), by: Object.fromEntries(Object.entries(copy).filter(([t]) => own.has(t))) }, 10 * 86_400).catch(() => undefined);

  // 3. what alerts there should be
  let made = 0, moved = 0, ended = 0, longer = 0;
  try {
    const have = await store.listAlerts(), want: Wanted[] = [];
    let waitOk = true;
    if (s.alerts) {
      for (const t of stocks) { const w = copy[t] && sellLine(copy[t]); if (w) want.push(w); }
      if (held.length) want.push(fallAlert(m));
      for (const t of sold) { const w = copy[t.t] && backLine(copy[t.t]); if (w) want.push(w); }
      try {
        const { parseListSymbol } = await import('./instrument-id'), list = await state('mc_watchlist_tickers'), wait = new Map<string, string>();
        for (const x of await marks()) if (x.m === m && (x.status === 'WATCH' || x.status === 'BUY')) wait.set(x.sym, `your ${x.status === 'BUY' ? 'buy' : 'watch'} mark`);
        for (const x of Array.isArray(list) ? list : []) { const p = parseListSymbol(String(x)); if ((p.m ?? 'IN') === m) wait.set(p.t, 'your watchlist'); }
        for (const r of plan?.watch || []) if (r.m === m) wait.set(r.t, 'the action list');
        const names = [...wait.keys()].filter((t) => !own.has(t)).slice(0, 160), { entryPlans } = await import('./entry-timing-server'); let n = 0;
        for (let i = 0; i < names.length && left() > 45_000; i += 40) for (const { t, plan: p } of await entryPlans(m, names.slice(i, i + 40))) {
          if (!p || p.down || p.step === 'GIVEN' || p.step === 'OVER' || n >= WAIT_MAX) continue;
          const w = waitLine({ m, t, n: p.c || t, pull: p.levels.pull, px: p.px, why: wait.get(t)! }); if (w) { want.push(w); n++; }
        }
      } catch { waitOk = false; gaps.push('planned prices unread'); }
    }
    const gone = (await kvGet<Record<string, string>>(GONE)) || {}, unread = new Set([...missHeld, ...missSold]);
    const done = (id: string) => { const k = kindOf(id), [, , mk, t] = id.split(':'); if (mk !== m) return false; if (!s.alerts) return true; return k === 'wait' ? waitOk : k === 'back' ? saved && !unread.has(t) : k === 'sell' ? !unread.has(t) : true; };
    const d = diffAlerts(want, have, { done, gone: new Set(Object.keys(gone)) });
    for (const w of d.create) { if (await store.createAutoAlert(w.id, w.alert)) made++; }
    for (const u of d.update) { if (await store.updateAlert(u.id, u.alert, u.version).then(() => true, () => false)) moved++; }
    for (const id of d.remove) if (await store.deleteAlert(id)) ended++;
    for (const a of toExtend(have, now)) if (await store.updateAlert(a.id, { ...a, expiresAt: new Date(Date.parse(a.expiresAt!) + 30 * 86_400_000).toISOString() }, a.version).then(() => true, () => false)) longer++;
  } catch (e: any) { gaps.push(`alerts: ${String(e?.message || e).slice(0, 80)}`); }

  // 4. what became of trades and logbook marks after 30 and 90 days
  let checked = 0;
  try {
    const { getDailySeries } = await import('./chart-data'), all = await readChecks(), old = (d: string, n: number) => (now.getTime() - Date.parse(`${d}T00:00:00Z`)) / 86_400_000 > n + 1;
    const due = [...log.filter((t) => t.m === m).map((t) => ({ k: t.id, t: t.t, d: t.d, buy: t.k === 'NEW' || t.k === 'MORE' })), ...(await marks()).filter((x) => x.m === m && ['BUY', 'REJECTED'].includes(x.status)).map((x) => ({ k: markKey(x), t: x.sym, d: x.d, buy: x.status === 'BUY' }))]
      .filter((x) => AGES.some((a) => old(x.d, a) && !all[x.k]?.some((c) => c.days === a)) && !old(x.d, 600));
    const bars = async (t: string) => (await getDailySeries(m, t, '2y').catch(() => null))?.bars.map((b) => ({ d: new Date(b.t).toISOString().slice(0, 10), c: b.c })) || null;
    const idx = due.length ? await bars(m === 'IN' ? 'HDFCSML250' : 'IWM') : null;
    if (idx) for (const x of due.slice(0, 60)) { if (left() < 25_000) break; const b = await bars(x.t); if (!b) continue; const c = checksOf(b, idx, x.d, x.buy, today); if (c.length) { all[x.k] = c; checked++; } await yieldToServer(); }
    if (checked) await kvSet(CHECKS, all, YEARS);
  } catch { gaps.push('old decisions not checked'); }

  await kvSet(LAST + m, { at: now.toISOString(), held: stocks.length, made, moved, ended, longer, trades: trades.length, checked, gaps }, 30 * 86_400).catch(() => undefined);
  ctx.log(`autopilot ${m}: ${stocks.length} holdings, alerts +${made} ~${moved} -${ended}, ${trades.length} trades, ${checked} checks${gaps.length ? ` · ${gaps.join(' · ')}` : ''}`);
  return missHeld.length > stocks.length / 2 ? { ok: false, status: 503, error: gaps.join(' · ') } : { ok: true, status: 200, error: gaps.join(' · ') || null };
}
export const lastRun = (m: Mk): Promise<any> => kvGet(LAST + m);
