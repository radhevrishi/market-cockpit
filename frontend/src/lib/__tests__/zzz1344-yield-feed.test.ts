import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyConcallFiling, dedupeConcallFilings, dedupeConcallFilingsAsync, countConcalls, countConcallsAsync } from '../concall-feed';
import { packLarge, packLargeAsync, unpackLarge } from '../kv';
import type { FilingRecord } from '../nse-bse-feed';

function filing(i: number, subject: string, detail?: string, exchange: 'NSE' | 'BSE' = 'NSE'): FilingRecord {
  const f = {
    exchange, symbol: `SYM${i % 700}`, company_name: `Company ${i % 700} Ltd`, category: null, subcategory: null,
    filing_datetime: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00.000Z`, attachment_urls: [], source_url: '',
    subject, detail, content_hash: `${exchange}|${i}|${subject}|${detail || ''}`,
  } as unknown as FilingRecord;
  return f;
}

const SUBJECTS: Array<[string, string?]> = [
  ['Analysts/Institutional Investor Meet/Con. Call Updates', 'Transcript of the earnings call for Q2 FY27'],
  ['Analysts/Institutional Investor Meet/Con. Call Updates', 'Intimation of schedule of analyst call'],
  ['Investor Presentation'], ['Receipt of order worth Rs 120 crore'], ['Credit Rating'], ['Board meeting outcome'],
  ['Analysts/Institutional Investor Meet/Con. Call Updates', 'Link of audio recording of the earnings call'],
];

test('zzz1344 remembered classification gives the same answer, and a copy each time', () => {
  for (const [s, d] of SUBJECTS) {
    const a = classifyConcallFiling(s, d);
    const b = classifyConcallFiling(s, d);
    assert.deepEqual(a, b);
    assert.notEqual(a, b, 'a fresh object each call, so a caller cannot change the remembered one');
    (a as any).kind = 'CHANGED';
    assert.notEqual(classifyConcallFiling(s, d).kind, 'CHANGED');
  }
});

test('zzz1344 the yielding dedupe and counts match the plain ones', async () => {
  const rows: FilingRecord[] = [];
  for (let i = 0; i < 2_500; i++) { const [s, d] = SUBJECTS[i % SUBJECTS.length]; rows.push(filing(i, s, d, i % 3 === 0 ? 'BSE' : 'NSE')); }
  const plain = dedupeConcallFilings(rows);
  const yielded = await dedupeConcallFilingsAsync(rows);
  assert.deepEqual(yielded.map((f) => f.content_hash), plain.map((f) => f.content_hash));
  assert.deepEqual(await countConcallsAsync(plain), countConcalls(plain));
});

test('zzz1344 async packing gives a value the reader unpacks the same', async () => {
  const big = { rows: Array.from({ length: 5_000 }, (_, i) => ({ t: `T${i}`, v: i })) };
  const s = JSON.stringify(big);
  const p = await packLargeAsync(s);
  assert.deepEqual(unpackLarge(p), big);
  assert.deepEqual(unpackLarge(p), unpackLarge(packLarge(s)));
});

import { timingSnippets, timingEffectsOf, mergeExtractedEvents } from '../guidance-upgrades';

const OLD_TIMING = /[^.]{0,80}\b(?:pull(?:ed|ing)?[- ](?:forward|in(?:to)?)|pulled ahead|accelerated (?:from|out of) (?:the )?(?:fourth|third|second|first|next|following) quarter|timing of (?:orders|shipments|revenue)|milestone payments?|one[- ]time|one[- ]off|non[- ]recurring|upfront payment|catch[- ]up (?:orders|revenue))\b[^.]{0,80}/gi;

test('zzz1344 timing snippets equal the old pattern on many texts', () => {
  const words = ['revenue', 'one-time', 'one off', 'pulled forward', 'pulling in', 'pulled into', 'timing of orders', 'milestone payment', 'milestone payments',
    'catch-up revenue', 'upfront payment', 'non-recurring', 'accelerated from the fourth quarter', 'pulled ahead', 'the', 'guidance', 'raised', 'demand',
    'strong', 'a', 'quarter', 'x'.repeat(30), 'pulled', 'one', 'time', '.', '. ', ',', 'Milestone Payments', 'ONE-TIME'];
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 600; k++) {
    const len = 5 + rnd(120);
    const t = Array.from({ length: len }, () => words[rnd(words.length)]).join(rnd(2) ? ' ' : '');
    const old = [...t.matchAll(OLD_TIMING)].map((m) => m[0]);
    assert.deepEqual([...timingSnippets(t)], old, t);
  }
  assert.deepEqual(timingEffectsOf('Sales rose. Some orders were pulled forward from Q4 into Q3, a one-time effect. Margins held.'),
    ['Some orders were pulled forward from Q4 into Q3, a one-time effect']);
});

test('zzz1344 timing snippets are quick on a long document', () => {
  const t = ('word '.repeat(4000) + 'one-time gain here. ').repeat(20);
  const t0 = Date.now();
  const n = [...timingSnippets(t)].length;
  assert.equal(n, 20);
  assert.ok(Date.now() - t0 < 500, `took ${Date.now() - t0} ms`);
});

test('zzz1344 extracted events still replace the same company by ticker or name', () => {
  const ev = (id: string, ticker: string, company: string, d = '2026-11-10') => ({ guidance_event_id: id, market: 'IN', ticker, company, announcement_date: d }) as any;
  const base = [ev('a', 'ABC', 'Abc Industries Limited'), ev('b', '', 'Xyz Corp Ltd'), ev('c', 'QQQ', 'Other'), ev('d', 'ABC', 'Abc', '2026-10-01')];
  const r = mergeExtractedEvents(base, [ev('x1', 'abc', 'ABC Industries'), ev('x2', 'XYZ', 'XYZ Corporation')]);
  assert.deepEqual(r.replaced.sort(), ['a', 'b']);
  assert.deepEqual(r.events.map((e) => e.guidance_event_id), ['c', 'd', 'x1', 'x2']);
});
