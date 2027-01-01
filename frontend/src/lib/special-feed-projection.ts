import { homeRowsFromFinal } from './special-sit-final';

type VerifiedFeed = {
  last_updated?: string;
  events?: unknown[];
  final_events?: Parameters<typeof homeRowsFromFinal>[0];
};

/** The same verified, ordered rows as the existing dashboard. Do not copy raw
 * filings, unverified queue entries or audit details into small projections. */
export function compactSpecialFeed(view: string | null, feed: VerifiedFeed) {
  if (view === 'counts') {
    return { last_updated: feed.last_updated, event_count: Array.isArray(feed.events) ? feed.events.length : 0 };
  }
  if (view === 'home') {
    return {
      last_updated: feed.last_updated,
      home_rows: homeRowsFromFinal(Array.isArray(feed.final_events) ? feed.final_events : [], 500),
    };
  }
  return null;
}
