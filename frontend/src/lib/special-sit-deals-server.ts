// zzz1441 — builds the deal table (lib/special-sit-deals.ts): the feed's US takeover offers, buyouts and announced purchases (USA only),
// each with its listed ticker, the per-share offer from the filing itself, the price now and the price before the news.
// No AI: the filing is read as text once and only the facts found are kept (KV, 120 days; a filing never changes).
import { GET as feedGET } from '../app/api/v1/special-situations/feed/route';
import { getDailySeries } from './chart-data';
import { getSnapshot } from './screener/snapshot-cache';
import { yieldToServer } from './screener/yield';
import { dealMaths, dealNameKey, expiryFromText, isPartialOffer, offerFromText, plausibleExpiry, plausibleOffer, sortDeals, staleOffer, stateFromText, targetFromSentence, undisturbed, type DealRow, type DealState } from './special-sit-deals';

const US_TYPES = new Set(['TENDER_OFFER', 'GOING_PRIVATE', 'ACQUISITION_PUBLIC', 'MERGER_DEFINITIVE', 'MERGER_RECOMMENDATION', 'OPEN_OFFER']);
const KIND: Record<string, string> = { TENDER_OFFER: 'Tender offer', GOING_PRIVATE: 'Going private', ACQUISITION_PUBLIC: 'Takeover', MERGER_DEFINITIVE: 'Merger', MERGER_RECOMMENDATION: 'Merger', OPEN_OFFER: 'Open offer' };
interface DocFacts { offer: number | null; quote: string | null; partial: boolean; expiry: string | null; state: DealState | null }

async function docFacts(url: string, deadline: number): Promise<DocFacts | null> {
  const { kvGet, kvSet } = await import('./kv');
  const key = `ss-deal-doc:v4:${url.replace(/^https?:\/\/(www\.)?/, '').slice(-150)}`;
  const kept = await kvGet<DocFacts>(key).catch(() => null);
  if (kept) return kept;
  if (Date.now() > deadline) return null;
  const { realFetchDoc } = await import('./ai-verify');
  const d = await realFetchDoc(url, undefined, 15_000).catch(() => null);
  if (!d?.text || d.text.length < 500) return null;
  const text = d.text.slice(0, 400_000);
  const o = offerFromText(text);
  const f: DocFacts = { offer: o?.price ?? null, quote: o?.sentence.slice(0, 260) ?? null, partial: isPartialOffer(text), expiry: expiryFromText(text), state: stateFromText(text) };
  await kvSet(key, f, 120 * 86_400).catch(() => null);
  await yieldToServer();
  return f;
}

export interface DealBoard { ok: true; builtAt: string; feedAt: string | null; rows: DealRow[]; read: number; withOffer: number; notes: string[] }

