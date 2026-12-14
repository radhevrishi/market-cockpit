// zzz1371 — Home "Sell rule" line for one holding, said in plain words (pure).
// The rule reads COMPLETED sessions only; the owner looks at TODAY's price. So the line now says both:
// which line the rule watches for this stock and why (50-day only when far above the 200-day), where the
// last close was, and where today's price is — a stock back over its 50-day can still be under the
// 200-day line that the rule uses (SCHAEFFLER 14 Dec: ₹3,780 > 50-day ₹3,702, < 200-day ₹3,866).
// A TOUCHED level is a warning, never called a sell.
import type { ExitRead } from './exit-rule';

export interface ExitHomeLine { head: string; right: string; rightPct: number | null; sub: string; severity: 'sell' | 'warn' | 'info' }
type R = Pick<ExitRead, 'status' | 'ref' | 'refValue' | 'refPct' | 'level' | 'count' | 'exit' | 'touchedAt' | 'ema50' | 'ema200' | 'close' | 'at' | 'extThresholdPct' | 'extended' | 'young'> & { live?: number | null; liveAt?: string | null };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const p1 = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

export function exitHomeLine(r: R, money: (v: number | null | undefined) => string): ExitHomeLine {
  const lineName = r.ref === 'EMA50' ? '50-day' : '200-day';
  // zzz1379: one clean clause (was "Watches the not far enough above …", which read as broken English on Home)
  const th = r.extThresholdPct ?? 20;
  const why = r.young ? 'rule line is the 50-day (new listing)' : r.ref === 'EMA50' ? `rule line is the 50-day — the stock ran far above its 200-day (≥ ${th}%)` : `rule line is the 200-day — the stock is not far enough above it (under ${th}%) for the 50-day rule`;
  const dt = (d: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : String(d || ''); };
  const live = r.live != null && r.live > 0 && r.liveAt && r.at && r.liveAt > r.at ? r.live : null;
  const px = live ?? r.close;
  const vsLine = px != null && r.refValue ? ((px - r.refValue) / r.refValue) * 100 : r.refPct;
  const today = live != null && r.refValue
    ? ` Today ${money(live)}: ${live >= r.refValue ? `back above the ${lineName} line (${money(r.refValue)}) — counts only if it CLOSES there` : `still under the ${lineName} line (${money(r.refValue)})`}${r.ref === 'EMA200' && r.ema50 != null && live >= r.ema50 && live < r.refValue ? `, though above the 50-day (${money(r.ema50)}), which this stock's rule does not use` : ''}.`
    : '';
  const right = `${vsLine == null ? '—' : p1(vsLine)} vs ${lineName}${live != null ? ' (today)' : ''}`;
  if (r.status === 'EXIT') {
    return { head: 'SELL signal', severity: 'sell', right, rightPct: vsLine ?? null,
      sub: `Closed under ${money(r.exit?.level)} on ${dt(r.exit?.date)}. Sell unless it closes back above ${money(r.refValue)} (${lineName}).${today} ${cap(why)}.` };
  }
  if (r.status === 'TOUCHED') {
    const abovelevel = px != null && r.level ? ((px - r.level) / r.level) * 100 : null;
    return { head: 'warning — not a sell', severity: 'warn', right, rightPct: vsLine ?? null,
      sub: `Dipped under its sell level ${money(r.level)} on ${dt(r.touchedAt)} but closed above${abovelevel != null ? ` (now ${p1(abovelevel)} above it)` : ''}. Sell only on a daily close under ${money(r.level)}; the warning ends on a close back above the ${lineName} line ${money(r.refValue)}.${today} ${cap(why)}.` };
  }
  if (r.status === 'ARMED') {
    return { head: 'sell level set', severity: 'warn', right, rightPct: vsLine ?? null,
      sub: `3 closes under the ${lineName} line. A daily close under ${money(r.level)} is the sell.${today}` };
  }
  return { head: `${r.count} of 3 closes below`, severity: 'info', right, rightPct: vsLine ?? null,
    sub: `Below the ${lineName} line (${money(r.refValue)}) at the last close. Needs ${3 - r.count} more close${3 - r.count === 1 ? '' : 's'} below to set a sell level.${today}` };
}
