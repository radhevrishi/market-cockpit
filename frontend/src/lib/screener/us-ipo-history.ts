import { previousIpoSession } from './ipo-cross';
import { verifiedIdleDays } from './ipo-cross-build';
import { US_OFFERINGS, type UsOffering } from './us-ipo-events';
import { fetchUsOpening, REVIEWED_OPENINGS, restoreUsOpening, type Opening } from './us-ipo-open';
import type { DailyBars } from './tech';

type Security = { t: string; n: string; ipoYear?: number | null };
type Candidate = { security: Security; date: string; cik: number; indication?: string };
type Cache = { events: UsOffering[]; retry: Record<string, number>; openings?: Opening[] };
const CACHE_KEY = 'us-ipo-calendar:v1';
const DAY = 86_400_000;

// Keep issuer names strict. Strip only share descriptors and normalize spelling of
// the same legal suffix. No substring, fuzzy, or historical ticker-only joins.
function issuer(name: string) {
  return name.toUpperCase().replace(/\s+(?:CLASS [A-C] )?(?:COMMON STOCK|(?:COMMON|ORDINARY|SUBORDINATE VOTING) SHARES?)$/, '')
    .replace(/[.,]/g, '').replace(/\s+/g, ' ').trim().replace(/ INCORPORATED$/, ' INC')
    .replace(/ CORPORATION$/, ' CORP').replace(/ LIMITED$/, ' LTD').replace(/ COMPANY$/, ' CO');
}
function matches(name: string, current: string) {
  const key = issuer(name);
  return !!key && !/\b(?:ACQUISITION|SPAC|BLANK CHECK|WARRANTS?|UNITS?|PREFERRED|DEPOSITARY)\b/.test(key) && issuer(current) === key;
}

/** A priced IPO calendar row may disambiguate a screener year. An expected
 * listing, different issuer, or adjacent pricing date cannot establish day one. */
export function pricedUsOffering(data: any, candidate: Candidate): UsOffering | undefined {
  const { security: { t, n }, date, cik } = candidate;
  const rows = data?.data?.priced?.rows;
  if (!Array.isArray(rows)) return;
  const same = rows.filter(r => r?.proposedTickerSymbol === t && r.dealStatus === 'Priced');
  if (same.length !== 1) return;
  const row = same[0];
  const [year, month, day] = date.split('-');
  if (row.pricedDate !== `${+month}/${+day}/${year}` && row.pricedDate !== `${month}/${day}/${year}`) return;
  if (!/^(?:nasdaq|new york stock exchange|nyse|amex)\b/i.test(row.proposedExchange) ||
      typeof row.dealID !== 'string' || !/^\d+-\d+$/.test(row.dealID) ||
      typeof row.companyName !== 'string' || !matches(row.companyName, n)) return;
  return [t, date, row.companyName, cik, row.dealID, candidate.indication];
}

// Some charts include the unchanged offer price before public trading starts.
// Never skip a trading day, unreported volume or an earlier actual execution.
function firstExecution(b: DailyBars, first: string, raw?: unknown) {
  if (b.d[0] !== first) return;
  if (b.v[0] > 0) return first;
  const idle = verifiedIdleDays(raw);
  for (let i = 0; i + 1 < b.d.length && i < 21; i++) {
    if (b.v[i] !== 0 || idle.get(b.d[i]) !== b.c[i] || b.c[i] !== b.c[0] ||
        previousIpoSession('US', b.d[i + 1]) !== b.d[i]) return;
    if (b.v[i + 1] > 0) return b.d[i + 1];
  }
  return undefined;
}

async function calendar(month: string) {
  const response = await fetch(`https://api.nasdaq.com/api/ipo/calendar?date=${month}`, {
    cache: 'no-store', signal: AbortSignal.timeout(4500),
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
  });
  return response.ok ? response.json() : null;
}

/** Synchronous lookup in the existing US chart pass. Unresolved conflicts are
 * grouped by month for a bounded scheduled refresh. No requests from the UI. */
