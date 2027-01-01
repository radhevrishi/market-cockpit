import type { EntryAnswer, EntryPlan } from './entry-timing-server';
import { lastCompletedSession, marketDate } from './exchange-calendar';
import { STEP } from './entry-timing';

const positive = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const validDate = (x: unknown): x is string => typeof x === 'string' && Number.isFinite(Date.parse(x));

export function readEntryAnswer(
  payload: { ok?: boolean; market?: string; rows?: EntryAnswer[] },
  market: 'IN' | 'US',
  ticker: string,
) {
  if (payload?.market !== market || !payload.ok || !Array.isArray(payload.rows)) return;
  const row = payload.rows.find((x) => x?.t === ticker.trim().toUpperCase());
  if (!row) return;
  const p = row.plan;
  if (p === null) return typeof row.why === 'string' ? row : undefined;
  if (
    !p ||
    p.t !== row.t ||
    p.market !== market ||
    !p.path ||
    !p.words ||
    !validDate(p.date) ||
    !validDate(p.levels?.d) ||
    !Object.prototype.hasOwnProperty.call(STEP, p.step) ||
    typeof p.head !== 'string' ||
    typeof p.label !== 'string'
  )
    return;
  const l = p.levels;
  if (
    ![p.px, l.atr, l.first, l.pull, l.high, l.b, l.floor].every(positive) ||
    l.pull <= l.floor ||
    l.pull > l.first ||
    l.high < l.first
  )
    return;
  return row;
}

// A hypothetical payoff at two units of risk, never an earnings or price forecast.
export function entryScenario(p: EntryPlan, now = new Date()) {
  const { pull: entry, floor: stop } = p.levels;
  const stamp = validDate(p.pxOn)
    ? p.pxOn.length === 10
      ? p.pxOn
      : marketDate(p.market, new Date(p.pxOn))
    : null;
  const stale = !stamp || stamp < lastCompletedSession(p.market, now) || stamp > marketDate(p.market, now);
  const active = !stale && p.open && !p.down && p.left != null && p.px > stop;
  const risk = Math.round((entry - stop) * 100) / 100;
  if (!positive(entry) || !positive(stop) || !positive(risk)) return null;
  return {
    entry,
    stop,
    risk,
    stamp,
    stale,
    active,
    riskPct: Number(((100 * risk) / entry).toFixed(2)),
    target: Math.round((entry + 2 * risk) * 100) / 100,
  };
}

// Refreshing the screener does not advance a suspended stock's price date.
export function entryPrice(
  market: 'IN' | 'US',
  quote: { px?: number | null; pxAt?: string; pxConflict?: 1 } | undefined,
  builtAt: string | undefined,
  last: { d: string; c: number },
  today: string,
) {
  const fallback = { px: last.c, pxOn: last.d };
  if (quote?.pxConflict || !positive(quote?.px) || !positive(last.c)) return fallback;
  const d =
    quote.pxAt ?? (market === 'US' && validDate(builtAt) ? marketDate(market, new Date(builtAt)) : null);
  if (
    !validDate(d) ||
    new Date(d).toISOString().slice(0, 10) !== d ||
    d < last.d ||
    d > today ||
    Math.abs(quote.px / last.c - 1) >= 0.35
  )
    return fallback;
  return { px: quote.px, pxOn: d };
}
