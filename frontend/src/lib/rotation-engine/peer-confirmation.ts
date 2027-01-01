import { MIN_GROUP } from './config';
import type { RotationPayload, StockRow } from './types';
import { isNum } from './score';

export const peerLabels = {
  backed: 'Broad support', solo: 'Isolated moves', fading: 'Fading leaders',
  conflict: 'Conflicts', other: 'Other', missing: 'Limited data',
} as const;
export type PeerMode = keyof typeof peerLabels;
export interface PeerEvidence {
  stock: StockRow;
  mode: PeerMode;
  peers: number;
  measured: number;
  ahead: number;
  strengthening: number;
  spread: number | null;
  reason: string;
}

type Cohort = { n: number; sorted: StockRow[]; ahead: number; strengthening: number };
const measurable = (s: StockRow) => isNum(s.x1) && isNum(s.rs) && isNum(s.rs1) && isNum(s.rs4);
const ahead = (s: StockRow) => s.x1! > 0;
const strengthening = (s: StockRow) => s.rs! > s.rs1! && s.rs1! > s.rs4!;

/** The comparison group always spans the full liquid industry on one session.
 * A screen or watchlist limits the names to review, never the peers used to judge them.
 * Sort once for a leave-one-out median in constant time per name. */
export function peerEvidence(p: RotationPayload): Map<string, PeerEvidence> {
  const groups = new Map<string, Cohort>();
  const out = new Map<string, PeerEvidence>();
  if (!p.session || p.indexClose !== p.session) return out;
  const seen = new Set<string>();
  for (const s of p.stocks) {
    if (!s.ind || s.priceDate !== p.session || seen.has(s.t)) continue;
    seen.add(s.t);
    const g = groups.get(s.ind) ?? { n: 0, sorted: [], ahead: 0, strengthening: 0 } as Cohort;
    g.n++;
    if (measurable(s)) {
      g.sorted.push(s);
      if (ahead(s)) g.ahead++;
      if (strengthening(s)) g.strengthening++;
    }
    groups.set(s.ind, g);
  }
  for (const g of groups.values()) {
    g.sorted.sort((a,b) => a.x1! - b.x1! || a.t.localeCompare(b.t));
    g.sorted.forEach((s, i) => {
      const measured = g.sorted.length - 1, peers = g.n - 1;
      const at = (k: number) => g.sorted[k < i ? k : k + 1].x1!;
      const mid = Math.floor(measured / 2);
      const enough = measured >= MIN_GROUP - 1 && measured * 2 >= peers;
      const spread = enough ? s.x1! - (measured % 2 ? at(mid) : (at(mid - 1) + at(mid)) / 2) : null;
      const beats = g.ahead - Number(ahead(s)), rising = g.strengthening - Number(strengthening(s));
      const leading = spread != null && spread > 0 && ahead(s) && strengthening(s);
      const conflict = s.fl?.includes('danger') ? 'Check the forensic warning'
        : s.fl?.includes('circuit') ? 'Check liquidity at the price limit'
        : isNum(s.v50) && s.v50 <= 0 ? 'Wait for a move above the 50-day SMA'
        : isNum(s.udv) && s.udv <= 1 ? 'Up volume does not exceed down volume'
        : isNum(s.rev) && s.rev < 0 ? 'Check falling quarterly sales'
        : isNum(s.eps) && s.eps < 0 ? 'Check falling quarterly EPS' : null;
      let mode: PeerMode = 'other', reason = 'Compare the next close with the peer median';
      if (isNum(s.x3) && s.x3 > 0 && s.x1! < 0 && s.rs! < s.rs1!) {
        mode = 'fading'; reason = '3M lead, 1M lag and falling RS. Review the loss of momentum';
      } else if (ahead(s) && conflict) {
        mode = 'conflict'; reason = conflict;
      } else if (spread == null) {
        mode = 'missing'; reason = 'Too few peers with matching returns and ranks';
      } else if (leading && beats * 2 <= measured) {
        mode = 'solo'; reason = 'Check for a company-specific catalyst before assuming industry support';
      } else if (leading && (!isNum(s.v50) || !isNum(s.udv))) {
        mode = 'missing'; reason = 'Missing volume or trend evidence';
      } else if (leading) {
        mode = 'backed'; reason = rising * 2 > measured ? 'Peer ranks also rising. Check the breakout level' : 'Peers beat the index but rank gains are uneven. Monitor breadth';
      }
      out.set(s.t, { stock: s, peers, measured, ahead: beats, strengthening: rising, spread, mode, reason });
    });
  }
  return out;
}

export function orderEvidence(a: PeerEvidence, b: PeerEvidence) {
  // Largest rank moves first within each review group. This is a queue, not expected return.
  return Math.abs(b.stock.rs! - b.stock.rs4!) - Math.abs(a.stock.rs! - a.stock.rs4!)
    || a.stock.t.localeCompare(b.stock.t);
}
