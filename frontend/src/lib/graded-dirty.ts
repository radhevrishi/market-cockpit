// zzz1455 — which graded days were written since the results book last looked. lib/kv.ts notes every write of a graded day here (one
// line, no import of the book), so a day graded a minute ago reaches the lists on the next pass instead of the next morning.
const G = globalThis as any;
const set: Set<string> = G.__MC_GRADED_DIRTY__ || (G.__MC_GRADED_DIRTY__ = new Set<string>());
const RE = /^(us-graded|graded):[^:]+:(\d{4}-\d{2}-\d{2})(\|1)?$/;
/** Called on every key-value write: only graded days are noted. */
export function noteGradedWrite(key: string): void {
  if (!key.startsWith('graded:') && !key.startsWith('us-graded:')) return;
  const m = RE.exec(key);
  if (m) set.add(`${m[1] === 'graded' ? 'IN' : 'US'}:${m[2]}`);
}
/** Days of one market written since the last call (and forgets them). */
export function takeGradedWrites(market: 'IN' | 'US'): string[] {
  const out: string[] = [];
  for (const k of set) if (k.startsWith(market)) { out.push(k.slice(3)); set.delete(k); }
  return out;
}
/** A day that could not be read goes back on the list. */
export function putBackGradedWrites(market: 'IN' | 'US', days: readonly string[]): void { for (const d of days) set.add(`${market}:${d}`); }