export function usOfferingIndex(universe: Security[], ciks: Map<string, number>, saved?: Cache | null) {
  const stocks = new Map(universe.map(s => [s.t, s]));
  const known = new Map<string, UsOffering>();
  const covered = new Set<string>();
  const pending = new Map<string, Candidate[]>();
  const pendingOpens = new Map<string, Candidate>();
  const repaired = new WeakMap<DailyBars, DailyBars>();
  const openings = new Map<string, Opening>();
  for (const o of [...(Array.isArray(saved?.openings) ? saved.openings : []), ...REVIEWED_OPENINGS]) {
    const s = stocks.get(o[0]);
    if (s && ciks.get(s.t.replace(/[./]/g, '-')) === o[2] && matches(o[1], s.n)) openings.set(s.t, o);
  }
  const events = (Array.isArray(saved?.events) ? saved.events : []).filter(e =>
    Array.isArray(e) && typeof e[0] === 'string' && typeof e[2] === 'string' &&
    stocks.has(e[0]) && ciks.get(e[0].replace(/[./]/g, '-')) === e[3] && matches(e[2], stocks.get(e[0])!.n));
  const now = Date.now();
  const retry = Object.fromEntries(Object.entries(saved?.retry ?? {}).filter(([, until]) => until > now));
  const retryKey = (t: string, cik: number, date: string) => [t, cik, date].join(':');
  for (const e of [...events, ...US_OFFERINGS]) {
    known.set(e[0] + ':' + e[1], e);
    covered.add(e[0]);
  }
  const anchor = (t: string, firstTrade: number | null, b: DailyBars, prior?: string, raw?: unknown) => {
    const security = stocks.get(t), cik = ciks.get(t.replace(/[./]/g, '-'));
    if (!security || !cik || !firstTrade || !Number.isFinite(firstTrade) || firstTrade < 0 || firstTrade > 1e10) return;
    if (!covered.has(t) && !security.ipoYear && !openings.has(t) && b.v[0] !== 0) return;
    const first = new Date(firstTrade * 1000).toISOString().slice(0, 10);
    const conflict = security.ipoYear && security.ipoYear !== +first.slice(0, 4);
    const opening = openings.get(t);
    if (opening?.[3] === first) {
      const replacement = restoreUsOpening(b, opening);
      if (replacement !== b) {
        repaired.set(b, replacement);
        b = replacement;
      }
      const date = opening[4][0][0];
      if (opening[5] === 'cik-' + cik && (b.d[0] === date && b.v[0] > 0 ||
          prior === date && b.d[0] > first)) return { date, deal: opening[5] };
    }
    if (b.d[0] === first && b.v[0] === 0 && b.h[0] !== b.l[0] && !conflict &&
               first >= '1990-01-01' && !(retry['open:' + retryKey(t, cik, first)] > now)) {
      pendingOpens.set(t, { security, cik, date: first });
    }
    if (!covered.has(t) && (!conflict || first < '1997-01-01')) return;
    // A shortened refresh may reuse an already validated date. The VWAP builder
    // still requires an overlapping, unchanged prefix with this exact anchor.
    const date = b.d[0] > first
      ? (prior && prior >= first && b.d[0] > prior ? prior : undefined)
      : firstExecution(b, first, raw);
    if (!date) return;
    const key = t + ':' + date;
    const event = known.get(key);
    if (event && event[3] === cik && matches(event[2], security.n) &&
        (date === first || event[5] === first) &&
        (event[4] === 'cik-' + cik ? date === first : /^\d+-\d+$/.test(event[4]))) {
      return { date, deal: event[4] };
    }
    // Normal matching years already have an anchor. Nasdaq's archive starts
    // in 1997. Never synthesize a day from the year or a truncated chart.
    if (!conflict || date < '1997-01-01' || b.d[0] !== first) return;
    const month = date.slice(0, 7);
    if (retry[retryKey(t, cik, date)] > now) return;
    const batch = pending.get(month) ?? [];
    batch.push({ security, cik, date, indication: first === date ? undefined : first });
    pending.set(month, batch);
    return undefined;
  };
  const discover = async (load: (month: string) => Promise<any> = calendar, loadOpening = fetchUsOpening): Promise<Cache | undefined> => {
    if (!pending.size && !pendingOpens.size) return;
    const months = [...pending.keys()].sort().reverse().slice(0, 4);
    const quotes = [...pendingOpens.values()].slice(0, 3).map(async ({ security, cik, date }) => {
      const quote = await loadOpening(security.t, cik, date).catch(() => undefined);
      retry['open:' + retryKey(security.t, cik, date)] = now + 7 * DAY;
      if (quote && quote[0] === security.t && quote[2] === cik && quote[3] === date &&
          quote[4].length >= 4 && matches(quote[1], security.n)) openings.set(security.t, quote);
    });
    const calendarRequests = months.map(async month => {
      const result = await load(month).catch(() => null);
      const ok = Array.isArray(result?.data?.priced?.rows);
      const until = now + (ok && month < new Date(now).toISOString().slice(0, 7) ? 30 * DAY : DAY / 2);
      for (const candidate of pending.get(month)!) {
        // A negative lookup must not suppress a new ticker in the same month.
        retry[retryKey(candidate.security.t, candidate.cik, candidate.date)] = until;
        if (!ok) continue;
        const event = pricedUsOffering(result, candidate);
        if (event) {
          const index = events.findIndex(e => e[0] === event[0] && e[1] === event[1]);
          if (index >= 0) events[index] = event;
          else events.push(event);
        }
      }
    });
    await Promise.all([...calendarRequests, ...quotes]);
    return { events, retry, openings: [...openings.values()].filter(o => !REVIEWED_OPENINGS.includes(o)) };
  };
  const recover = (_t: string, b: DailyBars) => repaired.get(b) ?? b;
  return { anchor, discover, recover };
}

export async function usOfferingHistory(universe: Security[], ciks: Map<string, number>) {
  const { kvGet, kvSet } = await import('../kv');
  const index = usOfferingIndex(universe, ciks, await kvGet<Cache>(CACHE_KEY).catch(() => null));
  return {
    anchor: index.anchor, recover: index.recover,
    async refresh() {
      const updated = await index.discover();
      if (updated) await kvSet(CACHE_KEY, updated, 365 * 86400);
    },
  };
}
