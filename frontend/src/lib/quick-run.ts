'use client';
// zzz1482: does what lib/quick-commands read. Used by the search box, the quick card and the rows of the action list, so a job
// is written once. Every change says what happened and leaves an "undo". No order is ever placed.
import { readIndia, readUs, type Held } from '@/app/(dashboard)/_home/book-read';
import { createAlertApi, deleteAlertApi } from '@/lib/alerts/client';
import { DEFAULT_MESSAGE, DEFAULT_NOTIFY, toMid } from '@/lib/alerts/types';
import { buyLine } from '@/lib/buy-check';
import { middleSize, readBookEur, readChecks } from '@/lib/buy-check-client';
import { tvSymbol } from '@/lib/chart-watchlist';
import { CHAT_ID } from '@/lib/config';
import { clearDecision, getDecision, readDecisions, setDecision, type Decision } from '@/lib/decisions';
import { parseListSymbol } from '@/lib/instrument-id';
import { alertCondition, COMMAND_HELP, convert, farOff, money, ruleWords, type AlertRule, type CmdMarket, type CmdTicker, type Currency, type QuickCommand } from '@/lib/quick-commands';
import { quickNoteInput } from '@/lib/quick-note';
import { readTheses } from '@/lib/thesis-store';
import { thesisKey } from '@/lib/thesis-check';

export interface RunResult { ok: boolean; text: string }
export interface QuickRow { key: string; label: string; detail?: string; href?: string; run?: () => Promise<RunResult>; /** text put into the box */ fill?: string }
export interface Found { t: string; m: CmdMarket; n: string | null; last: number | null; chg: number | null; held: Held | null }
export const HOME_MARKET_EVENT = 'mc:home:market', HOME_MARKET_KEY = 'mc:home:market:v1';
const UNREACHABLE = 'The service did not answer. Nothing was changed.';
const flag = (m: CmdMarket) => (m === 'IN' ? '🇮🇳' : '🇺🇸');
const get = async <T,>(url: string, signal?: AbortSignal): Promise<T | null> => {
  try { const r = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]) }); return r.ok ? await r.json() as T : null; } catch { return null; }
};

// undo: one step, of this window
let last: { text: string; back: () => Promise<RunResult> } | null = null;
export const undoText = () => last?.text ?? null;
export async function undoLast(): Promise<RunResult> {
  if (!last) return { ok: false, text: 'There is nothing to take back.' };
  const u = last, r = await u.back(); if (r.ok && last === u) last = null; return r;
}

// holdings of both books, kept for a minute
let book: { at: number; p: Promise<{ held: Held[]; usMissing: boolean }> } | null = null;
export function readHeld(): Promise<{ held: Held[]; usMissing: boolean }> {
  if (book && Date.now() - book.at < 60_000) return book.p;
  const p = readUs().catch(() => null).then((us) => { if (!us) book = null; return { held: [...readIndia(), ...(us ?? [])], usMissing: us === null }; });
  book = { at: Date.now(), p }; return p;
}

