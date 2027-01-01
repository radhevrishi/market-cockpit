import type { SubmissionsLite } from '../us-edgar';
import type { ScreenRow } from './types';

type Transition = { kind: 'shell' | 'control' | 'combination'; date: string; filed: string; url: string };
type History = Record<string, { retry: number; events: Transition[] }>;
const archive = (cik: number) => `https://www.sec.gov/Archives/edgar/data/${cik}/`;
const key = (t: string) => t.toUpperCase().replace(/[./]/g, '-');
const iso = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

// Reviewed filing evidence remains available when the SEC's rolling submissions
// window drops older transactions. Link the event, never infer a trading date
// from an announcement, a corporate rename, or the end of a reporting period.
const reviewed: [number, Transition['kind'], string, string, string][] = [
  [2074973, 'shell', '2026-11-02', '2026-11-06', '000121390026116898/ea0311204-8k_churchill11.htm'], // AGLT
  [1357971, 'shell', '2008-08-15', '2008-08-15', '000094337408001260/form8k_081408.txt'], // ESOA
  [1805385, 'shell', '2021-07-16', '2021-07-22', '000110465921094897/tm2122761d3_8k.htm'], // EVLV
  [1612720, 'combination', '2017-07-24', '2017-07-28', '000121390017008018/f8k072417_nextdecadecorp.htm'], // NEXT
  [1390478, 'combination', '2017-12-29', '2018-01-05', '000119312518004463/d515897d8k.htm'], // SLS
  [1799191, 'shell', '2021-11-12', '2021-11-18', '000110465921141302/tm2133107d1_8k.htm'], // STLN
  [2067876, 'control', '2026-01-02', '2026-01-05', '000095010326000080/dp239186_8k.htm'], // VSNT
  [1083301, 'combination', '2021-12-13', '2021-12-13', '000095014221003986/eh210209806_8k12b.htm'], // WULF
  [1801368, 'shell', '2020-11-17', '2020-11-17', '000119312520296150/d23121d8k.htm'], // MP
  [1290677, 'control', '2020-07-16', '2020-07-16', '000114036120016196/brhc10013553_8k.htm'], // TPB
  [1866782, 'combination', '2021-11-30', '2021-11-30', '000182912621015041/codereonline_ex99-1.htm'], // CDRO 6-K
];

/** Item 5.06 is a shell-status change. A control transaction (2.01 and
 * 5.01 together) alone does not prove a different operating business. */
export function filingTransitions(cik: number, submissions: SubmissionsLite): Transition[] {
  const events: Transition[] = [];
  for (const { form, items, accession, reportDate, filingDate } of submissions.recent) {
    if (!/^8-K(?:12[BG])?(?:\/A)?$/.test(form) || !reportDate || !iso(reportDate) ||
        !iso(filingDate) || reportDate > filingDate || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) continue;
    const kind = items.includes('5.06') ? 'shell' : items.includes('2.01') && items.includes('5.01') ? 'control' : null;
    if (kind) events.push({ kind, date: reportDate, filed: filingDate,
      url: archive(cik) + accession.replace(/-/g, '') + '/' + accession + '-index.htm' });
  }
  return events;
}

/** Annotate snapshot evidence only, leaving the underlying technical cache and
 * crossover math unchanged. A filing after the session cannot affect that day. */
export function applyUsTransitions(rows: Pick<ScreenRow, 't' | 'ipoCross'>[], ciks: Map<string, number>, saved: History = {}) {
  for (const row of rows) {
    const reading = row.ipoCross, hit = reading?.hit, cik = ciks.get(key(row.t));
    const anchor = hit?.anchor ?? reading?.latest?.anchor;
    if (!cik || !reading || reading.state !== 'checked' || !anchor) continue;
    const events = reviewed.filter(([id]) => id === cik).map(([id, kind, date, filed, path]) =>
      ({ kind, date, filed, url: archive(id) + path }));
    const eligible = [...events, ...(saved[cik]?.events ?? [])].filter(e => e.date > anchor &&
      e.date <= e.filed && e.filed <= reading.session && e.url.startsWith(archive(cik)));
    const transition = eligible.find(e => e.kind !== 'control') ?? eligible[0];
    if (transition && hit) row.ipoCross = { ...reading, hit: { ...hit, transition } };
    else if (transition && reading.latest) row.ipoCross = { ...reading, latest: { ...reading.latest, transition } };
  }
}

/** Start alongside the scheduled fundamentals work. A delayed SEC request
 * can enrich the next snapshot, but never holds up publishing or a page load. */
export function beginUsTransitionReview(tickers: string[], ciks: Map<string, number>) {
  const cacheKey = 'us-ipo-transition:v1';
  const now = Date.now();
  let history: History = {};
  async function refresh() {
    const [{ kvGet, kvSet }, { submissions }] = await Promise.all([import('../kv'), import('../us-edgar')]);
    history = await kvGet<History>(cacheKey) ?? {};
    const due = [...new Set(tickers.map(t => ciks.get(key(t))).filter((id): id is number => !!id))]
      .filter(id => !(history[id]?.retry > now))
      .sort((a,b) => (history[a]?.retry ?? 0) - (history[b]?.retry ?? 0)).slice(0, 24);
    let writes = 0;
    for (const id of due) {
      if (Date.now() - now > 18_000) break;
      const data = await submissions(id).catch(() => null);
      const prior = history[id]?.events ?? [];
      const unique = new Map(prior.map(e => [e.url, e]));
      if (data) for (const event of filingTransitions(id, data)) unique.set(event.url, event);
      history[id] = { events: [...unique.values()], retry: now + (data ? 86_400_000 : 3_600_000) };
      writes++;
    }
    if (writes) await kvSet(cacheKey, history, 365 * 86400);
  }
  if (tickers.length) void refresh().catch(() => undefined);
  return (rows: ScreenRow[]) => applyUsTransitions(rows, ciks, history);
}
