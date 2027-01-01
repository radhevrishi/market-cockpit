import type { SinceAdded } from './since-added';

type Move = SinceAdded | null;
type Settle = (value: Move) => void;

export const sinceKey = (keys: string[]) => JSON.stringify([...new Set(keys)].sort());

// Read-only POST. Retry one temporary server failure; never retry a timeout,
// rate limit, malformed reply, or a request that was rejected by the server.
export async function fetchSince(keys: string[], request = fetch, wait = 1000): Promise<Record<string, Move>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request('/api/v1/transformational/since', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keys }), signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) {
      const body = await response.json();
      return body?.ok && body.moves && typeof body.moves === 'object' ? body.moves : {};
    }
    if (attempt || ![502, 503, 504].includes(response.status) || response.headers.has('retry-after')) break;
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  return {};
}

// Home's two cards often ask for overlapping names while the holding and
// technical screens hydrate. Coalesce across cards without cancelling the
// existing read when one of the subscribers changes its list.
export function makeSinceReader(load = fetchSince, batchDelay = 100) {
  const values = new Map<string, { at:number; value: Move }>();
  const pending = new Map<string, Promise<Move>>();
  const queued = new Map<string, Settle>();
  async function flush() {
    const entries = [...queued];
    queued.clear();
    for (let i = 0; i < entries.length; i += 400) {
      const batch = entries.slice(i, i + 400);
      const data = await load(batch.map(([key]) => key)).catch(() => null);
      for (const [key, resolve] of batch) {
        const value = data?.[key] ?? null;
        pending.delete(key);
        // Brief cooldown for an unavailable quote, not the normal price TTL.
        values.delete(key);
        values.set(key, { value, at: Date.now() });
        if (values.size > 800) values.delete(values.keys().next().value!);
        resolve(value);
      }
    }
  }
  function one(key: string) {
    const cached = values.get(key);
    if (cached && Date.now() - cached.at < (cached.value ? 180_000 : 15_000)) return Promise.resolve(cached.value);
    const active = pending.get(key);
    if (active) return active;
    const task = new Promise<Move>(resolve => {
      if (!queued.size) setTimeout(flush, batchDelay);
      queued.set(key, resolve);
    });
    pending.set(key, task);
    return task;
  }
  return async (keys: string[]) => Object.fromEntries(await Promise.all(
    [...new Set(keys)].map(async key => [key, await one(key)] as const),
  )) as Record<string, Move>;
}
