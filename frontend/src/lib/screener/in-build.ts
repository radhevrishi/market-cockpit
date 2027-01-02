import type {BseRef} from '../command-center/bse-index';
// zzz939 — builds the INDIA screener snapshot (server only). Free sources, no AI:
//   1. NSE's list of listed companies (EQUITY_L.csv) — the universe (EQ + BE series);
//   2. NSE's daily price files (sec_bhavdata_full) — close, day change, volume, open / high / low; old days are kept;
//   3. screener.in company pages (+ three small schedule answers each) — the company figures. ~2,500 companies cannot be read in one
//      go politely, so each run reads a slice (the ones never read first, then the oldest); a company is re-read about weekly.
//      zzz948: the page is kept boiled down (InRaw) so figures are worked out at every build — a formula change needs no re-read;
//   4. Yahoo daily bars (.NS, one chart per company, 5 years) with NSE's own prices laid over the last ~3 months — moving averages,
//      RSI, ATR, performance, volumes; once per trading day (zzz948; before: SMA 50 / 200 from closes only);
//   5. Yahoo company profile (.NS) — employees, a slice per run, about weekly per company (zzz948).
// Market cap = shares (screener.in market cap ÷ its price) × today's NSE close, so it moves with the price every day.
import { cashConversionFields } from '../cash-conversion';
import { forensicLender, forensicRowFields } from '../forensic-risk';   // zzz1419
import { dbQuery, getPool } from '@/lib/db';
import { ensureSchema } from '@/lib/db-migrate';
import { fetchScreenerHtml } from '@/lib/earnings/screener-fetch';
import { screenerSymbol } from '@/lib/earnings/screener-documents';
import { isCurrentPeriod } from '@/lib/thesis/screener-financials';
import { yieldToServer } from './yield';
import { pagedStoreRows } from './store-paged';
import { rowOf } from '../india-basis';
import { inFiguresFromRaw, rawFromHtml, type InFigures, type InRaw } from './in-assemble';
import { refreshExtra } from './in-extra';
import { loadProfiles, type Prof } from './us-build';
import { refreshTech, type TechStored } from './tech-fetch';
import { vwapRowFields, newestResultsDate, type ResultsDate } from '../anchored-vwap';
import { filedResultsDate, latestFiledResults } from '../anchored-vwap-server';
import { lastCompletedSession, marketDate } from '../exchange-calendar';
import { resultKey, type LatestResult } from './latest-result';
import { jCurveSnapshotFields, linkIndiaQuarter } from './j-curve';
import { trendCap, trendSnapshotFields } from './fresh-trends';
import { applyRsLine } from './rs-line';
import { strongCloseRowFields } from './strong-close';
import { rowPatternFields, rowScanFields, resolveInQuote, priceSourceNote, rowTvFields, applyRsRating, applyTraderSetups, ruleOf40 } from './pine';
import type { DailyBars, NseDay } from './tech';
import { completeNseFile } from './nse-file';
export { completeNseFile } from './nse-file';
import { earlierTrading, verifiedListing } from './ipo-listing-review';
import { buildIpoCross } from './ipo-cross-build';
import { archivedJoins, joinNsePrefix, nseIpoHistory, rollNsePrefixes, type NsePrefix, type NsePrefixes } from './ipo-nse';
import { NSE_IPO_SPECIAL, previousIpoSession, ipoCoverageNote, type IpoCrossReading } from './ipo-cross';
import { isFileOf, isNseSession, nseFileDate } from '../nse-day-file';
import { deliveryFigures } from '../accumulation';
import { tvSectorOf } from './tv-sectors';
import { publishSnapshot } from './snapshot-publish';
import { archiveScoreDay } from '../command-center/score-history-server';   // zzz1197 (was noteSnapshotWritten, zzz1053)
import { type ScreenRow } from './types';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const DAY = 86_400_000;

// ── CSV ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const split = (l: string) => { const out: string[] = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const head = split(lines[0]).map((h) => h.toUpperCase());
  return lines.slice(1).map((l) => { const c = split(l); const o: Record<string, string> = {}; head.forEach((h, i) => { o[h] = c[i] ?? ''; }); return o; });
}
/** Pure: EQUITY_L.csv → { symbol: company name } for the EQ / BE series. */
export function parseEquityList(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of parseCsv(text)) if ((r.SERIES === 'EQ' || r.SERIES === 'BE') && r.SYMBOL) m.set(r.SYMBOL.toUpperCase(), r['NAME OF COMPANY'] || r.SYMBOL);
  return m;
}
/** Use the official NSE listing day, even when the price vendor starts later or includes predecessor shares. */
export function parseEquityListings(text: string): Record<string, string> {
  const dates: Record<string, string> = {};
  const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
  for (const r of parseCsv(text)) {
    if ((r.SERIES !== 'EQ' && r.SERIES !== 'BE') || !r.SYMBOL) continue;
    const match = /^(\d{1,2})-([A-Z]{3})-(\d{4})$/.exec((r['DATE OF LISTING'] || '').toUpperCase());
    if (!match) continue;
    const iso = match[3] + '-' + String(months.indexOf(match[2]) + 1).padStart(2, '0') + '-' + match[1].padStart(2, '0');
    if (Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso) dates[r.SYMBOL.toUpperCase()] = iso;
  }
  return dates;
}
/** zzz1239 — Pure: EQUITY_L.csv → { symbol: ISIN } for every series (the tradebook uses it for renamed companies). */
export function parseEquityIsins(text: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const r of parseCsv(text)) { const isin = (r['ISIN NUMBER'] || '').toUpperCase(); if (r.SYMBOL && /^IN[A-Z0-9]{10}$/.test(isin)) o[r.SYMBOL.toUpperCase()] = isin; }
  return o;
}
/** zzz1239 — NSE symbol → ISIN (saved by the hourly build; read from NSE when there is no saved copy yet). */
export async function nseEquityIsins(): Promise<Record<string, string>> {
  const hit = await dbQuery<{ data: Record<string, string> }>(`SELECT data FROM sec_frame_cache WHERE key = 'nse-equity-isin'`).catch(() => []);
  if (hit.length && Object.keys(hit[0].data || {}).length > 1000) return hit[0].data;
  const eq = await getText('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv').catch(() => ({ status: 0, text: null }));
  const isins = eq.text ? parseEquityIsins(eq.text) : {};
  if (Object.keys(isins).length > 1000) await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ('nse-equity-isin', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [JSON.stringify(isins)]).catch(() => null);
  return isins;
}
/** Pure: one NSE daily price file → { symbol: [close, previous close, volume, open, high, low, delivery %] } for the EQ / BE series.
 *  zzz1046a — delivery % (DELIV_PER) at index 6, only when the file has it for the company; open / high / low are then null when
 *  missing, so index 6 is always the delivery %. A file without the column keeps the old 6- (or 3-) element days. */
