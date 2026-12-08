// zzz1329 — official event history for ONE company (server side): NSE announcements (India) or SEC filings (USA), classified by
// lib/command-center/event-feed. Kept 30 minutes per company in memory; a failed read is reported, never shown as "no events".
import { classifyNse, classifySec, nseTimeToIso, pitEvents, type FeedEvent } from './event-feed';
import { dropOtherCompany } from '@/lib/filing-leak';

const memo = new Map<string, { at: number; v: { events: FeedEvent[]; error: string | null; raw?: number; sample?: unknown[] } }>();
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

export async function officialEvents(market: 'IN' | 'US', ticker: string, from: string, to: string): Promise<{ events: FeedEvent[]; error: string | null; raw?: number; sample?: unknown[] }> {
  const key = `${market}:${ticker}:${from}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < (hit.v.error ? 2 * 60_000 : 30 * 60_000)) return hit.v;
  let v = market === 'IN' ? await nseEvents(ticker, from, to) : await secEvents(ticker, from, to);
  if (market === 'IN') {
    // zzz1368 — promoter / insider trades (NSE PIT list — filtered by symbol) as INSIDER events with their own reaction
    const pit = await insiderEvents(ticker, from, to);
    if (pit.length) v = { ...v, events: [...v.events, ...pit] };
    // zzz1330e — the day-by-day archive is the company's real history (NSE's per-company list is not filtered by company any more)
    const arch = await (await import('./filing-archive')).archivedFilings(ticker, from);
    if (arch?.length) { const ids = new Set(v.events.map((e) => e.id.replace(/^nse:/, 'NSE:').split(':').slice(0, 2).join(':'))); v = { ...v, events: [...arch, ...v.events.filter((e) => !ids.has(e.id))], error: null }; }
  }
  // zzz1368 — another company's filing ("Larsen & Toubro Limited has informed the Exchange …") is never this company's event
  const { companyNameOf } = await import('@/lib/filing-leak-server');
  const own = await companyNameOf(market, ticker).catch(() => null);
  v = { ...v, events: dropOtherCompany(v.events, own, ticker).kept };
  memo.set(key, { at: Date.now(), v });
  if (memo.size > 400) memo.delete(memo.keys().next().value!);
  return v;
}

async function nseEvents(symbol: string, from: string, to: string): Promise<{ events: FeedEvent[]; error: string | null; raw?: number; sample?: unknown[] }> {
  try {
    const { nseApiFetch } = await import('@/lib/nse');
    const rows: any[] = [];
    // zzz1330d: the per-symbol call WITHOUT dates is the one NSE filters by company (a dated call ignores the symbol and returns the
    // whole exchange for the range — 7,000+ rows for one day). Read the per-symbol list; add the issuer-named dated call as a second try.
    const j = await nseApiFetch(`/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(symbol)}`, 1_800_000);
    const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
    if (!list) return { events: [], error: 'NSE did not answer for this company' };
    rows.push(...list);
    const issuer = list.find((r: any) => r?.sm_name && String(r?.symbol || '').toUpperCase() === symbol.toUpperCase())?.sm_name;
    if (issuer) {
      const j2 = await nseApiFetch(`/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(symbol)}&issuer=${encodeURIComponent(issuer)}&from_date=${ddmmyyyy(from)}&to_date=${ddmmyyyy(to)}`, 1_800_000).catch(() => null);
      const l2 = Array.isArray(j2) ? j2 : Array.isArray(j2?.data) ? j2.data : [];
      const seen = new Set(rows.map((r) => String(r.seq_id || '')));
      for (const r of l2) if (String(r?.symbol || '').toUpperCase() === symbol.toUpperCase() && !seen.has(String(r.seq_id || ''))) rows.push(r);
    }
    const events: FeedEvent[] = [];
    const ownRows = rows.filter((r) => !r?.symbol || String(r.symbol).toUpperCase() === symbol.toUpperCase()).length;
    for (const r of rows) {
      if (r.symbol && String(r.symbol).toUpperCase() !== symbol.toUpperCase()) continue;
      const at = nseTimeToIso(String(r.an_dt || r.sort_date || r.dt || ''));
      if (!at) continue;
      const c = classifyNse(String(r.desc || ''), String(r.attchmntText || ''));
      const date = new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10);
      if (date < from || date > to) continue;
      const file = typeof r.attchmntFile === 'string' && /^https?:\/\//.test(r.attchmntFile) ? r.attchmntFile : null;
      events.push({ id: `nse:${r.seq_id || r.an_dt}:${String(r.desc || '').slice(0, 20)}`, date, at, kind: c.kind, title: c.title, tone: c.tone, importance: c.importance,
        detail: String(r.attchmntText || '').replace(/\s+/g, ' ').trim().slice(0, 400) || null, url: file, source: 'NSE' });
    }
    // the shape NSE sent (field names + time stamps), for the ?debug=1 view
    const sample = rows.slice(0, 3).map((r) => ({ keys: Object.keys(r || {}), symbol: r?.symbol, sm_name: r?.sm_name, an_dt: r?.an_dt, sort_date: r?.sort_date, dt: r?.dt, desc: r?.desc }));
    // zzz1368 — NSE's per-company list now sends the whole exchange's latest filings: none of them this company's is not an error
    // (the company's history comes from the app's own day-by-day archive); only own rows without a readable date are
    return { events, error: ownRows > 0 && !events.length ? 'NSE sent this company\'s filings but no filing date could be read' : null, raw: rows.length, sample };
  } catch (e: any) {
    return { events: [], error: `NSE announcements could not be read (${String(e?.message || e).slice(0, 80)})` };
  }
}

async function insiderEvents(symbol: string, from: string, to: string): Promise<FeedEvent[]> {
  try {
    const { nseApiFetch } = await import('@/lib/nse');
    const j = await nseApiFetch(`/api/corporates-pit?index=equities&symbol=${encodeURIComponent(symbol)}&from_date=${ddmmyyyy(from)}&to_date=${ddmmyyyy(to)}`, 1_800_000);
    const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [];
    return pitEvents(list, symbol, from, to);
  } catch { return []; }
}

async function secEvents(ticker: string, from: string, to: string): Promise<{ events: FeedEvent[]; error: string | null }> {
  try {
    const { cikForTicker, submissions } = await import('@/lib/us-edgar');
    const { cik } = await cikForTicker(ticker);
    if (!cik) return { events: [], error: 'Not an SEC filer (no CIK for this symbol)' };
    const s = await submissions(cik);
    if (!s) return { events: [], error: 'SEC filings could not be read' };
    const events: FeedEvent[] = [];
    for (const f of s.recent) {
      if (!f.filingDate || f.filingDate < from || f.filingDate > to) continue;
      const c = classifySec(f.form, f.items || []);
      if (!c) continue;
      const acc = f.accession.replace(/-/g, '');
      events.push({ id: `sec:${f.accession}`, date: f.filingDate, kind: c.kind, title: c.title, tone: c.tone, importance: c.importance,
        detail: f.items?.length ? `${f.form} items ${f.items.join(', ')}` : f.form, url: acc ? `https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/` : null, source: 'SEC' });
    }
    return { events, error: null };
  } catch (e: any) {
    return { events: [], error: `SEC filings could not be read (${String(e?.message || e).slice(0, 80)})` };
  }
}