/** Which company is meant: both markets are asked, a listed company of ours wins over a bare price, a holding comes first. */
export async function findCompanies(list: readonly CmdTicker[], signal?: AbortSignal): Promise<{ found: Found[][]; reached: boolean }> {
  const ask = (['IN', 'US'] as const).map((m) => ({ m, ts: list.filter((x) => !x.m || x.m === m).map((x) => x.t) }));
  const [q, rows, h] = await Promise.all([
    get<{ quotes?: Record<string, { last: number | null; chgPct: number | null; name?: string | null }> }>(`/api/v1/chart-quotes?s=${ask.flatMap((a) => a.ts.map((t) => `${a.m}:${encodeURIComponent(t)}`)).join(',')}`, signal),
    Promise.all(ask.map((a) => (a.ts.length ? get<{ rows?: Array<{ t: string; n?: string; px?: number; chg?: number }> }>(`/api/v1/stock-screener?market=${a.m}&tickers=${a.ts.map(encodeURIComponent).join(',')}`, signal) : Promise.resolve({ rows: [] })))),
    readHeld(),
  ]);
  const found = list.map((x) => {
    const all = (['IN', 'US'] as const).filter((m) => !x.m || x.m === m).map((m) => {
      const r = rows[m === 'IN' ? 0 : 1]?.rows?.find((y) => y.t === x.t) ?? null, qu = q?.quotes?.[`${m}:${x.t}`] ?? null;
      const own = h.held.find((y) => y.market === m && y.sym === x.t) ?? null;
      return { t: x.t, m, n: r?.n ?? qu?.name ?? null, last: qu?.last ?? r?.px ?? null, chg: qu ? qu.chgPct : r?.chg ?? null, held: own, listed: !!r || !!own, any: !!r || !!own || qu?.last != null };
    }).filter((y) => y.any);
    const pick = all.some((y) => y.listed) ? all.filter((y) => y.listed) : all;
    return pick.sort((a, b) => Number(!!b.held) - Number(!!a.held)).map(({ listed: _l, any: _a, ...f }) => f);
  });
  return { found, reached: !!q || rows.some(Boolean) };
}

// ── the jobs ───────────────────────────────────────────────────────────────
export const linkOf = {
  chart: (f: CmdTicker) => `/command-center?symbol=${encodeURIComponent(f.t)}${f.m ? `&market=${f.m}` : ''}`,
  page: (f: CmdTicker) => `/stock-sheet?ticker=${encodeURIComponent(f.t)}${f.m ? `&market=${f.m}` : ''}`,
  news: (f: CmdTicker) => `/news?search=${encodeURIComponent(f.t)}`,
  guidance: (f: CmdTicker) => `/guidance-upgrades?q=${encodeURIComponent(f.t)}`,
  lab: (fs: readonly CmdTicker[]) => `/company-lab?add=${fs.map((f) => `${f.m ?? 'IN'}:${encodeURIComponent(f.t)}`).join(',')}`,
};
const names = (fs: readonly { t: string }[]) => fs.map((f) => f.t).join(', ');

export async function makeAlerts(fs: readonly Found[], rule: AlertRule): Promise<RunResult> {
  const made: string[] = [], ok: Found[] = [], bad: string[] = [];
  for (const f of fs) {
    const c = alertCondition(rule, f.last), id = toMid(f.m, f.t);
    if (!c || !id) { bad.push(f.t); continue; }
    const r = await createAlertApi({ name: `${f.t} ${ruleWords(rule, f.m, f.last)}`.slice(0, 80), target: { kind: 'ticker', id, label: f.t }, conditions: [c], interval: 'D', trigger: 'once', session: 'regular', expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), message: DEFAULT_MESSAGE, notify: DEFAULT_NOTIFY }).catch(() => null);
    if (r?.ok && r.alert) { made.push(r.alert.id); ok.push(f); } else bad.push(r?.error ? `${f.t} (${r.error})` : f.t);
  }
  if (ok.length) last = { text: `alert for ${names(ok)}`, back: async () => {
    for (const id of made) { const r = await deleteAlertApi(id).catch(() => null); if (!r?.ok) return { ok: false, text: 'The alert could not be deleted. See Price alerts.' }; }
    return { ok: true, text: `Alert for ${names(ok)} deleted.` };
  } };
  return { ok: !bad.length, text: [ok.length ? `Alert set: ${ok.map((f) => `${f.t} ${ruleWords(rule, f.m, f.last)}`).join(', ')}. It runs for 30 days.` : '', bad.length ? `Not set: ${bad.join(', ')}.` : ''].filter(Boolean).join(' ') };
}

