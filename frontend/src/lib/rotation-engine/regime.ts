// zzz1424 — the four-way market label: Risk-On / Selective / Choppy / Risk-Off. Six yes / no / unclear votes, all shown.
// It describes conditions. It is NOT a cash rule: every breadth-based cash rule tested on this site lost to simply holding.
import type { BenchRead, Breadth, LeaderHealth } from '../market-leadership/core';
import type { MarketState, Vote } from './types';

export const STATE_LABEL: Record<MarketState, string> = { RISK_ON: 'Risk-On', SELECTIVE: 'Selective', CHOPPY: 'Choppy', RISK_OFF: 'Risk-Off', UNKNOWN: 'Not enough data' };
const vote = (v: number | null | undefined, good: number, bad: number): Vote['v'] => (v == null || !Number.isFinite(v) ? null : good > bad ? (v >= good ? 1 : v <= bad ? -1 : 0) : (v <= good ? 1 : v >= bad ? -1 : 0));
const p = (v: number | null | undefined) => (v == null ? 'n/a' : `${v}%`);

export function marketState(b: BenchRead | null, br: Breadth | null, lh: LeaderHealth | null): { state: MarketState; label: string; why: string; votes: Vote[] } {
  const above200 = b?.vs200 == null ? null : b.vs200 > 0, above50 = b?.vs50 == null ? null : b.vs50 > 0;
  const trend: Vote['v'] = above200 == null || above50 == null ? null : above200 && above50 ? 1 : above200 ? 0 : -1;
  const enough = !!br && br.n >= 100;
  const votes: Vote[] = [
    { label: 'Index trend', value: trend == null ? 'n/a' : `${b!.name} ${above50 ? 'above' : 'below'} its 50-day, ${above200 ? 'above' : 'below'} its 200-day`, v: trend },
    { label: 'Stocks above 50-day', value: enough ? p(br!.a50) : 'n/a', v: enough ? vote(br!.a50, 55, 40) : null },
    { label: 'Stocks above 200-day', value: enough ? p(br!.a200) : 'n/a', v: enough ? vote(br!.a200, 50, 38) : null },
    { label: 'New highs against lows', value: enough && br!.nlKnown ? `${br!.nh} against ${br!.nl}` : 'n/a', v: enough && br!.nlKnown && br!.nh + br!.nl >= 10 ? vote(br!.nh / Math.max(1, br!.nl), 1.5, 0.67) : null },
    { label: 'Large leaders healthy', value: lh && lh.n >= 10 ? `${lh.healthy} of ${lh.n}` : 'n/a', v: lh && lh.n >= 10 ? vote(lh.healthyPct, 45, 25) : null },
    { label: 'Selling days (25 sessions)', value: b?.dist.volumeOk ? String(b.dist.count) : 'n/a', v: b?.dist.volumeOk ? vote(b.dist.count, 3, 6) : null },
  ];
  const known = votes.filter((x) => x.v != null), sum = known.reduce((a, x) => a + (x.v as number), 0);
  const bad = known.filter((x) => x.v === -1).map((x) => x.label.toLowerCase()), good = known.filter((x) => x.v === 1).map((x) => x.label.toLowerCase());
  if (trend == null || known.length < 4) return { state: 'UNKNOWN', label: STATE_LABEL.UNKNOWN, why: 'Too few of the six checks could be read.', votes };
  let state: MarketState;
  if (trend === -1 && sum < 0) state = 'RISK_OFF';
  else if (trend === 1 && sum >= 3 && votes[1].v !== -1 && votes[2].v !== -1) state = 'RISK_ON';
  else if (trend >= 0 && sum >= -2) state = 'SELECTIVE';
  else state = 'CHOPPY';
  const say = (a: string[]) => (a.length ? a.join(', ') : 'none');
  const why = state === 'RISK_ON' ? `The index trend and most stocks agree (${good.length} of ${known.length} checks positive).`
    : state === 'RISK_OFF' ? `The index is under its 200-day line and the market agrees (negative: ${say(bad)}).`
    : state === 'SELECTIVE' ? `The index holds up, but not every check agrees (negative: ${say(bad)}). Gains sit in fewer groups.`
    : `The checks point in different directions (negative: ${say(bad)}; positive: ${say(good)}).`;
  return { state, label: STATE_LABEL[state], why, votes };
}
