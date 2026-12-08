// zzz1343 — NSE ignores the asked dates and sends its latest list; that list is reused for 3 minutes for any window,
// but only after an answer proved the dates were ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchNSEAnnouncements, _nseLatestReset } from '../nse-bse-feed';

const row = (sym: string, d: string) => ({ symbol: sym, sm_name: `${sym} Ltd`, desc: 'Updates', an_dt: d, attchmntFile: '', attchmntText: `${sym} update` });

async function withFetch(rows: any[], fn: (calls: () => number) => Promise<void>) {
  const real = globalThis.fetch; let n = 0;
  (globalThis as any).fetch = async (url: string) => {
    const u = String(url);
    if (u.includes('/api/corporate-announcements')) { n++; return new Response(JSON.stringify(rows), { status: 200 }); }
    return new Response('nope', { status: 404 });
  };
  _nseLatestReset();
  try { await fn(() => n); } finally { (globalThis as any).fetch = real; _nseLatestReset(); }
}

test('dates ignored by NSE: a second window reuses the list instead of downloading again', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(`S${i}`, '05-Dec-2026 10:00:00'));
  await withFetch(rows, async (calls) => {
    const a = await fetchNSEAnnouncements({ fromIso: '2026-11-01', toIso: '2026-11-02' });
    const b = await fetchNSEAnnouncements({ fromIso: '2026-11-03', toIso: '2026-11-04' });
    assert.equal(calls(), 1);
    assert.equal(a.filings.length, b.filings.length);
  });
});

test('dates honoured: every window still downloads', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(`S${i}`, '01-Nov-2026 10:00:00'));
  await withFetch(rows, async (calls) => {
    await fetchNSEAnnouncements({ fromIso: '2026-11-01', toIso: '2026-11-02' });
    await fetchNSEAnnouncements({ fromIso: '2026-10-31', toIso: '2026-11-01' });
    assert.equal(calls(), 2);
  });
});
