// zzz1371 — Home "Sell rule" line for one holding, said in plain words (pure).
// The rule reads COMPLETED sessions only; the owner looks at TODAY's price. So the line now says both:
// which line the rule watches for this stock and why (50-day only when far above the 200-day), where the
// last close was, and where today's price is — a stock back over its 50-day can still be under the
// 200-day line that the rule uses (SCHAEFFLER 14 Dec: ₹3,780 > 50-day ₹3,702, < 200-day ₹3,866).
// A TOUCHED level is a warning, never called a sell.
import type { ExitRead } from './exit-rule';

export interface ExitHomeLine { head: string; right: string; rightPct: number | null; sub: string; severity: 'sell' | 'warn' | 'info' }
type R = Pick<ExitRead, 'status' | 'ref' | 'refValue' | 'refPct' | 'level' | 'count' | 'exit' | 'touchedAt' | 'ema50' | 'ema200' | 'close' | 'at' | 'extThresholdPct' | 'extended' | 'young'> & { live?: number | null; liveAt?: string | null };

const p1 = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

export function exitHomeLine(r: R, money: (v: number | null | undefined) => string): ExitHomeLine {
  const lineName = r.ref === 'EMA50' ? '50-day' : '200-day';
  const why = r.young ? 'new listing, so the 50-day line' : r.ref === 'EMA50' ? `far above its 200-day (≥ ${r.extThresholdPct ?? 20}%), so the 50-day line` : `not far enough above its 200-day for the 50-day rule, so the 200-day line`;
  const live = r.live != null && r.live > 0 && r.liveAt && r.at && r.liveAt > r.at ? r.live : null;
  const px = live ?? r.close;
  const vsLine = px != null && r.refValue ? ((px - r.refValue) / r.refValue) * 100 : r.refPct;
  const today = live != null && r.refValue
    ? ` Today ${money(live)}: ${live >= r.refValue ? `back above the ${lineName} line (${money(r.refValue)}) — counts only if it CLOSES there` : `still under the ${lineName} line (${money(r.refValue)})`}${r.ref === 'EMA200' && r.ema50 != null && live >= r.ema50 && live < r.refValue ? `, though above the 50-day (${money(r.ema50)}), which this stock's rule does not use` : ''}.`
    : '';
  const right = `${vsLine == null ? '—' : p1(vsLine)} vs ${lineName}${live != null ? ' (today)' : ''}`;
  if (r.status === 'EXIT') {
    return { head: 'SELL signal', severity: 'sell', right, rightPct: vsLine ?? null,
      sub: `Closed under ${money(r.exit?.level)} on ${r.exit?.date}. Watches the ${why}. Sell unless it closes back above ${money(r.refValue)}.${today}` };
  }
  if (r.status === 'TOUCHED') {
    const abovelevel = px != null && r.level ? ((px - r.level) / r.level) * 100 : null;
    return { head: 'warning — not a sell', severity: 'warn', right, rightPct: vsLine ?? null,
      sub: `Dipped under its sell level ${money(r.level)} on ${r.touchedAt} but closed above${abovelevel != null ? ` (now ${p1(abovelevel)} above it)` : ''}. Sell only on a daily close under ${money(r.level)}; the warning ends on a close back above the ${lineName} line ${money(r.refValue)}. Watches the ${why}.${today}` };
  }
  if (r.status === 'ARMED') {
    return { head: 'sell level set', severity: 'warn', right, rightPct: vsLine ?? null,
      sub: `3 closes under the ${lineName} line. A daily close under ${money(r.level)} is the sell.${today}` };
  }
  return { head: `${r.count} of 3 closes below`, severity: 'info', right, rightPct: vsLine ?? null,
    sub: `Below the ${lineName} line (${money(r.refValue)}) at the last close. Needs ${3 - r.count} more close${3 - r.count === 1 ? '' : 's'} below to set a sell level.${today}` };
}
