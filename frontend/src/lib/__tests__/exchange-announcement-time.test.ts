import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exchangeTimestamp, nseRowToFiling, bseRowToFiling } from '../nse-bse-feed';
test('NSE and BSE timestamps without an offset are India time even on a UTC server', () => {
  const n = nseRowToFiling({ symbol: 'ABC', desc: 'Order', an_dt: '01-Jan-2027 13:18:27' });
  assert.equal(n?.filing_datetime, '2027-01-01T13:18:27+05:30');
  assert.equal(new Date(n!.filing_datetime).toISOString(), '2027-01-01T07:48:27.000Z');
  const b = bseRowToFiling({ SCRIP_CD: '123456', NEWSSUB: 'Order', NEWS_DT: '2026-12-31T00:10:00.000' });
  assert.equal(b?.filing_datetime.slice(0, 10), '2026-12-31');
  assert.equal(new Date(b!.filing_datetime).toISOString(), '2026-12-30T18:40:00.000Z');
  assert.equal(
    exchangeTimestamp('27-May-2026 00:52:00', '2026-05-27T00:52:00Z'),
    '2026-05-27T00:52:00+05:30',
  );
});
test('absolute time is never offset twice', () => {
  for (const t of ['2026-05-27T00:52:00Z', '2026-05-27T06:22:00+05:30']) {
    assert.equal(
      new Date(nseRowToFiling({ symbol: 'ABC', desc: 'Order', an_dt: t })!.filing_datetime).toISOString(),
      '2026-05-27T00:52:00.000Z',
    );
  }
});
