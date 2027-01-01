import type { JobRow } from './job-words';

const feeds = [
  ['Home ideas', 'intelligence', 'both'],
  ['Portfolio review', 'book-watch-in', 'IN'],
  ['Portfolio review', 'book-watch-us', 'US'],
  ['Conviction Beats', 'refresh-bench', 'IN'],
  ['Conviction Beats', 'refresh-us-bench', 'US'],
  ['Earnings guidance', 'earnings-guidance-ingest', 'IN'],
  ['Business change', 'transformational-archive', 'both'],
  ['Industry signals', 'inflection-radar', 'both'],
  ['Multibagger Bets', 'bets-in', 'IN'],
  ['Multibagger Bets', 'bets-us', 'US'],
  ['Screeners and charts', 'build-screener-in', 'IN'],
  ['Screeners and charts', 'build-screener-us', 'US'],
  ['Rotation', 'rotation-engine-in', 'IN'],
  ['Rotation', 'rotation-engine-us', 'US'],
  ['Market news', 'refresh-news-feed', 'both'],
] as const;
type Read = Pick<JobRow, 'name' | 'running' | 'last' | 'ok' | 'next' | 'paused' | 'off'>;
export function decisionJobs(scope: 'IN' | 'US' | 'BOTH', jobs: readonly Read[]) {
  const byName = new Map(jobs.map((j) => [j.name, j]));
  return feeds
    .filter(([, , m]) => m === 'both' || scope === 'BOTH' || scope === m)
    .map(([label, id, m]) => {
      const j = byName.get(id);
      const last = j?.last && Number.isFinite(Date.parse(j.last)) ? j.last : null;
      const next = j?.next && Number.isFinite(Date.parse(j.next)) ? j.next : null;
      const state = !j
        ? 'Unavailable'
        : j.off || j.paused
          ? 'Paused'
          : j.running
            ? 'Running'
            : j.ok === false
              ? 'Last run failed'
              : last && j.ok
                ? 'Succeeded'
                : 'No confirmation';
      return {
        id,
        label: label + (m === 'both' ? '' : ' · ' + m),
        state,
        last,
        next: state === 'Paused' ? null : next,
      };
    });
}
