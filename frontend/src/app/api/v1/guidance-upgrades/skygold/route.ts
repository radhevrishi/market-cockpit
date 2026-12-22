// zzz923 — GET /api/v1/guidance-upgrades/skygold?in=A,B&us=X,Y → the facts the "Next Sky Gold" score reads, for the focus-list
// names only, in ONE bounded call. India: the screener.in company page (consolidated first, standalone when the consolidated
// table is missing or stale), parsed by lib/gu-skygold-facts, cached 24 h per name (a failure 6 h). USA: the cached SEC XBRL
// row (lib/us-thesis/facts-server, cache first) and the analyst EPS estimate trend (shared 6 h cache with
// /api/v1/us-estimate-revisions). Public company data only; no model call; never the owner's holdings.
// Names not reached inside the time limit are listed in `pending` so the page can ask once more for just those.
// zzz925: also the market cap of each name (`caps`: India ₹ Cr from screener.in, USA $M from the Nasdaq quote summary, cached 24 h) so
// the focus list can size US names and keep large caps out of "Small & mid only"; and a BSE-only company whose symbol has no screener.in
// page (BMW Industries, "BMW") is found by its company name (`n=SYMBOL:Company name`, optional) through the screener.in search.
import { NextRequest, NextResponse } from 'next/server';
import { kvGet, kvSet } from '@/lib/kv';
import { rateLimitResponse } from '@/lib/rateLimit';
import { fetchScreenerHtml } from '@/lib/earnings/screener-fetch';
import { screenerSymbol } from '@/lib/earnings/screener-documents';
import { isCurrentPeriod } from '@/lib/thesis/screener-financials';
import { peerValue, type PeerRow } from '@/lib/gu-peer-value';
import { peersOf } from '@/lib/gu-peer-server';
import { completeFacts, inFactsFromHtml, usFactsFromRow, type SkyFacts } from '@/lib/gu-skygold-facts';
import { usFactsBatch } from '@/lib/us-thesis/facts-server';
import { yahooEstimateTrend, pooled, type EstimateTrendRow } from '@/lib/us-prices';
import { proxiedFetch } from '@/lib/proxy-fetch';
import { nasdaqMarketCapMusd, nasdaqQuoteFields, pickScreenerSlug, fillUsQuoteFromSnapshot } from '@/lib/gu-skygold-lookup';
import { getSnapshot } from '@/lib/screener/snapshot-cache';
import { waitForFacts } from '@/lib/gu-facts-deadline';
import { usDeliveryFor } from '@/lib/gu-us-quarters-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_PER_MARKET = 80;
const DEADLINE_MS = 40_000;
const TTL_OK = 24 * 3600;
const TTL_FAIL = 5 * 60; // A refused/slow read is not six hours of evidence that a company has no figures.
const inKey = (t: string) => `gu-skygold:in:v4:${t}`;   // zzz925: v2 — a name the old symbol-only lookup missed (BMW) is read again; zzz927: v3 — price, sector and the fair-value figures are read too
const slugKey = (t: string) => `gu-skygold:slug:v1:${t}`;
const usCapKey = (t: string) => `gu-skygold:uscap:v2:${t}`;   // zzz927: v2 — also the price, sector and industry (30 min cache, so the price stays current)
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const indiaInflight = new Map<string, Promise<{ facts: SkyFacts | null; error: string | null }>>();
function sharedIndiaFacts(t: string, company: string | null) {
  const key = `${t}:${company || ''}`;
  const hit = indiaInflight.get(key);
  if (hit) return hit;
  const work = inFacts(t, company).finally(() => { if (indiaInflight.get(key) === work) indiaInflight.delete(key); });
  indiaInflight.set(key, work);
  return work;
}