export function parseBhav(text: string): Record<string, NseDay> {
  const out: Record<string, NseDay> = {};
  const num = (s: string | undefined) => { const v = parseFloat(String(s ?? '')); return Number.isFinite(v) ? v : NaN; };
  for (const r of parseCsv(text)) {
    if (r.SERIES !== 'EQ' && r.SERIES !== 'BE') continue;
    const c = num(r.CLOSE_PRICE), p = num(r.PREV_CLOSE), v = num(r.TTL_TRD_QNTY), o = num(r.OPEN_PRICE), h = num(r.HIGH_PRICE), l = num(r.LOW_PRICE);
    const dv = num(r.DELIV_PER);
    if (!r.SYMBOL || !Number.isFinite(c)) continue;
    const day: NseDay = [c, Number.isFinite(p) ? p : c, Number.isFinite(v) ? v : 0];
    const ohl = Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l);
    const dlv = Number.isFinite(dv) && dv >= 0 && dv <= 100 ? dv : null;
    if (ohl) day.push(o, h, l);
    if (dlv != null) { if (!ohl) day.push(null, null, null); day.push(dlv); }
    out[r.SYMBOL.toUpperCase()] = day;
  }
  return out;
}

// NSE refuses many datacenter addresses (Railway among them), so a failed direct read goes once through the repo's own Cloudflare
// relay, which serves public nsearchives files without a secret (workers/mc-proxy OPEN_HOSTS).
const RELAY = 'https://mc-proxy.radhev-232.workers.dev/page?url=';
async function getText(url: string, accept?: (text: string) => boolean): Promise<{ status: number; text: string | null }> {
  let status = 0;
  for (const u of [url, `${RELAY}${encodeURIComponent(url)}`]) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://www.nseindia.com/' }, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      status = r.status;
      if (r.ok) { const text = await r.text(); if (text.length > 200 && !/^\s*</.test(text) && (!accept || accept(text))) return { status, text }; }
      if (r.status === 404 && u === url) return { status, text: null };   // the file does not exist (holiday / not yet published)
    } catch { /* next hop */ }
  }
  return { status, text: null };
}
const ddmmyyyy = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export type BhavDay = { date: string; px: Record<string, NseDay> };
/** A rejected response falls through to the existing second source. A partial
 * download is never evidence of a closed exchange. */
export async function fetchNseDay(date: string, typical = 0, read = getText) {
  let px: Record<string, NseDay> | undefined;
  let partial = false;
  const stamp = ddmmyyyy(new Date(date + 'T00:00:00Z'));
  const r = await read('https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_' + stamp + '.csv', text => {
    if (!isFileOf(text, date)) return true;
    const candidate = parseBhav(text);
    const last = text.trimEnd().split('\n').at(-1)?.split(',');
    if (nseFileDate(text) !== date || !last || last.length < 15 || !last[14].trim() ||
        !completeNseFile(Object.keys(candidate), typical)) {
      partial = true;
      return false;
    }
    px = candidate;
    return true;
  });
  return { px, missing: !px && !partial && (r.status === 404 || (!!r.text && !isFileOf(r.text, date))) };
}

/** zzz1046a — does a stored day carry delivery % (index 6)? Looks at up to 40 companies (one may lack it for that day). */
export function bhavHasDelivery(px: Record<string, unknown> | null | undefined): boolean {
  if (!px) return false;
  let k = 0;
  for (const d of Object.values(px)) { if (Array.isArray(d) && d.length >= 7) return true; if (++k >= 40) break; }
  return false;
}
/** zzz1046a — India delivery figures for one company from the loaded price files (newest first): the engine's dlv10 / dlvChg. */
export function deliveryOf(bhav: readonly BhavDay[], t: string): { dlv10: number | null; dlvChg: number | null } {
  return deliveryFigures(bhav.slice(0, 50).map((b) => b.px[t]?.[6]).reverse());
}
/** zzz1046a — the build note: how many of the loaded sessions carry delivery %. */
export function deliveryNote(bhav: readonly BhavDay[]): string {
  const days = bhav.slice(0, 50);
  const known = days.filter((b) => bhavHasDelivery(b.px)).length;
  return `delivery % (NSE price files): ${known} of ${days.length} sessions known${known < days.length ? ' — older files are read again a few per run to add it; the 10-session figure needs 8 known sessions, the change needs 20 more' : ''}`;
}
/** The last `n` trading days' price files, newest first (old days come from the database; a holiday is remembered as empty).
 *  A day saved before zzz948 has no open / high / low; it is read again once (while NSE still serves it).
 *  zzz1046a — `dlvRefetch`: at most this many stored days WITHOUT delivery % (saved before zzz1046a) are read again this run, newest
 *  first, apart from `maxNew` (so the delivery history fills in a few days per run without slowing the build). */
