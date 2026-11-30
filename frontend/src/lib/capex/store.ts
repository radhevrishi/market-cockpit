// zzz1310c — where capex sightings live: Postgres table capex_event (migration 14, record of truth). Without Postgres (a local
// run) one Redis key per market holds the same events, pruned to 400 days. Server-only.
import type { CapexEvent } from './core';
import type { CapexMarket } from './extract';

const KV_KEY = (m: CapexMarket) => `capex:v1:events:${m}`;
const KV_KEEP_DAYS = 400;
const cutoff = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function db(): Promise<boolean> {
  try { const { ensureSchema } = await import('../db-migrate'); return await ensureSchema(); } catch { return false; }
}

/** Ids already stored (so a filing's PDF is read once, not every run). */
export async function knownIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  if (await db()) {
    const { dbQuery } = await import('../db');
    const rows = await dbQuery<{ id: string; pdf: boolean | null }>(`SELECT id, (data->>'pdf')::boolean AS pdf FROM capex_event WHERE id = ANY($1::text[])`, [ids]).catch(() => []);
    return new Set(rows.map((r) => r.id));
  }
  const { kvGet } = await import('../kv');
  const out = new Set<string>();
  for (const m of ['IN', 'US'] as const) for (const e of ((await kvGet<CapexEvent[]>(KV_KEY(m)).catch(() => null)) || [])) if (ids.includes(e.id)) out.add(e.id);
  return out;
}

/** Upsert sightings. The first-seen time is kept; data is refreshed (a newer rule re-reads the same text). */
export async function saveEvents(events: CapexEvent[]): Promise<number> {
  if (!events.length) return 0;
  if (await db()) {
    const { dbQuery } = await import('../db');
    let n = 0;
    for (const e of events) {
      await dbQuery(
        `INSERT INTO capex_event (id, market, ticker, event_date, source, data) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO UPDATE SET ticker = EXCLUDED.ticker, data = CASE WHEN (capex_event.data->>'pdf') = 'true' AND coalesce(EXCLUDED.data->>'pdf', 'false') <> 'true' THEN capex_event.data ELSE EXCLUDED.data END, last_seen = now()`,
        [e.id, e.market, e.ticker, e.date, e.source, JSON.stringify(e)],
      ).then(() => { n++; }).catch((err) => console.warn('[capex] save failed:', err?.message || err));
    }
    return n;
  }
  const { kvGet, kvSet } = await import('../kv');
  let n = 0;
  for (const m of ['IN', 'US'] as const) {
    const add = events.filter((e) => e.market === m);
    if (!add.length) continue;
    const cur = ((await kvGet<CapexEvent[]>(KV_KEY(m)).catch(() => null)) || []).filter((e) => e.date >= cutoff(KV_KEEP_DAYS));
    const map = new Map(cur.map((e) => [e.id, e]));
    for (const e of add) { const old = map.get(e.id); map.set(e.id, old?.pdf && !e.pdf ? old : e); n++; }
    await kvSet(KV_KEY(m), [...map.values()], (KV_KEEP_DAYS + 5) * 86_400).catch(() => undefined);
  }
  return n;
}

/** Sightings of the last `days` (one market), or every sighting of one company. */
export async function loadEvents(market: CapexMarket, days: number, ticker?: string): Promise<CapexEvent[]> {
  const since = cutoff(days);
  if (await db()) {
    const { dbQuery } = await import('../db');
    const rows = ticker
      ? await dbQuery<{ data: any }>(`SELECT data FROM capex_event WHERE market = $1 AND ticker = $2 ORDER BY event_date DESC LIMIT 500`, [market, ticker])
      : await dbQuery<{ data: any }>(`SELECT data FROM capex_event WHERE market = $1 AND event_date >= $2 ORDER BY event_date DESC LIMIT 6000`, [market, since]);
    return rows.map((r) => r.data as CapexEvent);
  }
  const { kvGet } = await import('../kv');
  const all = (await kvGet<CapexEvent[]>(KV_KEY(market)).catch(() => null)) || [];
  return ticker ? all.filter((e) => e.ticker === ticker) : all.filter((e) => e.date >= since);
}

/** How far back the stored history goes, and how many sightings it holds. */
export async function historyInfo(market: CapexMarket): Promise<{ oldest: string | null; count: number }> {
  if (await db()) {
    const { dbQuery } = await import('../db');
    const r = await dbQuery<{ oldest: string | null; n: string }>(`SELECT min(event_date)::text AS oldest, count(*)::text AS n FROM capex_event WHERE market = $1`, [market]).catch(() => []);
    return { oldest: r[0]?.oldest ?? null, count: Number(r[0]?.n || 0) };
  }
  const { kvGet } = await import('../kv');
  const all = (await kvGet<CapexEvent[]>(KV_KEY(market)).catch(() => null)) || [];
  return { oldest: all.reduce<string | null>((m, e) => (m == null || e.date < m ? e.date : m), null), count: all.length };
}