/** zzz925: the screener.in page slug of a company whose symbol page does not exist, from the screener.in search (by company name). KV cached. */
async function screenerSlug(t: string, company: string | null): Promise<string | null> {
  // zzz1047f — a BSE-code slug ("542669") comes back from the store as a NUMBER (JSON-parsed): always treat it as text
  const raw = await kvGet<unknown>(slugKey(t)).catch(() => null);
  const hit = raw == null ? null : String(raw);
  if (hit === '-') return null;
  if (hit) return hit;
  const url = `https://www.screener.in/api/company/search/?q=${encodeURIComponent(company || t)}`;
  const init = { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Referer: 'https://www.screener.in/' }, signal: AbortSignal.timeout(6000) };
  for (const via of ['direct', 'relay'] as const) {
    try {
      const res = via === 'direct' ? await fetch(url, init) : await proxiedFetch(url, init);
      if (!res.ok) continue;
      const j: any = await res.json().catch(() => null);
      const list = Array.isArray(j) ? j : Array.isArray(j?.companies) ? j.companies : null;
      if (!list) continue;
      const picked = pickScreenerSlug(list, t, company);
      const slug = picked == null ? null : String(picked);
      await kvSet(slugKey(t), slug || '-', slug ? 30 * 86400 : 86400).catch(() => null);
      return slug;
    } catch { /* next hop */ }
  }
  return null;
}

interface UsQuote { cap: number | null; price: number | null; sector: string | null; industry: string | null; at: string }
/** zzz925: US market cap in $ million from the Nasdaq quote summary. zzz927: also the share price (last sale), sector and industry for the
 *  fair-value estimate — two Nasdaq calls per name (summary + info), one batched pass for the listed names, KV cached 30 min (a miss 30 min). */
async function usCap(t: string): Promise<UsQuote> {
  const hit = await kvGet<UsQuote>(usCapKey(t)).catch(() => null);
  if (hit && typeof hit === 'object' && 'cap' in hit) return hit;
  const get = async (url: string) => {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
      return res.ok ? await res.json().catch(() => null) : null;
    } catch { return null; }
  };
  const [summary, info] = await Promise.all([
    get(`https://api.nasdaq.com/api/quote/${encodeURIComponent(t)}/summary?assetclass=stocks`),
    get(`https://api.nasdaq.com/api/quote/${encodeURIComponent(t)}/info?assetclass=stocks`),
  ]);
  const q = nasdaqQuoteFields(summary, info);
  const out: UsQuote = { cap: summary ? nasdaqMarketCapMusd(summary) : null, price: q.price, sector: q.sector, industry: q.industry, at: new Date().toISOString().slice(0, 10) };
  await kvSet(usCapKey(t), out, 30 * 60).catch(() => null);
  return out;
}

