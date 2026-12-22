// zzz1429 — the verified raises, cuts and repeats of the Raise board, added to a company's guidance history. Until now the track record read
// only the growth-guidance ledger (7 raises in all), so nearly every company showed "New". One entry per date; a ledger date within 5 days wins. Pure.
import type { TrackEntry } from '../gu-track-record';
import type { GbRecord } from './types';

export function withBoard(led: Record<string, TrackEntry[]>, own: readonly GbRecord[], since: string): Record<string, TrackEntry[]> {
  const out: Record<string, TrackEntry[]> = { ...led };
  for (const r of own) {
    const revision = r.k === 'RAISE' ? 'RAISED' : r.k === 'CUT' ? 'LOWERED' : r.k === 'REAFFIRM' ? 'MAINTAINED' : null;
    if (!revision || r.d < since || (out[r.t] || []).some((e) => e.revision === revision && Math.abs(Date.parse(e.date) - Date.parse(r.d)) <= 5 * 86_400_000)) continue;
    out[r.t] = [...(out[r.t] || []), { date: r.d, metric: 'STATEMENT', period: r.ch[0]?.per ?? '', low: null, high: null, revision }];
  }
  return out;
}