type Which = { t: string; m: CmdMarket };
const same = (raw: string, f: Which) => { const p = parseListSymbol(raw); return p.t === f.t && (p.m ?? 'IN') === f.m; };
const listName = (f: Which) => (f.m === 'US' ? `US:${f.t}` : f.t);
export async function readWatchlist(): Promise<string[] | null> { const j = await get<{ watchlist?: string[] }>(`/api/watchlist?chatId=${CHAT_ID}`); return Array.isArray(j?.watchlist) ? j!.watchlist! : null; }
export const onWatchlist = (list: readonly string[], f: Which) => list.some((x) => same(x, f));
async function saveWatch(fs: readonly Which[], on: boolean): Promise<boolean> {
  try {
    const r = await fetch('/api/watchlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000), body: JSON.stringify({ chatId: CHAT_ID, action: on ? 'add' : 'remove', symbols: fs.map(listName) }) });
    const j = r.ok ? await r.json() as { ok?: boolean; watchlist?: string[] } : null; if (!j?.ok || !Array.isArray(j.watchlist)) return false;
    try { localStorage.setItem('mc_watchlist_tickers', JSON.stringify(j.watchlist)); } catch { /* the server has it */ }
    window.dispatchEvent(new Event('mc:watchlist:updated')); return true;
  } catch { return false; }
}
export async function setWatch(fs: readonly Which[], on: boolean): Promise<RunResult> {
  const list = await readWatchlist(); if (!list) return { ok: false, text: UNREACHABLE };
  const change = fs.filter((f) => onWatchlist(list, f) !== on);
  if (!change.length) return { ok: true, text: `${names(fs)} ${fs.length > 1 ? 'are' : 'is'} ${on ? 'already' : 'not'} on your watchlist.` };
  if (!(await saveWatch(change, on))) return { ok: false, text: UNREACHABLE };
  last = { text: `watchlist change for ${names(change)}`, back: async () => ((await saveWatch(change, !on)) ? { ok: true, text: `Taken back: ${names(change)}.` } : { ok: false, text: UNREACHABLE }) };
  return { ok: true, text: `${names(change)} ${on ? 'put on' : 'taken off'} your watchlist.` };
}

function keepOld(fs: readonly Which[], what: string): void {
  const old = fs.map((f) => [f, getDecision(f.t, f.m)] as const);
  last = { text: `${what} for ${names(fs)}`, back: async () => {
    for (const [f, d] of old) { if (d) setDecision({ chartNote: undefined, chartNoteAt: undefined, ...d, market: f.m } as Decision); else clearDecision(f.t, f.m); }
    return { ok: true, text: `Taken back: ${what} for ${names(fs)}.` };
  } };
}
export async function addNote(fs: readonly Which[], text: string): Promise<RunResult> {
  const before = last; keepOld(fs, 'note');
  for (const f of fs) {
    const r = quickNoteInput(readDecisions(), f.t, f.m, text, new Date());
    if (r.error !== undefined) { last = before; return { ok: false, text: r.error }; }
    setDecision(r.input);
    if (getDecision(f.t, f.m)?.chartNote !== r.input.chartNote) { last = before; return { ok: false, text: 'The note could not be saved in this browser.' }; }
  }
  return { ok: true, text: `Note saved for ${names(fs)}.` };
}
const WORD: Record<string, string> = { BUY: 'Buy', WATCH: 'Watch', REJECTED: 'Rejected' };
export async function decide(fs: readonly Found[], status: 'BUY' | 'WATCH' | 'REJECTED', reason: string): Promise<RunResult> {
  const before = last; keepOld(fs, 'logbook mark');
  for (const f of fs) {
    const old = getDecision(f.t, f.m);
    setDecision({ ...old, symbol: f.t, market: f.m, status, date: undefined, reason: reason || old?.reason || '', ...(f.last != null ? { priceAtDecision: f.last } : {}) });
    if (getDecision(f.t, f.m)?.status !== status) { last = before; return { ok: false, text: 'The mark could not be saved in this browser.' }; }
  }
  return { ok: true, text: `${names(fs)} marked ${WORD[status]} in the logbook.${status === 'BUY' ? ' No order was placed.' : ''}` };
}
export async function copyText(text: string, what: string): Promise<RunResult> {
  try { await navigator.clipboard.writeText(text); return { ok: true, text: `${what} copied.` }; } catch { return { ok: false, text: 'The browser did not allow copying.' }; }
}
export const tvName = (f: Which) => (f.m === 'US' ? f.t : tvSymbol({ m: 'IN', t: f.t, x: /^\d+$/.test(f.t) ? 'BSE' : 'NSE' }));

export function myLine(f: Found, usMissing = false): string {
  const h = f.held; if (!h) return usMissing && f.m === 'US' ? 'Your US book could not be read just now.' : 'You do not hold it.';
  const worth = f.last != null ? h.qty * f.last : null, gain = h.cost && f.last ? f.last / h.cost - 1 : null;
  return [`${h.qty.toLocaleString('en-GB', { maximumFractionDigits: 3 })} shares`, h.cost ? `average ${money(h.cost, f.m)}` : '', worth != null ? `worth ${money(worth, f.m)}` : 'no price now',
    gain != null && h.cost ? `${gain >= 0 ? '+' : ''}${(gain * 100).toFixed(1)}% (${gain < 0 ? '−' : '+'}${money(Math.abs(h.qty * (f.last! - h.cost)), f.m)})` : ''].filter(Boolean).join(' · ');
}
export async function sizeLine(f: Which, amount: number | null): Promise<RunResult> {
  try {
    const b = await readBookEur(), a = amount ?? middleSize(b.positions), [c] = await readChecks(b.positions, [`${f.m}:${f.t}`], a);
    if (!c) return { ok: false, text: 'This company could not be checked.' };
    const l = buyLine(c); return { ok: true, text: `€${a.toLocaleString('en-GB')}: ${l.word}. ${l.text}${b.gaps.length ? ` Not counted: ${b.gaps.join('; ')}.` : ''}` };
  } catch { return { ok: false, text: 'The size could not be worked out just now.' }; }
}
let reasons: { at: number; p: Promise<Map<string, string>> } | null = null;
export async function whyLine(f: Which): Promise<string> {
  const own = readTheses()[thesisKey(f.m, f.t)]?.thesis; if (own) return own;
  if (!reasons || Date.now() - reasons.at > 600_000) {
    const p = get<{ rows?: Array<{ h: { t: string; m: CmdMarket }; auto?: { thesis?: string } | null }> }>('/api/v1/portfolio/thesis-check').then((j) => { if (!j) reasons = null; return new Map((j?.rows ?? []).map((r) => [`${r.h.m}:${r.h.t}`, r.auto?.thesis ?? ''])); });
    reasons = { at: Date.now(), p };
  }
  const map = await reasons.p, s = map.get(`${f.m}:${f.t}`);
  return s ? `${s} (worked out from the figures)` : map.size ? 'No reason is stored: you do not hold it.' : 'The reasons could not be read just now.';
}

// ── rows for the search box ────────────────────────────────────────────────
const px = (f: Found) => (f.last == null ? 'no price' : `${money(f.last, f.m)}${f.chg != null ? ` (${f.chg >= 0 ? '+' : ''}${f.chg.toFixed(1)}%)` : ''}`);
const label = (f: Found) => `${flag(f.m)} ${f.t}`;

export async function commandRows(cmd: QuickCommand, signal: AbortSignal, setTheme: (t: 'dark' | 'light') => void): Promise<QuickRow[]> {
  if (cmd.kind === 'help') return COMMAND_HELP.map(([c, d]) => ({ key: `help:${c}`, label: c, detail: d, fill: c }));
  if (cmd.kind === 'hint') return [{ key: 'hint', label: 'Type it like this', detail: cmd.text }];
  if (cmd.kind === 'undo') return [{ key: 'undo', label: last ? `Take back: ${last.text}` : 'Nothing to take back', detail: last ? 'Press Enter' : 'Undo works for the last command of this window', run: last ? undoLast : undefined }];
  if (cmd.kind === 'theme') return [{ key: 'theme', label: `Switch to ${cmd.to} colours`, detail: 'Press Enter', run: async () => { setTheme(cmd.to); return { ok: true, text: `Now ${cmd.to}.` }; } }];
  if (cmd.kind === 'market') {
    const w = { IN: 'India only', US: 'USA only', BOTH: 'India and USA' }[cmd.to];
    return [{ key: 'market', label: `Home: ${w}`, detail: 'Press Enter', href: '/', run: async () => { try { localStorage.setItem(HOME_MARKET_KEY, cmd.to); } catch { /* this visit only */ } window.dispatchEvent(new CustomEvent(HOME_MARKET_EVENT, { detail: cmd.to })); return { ok: true, text: `Home shows ${w}.` }; } }];
  }
  if (cmd.kind === 'convert') {
    const fx = await get<{ eurUsd?: number; usdInr?: number }>('/api/v1/fx', signal);
    if (!fx?.eurUsd || !fx.usdInr) return [{ key: 'fx', label: 'The exchange rate could not be read just now' }];
    const r = { eurUsd: fx.eurUsd, usdInr: fx.usdInr }, to: Currency[] = cmd.to ? [cmd.to] : (['EUR', 'INR', 'USD'] as Currency[]).filter((c) => c !== cmd.from);
    return to.map((c) => { const v = convert(cmd.amount, cmd.from, c, r); return { key: `fx:${c}`, label: `${money(cmd.amount, cmd.from)} = ${money(v, c)}`, detail: 'Enter copies the number', run: () => copyText(v.toFixed(2), 'Number') }; });
  }
  if (cmd.kind === 'copy') {
    const list: Which[] | null = cmd.what === 'holdings' ? (await readHeld()).held.map((h) => ({ t: h.sym, m: h.market }))
      : (await readWatchlist())?.map((x) => { const p = parseListSymbol(x); return { t: p.t, m: p.m ?? 'IN' as const }; }) ?? null;
    if (!list?.length) return [{ key: 'copy', label: `Your ${cmd.what} could not be read just now` }];
    const missing = cmd.what === 'holdings' && (await readHeld()).usMissing;
    return ([['BOTH', 'All'], ['IN', 'India'], ['US', 'USA']] as const).map(([k, w]) => ({ w, k, l: list.filter((f) => k === 'BOTH' || f.m === k) })).filter((x) => x.l.length && (x.k === 'BOTH' || x.l.length < list.length))
      .map((x) => ({ key: `copy:${x.k}`, label: `Copy ${cmd.what} for TradingView: ${x.w}, ${x.l.length} names`, detail: missing && x.k !== 'IN' ? 'The US book could not be read, so it is left out' : 'Press Enter, then import or paste in TradingView', run: () => copyText(x.l.map(tvName).join(','), `${x.l.length} names`) }));
  }

  const { found, reached } = await findCompanies(cmd.tickers, signal);
  const none = cmd.tickers.filter((_, i) => !found[i].length).map((x) => x.t);
  const miss: QuickRow[] = none.length ? [{ key: 'miss', label: reached ? `Not found: ${none.join(', ')}` : 'Prices and company list did not answer', detail: reached ? 'Not in our India or USA company list' : 'Try again in a moment' }] : [];
  // one company in two markets: both are offered. Several companies: the held or Indian one of each, said by its flag.
  const sets: Found[][] = cmd.tickers.length === 1 ? found[0].map((f) => [f]) : [found.map((l) => l[0]).filter(Boolean)].filter((l) => l.length);
  if ((cmd.kind === 'my' || cmd.kind === 'why') && cmd.tickers.length === 1 && sets.some(([f]) => f.held)) sets.splice(0, sets.length, ...sets.filter(([f]) => f.held));
  const k = (fs: Found[]) => `${cmd.kind}:${fs.map((f) => `${f.m}:${f.t}`).join(',')}`, who = (fs: Found[]) => fs.map(label).join(', ');
  const prices = (fs: Found[]) => fs.map((f) => `${fs.length > 1 ? `${f.t} ` : ''}${px(f)}`).join(' · ');

  switch (cmd.kind) {
    case 'alert': return [...sets.map((fs): QuickRow => {
      if (fs.some((f) => !alertCondition(cmd.rule, f.last))) return { key: k(fs), label: `${who(fs)}: no price now`, detail: `Say the side yourself: alert ${fs[0].t} above ${'value' in cmd.rule ? cmd.rule.value : ''}` };
      const far = fs.some((f) => farOff(cmd.rule, f.last));
      return { key: k(fs), label: `Alert when ${fs.map((f) => `${label(f)} ${ruleWords(cmd.rule, f.m, f.last)}`).join(', ')}`, detail: `${far ? '⚠ Far from the price now: ' : 'Now '}${prices(fs)}`, run: () => makeAlerts(fs, cmd.rule) };
    }), ...miss];
    case 'watch': case 'unwatch': return [...sets.map((fs): QuickRow => ({ key: k(fs), label: `${cmd.kind === 'watch' ? 'Put on' : 'Take off'} the watchlist: ${who(fs)}`, detail: prices(fs), run: () => setWatch(fs, cmd.kind === 'watch') })), ...miss];
    case 'note': return [...sets.map((fs): QuickRow => ({ key: k(fs), label: `Note for ${who(fs)}: ${cmd.text}`, detail: 'Goes into the logbook with today’s date', run: () => addNote(fs, cmd.text) })), ...miss];
    case 'decide': return [...sets.map((fs): QuickRow => ({ key: k(fs), label: `Logbook: ${WORD[cmd.status]} ${who(fs)}`, detail: `${cmd.text || 'Without a reason'} · ${prices(fs)}${cmd.status === 'BUY' ? ' · no order is placed' : ''}`, run: () => decide(fs, cmd.status, cmd.text) })), ...miss];
    case 'price': return [...sets.flat().map((f): QuickRow => ({ key: `${cmd.kind}:${f.m}:${f.t}`, label: `${label(f)} ${px(f)}`, detail: f.n ?? undefined, href: linkOf.page(f) })), ...miss];
    case 'my': { const h = await readHeld(); return [...sets.flat().map((f): QuickRow => ({ key: `${cmd.kind}:${f.m}:${f.t}`, label: `${label(f)}: ${myLine(f, h.usMissing)}`, detail: f.n ?? undefined, href: linkOf.page(f) })), ...miss]; }
    case 'why': return [...await Promise.all(sets.flat().map(async (f): Promise<QuickRow> => ({ key: `${cmd.kind}:${f.m}:${f.t}`, label: `${label(f)}: why you own it`, detail: await whyLine(f), href: `/journal?view=thesis&open=${encodeURIComponent(thesisKey(f.m, f.t))}` }))), ...miss];
    case 'size': return [...await Promise.all(sets.flat().map(async (f): Promise<QuickRow> => { const r = await sizeLine(f, cmd.amount); return { key: `${cmd.kind}:${f.m}:${f.t}`, label: `${label(f)}: ${r.text.split('. ')[0]}`, detail: r.text.split('. ').slice(1).join('. ') || undefined, href: linkOf.page(f) }; })), ...miss];
    case 'open': return cmd.where === 'lab' ? [...sets.map((fs): QuickRow => ({ key: k(fs), label: `Open Company Lab with ${who(fs)}`, detail: 'Press Enter', href: linkOf.lab(fs) })), ...miss]
      : [...sets.flat().map((f): QuickRow => ({ key: `${cmd.kind}:${f.m}:${f.t}`, label: `Open ${{ chart: 'the chart', page: 'the company page', news: 'the news', guidance: 'the guidance' }[cmd.where as 'chart']} of ${label(f)}`, detail: f.n ?? undefined, href: linkOf[cmd.where as 'chart' | 'page' | 'news' | 'guidance'](f) })), ...miss];
  }
}

// ── what was used last, on this device ─────────────────────────────────────
const RECENT = 'mc:quick:recent:v1';
export interface Recent { label: string; detail: string; href?: string; fill?: string }
export function readRecent(): Recent[] { try { const v = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x?.label === 'string').slice(0, 8) : []; } catch { return []; } }
export function remember(r: Recent): void { try { localStorage.setItem(RECENT, JSON.stringify([r, ...readRecent().filter((x) => x.label !== r.label)].slice(0, 8))); } catch { /* not kept */ } }
