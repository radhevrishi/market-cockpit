// zzz1329 — Command Center events: classification, reaction session, summary, unexplained moves, next results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyNse, classifySec, reactionOf, summarize, unexplainedMoves, nextResults, futureDateIn, nseTimeToIso, dedupeFeed, barDate, type FeedEvent, type RxBar } from '../command-center/event-feed';

test('NSE classification: results, meeting notice, orders, ratings, deals, insiders, management, noise', () => {
  assert.equal(classifyNse('Outcome of Board Meeting', 'approved the unaudited financial results for the quarter ended September 30, 2026').kind, 'RESULTS');
  assert.equal(classifyNse('Financial Result Updates', '').kind, 'RESULTS');
  const meet = classifyNse('Board Meeting Intimation', 'to consider and approve the financial results for the quarter on 12-02-2027');
  assert.equal(meet.kind, 'MEETING');
  const o = classifyNse('Bagging/Receiving of orders/contracts', 'received LoA worth Rs 450 crore from NTPC');
  assert.equal(o.kind, 'ORDER'); assert.equal(o.tone, 'pos');
  assert.equal(classifyNse('Awarding of order(s)/contract(s)', '').kind, 'ORDER');
  const up = classifyNse('Credit Rating', 'CRISIL has upgraded the long term rating to AA-'); assert.equal(up.kind, 'RATING'); assert.equal(up.tone, 'pos');
  const dn = classifyNse('Credit Rating', 'ICRA downgraded the rating'); assert.equal(dn.tone, 'neg');
  assert.equal(classifyNse('Acquisition', 'acquisition of 51% stake in XYZ').kind, 'DEAL');
  assert.equal(classifyNse('General Updates', 'signed an MoU with state government').title, 'MoU / tie-up (not an order)');
  assert.equal(classifyNse('Preferential Issue', 'allotment of warrants').kind, 'FUNDRAISE');
  assert.equal(classifyNse('Disclosure under SAST Regulation 29', 'promoter acquisition').kind, 'INSIDER');
  const pl = classifyNse('Disclosure of encumbrance', 'creation of pledge'); assert.equal(pl.title, 'Shares pledged'); assert.equal(pl.tone, 'neg');
  const aud = classifyNse('Resignation', 'resignation of statutory auditor'); assert.equal(aud.kind, 'LEGAL'); assert.equal(aud.importance, 3);
  const ceo = classifyNse('Resignation', 'resignation of Chief Financial Officer'); assert.equal(ceo.kind, 'MGMT'); assert.equal(ceo.tone, 'neg');
  assert.equal(classifyNse('Buyback', '').title, 'Buyback');
  assert.equal(classifyNse('Commencement of Commercial Production', 'new plant at Hosur').kind, 'CAPACITY');
  assert.equal(classifyNse('Updates', 'GST demand order of Rs 2 crore').kind, 'LEGAL');
  // noise is kept but hidden by default
  assert.equal(classifyNse('Copy of Newspaper Publication', '').importance, 0);
  assert.equal(classifyNse('Analysts/Institutional Investor Meet/Con. Call Updates', '').importance, 0);
  assert.equal(classifyNse('Trading Window-XBRL', 'closure of trading window').importance, 0);
});

test('SEC classification by 8-K item and form', () => {
  assert.equal(classifySec('8-K', ['2.02', '9.01'])!.kind, 'RESULTS');
  assert.equal(classifySec('8-K', ['4.02'])!.importance, 3);   // restatement wins even with other items
  assert.equal(classifySec('8-K', ['1.01'])!.kind, 'DEAL');
  assert.equal(classifySec('8-K', ['5.02'])!.kind, 'MGMT');
  assert.equal(classifySec('8-K', ['5.07'])!.importance, 0);
  assert.equal(classifySec('10-Q', [])!.kind, 'REPORT');
  assert.equal(classifySec('SC 13D/A', [])!.kind, 'INSIDER');
  assert.equal(classifySec('S-3', [])!.tone, 'neg');
  assert.equal(classifySec('DEF 14A', []), null);
});

