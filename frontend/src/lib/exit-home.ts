// zzz1371 — Home "Sell rule" line for one holding, said in plain words (pure).
// The rule reads COMPLETED sessions only; the owner looks at TODAY's price. So the line now says both:
// which line the rule watches for this stock and why (50-day only when far above the 200-day), where the
// last close was, and where today's price is — a stock back over its 50-day can still be under the
// 200-day line that the rule uses (SCHAEFFLER 14 Dec: ₹3,780 > 50-day ₹3,702, < 200-day ₹3,866).
// A TOUCHED level is a warning, never called a sell.
import type { ExitRead } from './exit-rule';

export interface ExitHomeLine { head: string; right: string; rightPct: number | null; sub: string; why: string; whyNotable: boolean; severity: 'sell' | 'warn' | 'info' }
type R = Pick<ExitRead, 'status' | 'ref' | 'refValue' | 'refPct' | 'level' | 'count' | 'exit' | 'touchedAt' | 'ema50' | 'ema200' | 'close' | 'at' | 'extThresholdPct' | 'extended' | 'young'> & { live?: number | null; liveAt?: string | null };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const p1 = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

/** zzz1386 — Home wording, short: `sub` = what happened and what to do, in short "·" pieces; `why` = which line the rule
 *  uses for this stock and why (shown smaller under it). Rule logic unchanged. */
export function exitHomeLine(r: R, money: (v: number | null | undefined) => string): ExitHomeLine {
  const lineName = r.ref === 'EMA50' ? '50-day' : '200-day';
  const th = Math.round(r.extThresholdPct ?? 20);
  const dt = (d: string | null | undefined) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : String(d || ''); };
  const live = r.live != null && r.live > 0 && r.liveAt && r.at && r.liveAt > r.at ? r.live : null;
  const px = live ?? r.close;
  const vsLine = px != null && r.refValue ? ((px - r.refValue) / r.refValue) * 100 : r.refPct;
  const above50only = r.ref === 'EMA200' && r.ema50 != null && px != null && px >= r.ema50 && r.refValue != null && px < r.refValue;
  const whyBase = r.young ? 'Rule line: the 50-day (new listing).'
    : r.ref === 'EMA50' ? `Rule line: the 50-day — the stock ran ${th}%+ above its 200-day.`
    : `Rule line: the 200-day — the stock is less than ${th}% above it, so the 50-day rule does not apply.`;
  const why = `${whyBase}${above50only ? ` Being above the 50-day (${money(r.ema50)}) does not count for this stock.` : ''}`;
  const todayBit = live != null && r.refValue
    ? (live >= r.refValue ? `today ${money(live)}, back above — counts only on a close` : `today ${money(live)}`)
    : '';
  // the usual case (200-day line) is said once in the card note; only the unusual ones are printed on the row
  const whyNotable = r.ref === 'EMA50' || !!r.young || above50only;
  const join = (...xs: string[]) => xs.filter(Boolean).join(' · ');
  const right = `${vsLine == null ? '—' : p1(vsLine)} vs ${lineName}${live != null ? ' (today)' : ''}`;
  if (r.status === 'EXIT') {
    return { head: 'SELL signal', severity: 'sell', right, rightPct: vsLine ?? null, why, whyNotable,
      sub: join(`Closed under ${money(r.exit?.level)} on ${dt(r.exit?.date)}`, `cancels on a close above ${money(r.refValue)} (${lineName})`, todayBit) };
  }
  if (r.status === 'TOUCHED') {
    const abovelevel = px != null && r.level ? ((px - r.level) / r.level) * 100 : null;
    return { head: 'warning — not a sell', severity: 'warn', right, rightPct: vsLine ?? null, why, whyNotable,
      sub: join(`Dipped under ${money(r.level)} on ${dt(r.touchedAt)} but closed above${abovelevel != null ? (abovelevel < 0 ? ` (now ${Math.abs(abovelevel).toFixed(1)}% under it)` : ` (now ${p1(abovelevel)} above it)`) : ''}`,
        `sell only on a close under ${money(r.level)}`, `clears on a close above ${money(r.refValue)} (${lineName})`, todayBit) };
  }
  if (r.status === 'ARMED') {
    return { head: 'sell level set', severity: 'warn', right, rightPct: vsLine ?? null, why, whyNotable,
      sub: join(`3 closes under the ${lineName}`, `a close under ${money(r.level)} is the sell`, todayBit) };
  }
  const left = 3 - r.count;
  return { head: `${r.count} of 3 closes below`, severity: 'info', right, rightPct: vsLine ?? null, why, whyNotable,
    sub: join(`Last close under the ${lineName} (${money(r.refValue)})`, `${left} more close${left === 1 ? '' : 's'} below sets a sell level`, todayBit) };
}
