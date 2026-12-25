// zzz1470 — BACKUP for the India results list: NSE's public RSS feed "Integrated Filing - Financials".
//
// Why: NSE's own results list (api/corporates-financial-results, job scrape-nse-results) has been empty for our collectors since 28 Oct 2026
// and BSE refuses the filing job. NSE also publishes its filings as RSS (https://www.nseindia.com/static/rss-feed), a feed made to be read by
// programs. Each entry links to the company's results in XBRL, which names the symbol, the QUARTER, the day the board approved the results
// and the figures. We read it as what we are (no browser disguise); when NSE refuses, the job fails openly and nothing is worked around.
//
// Rows go into the store the results list already uses (nse-results:v1:day:<day>, lib/nse-results-store) in NSE's own field names, so the hub and
// today-live read them without a second path. A feed never proves that a day is COMPLETE, so no day is marked as read.
// The XBRL is often filed a day or more after the announcement: a row stands on the day the BOARD APPROVED the results, not on the XBRL's day.
import { NSE_RESULTS_DAY_KEY, NSE_RESULTS_TTL_S, groupRowsByDay, mergeDayRows, type NseResultsDay } from './nse-results-store';

type DocsKv = { get<T>(k: string): Promise<T | null>; set(k: string, v: unknown, ttlS: number): Promise<void> };

export const RESULTS_FEED_URL = 'https://nsearchives.nseindia.com/content/RSS/Integrated_Filing_Financials.xml';
export const RESULTS_FEED_KEY = 'nse-results-feed:v1';
export const RESULTS_FEED_SOURCE = 'nse-rss';
const UA = 'MarketCockpit/1.0 (RSS reader)';
const FILES_PER_RUN = 60, AT_ONCE = 2, SEEN_DAYS = 6, TRIES = 4;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface FeedItem { id: string; company: string; link: string; kind: string; filed: string }
export interface FeedState {
  v: 1; at: string; okAt: string | null; error: string | null; items: number; newest: string | null; waiting: number; stored: number;
  /** last time every entry was new: the feed holds only the newest ~20, so older ones may have passed unseen */
  gapAt?: string | null;
  /** filing id → day read, or how often its file could not be read */
  seen: Record<string, { d: string; n?: number }>;
}

const unesc = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
const tag = (xml: string, name: string) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? unesc(m[1]) : ''; };

/** The feed's entries. null when the text is not the feed (a refusal page must never read as "no filings"). Pure. */
export function parseResultsFeed(xml: string): FeedItem[] | null {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) return null;
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const link = tag(m[1], 'link'), filed = tag(m[1], 'pubDate');
    const id = /INTEGRATED_FILING_[A-Z_]*?(\d{5,})_\d+/i.exec(link)?.[1];
    if (!id || !/^https:\/\/nsearchives\.nseindia\.(com|in)\/corporate\/xbrl\/[\w.-]+\.xml$/i.test(link) || !/^\d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}/i.test(filed)) continue;
    out.push({ id, company: tag(m[1], 'title'), link, kind: (tag(m[1], 'description').split('|')[1] || '').trim(), filed });
  }
  return out;
}