// 30 weekday sessions from Mon 2 Nov 2026 (US bars stamped 14:30 UTC; IN bars 03:45 UTC)
function bars(m: 'US' | 'IN', closes: number[], vols?: number[]): RxBar[] {
  const out: RxBar[] = []; let d = Date.UTC(2026, 10, 2);
  for (let i = 0; i < closes.length; i++) {
    while ([0, 6].includes(new Date(d).getUTCDay())) d += 86_400_000;
    const t = d + (m === 'US' ? 14.5 : 3.75) * 3600_000;
    const c = closes[i], p = i ? closes[i - 1] : c;
    out.push({ t, o: p, h: Math.max(p, c) * 1.01, l: Math.min(p, c) * 0.99, c, v: vols?.[i] ?? 1000 });
    d += 86_400_000;
  }
  return out;
}
test('reaction session: filed during the session = that day; after the close = next session; weekend = Monday', () => {
  const b = bars('IN', Array.from({ length: 30 }, (_, i) => 100 + i));
  assert.equal(barDate(b[0].t, 'IN'), '2026-11-02');
  const during = reactionOf({ date: '2026-11-04', at: nseTimeToIso('04-Nov-2026 11:00:00') }, b, 'IN');
  assert.equal(during.sessionDate, '2026-11-04'); assert.equal(during.sameDay, true);
  const after = reactionOf({ date: '2026-11-04', at: nseTimeToIso('04-Nov-2026 18:30:12') }, b, 'IN');
  assert.equal(after.sessionDate, '2026-11-05'); assert.equal(after.sameDay, false);
  const sat = reactionOf({ date: '2026-11-07', at: nseTimeToIso('07-Nov-2026 10:00:00') }, b, 'IN');
  assert.equal(sat.sessionDate, '2026-11-09');
  // day / 5D / 20D measured from the close BEFORE the reaction session
  assert.equal(during.day, Math.round((102 / 101 - 1) * 1000) / 10);
  assert.equal(during.d5, Math.round((106 / 101 - 1) * 1000) / 10);
  assert.equal(during.d20, Math.round((121 / 101 - 1) * 1000) / 10);
  const late = reactionOf({ date: '2027-01-10' }, b, 'IN');
  assert.equal(late.s, null);   // not traded yet
});
test('date-only filing (SEC): the heavier of the filing day and the next session answers it', () => {
  const vols = Array(30).fill(1000); vols[6] = 5000;   // 10 Nov heavy → an after-close filing on 9 Nov
  const b = bars('US', Array.from({ length: 30 }, () => 50), vols);
  assert.equal(reactionOf({ date: '2026-11-09' }, b, 'US').sessionDate, '2026-11-10');
  vols[6] = 1000; vols[5] = 5000;
  const b2 = bars('US', Array.from({ length: 30 }, () => 50), vols);
  assert.equal(reactionOf({ date: '2026-11-09' }, b2, 'US').sessionDate, '2026-11-09');
  assert.equal(reactionOf({ date: '2026-11-09' }, b2, 'US').volX, 5);
});
test('summary counts one reaction per session and skips noise', () => {
  const b = bars('US', [10, 11, 11, 10, 11, 11, 11, 13, 13, 13]);
  const ev = (id: string, date: string, kind: FeedEvent['kind'], importance: FeedEvent['importance'] = 3): FeedEvent => ({ id, date, kind, title: id, importance, source: 'SEC' });
  const rows = [ev('a', '2026-11-03', 'RESULTS'), ev('b', '2026-11-03', 'RESULTS'), ev('c', '2026-11-05', 'RESULTS'), ev('n', '2026-11-04', 'OTHER', 0)].map((e) => ({ e, r: reactionOf({ ...e, at: '2026-11-0' + e.date.slice(-1) + 'T15:00:00Z' }, b, 'US') }));
  const s = summarize(rows);
  assert.equal(s.length, 1);
  assert.equal(s[0].n, 3); assert.equal(s[0].withDay, 2); assert.equal(s[0].up, 1);
});
test('unexplained moves: a big heavy-volume session with no filing nearby', () => {
  const closes = Array.from({ length: 80 }, (_, i) => 100 + (i % 2 ? 0.5 : 0)); closes[60] = 115; for (let i = 61; i < 80; i++) closes[i] = 115;
  const vols = Array(80).fill(1000); vols[60] = 4000;
  const b = bars('US', closes, vols);
  assert.equal(unexplainedMoves(b, 'US', new Set()).length, 1);
  assert.equal(unexplainedMoves(b, 'US', new Set([59])).length, 0);   // a filing the day before explains it
  vols[60] = 1000;
  assert.equal(unexplainedMoves(bars('US', closes, vols), 'US', new Set()).length, 0);   // no volume, not flagged
});
test('next results: a dated board-meeting notice wins; else last results + 91 days (estimated)', () => {
  const e = (kind: FeedEvent['kind'], date: string, detail?: string): FeedEvent => ({ id: kind + date, date, kind, title: kind, detail, importance: 2, source: 'NSE' });
  assert.deepEqual(nextResults([e('RESULTS', '2026-11-03')], '2026-12-07'), { date: '2027-02-02', estimated: true, basis: 'last results 2026-11-03 + 91 days' });
  const n = nextResults([e('RESULTS', '2026-11-03'), e('MEETING', '2026-12-01', 'Board meeting on 12-02-2027 to consider results')], '2026-12-07');
  assert.equal(n!.date, '2027-02-12'); assert.equal(n!.estimated, false);
  assert.equal(futureDateIn('meeting on 5th February, 2027', '2026-12-07'), '2027-02-05');
  assert.equal(futureDateIn('held on February 5, 2027', '2026-12-07'), '2027-02-05');
  assert.equal(futureDateIn('held on 03-11-2026', '2026-12-07'), null);   // past dates are not a next date
});
test('NSE time is IST; dedupe keeps the graded result', () => {
  assert.equal(nseTimeToIso('05-Dec-2026 18:30:12'), '2026-12-05T13:00:12.000Z');
  assert.equal(nseTimeToIso('bad'), null);
  const d = dedupeFeed([{ id: 'a', date: '2026-11-03', kind: 'RESULTS', title: 'Results filed', importance: 3, source: 'NSE' }, { id: 'b', date: '2026-11-03', kind: 'RESULTS', title: 'Results graded', grade: 'STRONG · Q2 FY27', importance: 3, source: 'graded' }]);
  assert.equal(d.length, 1); assert.equal(d[0].grade, 'STRONG · Q2 FY27');
});
test('wiring: Command Center charts use the new panel and the route has the feed mode', () => {
  const mc = readFileSync('src/components/charts/MultiChart.tsx', 'utf8');
  assert.match(mc, /<EventsPanel /); assert.doesNotMatch(mc, /archived events/);
  const rt = readFileSync('src/app/api/v1/command-center/events/route.ts', 'utf8');
  assert.match(rt, /feed'\)==='1'/); assert.match(rt, /officialEvents/);
});

import { archiveRowsOf } from '../command-center/filing-archive';
test('filing archive: keeps the day\'s filings that matter, drops noise and rows from other days', () => {
  const rows = [
    { symbol: 'ABC', an_dt: '04-Dec-2026 18:30:12', desc: 'Bagging/Receiving of orders/contracts', attchmntText: 'LoA worth Rs 120 crore', seq_id: 1, attchmntFile: 'https://nsearchives.nseindia.com/x.pdf' },
    { symbol: 'ABC', an_dt: '04-Dec-2026 10:00:00', desc: 'Copy of Newspaper Publication', attchmntText: '', seq_id: 2 },
    { symbol: 'XYZ', an_dt: '03-Dec-2026 10:00:00', desc: 'Financial Result Updates', attchmntText: '', seq_id: 3 },
    { symbol: '', an_dt: '04-Dec-2026 10:00:00', desc: 'Financial Result Updates', seq_id: 4 },
  ];
  const r = archiveRowsOf(rows, '2026-12-04');
  assert.equal(r.rows.length, 1); assert.equal(r.offDay, 1);
  const [id, mk, sym, at, d, kind, imp] = r.rows[0];
  assert.equal(id, 'NSE:1'); assert.equal(mk, 'IN'); assert.equal(sym, 'ABC'); assert.equal(d, '2026-12-04'); assert.equal(kind, 'ORDER'); assert.equal(imp, 2);
  assert.equal(at, '2026-12-04T13:00:12.000Z');
});

// zzz1332 — NSE ignores the date range: rows are filed under their own dates instead of the whole answer being thrown away
import { archiveRowsOf as zzz1332Rows } from '../command-center/filing-archive';
test('zzz1332: archiveRowsOf(null) keeps every dated row under its own day; a day filter still counts other days', () => {
  const rows = [
    { symbol: 'MTARTECH', an_dt: '05-Dec-2026 18:10:00', desc: 'Bagging/Receiving of orders/contracts', attchmntText: 'order worth Rs 200 crore', seq_id: 1 },
    { symbol: 'KAYNES', an_dt: '07-Dec-2026 10:00:00', desc: 'Bagging/Receiving of orders/contracts', attchmntText: 'order', seq_id: 2 },
  ];
  const one = zzz1332Rows(rows, '2026-12-07'); assert.equal(one.offDay, 1);
  const all = zzz1332Rows(rows, null); assert.equal(all.offDay, 0);
  assert.deepEqual(all.rows.map((r) => r[4]).sort(), ['2026-12-05', '2026-12-07']);
});
