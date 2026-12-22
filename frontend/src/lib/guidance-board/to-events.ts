// zzz1430 — the board's raises and cuts of 120 days in the shape the Focus list reads. Focus used the raises of the chosen window only (7 days by
// default: 2 names) and an older, looser reading of them; now both views stand on the board's checked record. Pure.
import type { GuidanceEvent } from '../guidance-upgrades-types';
import { moved } from './normalise';
import type { GbChange, GbRow } from './types';

const point = (v: [number, number], c: GbChange) => ({ low: v[0], high: v[1], midpoint: (v[0] + v[1]) / 2, unit: c.pct ? '%' : c.u, currency: c.pct ? undefined : c.cur, isGrowthRate: c.pct, period: c.per, periodKind: null, periodYears: null, raw: '' });
const PART = /same[- ](?:store|property|restaurant|shop|center|centre)|comparable[- ](?:store|restaurant|sales)|like[- ]for[- ]like|\bcomps?\b|\brental\b|\bsegment\b|\bdivision\b/i;
export function boardEvent(r: GbRow): GuidanceEvent {
  const part = PART.test((r.text ?? []).join(' '));
  return {
    guidance_event_id: r.id, market: r.m, ticker: r.t, company: r.n, announcement_date: r.d, verification: 'VERIFIED', taxonomy: r.k === 'RAISE' ? 'formal_upgrade' : 'downgrade',
    changes: r.ch.map((c) => ({ metric: c.m, before: c.b ? point(c.b, c) : null, after: point(c.a, c), direction: !moved(c) ? 'FLAT' : c.d! > 0 ? 'UP' : 'DOWN', percentageChange: c.pct ? null : c.d, percentagePointChange: c.pct ? c.d : null, part: c.pct && part })),
  } as unknown as GuidanceEvent;
}
/** The raises still in force and the cuts not followed by a raise, plus the window's own events the board has not read yet. */
export function focusEvents(rows: readonly GbRow[], window: readonly GuidanceEvent[]): GuidanceEvent[] {
  if (!rows.length) return [...window];
  const ids = new Set(rows.map((r) => r.id)), day = new Set(rows.map((r) => `${r.m}:${r.t}:${r.d}`)), raise = new Map<string, string>();
  for (const r of rows) if (r.k === 'RAISE') { const k = `${r.m}:${r.t}`; if (!(raise.get(k)! >= r.d)) raise.set(k, r.d); }
  const board = rows.filter((r) => (r.k === 'RAISE' ? !r.newer : r.k === 'CUT' && !(raise.get(`${r.m}:${r.t}`)! > r.d))).map(boardEvent);
  return [...board, ...window.filter((e) => !ids.has(e.guidance_event_id) && !day.has(`${e.market}:${String(e.ticker || '').toUpperCase()}:${e.announcement_date.slice(0, 10)}`))];
}
