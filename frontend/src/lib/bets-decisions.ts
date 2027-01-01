import type { Bet, BetMarket } from './bets';
import { QUESTIONS, glanceOf, missing, waitFor } from './bets';
import { lane } from './decision-review';
import { briefPct, compactText } from './research-decisions';
import { entryRange } from './bets-risk';
export function betFocus(b: Bet, m: BetMarket) {
  const group = lane(b, m);
  const g = glanceOf(b, m);
  const issues = missing(b);
  const label = {
    ready: 'Rules met',
    signal: 'Signal with gaps',
    near: 'Watch setup',
    quality: 'Wait for entry',
    study: 'Find evidence',
    reset: 'Wait for reset',
    avoid: 'Fails checks',
  }[group];
  const risk = group === 'avoid' || group === 'reset' || g.state === 'wide';
  const e = b.ch?.entry;
  const range = entryRange(e ?? null);
  const px = (v: number) => (m === 'IN' ? '₹' : '$') + v.toFixed(2);
  const next =
    group === 'avoid'
      ? 'Failed · ' +
        b.qs
          .filter((q) => q.s === 'no')
          .map((q) => QUESTIONS.find((z) => z.id === q.id)?.short ?? q.id)
          .join(', ')
      : group === 'ready' && range && e
        ? 'Trigger ' + px(e.trigger) + ' · cap ' + px(range.to) + ' · stop ' + px(e.stop)
        : !risk && b.co !== 'pass' && issues.length
          ? 'Open checks · ' + issues.slice(0, 3).join(', ')
          : waitFor(b) || g.word;
  return {
    name: b.t + ' · ' + b.yes + '/10 yes',
    label,
    risk,
    numbers:
      'Sales YoY ' + briefPct(b.fig.sales) + ' · EPS ' + (b.fig.low ? 'low base' : briefPct(b.fig.eps)),
    check: compactText(next),
  };
}