export async function loadBhav(n: number, notes: string[], maxNew = 70, dlvRefetch = 0, specialOnly: boolean | 'basis' = false): Promise<BhavDay[]> {
  const out: BhavDay[] = [];
  const today = new Date();
  const keys: string[] = [];
  if (specialOnly) keys.push(...NSE_IPO_SPECIAL.filter(d => d < iso(today)).map(d=>specialOnly==='basis'?previousIpoSession('IN',d):d).reverse());
  else for (let k = 0; k < Math.ceil(n * 1.6) + 10; k++) { const d = new Date(today.getTime() - k * DAY); if (isNseSession(iso(d))) keys.push(iso(d)); }   // zzz1500: no holidays
  const have = new Map<string, any>();
  const rows = await dbQuery<{ key: string; data: any }>(`SELECT key, data FROM sec_frame_cache WHERE key = ANY($1)`, [keys.map((d) => `nse-bhav:${d}`)]).catch(() => []);
  for (const r of rows) have.set(r.key.slice(9), r.data);
  const counts = Array.from(have.values(), v => Object.keys(v || {}).length).filter(n => n > 500).sort((a,b) => a-b);
  // Historical weekend files predate additions to the main board.
  const typical = specialOnly ? 0 : counts[Math.floor(counts.length / 2)] ?? 0;
  let fetched = 0, dlvLeft = dlvRefetch;
  for (let k = 0; k < keys.length && out.length < n; k++) {
    const date = keys[k];
    const cached = have.get(date);
    const symbols = Object.keys(cached || {});
    const damaged = symbols.length > 0 && !completeNseFile(symbols, typical);
    // Keep a partial cache entry out of all calculations, including the latest
    // universe and delivery averages. Repairs share the normal fetch budget.
    const hit = damaged || (specialOnly && !symbols.length) ? null : cached;
    const old = hit && Object.keys(hit).length && (Object.values(hit)[0] as unknown[]).length < 6;
    const wantDlv = !!hit && !old && dlvLeft > 0 && Object.keys(hit).length > 0 && !bhavHasDelivery(hit);   // zzz1046a
    if (hit && !old && !wantDlv) { if (Object.keys(hit).length) out.push({ date, px: hit }); continue; }
    if (!wantDlv && fetched >= maxNew) { if (hit && Object.keys(hit).length) out.push({ date, px: hit }); continue; }
    const { px, missing } = await fetchNseDay(date, typical);
    if (wantDlv) dlvLeft--; else fetched++;
    if (px) {
      out.push({ date, px });
      await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [`nse-bhav:${date}`, JSON.stringify(px)]).catch(() => null);
      if (damaged) notes.push(`Restored NSE ${date} · ${symbols.length} → ${Object.keys(px).length} symbols`);
    } else if (hit && symbols.length) {
      out.push({ date, px: hit });
    } else if (damaged) {
      notes.push(`Incomplete NSE file for ${date} · excluded until a full copy is available`);
    } else if (missing && k >= 2 && !specialOnly) {
      // a weekday with no file two or more days later is a market holiday — remember it so it is not asked again
      await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ($1, '{}') ON CONFLICT (key) DO NOTHING`, [`nse-bhav:${date}`]).catch(() => null);
    }
    await sleep(300);
  }
  if (out.length < n) notes.push(`only ${out.length} of ${n} recent NSE daily price files could be read`);
  return out;
}

/** zzz1410 — one session's close ÷ previous close per company, from the stored NSE file (read from NSE through the relay when it is
 *  not stored yet). {} = the exchange was closed that day; null = the file could not be read (the caller must not treat it as closed). */
export async function nseDayRatios(date: string): Promise<Record<string, number> | null> {
  if (!isNseSession(date)) return {};   // zzz1500
  const rows = await dbQuery<{ data: Record<string, NseDay> }>(`SELECT data FROM sec_frame_cache WHERE key = $1`, [`nse-bhav:${date}`]).catch(() => null);
  let px: Record<string, NseDay> | null = rows?.[0]?.data ?? null;
  if (px && !Object.keys(px).length) return {};
  if (!px || !completeNseFile(Object.keys(px))) {
    const day = await fetchNseDay(date);
    if (!day.px) return day.missing && Date.now() - Date.parse(date) > 3 * DAY ? {} : null;
    px = day.px;
    await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [`nse-bhav:${date}`, JSON.stringify(px)]).catch(() => null);
  }
  return dayRatiosOf(px);
}
/** Pure. NSE adjusts the previous close on ex-dates, so a chain of these ratios is a split-proof return. */
export function dayRatiosOf(px: Record<string, NseDay>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [t, d] of Object.entries(px)) { const c = Number(d?.[0]), p = Number(d?.[1]); if (c > 0 && p > 0) out[t] = Math.round((c / p) * 1e5) / 1e5; }
  return out;
}

// ── screener.in figures, a slice per run ───────────────────────────────────────────────────────────────────────────────
/** One company as stored. `raw` = the page boiled down (zzz948); `f` = figures stored by builds before zzz948 (used until re-read).
 *  `qSeen` = the latest quarter and the day a read first found it (to date results the page does not list). */
export interface FundStore { raw?: InRaw; f?: InFigures; err?: string; basis?: string; qSeen?: { q: string | null; at: string | null } }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const quarterIndex = (q: string | null | undefined): number | null => { const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(String(q || '')); const k = m ? MONTHS.indexOf(m[1]) : -1; return k < 0 ? null : +m![2] * 12 + k; };
/** More than 5 months after its end the next quarter should be out (45 days to file + a margin). */
export function quarterOverdue(q: string | null | undefined, now = new Date()): boolean {
  const k = quarterIndex(q); return k != null && now.getUTCFullYear() * 12 + now.getUTCMonth() - k > 5;
}
/** The parent page is newer and its sales agree (within 10%) with the group page in the newest quarter both have. */
export function sameCompanyNewer(group: InRaw, parent: InRaw): boolean {
  const g = group.T.q, p = parent.T.q; const gl = g?.headers[g.headers.length - 1], pl = p?.headers[p.headers.length - 1];
  if (!g || !p || (quarterIndex(pl) ?? 0) <= (quarterIndex(gl) ?? 0)) return false;
  const at = (t: NonNullable<typeof g>, h: string) => { const i = t.headers.indexOf(h); return i < 0 ? null : rowOf(t, 'sales', 'revenue')?.[i] ?? null; };
  const a = at(g, gl!), b = at(p, gl!);
  return a != null && b != null && a > 0 && b > 0 && Math.abs(a - b) <= Math.max(2, a * 0.1);
}
export async function readCompany(t: string, collect?: (html:string)=>void): Promise<FundStore> {
  const sym = encodeURIComponent(screenerSymbol(t));
  let last = '';
  for (const [basis, url] of [['consolidated', `https://www.screener.in/company/${sym}/consolidated/`], ['standalone', `https://www.screener.in/company/${sym}/`]] as const) {
    const got = await fetchScreenerHtml(url, 15_000);
    if (!got.html) { last = got.error ? got.error.slice(0, 120) : 'no answer'; continue; }
    const first = inFiguresFromRaw(rawFromHtml(got.html, {}));
    if (!first.q || !isCurrentPeriod(first.q)) { last = first.q ? `latest ${basis} quarter is ${first.q} — too old` : `no ${basis} quarterly table`; continue; }
    // zzz1441 — a group page that has stopped (MTARTECH: still June in December) while the parent page has the newer quarter: the parent
    // page is used when the two showed the same sales in the quarter both have (then parent and group are practically one company)
    if (basis === 'consolidated' && quarterOverdue(first.q)) {
      const alone = await fetchScreenerHtml(`https://www.screener.in/company/${sym}/`, 15_000);
      if (alone.html && sameCompanyNewer(rawFromHtml(got.html, {}), rawFromHtml(alone.html, {}))) { last = `the group page stops at ${first.q}`; continue; }
    }
    const id = /data-company-id="(\d+)"/.exec(got.html)?.[1];
    const sched = async (parent: string, section: string) => {
      if (!id) return undefined;
      const u = `https://www.screener.in/api/company/${id}/schedules/?parent=${encodeURIComponent(parent)}&section=${section}${basis === 'consolidated' ? '&consolidated=' : ''}`;
      const r = await fetchScreenerHtml(u, 12_000);
      try { return r.html ? JSON.parse(r.html) : undefined; } catch { return undefined; }
    };
    const expQ = await sched('Expenses', 'quarters');
    const expA = await sched('Expenses', 'profit-loss');
    const otherAssets = await sched('Other Assets', 'balance-sheet');
    collect?.(got.html);
    return { raw: rawFromHtml(got.html, { expQ, expA, otherAssets }), basis };
  }
  return { err: last || 'not read' };
}
const parsedFigures = new WeakMap<InRaw, InFigures>();
const figuresOf = (s: FundStore | undefined): InFigures | undefined => {
  if (!s?.raw) return s?.f;
  let figures = parsedFigures.get(s.raw);
  if (!figures) {
    figures = inFiguresFromRaw(s.raw);
    parsedFigures.set(s.raw, figures);
  }
  return figures;
};
async function refreshFunds(universe: string[], budgetMs: number, notes: string[]): Promise<Map<string, FundStore>> {
  const store = new Map<string, FundStore>();
  const age = new Map<string, number>();
  const rows = (await pagedStoreRows<{ ticker: string; payload: FundStore; age: number }>('IN', 'fund', 'EXTRACT(EPOCH FROM (now() - updated_at)) / 86400 AS age')) ?? [];   // zzz1366 — pages of 300
  for (let i = 0; i < rows.length; i++) { const r = rows[i]; store.set(r.ticker, r.payload); age.set(r.ticker, Number(r.age)); if (i % 300 === 299) await yieldToServer(); }
  // never read first; then companies stored the old way (before zzz948); then a failed read after 2 days; then older than 6 days
  // zzz989c — pages stored before zzz984 kept no 'cash from investing' line (FCF margin / Rule of 40 empty): read them again soon
  const lacksCfi = (t: string) => { const cf = store.get(t)?.raw?.T?.cf; return !!cf && !Object.keys(cf.rows).some((k) => /cash from investing/i.test(k)); };
  // zzz1231 — and pages stored before the shareholding table was kept (free float for the Conviction Beats liquidity check)
  // zzz1234 — and pages boiled down before interest / working-capital days / shareholding history were kept (screener.in columns)
  const lacksShp = (t: string) => { const raw = store.get(t)?.raw; return !!raw && (raw.shp === undefined || (raw.rv ?? 0) < 5); };
  const reread = (t: string) => (lacksCfi(t) || lacksShp(t)) && (age.get(t) as number) > 0.25;
  const rank = (t: string) => (!age.has(t) ? 0 : !store.get(t)?.raw && !store.get(t)?.err ? 1 : reread(t) ? 1.5 : 2);
  const due = universe
    .filter((t) => !age.has(t) || (!store.get(t)?.raw && !store.get(t)?.err) || reread(t) || (store.get(t)?.err ? (age.get(t) as number) > 2 : (age.get(t) as number) > 6))
    .sort((a, b) => rank(a) - rank(b) || (age.get(b) ?? 0) - (age.get(a) ?? 0));
  const t0 = Date.now();
  const today = iso(new Date());
  const refs:BseRef[]=[];
  const refIndex=due.length?await import('../command-center/bse-index').catch(()=>null):null;
  let i = 0, ok = 0, bad = 0;
  const worker = async () => {
    while (i < due.length && Date.now() - t0 < budgetMs) {
      const t = due[i++];
      const prev = store.get(t);
      const r = await readCompany(t,html=>{
        try{if(refIndex)refs.push(...refIndex.pageReferences(t,html,new Date()));}
        catch{ /* missing optional document links must not invalidate accounts */ }
      }).catch((e: any) => ({ err: String(e?.message || e).slice(0, 120) }) as FundStore);
      if (r.raw) {
        ok++;
        // when did these results come out? a read that finds a newer quarter than the last read dates it (within a week)
        const q = inFiguresFromRaw(r.raw).q, pq = figuresOf(prev)?.q ?? null;
        r.qSeen = prev?.qSeen?.q === q ? prev.qSeen : { q, at: pq && q && pq !== q ? today : null };
      } else {
        bad++;
        if (prev?.raw || prev?.f) { r.raw = prev.raw; r.f = prev.f; r.qSeen = prev.qSeen; }   // keep the last good figures
      }
      store.set(t, r);
      await dbQuery(`INSERT INTO screener_store (market, ticker, kind, payload, updated_at) VALUES ('IN', $1, 'fund', $2, now()) ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`, [t, JSON.stringify(r)]).catch(() => null);
      await sleep(400);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if(refIndex&&refs.length)await refIndex.saveReferences(refs).catch(()=>notes.push('BSE filing links could not be saved'));
  const have = Array.from(store.values()).filter((s) => s.raw || s.f).length;
  const legacy = universe.filter((t) => store.get(t)?.f && !store.get(t)?.raw).length;
  notes.push(`company figures (screener.in): ${ok} read this run, ${bad} could not be read, ${have} of ${universe.length} companies known, ${Math.max(0, due.length - ok - bad)} still waiting (read in the next runs)${legacy ? ` — ${legacy} of them are re-read for the new figures (ROE, ROCE, margins, TTM growth, balance-sheet ratios); until then those figures are blank` : ''}`);
  return store;
}

/** Fresh listings sometimes have only a quote on Yahoo. The already-loaded exchange files
 * can independently prove a crossing when every session from listing is accounted for. */
function nseIpoCross(t: string, bhav: readonly BhavDay[], session: string, listed?: string, prefix?: NsePrefix): IpoCrossReading | undefined {
  if (!listed || !bhav.length || listed > session || bhav[0].date !== session) return;
  const from = prefix?.anchor === listed ? prefix.through : listed;
  if (from < bhav[bhav.length - 1].date) return;
  const b: DailyBars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  let prior = '';
  for (let i = bhav.length - 1; i >= 0; i--) {
    const { date, px } = bhav[i];
    if (date < from) continue;
    if ((!prior && date !== from) || (prior && previousIpoSession('IN', date) !== prior)) return;
    const day = px[t];
    if (!day) return;
    const [c, previousClose, v, o, h, l] = day;
    // NSE records corporate actions in the reference close. Do not mix split bases
    // or misinterpret a genuine opening gap as a split on a new listing.
    if (prior && (!(previousClose > 0) || Math.abs(previousClose / b.c[b.c.length - 1] - 1) > 0.02)) return;
    if (!fin(o) || !fin(h) || !fin(l) || !(v > 0) || !(o > 0)) return;
    // Some historical split days still carry the unadjusted reference price.
    if (prefix && prior && (previousClose !== b.c[b.c.length - 1] || Math.abs(o / previousClose - 1) >= 0.30)) return;
    b.d.push(date); b.o.push(o); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(v);
    prior = date;
  }
  const r = buildIpoCross(b, 'IN', session, listed, { ipoPrefix: prefix }).ipoCross;
  if (r?.state === 'checked') return r.hit ? { ...r, hit: { ...r.hit, source: 'NSE daily' } } : r;
  return undefined;
}

/** Pure: one screener row from the pieces the build read (used by the build and by the cross-check). */
export function assembleInRow(t: string, name: string, latest: BhavDay, bhav: BhavDay[], store: FundStore | undefined, tf: TechStored | undefined, p: Prof | undefined, result?: LatestResult, observedAt = new Date(), listed?: string, ipoHistory = bhav, prefix?: NsePrefix): ScreenRow {
  const [fileClose, prev, vol] = latest.px[t];
  // zzz1043 — after the close, before NSE's file for the day is out: the completed Yahoo session close (change from NSE's close)
  const rq = resolveInQuote({ px: fileClose, at: latest.date }, tf);
  const close = rq.px as number;
  const chg = rq.pxAlt != null ? rq.chg : prev > 0 ? Math.round(((close / prev) - 1) * 1000) / 10 : null;
  const f = figuresOf(store);
  const mc = f?.shares != null ? Math.round(f.shares * close * 10) / 10 : null;
  const vols = bhav.slice(0, 10).map((b) => b.px[t]?.[2]).filter(fin);
  const sales = f?.salesTTM ?? null;
  const earnIso = f?.earnD ?? store?.qSeen?.at ?? null;
  const currentSession = lastCompletedSession('IN', observedAt);
  const cachedAnchor = tf?.ipoCross?.hit?.anchor ?? tf?.ipoListed;
  const existing = listed && cachedAnchor && listed !== cachedAnchor ? undefined : tf?.ipoCross;
  const ipoCross: IpoCrossReading | undefined = earlierTrading(t,listed ?? cachedAnchor,tf?.ipoD)
    ? {session:currentSession,state:'noAnchor',reason:'earlier'}
    : nseIpoCross(t, ipoHistory, currentSession, listed ?? tf?.ipoListed, prefix) ?? existing;
  const quarter = linkIndiaQuarter(f?.trendQuarter, result?.d, result?.periodEnd, marketDate('IN', observedAt));
  return {
    ...trendSnapshotFields(tf, currentSession, 'IN', close),
    ...(f?.trendDebtEquity != null && f.trendDebtEquity >= 0 ? { etDebtEquity: f.trendDebtEquity } : {}),
    ...jCurveSnapshotFields(quarter, tf?.jCurve, currentSession, 'IN'),
    t, n: name, sec: f?.sector ?? null, ind: f?.industry ?? null, px: close, chg, ...(rq.pxAlt != null ? { pxAlt: rq.pxAlt } : {}),
    vol, avgVol10: tf?.avgVol10 ?? (vols.length >= 5 ? Math.round(vols.reduce((a, b) => a + b, 0) / vols.length) : null), mc,
    sma50: tf?.sma50 ?? null, sma200: tf?.sma200 ?? null,
    ...(store?.basis === 'consolidated' || store?.basis === 'standalone' ? { fundBasis: store.basis } : {}),
    revQYoY: f?.revQYoY ?? null, revAYoY: f?.revAYoY ?? null, gpQYoY: f?.gpQYoY ?? null, gmFY: f?.gmFY ?? null,
    ebitdaQoQ: f?.ebitdaQoQ ?? null, ebitdaAYoY: f?.ebitdaAYoY ?? null, epsQYoY: f?.epsQYoY ?? null, opmTTM: store?.raw ? f?.opmTTM ?? null : null,
    ps: mc != null && sales != null && sales > 0 ? r2(mc / sales) : null,
    evRev: mc != null && sales != null && sales > 0 && f?.borrowings != null && f?.cash != null ? r2((mc + f.borrowings - f.cash) / sales) : null,
    de: store?.raw ? f?.de ?? null : null, cash: f?.cash ?? null, emp: p?.emp ?? null, flt: f?.prom != null ? r1(100 - f.prom) : null, ...(f?.prom != null ? { prom: f.prom } : {}), ...(f?.plg != null ? { plg: f.plg } : {}), bb: null, fs: f?.fs ?? null, q: f?.q ?? null,
    ...(f?.approx?.length ? { approx: f.approx } : {}),
    tvSec: tvSectorOf('IN', f?.sector, f?.industry, t), exch: f ? (f.bse ? ['NSE', 'BSE'] : ['NSE']) : ['NSE'],
    ...(tf ? {
      sma10W: tf.sma10W, sma21: tf.sma21, sma100: tf.sma100, sma150: tf.sma150, ema10: tf.ema10, ema21: tf.ema21, ema50: tf.ema50, ema200: tf.ema200, rsi: tf.rsi, rsiW: tf.rsiW, rsiM: tf.rsiM,
      atrP: tf.atrP, adrP: tf.adrP, chgOpen: tf.chgOpen, chg1W: tf.chg1W, perf1W: tf.perf1W, perf1M: tf.perf1M, perf3M: tf.perf3M,
      perf6M: tf.perf6M, perfYTD: tf.perfYTD, perf1Y: tf.perf1Y, perf5Y: tf.perf5Y, perfAll: tf.perfAll, avgVol30: tf.avgVol30, avgVol60: tf.avgVol60, vol1W: tf.vol1W, hi52: tf.hi52,
      ipoD: tf.ipoD, perf5D: tf.perf5D ?? null,
      // zzz1238 — for the owner's screener.in queries (lib/screener/screenerin-columns)
      ...(tf.lo52 != null ? { lo52: tf.lo52 } : {}), ...(tf.hiAll != null ? { hiAll: tf.hiAll } : {}),
      ...(tf.avgVol5 != null ? { avgVol5: tf.avgVol5 } : {}), ...(tf.avgVol21 != null ? { avgVol21: tf.avgVol21 } : {}), ...(tf.avgVol250 != null ? { avgVol250: tf.avgVol250 } : {}),
      ...(tf.sma50P != null ? { sma50P: tf.sma50P } : {}), ...(tf.sma200P != null ? { sma200P: tf.sma200P } : {}),
      // zzz969 — the moving averages etc. were read mid-session: keep last-completed-session values (price stays NSE's close)
      ...(tf.cc ? { cc: Object.fromEntries(Object.entries(tf.cc).filter(([k]) => k !== 'px' && k !== 'chg' && k !== 'vol')) } : {}),
    } : {}),
    ...(ipoCross ? { ipoCross } : {}),
    ...vwapRowFields(tf, close),   // zzz1310d — IPO / Earnings VWAP and the % from them
    ...rowPatternFields(tf),   // zzz983 — chart patterns (Pine Screener)
    ...rowScanFields(tf, { px: close, src: rq.src, at: rq.at ?? latest.date }),   // zzz993 (MC-01) — scan close vs NSE's close
    ...strongCloseRowFields(tf),   // zzz1409 — last completed session: DCR, change, value traded
      ...rowTvFields(tf, 'IN'),   // zzz984 — the owner's TradingView script fields
    ...deliveryFields(bhav, t),   // zzz1046a — delivery % from NSE's price files
    ...forensicRowFields('IN', f?.fr, { marketCap: mc, lender: !!f?.fr?.lender || forensicLender(f?.sector, f?.industry) }),   // zzz1419
    ...cashConversionFields(f?.fr, { lender: !!f?.fr?.lender || forensicLender(f?.sector, f?.industry) }),   // zzz1476 — CFO ÷ PAT
    ...(f?.fcfPsG != null ? { fcfPsG: f.fcfPsG, fcfPsY: 3 } : {}),
    ...(f?.fcfmFY != null ? { fcfmTTM: f.fcfmFY, r40: ruleOf40(f.revQYoY, f.fcfmFY), ...(f.fcfmAt ? { fcfmAt: f.fcfmAt } : {}) } : {}),
    earnD: earnIso ? Math.floor(Date.parse(`${earnIso.slice(0, 10)}T00:00:00Z`) / DAY) : null,
    roeTTM: f?.roeTTM ?? null, roeFY: f?.roeFY ?? null, roceTTM: f?.roceTTM ?? null, roceFY: f?.roceFY ?? null, ...(f?.roceP != null ? { roceP: f.roceP } : {}), nmTTM: f?.nmTTM ?? null, ptmTTM: f?.ptmTTM ?? null,
    opmFY: f?.opmFY ?? null, pe: mc != null && f?.npTTM != null && f.npTTM > 0 ? r2(mc / f.npTTM) : null,
    pcf: mc != null && f?.cash != null && f.cash > 0 ? r2(mc / f.cash) : null, netDebt: f?.netDebt ?? null, niFY: f?.niFY ?? null,
    epsTTMYoY: f?.epsTTMYoY ?? null, revTTMYoY: f?.revTTMYoY ?? null, gpAYoY: f?.gpAYoY ?? null, ebitdaTTMYoY: f?.ebitdaTTMYoY ?? null, ebitdaQYoY: f?.ebitdaQYoY ?? null,
    deFY: f?.deFY ?? null, debtEbitdaQ: f?.debtEbitdaQ ?? null, debtEbitdaA: f?.debtEbitdaA ?? null, liabQ: f?.liabQ ?? null, liabA: f?.liabA ?? null,
    debtAssetsQ: f?.debtAssetsQ ?? null, debtAssetsA: f?.debtAssetsA ?? null, debtCapQ: f?.debtCapQ ?? null, debtCapA: f?.debtCapA ?? null,
  };
}

/** zzz1046a — the row's delivery fields (nulls left out). */
function deliveryFields(bhav: readonly BhavDay[], t: string): { dlv10?: number; dlvChg?: number } {
  const d = deliveryOf(bhav, t);
  return { ...(d.dlv10 != null ? { dlv10: d.dlv10 } : {}), ...(d.dlvChg != null ? { dlvChg: d.dlvChg } : {}) };
}

// ── build ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;
export async function buildInSnapshot(opts: { fundBudgetMs?: number } = {}): Promise<{ ok: boolean; rows: number; notes: string[]; ms: number }> {
  const t0 = Date.now();
  const deadline = t0 + 13 * 60_000;   // the scheduler gives the job 15 minutes
  const notes: string[] = [];
  if (!getPool() || !(await ensureSchema())) return { ok: false, rows: 0, notes: ['Postgres is not available'], ms: 0 };
  const eq = await getText('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv');
  let names = eq.text ? parseEquityList(eq.text) : new Map<string, string>();
  let listings: Record<string, string> = names.size > 1000 && eq.text ? parseEquityListings(eq.text) : {};
  let isins: Record<string, string> = {};
  if (names.size > 1000) {
    await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ('nse-equity-list', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [JSON.stringify(Object.fromEntries(names))]).catch(() => null);
    isins = parseEquityIsins(eq.text!);
    if (Object.keys(listings).length > 1000) await dbQuery(
      `INSERT INTO sec_frame_cache (key, data) VALUES ('nse-listing-dates', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`,
      [JSON.stringify(listings)]).catch(() => null);
    if (Object.keys(isins).length > 1000) await dbQuery(`INSERT INTO sec_frame_cache (key, data) VALUES ('nse-equity-isin', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [JSON.stringify(isins)]).catch(() => null);
  }
  else {
    const hit = await dbQuery<{ data: Record<string, string> }>(`SELECT data FROM sec_frame_cache WHERE key = 'nse-equity-list'`).catch(() => []);
    const meta = await dbQuery<{key: string; data: Record<string,string>}>(
      `SELECT key, data FROM sec_frame_cache WHERE key IN ('nse-listing-dates','nse-equity-isin')`).catch(() => []);
    listings = meta.find(r => r.key === 'nse-listing-dates')?.data ?? {};
    isins = meta.find(r => r.key === 'nse-equity-isin')?.data ?? {};
    if (hit.length) { names = new Map(Object.entries(hit[0].data)); notes.push('NSE company list not reachable — the last saved copy was used'); }
  }
  if (names.size < 1000) return { ok: false, rows: 0, notes: [...notes, 'NSE company list could not be read'], ms: Date.now() - t0 };
  // zzz1046a — 50 sessions (delivery %: 10 + the 40 before); old days come from the database, at most 3 new files and 3 re-reads of
  // older files that lack delivery % per run
  const bhav = await loadBhav(50, notes, 3, 3);
  if (!bhav.length) return { ok: false, rows: 0, notes: [...notes, 'no NSE daily price file could be read'], ms: Date.now() - t0 };
  for (const t of Object.keys(listings)) listings[t]=verifiedListing(t,listings[t],isins[t]);
  const latest = bhav[0];
  // the universe: listed EQ / BE companies that traded on the latest day
  const universe = Array.from(names.keys()).filter((t) => latest.px[t]).sort();
  notes.push(`NSE: ${names.size} listed companies, ${universe.length} traded on ${latest.date}`);
  const funds = await refreshFunds(universe, opts.fundBudgetMs ?? 6.5 * 60_000, notes);

  // price figures once per trading day: Yahoo history + NSE's own prices for the last ~3 months (65 sessions)
  // zzz1310d — the latest results date per company for the Earnings VWAP: the newer of the screener.in results announcement and
  // the Earnings Opportunities filing; the day the quarter was first seen in our weekly read only when neither is known (approximate)
  const results = await latestFiledResults('IN', universe.map((t) => ({ t, n: names.get(t) || null })), notes);
  const observedAt = new Date();
  const today = marketDate('IN', observedAt);
  const resultFor = (t: string) => results[resultKey(t)];
  const ernMemo = new Map<string, ResultsDate | null>();
  const ernIn = (t: string): ResultsDate | null => {
    if (ernMemo.has(t)) return ernMemo.get(t)!;
    const st = funds.get(t);
    const f = figuresOf(st);
    const exact = newestResultsDate([f?.earnD ? { date: f.earnD, src: 'screener.in' } : null, filedResultsDate(resultFor(t)?.d)]);
    const r: ResultsDate | null = exact ?? (st?.qSeen?.at ? { date: st.qSeen.at.slice(0, 10), src: 'seen' } : null);
    ernMemo.set(t, r);
    return r;
  };
  // The November Muhurat file has actual turnover. Keep it out of the regular
  // delivery, return and trend windows, but retain its volume in lifetime VWAP.
  const specialCount = NSE_IPO_SPECIAL.length;
  const [weekends,basis] = await Promise.all([
    loadBhav(specialCount, notes, specialCount, 0, true),
    loadBhav(specialCount, notes, specialCount, 0, 'basis'),
  ]);
  const ipoSessions = weekends.map(s=>({...s,basis:basis.find(b=>b.date===previousIpoSession('IN',s.date))?.px}));
  const ipoHistory = [...bhav, ...ipoSessions.filter(s => s.date >= bhav[bhav.length-1].date && !bhav.some(b => b.date === s.date))]
    .sort((a,b) => b.date.localeCompare(a.date));
  // Persist only the verified cumulative numerator, volume and one overlapping
  // daily bar per new listing. No per-stock network call or on-page computation.
  const [saved] = await dbQuery<{ data: NsePrefixes }>(
    `SELECT data FROM sec_frame_cache WHERE key = 'nse-ipo-checkpoints-v1'`).catch(() => []);
  const stored = saved?.data ?? {};
  const { prefixes, updated, through } = rollNsePrefixes(ipoHistory, listings, isins, stored);
  if (updated) await dbQuery(
    `INSERT INTO sec_frame_cache (key, data) VALUES ('nse-ipo-checkpoints-v1', $1)
      ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`,
    [JSON.stringify({...stored,...prefixes})]).catch(() => notes.push('NSE IPO checkpoint write unavailable. Retrying on next build.'));
  let joined = 0;
  const tech = await refreshTech({
    ipoSessions,
    ipoRecovery: (t,b,listed) => nseIpoHistory(archivedJoins[t], b, listed, isins[t]),
    ipoCheckpoint: (t,b,listed) => {
      const prefix = joinNsePrefix(archivedJoins[t], b, listed, isins[t]);
      if (prefix) joined++;
      return prefix;
    },
    market: 'IN', tickers: universe, symbolOf: (t) => `${t}.NS`, notes, concurrency: 8, ern: ernIn,
    listing: t => listings[t],
    athEligible: (t) => (figuresOf(funds.get(t))?.shares ?? 0) * latest.px[t][0] >= trendCap('IN'),
    jCurveFiling: (t) => {
      const result = resultFor(t);
      const quarter = linkIndiaQuarter(figuresOf(funds.get(t))?.trendQuarter, result?.d, result?.periodEnd, today);
      return quarter?.jcFiling != null ? result.d : null;
    },
    due: (s) => !s || s.d !== latest.date,
    budgetMs: Math.max(30_000, Math.min(3.5 * 60_000, deadline - Date.now() - 2.5 * 60_000)),
    nse: async () => {
      const long = Date.now() < deadline - 4 * 60_000 ? await loadBhav(65, notes, 12) : bhav;
      return (t: string) => long.map((b) => ({ date: b.date, day: b.px[t] }));
    },
  });
  const profiles = await loadProfiles('IN', universe, notes, Math.max(20_000, Math.min(1.5 * 60_000, deadline - Date.now() - 30_000)));

  // zzz957: the build runs inside the web server — let other requests in between slices, so a build never freezes the site
  const rows: ScreenRow[] = [];
  for (let k = 0; k < universe.length; k += 25) {   // zzz1366 — 25 a slice (was 100: ~130 ms held per slice)
    for (const t of universe.slice(k, k + 25)) rows.push(assembleInRow(t, names.get(t) || t, latest, bhav, funds.get(t), tech.get(t), profiles.get(t), resultFor(t), observedAt, listings[t], ipoHistory, prefixes[t]));
    await yieldToServer();
  }
  applyRsRating(rows, (t) => tech.get(t)?.rsRaw);   // zzz984 — RS Rating ranked over the whole India snapshot
  applyTraderSetups(rows, (t) => tech.get(t));   // zzz1020 — CANSLIM points + episodic pivot near the results date
  applyRsLine(rows as any[], (t) => tech.get(t));   // zzz1310e — RS line vs the index + past RS scores (rs-line.ts)
  { const n = priceSourceNote(rows, 'IN'); if (n) notes.push(n); }   // zzz993 (MC-01)
  notes.push(ipoCoverageNote(rows, 'IN'));
  if (through) notes.push(`NSE IPO archive through ${through} · ${Object.keys(prefixes).length} rolling checkpoints · ${joined} verified historical joins this run`);
  notes.push(deliveryNote(bhav));   // zzz1046a
  { const n = rows.filter((r) => r.pxAlt != null).length; if (n) notes.push(`${n} companies show the completed ${rows.find((r) => r.pxAlt != null)?.pxAt} close from the daily bars: NSE's price file for that day is not out yet (it usually comes out in the evening); change today is measured from NSE's ${latest.date} close`); }   // zzz1043
  const sources = ['NSE company list', 'NSE daily price files', 'screener.in company pages', 'Yahoo daily prices', 'Yahoo company profile'];
  const pub = await publishSnapshot('IN', rows, { notes, sources });   // zzz1197: unchanged rows are not re-written
  if (!pub.published) notes.push('No change since the last build: the published snapshot was kept');
  await archiveScoreDay('IN',rows,t=>tech.get(t)).catch(e=>{notes.push('Score archive unavailable: '+String(e?.message||e));console.warn('[score-history] IN archive failed',e?.message||e);});
  await refreshExtra(universe, Math.min(60_000, deadline - Date.now()), notes).catch((e) => console.warn('[screener] accounts outside the list:', e?.message || e));   // zzz1449
  return { ok: true, rows: rows.length, notes, ms: Date.now() - t0 };
}
