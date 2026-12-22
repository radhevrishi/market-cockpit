// zzz1426 — the forensic score where SEC's "frames" leave it empty, partly read or on old accounts: the yearly accounts from the
// company's own SEC file (server only; reading rules in forensic-facts.ts). Kept in screener_store, kind 'frc'.
import { dbQuery } from '@/lib/db';
import { fetchChart } from '../yahoo';
import { yieldToServer } from './yield';
import { factsDue, forensicFromFacts, FORENSIC_FACTS_VERSION, OLD_CIK, type FrFacts } from './forensic-facts';

// No personal contact in the code: the owner sets SEC_USER_AGENT himself when SEC wants one.
const CLIENT = process.env.SEC_USER_AGENT || 'market-cockpit research';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Answer = { v: ReturnType<typeof forensicFromFacts>; blocked?: boolean } | null;
/** null = no answer, ask again next run; v null = SEC holds no full year for this number */
async function fetchFacts(cik: number): Promise<Answer> {
  try {
    const res = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`, { headers: { 'User-Agent': CLIENT, 'Accept-Encoding': 'gzip, deflate' }, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return { v: null };
    if (res.status === 403 || res.status === 429) return { v: null, blocked: true };
    return res.ok ? { v: forensicFromFacts(await res.json()) } : null;
  } catch { return null; }
}

export interface FactsNeed { t: string; cik: number; mc: number | null; /** checks the frames already answer */ known: number }
/** Unscored companies first, then the largest, a slice a build; each file at most every two weeks. Returns old and new. */
export async function loadForensicFacts(need: FactsNeed[], notes: string[], budgetMs: number): Promise<Map<string, FrFacts>> {
  const out = new Map<string, FrFacts>();
  try {
    for (const r of await dbQuery<{ ticker: string; payload: FrFacts }>(`SELECT ticker, payload FROM screener_store WHERE market = 'US' AND kind = 'frc'`, [])) if (Array.isArray(r.payload?.years)) out.set(r.ticker, r.payload);
  } catch { /* none yet */ }
  const due = need.filter((c) => factsDue(out.get(c.t))).sort((a, b) => Number(a.known >= 7) - Number(b.known >= 7) || (b.mc ?? 0) - (a.mc ?? 0));
  const t0 = Date.now();
  let i = 0, done = 0, failed = 0, blocked = false;
  const worker = async () => {
    while (i < due.length && !blocked && Date.now() - t0 < budgetMs) {
      const c = due[i++];
      let r = await fetchFacts(c.cik);
      await sleep(250);   // SEC: at most 10 requests a second
      if (r && !r.blocked && !r.v && OLD_CIK[c.t]) { r = await fetchFacts(OLD_CIK[c.t]); await sleep(250); }
      if (r?.blocked) { blocked = true; break; }
      if (!r) { failed++; continue; }
      const v: FrFacts = { ver: FORENSIC_FACTS_VERSION, read: new Date().toISOString(), at: r.v?.at ?? null, cur: r.v?.cur ?? null, years: r.v?.years ?? [] };
      out.set(c.t, v); done++;
      await dbQuery(`INSERT INTO screener_store (market, ticker, kind, payload, updated_at) VALUES ('US', $1, 'frc', $2, now()) ON CONFLICT (market, ticker, kind) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`, [c.t, JSON.stringify(v)]).catch(() => null);
      await yieldToServer();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  notes.push(`forensic score, accounts from the company's own SEC file: ${done} read this run${failed ? `, ${failed} not answered` : ''}, ${out.size} kept, ${Math.max(0, due.length - done)} still to read${blocked ? ' (SEC refused the reads; the next run tries again)' : ''}`);
  return out;
}

/** dollars for one unit of each currency; a currency without an answer is left out (its market-value check then stays unread) */
export async function usdPerUnit(curs: Iterable<string>): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const c of new Set(curs)) {
    if (!/^[A-Z]{3}$/.test(c) || c === 'USD') continue;
    const q: any = await fetchChart(`${c}=X`, '5d', '1d').catch(() => null);   // Yahoo "JPY=X" = yen per dollar
    const px = Number(q?.regularMarketPrice ?? q?.price);
    if (Number.isFinite(px) && px > 0) out.set(c, 1 / px);
  }
  return out;
}
