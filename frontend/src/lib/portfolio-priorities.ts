import { readOf, type HoldingRead, type HealthRow } from './portfolio-health';
import { isCashFund } from './tradebook/core';

/** A single position contributes to one bucket only. Sell checks use the
 * completed close. Current values describe exposure, never a forecast loss. */
export function lineExposure(rows: readonly HealthRow[], reads: ReadonlyMap<string, HoldingRead>) {
  const blank = () => ({ amount: 0, priced: 0, symbols: [] as string[] });
  const groups = { signals: blank(), under: blank(), near: blank(), clear: blank(), unknown: blank() };
  const byValue = [...rows]
    .filter((r) => !isCashFund(r.symbol))
    .sort((a, b) => b.currentValue - a.currentValue);
  for (const r of byValue) {
    const x = readOf(reads, r.symbol)?.exit;
    const group =
      x?.status === 'EXIT'
        ? groups.signals
        : x?.vsLinePct == null || !Number.isFinite(x.vsLinePct)
          ? groups.unknown
          : x.vsLinePct < 0
            ? groups.under
            : x.vsLinePct <= 3
              ? groups.near
              : groups.clear;
    group.symbols.push(r.symbol);
    if (r.cmp > 0 && Number.isFinite(r.currentValue) && r.currentValue > 0) {
      group.amount += r.currentValue;
      group.priced++;
    }
  }
  return groups;
}
