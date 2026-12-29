// zzz1428 — runs the book alerts (rules in lib/book-watch): holdings from the server copy, the same routes Home reads, then one push.
// No device with notices on → nothing is read. Logs counts only, never tickers.
import { kvDel, kvGet, kvGetStrict, kvSet, kvSetNX } from './kv';
import { marketDate } from './exchange-calendar';
import { actFacts, bookFacts, bookPush, isMode, topicOf, type BookFact, type BookMode, type Mk } from './book-watch';
import { isQuiet, isWeekend, route } from './autopilot';
import { autoSettings } from './autopilot-server';
import type { JobCtx, JobOutcome } from './app-scheduler';

const MODE_KEY = 'book-watch:mode:v1', SENT = 'book-watch:sent:v1:', SENT_S = 60 * 86_400;
export async function readMode(): Promise<BookMode> { const m = await kvGetStrict<string>(MODE_KEY); return isMode(m) ? m : 'urgent'; }
export async function saveMode(m: BookMode): Promise<boolean> { await kvSet(MODE_KEY, m, 3650 * 86_400); return (await kvGetStrict<string>(MODE_KEY).catch(() => null)) === m; }

const norm = (s: unknown) => String(s || '').toUpperCase().replace(/\.(NS|BO|NSE|BSE)$/i, '').replace(/-(BE|BZ|SM|ST)$/, '').trim();
async function holdings(m: Mk): Promise<string[] | null> {
  if (m === 'US') {
    const { readUsBook, US_BOOK_OWNER } = await import('./us-book-store'); const r = await readUsBook(US_BOOK_OWNER);
    return r.error ? null : [...new Set((r.book.holdings || []).filter((h: any) => h?.ticker && (h.listing == null || h.listing === 'US') && Number(h.quantity) > 0).map((h: any) => norm(h.ticker)))];
  }
  const { getUserState } = await import('./user-state-store'); const { vaultValue } = await import('./owner-briefs/common');
  const row = await getUserState('mc_portfolio_holdings'); const v = row ? vaultValue(row.value) : null;
  return Array.isArray(v) ? [...new Set(v.filter((h: any) => h?.symbol && h.market !== 'US' && Number(h.quantity) > 0).map((h: any) => norm(h.symbol)))] : null;
}
const FACTS = 'book-watch:facts:v1:';
export async function lastFacts(m: Mk): Promise<BookFact[]> { const v = await kvGet<{ at: string; facts: BookFact[] }>(FACTS + m).catch(() => null); return v && Date.now() - Date.parse(v.at) < 40 * 3_600_000 ? v.facts : []; }
/** what he marked as decided on the action list */
export async function readDecided(): Promise<Record<string, unknown>> {
  try { const [{ getUserState }, { vaultValue }] = await Promise.all([import('./user-state-store'), import('./owner-briefs/common')]); const r = await getUserState('mc:action-list:decided:v1'), v = r ? vaultValue(r.value) : null; return v && typeof v === 'object' ? v as Record<string, unknown> : {}; } catch { return {}; }
}
export async function bookWatchJob(ctx: JobCtx, m: Mk): Promise<JobOutcome> {
  const bad = (error: string): JobOutcome => ({ ok: false, status: 503, error });
  const { activePushCount, sendPushToAll } = await import('./push/server'), now = new Date(), set = await autoSettings();   // zzz1483: one choice per topic (/alerts-center?view=auto)
  const syms = await holdings(m).catch(() => null); if (!syms) return bad('holdings could not be read');
  if (!syms.length) { ctx.log(`book watch ${m}: no holdings`); return { ok: true, status: 200 }; }
  const own = new Set(syms), today = marketDate(m, new Date()), to = new Date(Date.parse(`${today}T00:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10);
  const get = async (path: string, timeoutMs = 70_000) => { const r = await ctx.call(path, { method: 'GET', timeoutMs, retry: true }); return r.ok ? (r.json as any) : null; };
  const exits: Record<string, any> = {}, gaps: string[] = [];
  // zzz1483 — the action list already joins sell rule, reasons and size; the single sources are only read when it cannot be
  const [plan, decided] = await Promise.all([import('./action-list-server').then((x) => x.getActionList()).catch(() => null), readDecided()]), listed = !!plan?.ok && plan.checked >= plan.holdings;
  if (!listed) for (let i = 0; i < syms.length; i += 50) { const part = syms.slice(i, i + 50); const j = await get(`/api/v1/exit-rule?market=${m}&tickers=${encodeURIComponent(part.join(','))}`); if (j?.results) Object.assign(exits, j.results); }
  const unread = listed ? 0 : syms.filter((s) => !exits[s]).length; if (unread) gaps.push(`sell rule unread for ${unread} of ${syms.length}`);
  const cal = await get(m === 'IN' ? `/api/v1/earnings/calendar?from=${today}&to=${to}` : `/api/v1/earnings/calendar-us?from=${today}&to=${to}`, 40_000);
  const due: Array<{ sym: string; date: string; when?: string }> = [];
  if (m === 'IN' ? !cal?.by_date : !cal?.days) gaps.push('calendar unread');
  for (const [date, items] of Object.entries<any>(cal?.by_date || {})) for (const it of items || []) { const s = norm(it?.symbol || it?.ticker); if (own.has(s)) due.push({ sym: s, date: date.slice(0, 10) }); }
  for (const d of cal?.days || []) if (d?.date && !d.weekend) for (const it of [...(d.expected || []), ...(d.entries || [])]) { const s = norm(it?.ticker); if (own.has(s)) due.push({ sym: s, date: d.date, when: it.time === 'after-hours' ? 'after the close' : it.time === 'pre-market' ? 'before the open' : undefined }); }
  const results: Array<{ sym: string; date: string; grade?: string | null; sales?: number | null; profit?: number | null }> = [];
  {
    const j = await get(m === 'IN' ? `/api/v1/portfolio/earnings-grades?scan=0&tickers=${encodeURIComponent(syms.join(','))}` : `/api/v1/portfolio/home-risk?usResults=${encodeURIComponent(syms.join(','))}`, 40_000);
    if (!j?.results) gaps.push('results unread');
    if (m === 'IN') for (const g of Object.values<any>(j?.results || {})) { if (g?.filing_date) results.push({ sym: norm(g.ticker), date: String(g.filing_date).slice(0, 10), grade: g.tier, sales: g.revenue_yoy, profit: g.pat_yoy }); }
    else for (const [s, r] of Object.entries<any>(j?.results || {})) if (r?.d) results.push({ sym: norm(s), date: String(r.d).slice(0, 10), grade: r.g, sales: r.s, profit: r.p });
  }
  // a source that failed only hides rules that need it; what was read is still sent, and the gap is reported
  const why = listed ? null : await (await import('./thesis-check-server')).thesisAlerts().catch(() => null);
  if (listed) { /* in the list */ } else if (!why) gaps.push('reasons unread'); else if (why.failed.length) gaps.push(`reasons: ${why.failed.length} source(s) unread`);
  const seen = new Set<string>(), facts = [...(plan?.ok ? actFacts(m, plan.rows, decided) : []), ...bookFacts({ m, today, exits, due, results, reasons: why?.alerts }, 'all')].filter((f) => !seen.has(f.key) && !!seen.add(f.key));
  await kvSet(FACTS + m, { at: now.toISOString(), facts: facts.filter((f) => f.kind === 'DUE' || f.kind === 'RESULT') }, 5 * 86_400).catch(() => undefined);   // the daily messages read these
  const devices = await activePushCount(), go = facts.filter((f) => route({ ...set, quiet: false, weekend: false }, topicOf(f), now) === 'now');
  const fresh: typeof facts = []; if (devices) for (const f of go) if (await kvSetNX(SENT + f.key, now.toISOString(), SENT_S).catch(() => false)) fresh.push(f);
  const p = bookPush(fresh); let failed: string | null = null;
  // at night and on weekends the notice still arrives, without sound
  if (p) { const r = await sendPushToAll({ ...p, silent: isQuiet(set, now) || (set.weekend && isWeekend(now)) }); if (r.state !== 'sent') { failed = r.error || 'not delivered'; for (const f of fresh) await kvDel(SENT + f.key).catch(() => undefined); } }
  ctx.log(`book watch ${m}: ${syms.length} holdings, ${facts.length} facts, ${fresh.length} new${gaps.length ? ` · ${gaps.join(' · ')}` : ''}`);
  if (failed) return bad(`push: ${failed.slice(0, 160)}`);
  return unread > syms.length / 2 || gaps.includes('calendar unread') ? bad(gaps.join(' · ')) : { ok: true, status: 200, error: gaps.join(' · ') || null };
}