/** A results file → one row in the field names of NSE's results list; null when it names no symbol or quarter. Pure. */
export function rowFromXbrl(xml: string, item: FeedItem): Record<string, unknown> | null {
  const fact = (name: string) => { const m = new RegExp(`<(?:[\\w-]+:)?${name}\\s[^>]*contextRef="OneD"[^>]*>([^<]*)<`).exec(xml); return m ? unesc(m[1]) : ''; };
  const day = (name: string) => { const t = fact(name); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null; };
  const cr = (name: string) => { const t = fact(name); return t && Number.isFinite(Number(t)) ? Math.round(Number(t) / 1e5) / 100 : null; };
  const nse = (iso: string) => `${iso.slice(8, 10)}-${MON[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
  const symbol = fact('Symbol').toUpperCase(), end = day('DateOfEndOfReportingPeriod');
  if (!/^[A-Z0-9][A-Z0-9&-]*$/.test(symbol) || symbol === 'NOTLISTED' || !end) return null;
  const [dd, mon, yyyy] = item.filed.slice(0, 11).split('-');
  const filedDay = `${yyyy}-${String(MON.findIndex((x) => x.toLowerCase() === mon.toLowerCase()) + 1).padStart(2, '0')}-${dd}`;
  const board = day('DateOfBoardMeetingWhenFinancialResultsWereApproved');
  const approved = board && board <= filedDay && board > end ? board : null;   // a date after the filing or inside the quarter is a typing error
  const when = approved && approved !== filedDay ? nse(approved) : item.filed;
  const eps = fact('BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations');
  return {
    symbol, companyName: fact('NameOfTheCompany') || item.company, isin: fact('ISIN') || null, seqNumber: `RSS${item.id}`,
    broadCastDate: when, re_broadcastDt: when, toDate: nse(end), period: fact('TypeOfReportingPeriod') || null,
    audited: fact('WhetherResultsAreAuditedOrUnaudited') || null, consolidated: fact('NatureOfReportStandaloneConsolidated') || null,
    xbrl: item.link, source: RESULTS_FEED_SOURCE, period_end: end, approved, filed_at: item.filed,
    sales_cr: cr('RevenueFromOperations'), profit_cr: cr('ProfitLossForPeriod'), eps_rs: eps && Number.isFinite(Number(eps)) ? Number(eps) : null,
  };
}

/** Rows that may stand as a result of their own on `date`: from the feed, with a known board day. One per company, group figures first. Pure. */
export function feedResultsOn(rows: any[], date: string): any[] {
  const by = new Map<string, any>();
  for (const r of rows) {
    if (r?.source !== RESULTS_FEED_SOURCE || r.approved !== date) continue;
    const had = by.get(r.symbol);
    if (!had || r.period_end > had.period_end || (r.period_end === had.period_end && r.consolidated === 'Consolidated' && had.consolidated !== 'Consolidated')) by.set(r.symbol, r);
  }
  return [...by.values()];
}

export type FeedGet = (url: string) => Promise<{ ok: boolean; status: number; text: string }>;
const realGet: FeedGet = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  return { ok: r.ok, status: r.status, text: await r.text() };
};

/** One pass: read the feed, open the new filings (oldest first, so none drops out of the feed unread), store their rows. */
export async function collectResultsFeed(kv: DocsKv, get: FeedGet = realGet, now = new Date()): Promise<FeedState> {
  const today = now.toISOString().slice(0, 10), at = now.toISOString();
  const prev = await kv.get<FeedState>(RESULTS_FEED_KEY);
  const cut = new Date(now.getTime() - SEEN_DAYS * 86_400_000).toISOString().slice(0, 10);
  const seen: FeedState['seen'] = Object.fromEntries(Object.entries(prev?.seen || {}).filter(([, s]) => s.d >= cut));
  const state: FeedState = { v: 1, at, okAt: prev?.okAt ?? null, error: null, items: 0, newest: prev?.newest ?? null, waiting: 0, stored: 0, gapAt: prev?.gapAt ?? null, seen };
  const save = async () => { await kv.set(RESULTS_FEED_KEY, state, 120 * 86_400); return state; };
  let items: FeedItem[] | null = null;
  try {
    const a = await get(RESULTS_FEED_URL);
    items = a.ok ? parseResultsFeed(a.text) : null;
    if (!items) state.error = a.ok ? 'the answer is not the feed' : `HTTP ${a.status}`;
  } catch (e: any) { state.error = String(e?.name === 'TimeoutError' ? 'no answer in time' : e?.cause?.code || e?.message || e).slice(0, 120); }
  if (!items) return save();
  state.okAt = at; state.items = items.length; if (items[0]) state.newest = items[0].filed;
  if (prev?.okAt && items.length && !items.some((i) => prev.seen?.[i.id])) state.gapAt = at;
  // a revision is a corrected copy of results already out: never a new result
  for (const i of items) if (/revis/i.test(i.kind)) seen[i.id] = { d: today };
  const open = items.filter((i) => !seen[i.id] || (seen[i.id].n ?? TRIES) < TRIES).reverse();
  const now60 = open.slice(0, FILES_PER_RUN); const rows: Array<Record<string, unknown>> = [];
  let failed = 0;
  for (let k = 0; k < now60.length; k += AT_ONCE) {
    await Promise.all(now60.slice(k, k + AT_ONCE).map(async (i) => {
      try {
        const a = await get(i.link);
        if (!a.ok || !/<(?:\w+:)?xbrl[\s>]/i.test(a.text)) throw new Error(`HTTP ${a.status}`);
        const row = rowFromXbrl(a.text, i); if (row) rows.push(row);
        seen[i.id] = { d: today };
      } catch { failed++; seen[i.id] = { d: today, n: (seen[i.id]?.n ?? 0) + 1 }; }
    }));
  }
  for (const [day, list] of groupRowsByDay(rows).byDay) {
    const had = await kv.get<NseResultsDay>(NSE_RESULTS_DAY_KEY(day));
    await kv.set(NSE_RESULTS_DAY_KEY(day), mergeDayRows(had?.v === 1 ? had : null, day, list, now), NSE_RESULTS_TTL_S);
    state.stored += list.length;
  }
  state.waiting = open.length - now60.length + failed;
  if (failed && failed === now60.length) state.error = `${failed} results files could not be read`;
  return save();
}

/** For the coverage report: is the backup alive? */
export async function readFeedState(kv: Pick<DocsKv, 'get'>): Promise<Omit<FeedState, 'seen' | 'v'> | null> {
  const s = await kv.get<FeedState>(RESULTS_FEED_KEY).catch(() => null);
  if (!s) return null;
  const { seen: _seen, v: _v, ...rest } = s;
  return rest;
}