export async function buildDeals(budgetMs = 45_000): Promise<DealBoard> {
  const deadline = Date.now() + budgetMs;
  const feed: any = await (await feedGET(new Request('http://local/api/v1/special-situations/feed'))).json();
  await yieldToServer();
  const snap: any = await getSnapshot('US').catch(() => null);
  const byT = new Map<string, any>(), byName = new Map<string, any>();
  for (const r of snap?.rows || []) { byT.set(String(r.t).toUpperCase(), r); const k = dealNameKey(r.n); if (k && !byName.has(k)) byName.set(k, r); }
  const { realLocateIo, secIndexUrl } = await import('./ai-verify-locator');
  const io = realLocateIo();
  const today = new Date().toISOString().slice(0, 10);

  const cand = (feed?.events || []).filter((e: any) => e.region === 'US' && e.tier !== 'NOISE' && US_TYPES.has(e.event_type) && !e.is_fund);
  const out: DealRow[] = []; let read = 0;
  const one = async (e: any) => {
    const p = e.primary_filing || {}, title = String(p.title || ''), quote = String(e.aiVerification?.quote || '');
    const cik = /\((\d{7,10})\)\s*\(Subject\)/i.exec(title)?.[1] || null;
    const filed = String(p.pub_date || '').slice(0, 10);
    if (!filed) return;
    let ticker: string | null = null, name = String(e.target_name || '').trim(), state: DealState = 'UNKNOWN', delisted = false, newest: string | null = null;
    if (cik) {
      const co = await io.submissions(Number(cik)).catch(() => null);
      ticker = (co?.tickers || [])[0]?.toUpperCase() || null;
      name = name || co?.name || '';
      const after = (co?.recent || []).filter((r: any) => r.filingDate >= filed);
      delisted = after.some((r: any) => /^(?:25|15-12)/.test(r.form));
      const am = after.filter((r: any) => /^SC (?:TO-T|13E-?3)\/A/i.test(r.form)).sort((a: any, b: any) => (a.filingDate < b.filingDate ? 1 : -1))[0];
      if (am) newest = secIndexUrl(cik, am.accession);
    } else {
      const tgt = targetFromSentence(title) || targetFromSentence(quote);
      const hit = tgt ? byName.get(dealNameKey(tgt)) : null;
      if (!hit) return;                       // a headline whose target is not a US-listed company we know: nothing to calculate
      ticker = String(hit.t).toUpperCase(); name = hit.n;
    }
    const sent = offerFromText(quote) || offerFromText(title);
    const doc = cik && p.link ? await docFacts(p.link, deadline) : null;
    const last = newest && newest !== p.link ? await docFacts(newest, deadline) : null;
    if (doc || last) read++;
    // a raised offer stands in the newest amendment; the first filing and the checked sentence come next
    const partial = isPartialOffer(quote) || !!doc?.partial;
    const expiry = plausibleExpiry(last?.expiry || doc?.expiry || null, filed);
    let now: number | null = null, nowAt: string | null = null, before: ReturnType<typeof undisturbed> = null;
    if (ticker) {
      const s = await getDailySeries('US', ticker, '2y').catch(() => null);
      const bars = (s?.bars || []).filter((b) => b.c != null).map((b) => ({ d: new Date(b.t).toISOString().slice(0, 10), c: b.c as number }));
      const l = bars[bars.length - 1];
      if (l) { now = l.c; nowAt = l.d; before = undisturbed(bars, filed); }
    }
    // the first of the three that lies in the share's own price range (a deal value or a fee must never stand here)
    const ok = (x: number | null | undefined): x is number => x != null && plausibleOffer(x, now, before?.price ?? null);
    const from = ok(last?.offer) ? 'last' : ok(sent?.price) ? 'sent' : ok(doc?.offer) ? 'doc' : null;
    const offer = from === 'last' ? last!.offer : from === 'sent' ? sent!.price : from === 'doc' ? doc!.offer : null;
    if (!cik && offer == null) return;
    const quiet = nowAt ? Math.round((Date.parse(today) - Date.parse(nowAt)) / 86_400_000) : 99;
    const said = last?.state || stateFromText(quote);
    if (said) state = said;
    else if (quiet > 6 && (delisted || nowAt)) state = 'CLOSED';     // the share no longer trades
    else if (!ticker && delisted) state = 'CLOSED';
    else if (expiry && expiry < today && partial) state = 'CLOSED';
    else state = ticker && !staleOffer({ partial, expiry, filed, today }) ? 'OPEN' : 'UNKNOWN';
    const row = ticker ? byT.get(ticker) : null;
    const mcapM = typeof row?.mc === 'number' ? row.mc : null;
    out.push({ id: e.event_id, market: 'US', ticker, name: name.replace(/\s+(?:Common Stock|Class A.*)$/i, ''), kind: KIND[e.event_type] || 'Deal', buyer: /Acquirer: ([^→]+?)\s*→/.exec(String(e.why_tradable?.what_happened || ''))?.[1]?.trim() || null,
      offer, offerSource: from == null ? null : from === 'sent' ? 'sentence' : 'filing',
      quote: (from === 'last' ? last!.quote : from === 'sent' ? (quote || title) : from === 'doc' ? doc!.quote : null)?.slice(0, 260) || null, url: (from === 'last' ? newest : null) || p.link || null, filed, partial,
      now, nowAt, before: before?.price ?? null, beforeAt: before?.day ?? null, expiry, state, mcapM, large: mcapM == null ? null : mcapM > 10_000,
      maths: dealMaths({ offer, now, before: before?.price ?? null, expiry, partial, today, state }) });
  };
  for (let i = 0; i < cand.length; i += 4) await Promise.all(cand.slice(i, i + 4).map((e: any) => one(e).catch(() => null)));
  // one row per company: the row with an offer, then the newer filing
  const best = new Map<string, DealRow>();
  for (const r of out) { const k = r.ticker || r.name; const o = best.get(k); if (!o || (o.offer == null && r.offer != null) || ((o.offer == null) === (r.offer == null) && r.filed > o.filed)) best.set(k, r); }
  const rows = sortDeals([...best.values()]);
  return { ok: true, builtAt: new Date().toISOString(), feedAt: feed?.last_updated ?? null, rows, read, withOffer: rows.filter((r) => r.offer != null).length, notes: snap ? [] : ['company sizes could not be read'] };
}
