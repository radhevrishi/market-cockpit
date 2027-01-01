import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactSpecialFeed } from '../special-feed-projection';
import { homeRowsFromFinal } from '../special-sit-final';

test('compact views retain feed timestamp, verified ordering and caps without raw documents', () => {
  const final_events = Array.from({ length: 510 }, (_, i) => ({
    event_id: String(i),
    final: {
      issuer: { state: 'RESOLVED', ticker: 'T' + i },
      event_date: '2026-10-12',
    },
  })) as unknown as Parameters<typeof homeRowsFromFinal>[0];
  const feed = {
    last_updated: '2026-12-31',
    events: [{ event_id: 'unverified', text: 'x'.repeat(1_200_000) }],
    final_events,
  };
  assert.equal(compactSpecialFeed(null, feed), null);
  assert.equal(compactSpecialFeed('unknown', feed), null);
  assert.deepEqual(compactSpecialFeed('counts', feed), {
    last_updated: feed.last_updated,
    event_count: 1,
  });
  const home = compactSpecialFeed('home', feed);
  assert.deepEqual(home, {
    last_updated: feed.last_updated,
    home_rows: homeRowsFromFinal(final_events, 500),
  });
  assert.deepEqual(home?.home_rows?.slice(0, 12), homeRowsFromFinal(final_events, 12));
  assert.ok(JSON.stringify(home).length < JSON.stringify(feed).length / 8);
  assert.deepEqual(compactSpecialFeed('home', { events: feed.events })?.home_rows, []);
});