// zzz934: names past the per-call limit are no longer dropped silently (US rows 81+ showed "company figures not found") — they go back as `pending`
const listAll = (v: string | null, re: RegExp) => Array.from(new Set(String(v || '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => re.test(s))));

async function inFacts(t: string, company: string | null): Promise<{ facts: SkyFacts | null; error: string | null }> {
  const first = await inFactsAt(t, screenerSymbol(t));
  if (first.facts || !first.missing) return first;
  // zzz925: no screener.in page under this symbol (a BSE-only company): find its page by the company name, then read that page
  const slug = await screenerSlug(t, company);
  if (!slug || slug.toUpperCase() === screenerSymbol(t).toUpperCase()) return { facts: null, error: `${first.error || 'no screener.in page'}; no screener.in page found for ${company || t} by name either` };
  const second = await inFactsAt(t, slug);
  return { facts: second.facts, error: second.error };
}

async function inFactsAt(t: string, slug: string): Promise<{ facts: SkyFacts | null; error: string | null; missing: boolean }> {
  const sym = encodeURIComponent(slug);
  let last: string | null = null; let fallback: SkyFacts | null = null; let pages = 0, notFound = 0;
  for (const [basis, url] of [['consolidated', `https://www.screener.in/company/${sym}/consolidated/`], ['standalone', `https://www.screener.in/company/${sym}/`]] as const) {
    pages++;
    const got = await fetchScreenerHtml(url, 12_000);
    if (!got.html) { last = got.error || 'screener.in did not answer'; if (/\b404\b|not found/i.test(last)) notFound++; continue; }
    const f = inFactsFromHtml(t, got.html, basis, url);
    if (!f) { last = 'no quarterly table'; continue; }
    if (!isCurrentPeriod(f.period)) { last = `latest ${basis} quarter is ${f.period} — too old`; continue; }
    f.priceDate = f.price != null ? new Date().toISOString().slice(0, 10) : null;   // zzz927: the day the page was read (cached up to 24 h)
    if (f.salesYoyQ != null || f.roce != null) return { facts: f, error: null, missing: false };
    fallback = fallback || f; last = `${basis} table has no year-ago quarter`;
  }
  return fallback ? { facts: fallback, error: null, missing: false } : { facts: null, error: last, missing: notFound === pages };
}

export async function GET(req: NextRequest) {
  const limited = rateLimitResponse(req, 20, 60_000);
  if (limited) return limited;
  const sp = req.nextUrl.searchParams;
  const inAll = listAll(sp.get('in'), /^[A-Z0-9][A-Z0-9&-]{0,19}$/);
  const IN = inAll.slice(0, MAX_PER_MARKET);
  // zzz925: optional company names for India symbols ('n=BMW:BMW Industries Ltd'), used only when the symbol has no screener.in page
  const names = new Map<string, string>();
  for (const v of sp.getAll('n').slice(0, MAX_PER_MARKET)) {
    const i = v.indexOf(':'); if (i <= 0) continue;
    const name = v.slice(i + 1).replace(/[^\p{L}\p{N}&().,' -]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name) names.set(v.slice(0, i).trim().toUpperCase(), name);
  }
  const usAll = listAll(sp.get('us'), /^[A-Z][A-Z0-9.\-]{0,9}$/);
  const US = usAll.slice(0, MAX_PER_MARKET);
  if (!IN.length && !US.length) return NextResponse.json({ ok: false, error: 'in or us tickers required' }, { status: 400 });
  const t0 = Date.now();
  const facts: Record<string, SkyFacts | null> = {};   // key 'IN:TICKER' / 'US:TICKER'
  const errors: Record<string, string> = {};
  const pending: string[] = [...inAll.slice(MAX_PER_MARKET).map((t) => `IN:${t}`), ...usAll.slice(MAX_PER_MARKET).map((t) => `US:${t}`)];
  const capSkipped = new Set<string>();
  const caps: { IN: Record<string, number>; US: Record<string, number> } = { IN: {}, US: {} };

  const india = (async () => {
    const todo: string[] = [];
    const hits = await Promise.all(IN.map((t) => kvGet<{ facts: SkyFacts | null; error: string | null; checkedAt?: number }>(inKey(t)).catch(() => null)));
    IN.forEach((t, i) => { const h = hits[i]; if (h && (h.facts ? isCurrentPeriod(h.facts.period) : typeof h.checkedAt === 'number' && Date.now() - h.checkedAt < TTL_FAIL * 1000)) { facts[`IN:${t}`] = h.facts; if (h.error) errors[`IN:${t}`] = h.error; } else todo.push(t); });
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const t = todo[i++];
        if (Date.now() - t0 > DEADLINE_MS - 12_000) { pending.push(`IN:${t}`); continue; }
        const got = await sharedIndiaFacts(t, names.get(t) ?? null).catch(() => ({ facts: null, error: 'Company source could not be read' }));
        facts[`IN:${t}`] = got.facts; if (got.error) errors[`IN:${t}`] = got.error;
        await kvSet(inKey(t), { ...got, checkedAt: Date.now() }, got.facts ? TTL_OK : TTL_FAIL).catch(() => null);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
  })();

  const usa = (async () => {
    if (!US.length) return;
    const [batch, trends, usCaps, usDel] = await Promise.all([
      usFactsBatch(US, { concurrency: 4, deadlineMs: DEADLINE_MS - 8_000 }).catch(() => null),
      (async () => {
        const out: Record<string, EstimateTrendRow[]> = {};
        await pooled(US, 6, async (t) => {
          const key = `us-est-trend:v1:${t}`;
          let rows = await kvGet<EstimateTrendRow[]>(key).catch(() => null);
          if (!Array.isArray(rows)) {
            rows = await Promise.race([yahooEstimateTrend(t).catch(() => [] as EstimateTrendRow[]), new Promise<EstimateTrendRow[]>((r) => setTimeout(() => r([]), 10_000))]);
            if (rows.length) await kvSet(key, rows, 6 * 3600).catch(() => {});
          }
          out[t] = rows;
        });
        return out;
      })().catch(() => ({} as Record<string, EstimateTrendRow[]>)),
      // zzz925: market caps, 6 at a time, each bounded (8 s) — names not answered stay "size not known"
      // zzz1430: the screener's own table first (same price for every tab, no outside request); Nasdaq only for a name it does not hold
      (async () => {
        const out: Record<string, UsQuote> = {};
        const snap = await getSnapshot('US').catch(() => null);
        if (snap) for (const t of US) { const q = fillUsQuoteFromSnapshot(null, t, snap.rows, snap.builtAt); if (q && q.cap != null && q.price != null) out[t] = q; }
        await pooled(US.filter((t) => !out[t]), 6, async (t) => {
          if (Date.now() - t0 > DEADLINE_MS - 8_000) { capSkipped.add(t); return; }
          const c = await usCap(t).catch(() => null);
          if (c) out[t] = c;
        });
        return out;
      })().catch(() => ({} as Record<string, UsQuote>)),
      // zzz1332: SEC quarters for the year-to-date delivery check (cached 24 h; names not reached are read next visit)
      usDeliveryFor(US, t0 + DEADLINE_MS - 6_000).catch(() => ({} as Awaited<ReturnType<typeof usDeliveryFor>>)),
    ]);
    // zzz1141 — Nasdaq often answers nothing from the server (owner's page, 19 Oct: Bloom Energy, Celestica, Aehr, MaxCyte "size not
    // known" / "price not read yet"). The app's own US screener snapshot (built nightly from Nasdaq's list + Yahoo prices) fills the
    // market cap, last price, sector and industry Nasdaq did not give; the price date is the snapshot's build day.
    if (US.some((t) => !usCaps[t] || usCaps[t].cap == null || usCaps[t].price == null)) {
      const snap = await getSnapshot('US').catch(() => null);
      if (snap) for (const t of US) { const q = fillUsQuoteFromSnapshot(usCaps[t] || null, t, snap.rows, snap.builtAt); if (q) usCaps[t] = q; }
    }
    for (const [t, q] of Object.entries(usCaps)) if (q.cap != null) caps.US[t] = q.cap;
    for (const t of US) {
      const row = batch?.rows?.[t];
      if (row?.retrieval_failed || !row) { pending.push(`US:${t}`); errors[`US:${t}`] = String(row?.why || 'SEC figures not reached in time'); continue; }
      // zzz934: the price / size read was cut off by the time limit — ask again rather than show "share price not available" (the SEC row is cached)
      if (capSkipped.has(t)) { pending.push(`US:${t}`); continue; }
      facts[`US:${t}`] = usFactsFromRow(t, row, trends[t]);
      const uf = facts[`US:${t}`], uq = usCaps[t];
      const ud = usDel[t];
      if (uf && ud) { uf.quarters = ud.quarters; uf.years = ud.years; uf.fyEndMonth = ud.fyEndMonth; }
      if (uf && uq) {
        if (uq.cap != null) uf.mcap = uq.cap;
        // zzz927: the share price, sector and industry for the fair-value estimate (same Nasdaq read as the market cap)
        uf.price = uq.price; uf.priceDate = uq.price != null ? uq.at : null; uf.sector = uq.sector; uf.industry = uq.industry;
      }
      if (!facts[`US:${t}`]) errors[`US:${t}`] = String(row?.why || 'no SEC figures');
    }
  })();

  // DEADLINE_MS used to be checked only before STARTING another company. The final source/cache read could
  // still hold the whole batch for minutes. Return the completed companies and explicit pending keys at the deadline.
  const complete = await waitForFacts(Promise.all([india, usa]), DEADLINE_MS);
  if (!complete) for (const key of [...IN.map((t) => `IN:${t}`), ...US.map((t) => `US:${t}`)]) {
    if (!(key in facts) && !pending.includes(key)) pending.push(key);
  }
  // zzz1430: what the page sources leave empty (USA: debt, P/E, yearly growth …), and the price against comparable companies
  for (const m of ['IN', 'US'] as const) {
    if (!Object.keys(facts).some((k) => k.startsWith(m) && facts[k])) continue;
    const { model, row } = await peersOf(m).catch(() => ({ model: null, row: () => null }));
    for (const [k, f] of Object.entries(facts)) if (f && k.startsWith(`${m}:`)) { const r = row(k.slice(3)); facts[k] = completeFacts(f, r, peerValue(model, r as PeerRow | null)); }
  }
  for (const [k, f] of Object.entries(facts)) if (k.startsWith('IN:') && f?.mcap != null && f.mcap > 0) caps.IN[k.slice(3)] = f.mcap;
  return NextResponse.json({ ok: true, facts, caps, errors, pending, ms: Date.now() - t0 }, { headers: { 'Cache-Control': 'private, max-age=600' } });
}
