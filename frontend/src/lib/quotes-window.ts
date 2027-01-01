import { marketParts, phaseAt, lastCompletedSession } from './exchange-calendar';

/** A short-lived regular-session quote can never reuse an overnight copy.
 * Separating keys also isolates an in-flight close update at a phase boundary. */
export function quotesWindow(market: string, now: Date) {
  const m = market === 'india' ? 'IN' : 'US';
  const phase = phaseAt(m, now);
  const { date, minutes } = marketParts(m, now);
  const active = phase === 'regular' || phase === 'pre' || phase === 'post';
  const session = active ? date : lastCompletedSession(m, now);
  const settling = session === date && minutes < (m === 'IN' ? 22 * 60 : 21 * 60);
  const freshMs = active ? 90_000 : settling ? 600_000 : 7_200_000;
  return { key: m + ':' + session + ':' + phase, freshMs, maxStaleMs: active ? 20 * 60_000 : 12 * 3_600_000 };
}
