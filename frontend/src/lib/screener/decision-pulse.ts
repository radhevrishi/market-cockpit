import { ipoCrossScan } from './ipo-cross';
import type { ScreenRow, ScreenMarket } from './types';

/** Same completed-session rule as the Command Center. Snapshot prices can be
 * intraday and must never stand in for the close that went into the EMA. */
export function decisionPulse(
  rows: readonly ScreenRow[],
  market: ScreenMarket,
  builtAt: string | null,
  now = new Date(),
) {
  const scan = ipoCrossScan(rows, market, now);
  let observed = 0,
    above = 0;
  const groups = new Map<string, { name: string; above: number; observed: number }>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.t || seen.has(r.t)) continue;
    seen.add(r.t);
    if (
      r.pxConflict ||
      r.scan?.asOf !== scan.session ||
      r.scan.session === 'provisional' ||
      !['ready', 'no-pattern'].includes(r.scan.st)
    )
      continue;
    const price = r.scanPx,
      ema = r.ema200;
    if (
      price == null ||
      ema == null ||
      !Number.isFinite(price) ||
      !Number.isFinite(ema) ||
      price <= 0 ||
      ema <= 0
    )
      continue;
    const up = Number(price > ema);
    observed++;
    above += up;
    const name = (market === 'IN' ? r.tvSec || r.sec : r.sec)?.trim();
    if (!name || /^(—|-|unknown|n\/a|other)$/i.test(name)) continue;
    const g = groups.get(name) ?? { name, above: 0, observed: 0 };
    g.observed++;
    g.above += up;
    groups.set(name, g);
  }
  const sectors = [...groups.values()]
    .filter((g) => g.observed >= 10)
    .sort(
      (a, b) =>
        b.above / b.observed - a.above / a.observed ||
        b.observed - a.observed ||
        a.name.localeCompare(b.name),
    );
  const latest = scan.matched[0];
  return {
    market,
    builtAt,
    session: scan.session,
    from: scan.from,
    total: scan.total,
    checked: scan.checked,
    active: scan.matched.length,
    // Use the scanner's verified transition day, never a quote timestamp.
    // These are independent of stage and EMA availability.
    sessionReclaims: scan.matched.filter(hit => hit.day === scan.session).map(
      ({t, day, close, vwap, pct, previous, previousClose, previousVwap, anchor, source}) =>
        ({t, day, close, vwap, pct, previous, previousClose, previousVwap, anchor, source}),
    ),
    latest: latest ? { ticker: latest.t, day: latest.day, pct: latest.pct } : null,
    observed,
    above,
    leading: sectors[0] ?? null,
    sectorCount: sectors.length,
  };
}
export type DecisionPulse = ReturnType<typeof decisionPulse>;
