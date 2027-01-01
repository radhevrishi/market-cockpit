import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRevisedResultsAnnouncement, mergeResultFilings } from '../india-results-filing';
import { recentVerdicts, verdictDates, type VerdictDay } from '../recent-verdicts';
import { reviewedRevisions } from '../reviewed-revisions';
import type { BookAnswer } from '../results-book';

const date = '2027-01-01';
const feed = { date, fetched_at: '2027-01-01T10:00:00Z', filings: [] };
const f = { symbol: 'HEGAM', filing_date: date, company: 'HEG Advanced Materials', filing_iso: '2027-01-01T07:10:49Z', period_end: '2026-09-30' };
const card = { ticker: 'HEGAM', filing_date: date, quarter: 'Q3 FY27', sales_yoy_pct: 31, net_profit_yoy_pct: 28, composite_score: 83 };
const saved = { t: 'HEGAM', c: f.company, tier: 'BLOCKBUSTER', fd: date, q: 'Q3 FY27', mc: 2000, ok: 'pass' };
const book = (row: object) => ({ market: 'IN', rows: [row] } as BookAnswer);
const day: VerdictDay = { date, graded: { by_tier: { BLOCKBUSTER: [card] } }, feed };

test('HEGAM revision is identifiable from both exchange notices, but not a meeting or newspaper copy', () => {
  const update = 'HEG Advanced Materials Limited has informed the Exchange about Revised Unaudited Consolidated Financial Results of the Company for the quarter and half year ended September 30, 2026';
  assert.ok(isRevisedResultsAnnouncement({ desc: 'General Updates', attchmntText: update }));
  assert.ok(isRevisedResultsAnnouncement({ desc: 'Outcome of Board Meeting', attchmntText: update.replace('about Revised', 'regarding approval of revised') }));
  for (const prefix of ['Newspaper publication', 'To consider', 'Clarification on']) {
    assert.equal(isRevisedResultsAnnouncement({ subject: prefix + ' ' + update }), false);
  }
  assert.equal(isRevisedResultsAnnouncement({ subject: 'Revised board meeting date to approve financial results for quarter ended September 30, 2026' }), false);
});

test('confirmed revisions replace even a same-day grade until reviewed and never outlive the window', () => {
  const revision = { ...day, feed: { ...feed, revisions: [f] } };
  const b = book({ ...saved, fd: '2026-11-03', q: 'Q2 FY27', tier: 'MIXED' });
  const [unreviewed] = recentVerdicts([revision], b, []);
  assert.equal(unreviewed.revised, true);
  assert.equal(unreviewed.tier, null);
  assert.equal(unreviewed.sales_yoy_pct, null);
  assert.equal(unreviewed.quarter, 'Q2 FY27');
  const reviewed = reviewedRevisions(b);
  assert.deepEqual(recentVerdicts([revision], b, reviewed), reviewed);
  assert.deepEqual(recentVerdicts([{ ...day, date: '2027-01-05' }], b, reviewed), []);
});

test('today’s filing supersedes earlier grades even when the exchange or grader lacks figures', () => {
  const yesterday = '2026-12-31';
  const old = { date: yesterday, feed: null, graded: { by_tier: { STRONG: [{ ...card, filing_date: yesterday, quarter: 'Q2 FY27' }] } } };
  const current = { ...day, feed: { ...feed, filings: [{ ...f, period_end: '2026-12-31' }] } };
  for (const graded of [
    null, { by_tier: { MIXED: [{ ticker: 'HEGAM', filing_date: date, quarter: 'Q3 FY27' }] } },
    { by_tier: { STRONG: [{ ...card, quarter: 'Q2 FY27' }] } },
    { by_tier: { STRONG: [{ ...card, quarter: 'Q2' }] } },
    { by_tier: { STRONG: [{ ...card, quarter: null }] } },
    { by_tier: { BLOCKBUSTER: [{ ...card, grade_input: { latest_quarter_end_iso: '2026-09-30' } }] } },
  ]) {
    const rows = recentVerdicts([{ ...current, graded }, old], book({ ...saved, fd: yesterday }), []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].filing_date, date);
    assert.equal(rows[0].tier, null);
    assert.equal(rows[0].conviction, null);
    assert.equal(rows[0].composite_score, null);
  }
});

test('all four tiers, including loss and turnaround, follow EO. Conviction requires a matching eligible book row', () => {
  const by_tier = {
    BLOCKBUSTER: [{ ...card, pat_curr_cr: 4, pat_prev_cr: -1 }],
    STRONG: [{ ...card, ticker: 'HEG' }],
    MIXED: [{ ...card, ticker: 'C' }],
    AVOID: [{ ...card, ticker: 'D', pat_curr_cr: -5, pat_prev_cr: 1 }],
  };
  const d = { ...day, graded: { by_tier }, feed: { ...feed, filings: [{ ...f, period_end: '2026-12-31' }] } };
  const rows = recentVerdicts([d], book(saved), []);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(r => r.ticker), ['HEGAM', 'C', 'D', 'HEG']);
  assert.equal(rows[0].conviction, true);
  assert.equal(rows[0].composite_score, 83);
  assert.equal(rows[0].turn, 'profit');
  assert.equal(rows[2].turn, 'toloss');
  assert.equal(rows[3].tier, 'STRONG');
  assert.equal(rows[3].conviction, null);
  assert.equal(recentVerdicts([d], book({ ...saved, ok: 'fail' }), [])[0].conviction, false);
  assert.equal(recentVerdicts([d], book({ ...saved, mc: 499 }), [])[0].conviction, false);
  assert.equal(recentVerdicts([d], book({ ...saved, q: 'Q2 FY27' }), [])[0].conviction, null);
});

test('includes real filed drops, excludes meetings and earlier copies, and includes weekend dates', () => {
  assert.deepEqual(verdictDates('2027-01-03'), ['2027-01-03', '2027-01-02', date]);
  const d = { ...day, feed: { ...feed, filings: [f] }, graded: {
    _other_day_cards: [card], _dropped: [
      { ticker: 'FILED', reason: 'filed — figures being read', filed: true },
      { ticker: 'MEETING', reason: 'scheduled' },
    ],
  } };
  const rows = recentVerdicts([d], null, []);
  assert.deepEqual(rows.map(r => r.ticker), ['FILED']);
  assert.equal(rows[0].tier, null);
});

test('a BSE correction supersedes the same period on either exchange, regardless of arrival order', () => {
  const ordinary = { ...f, subject: 'NSE results', attachment_url: null };
  const bse = { ...ordinary, subject: 'BSE results', symbol: 'hegam' };
  const correction = { ...bse, revised: true, subject: 'BSE revised results', filing_iso: '2027-01-01T08:30:00Z' };
  const copy = { ...correction, filing_iso: '2027-01-01T09:30:00Z' };
  const yesterday = { ...correction, filing_date: '2026-12-31', filing_iso: '2026-12-31T12:15:00Z' };
  for (const originals of [[ordinary], [bse], [ordinary, bse]]) {
    assert.deepEqual(mergeResultFilings([...originals, yesterday, copy, correction], date), [correction]);
    assert.deepEqual(mergeResultFilings([correction, ...originals, copy], date), [correction]);
  }
  const fresh = { ...ordinary, period_end: '2026-12-31' };
  const merged = mergeResultFilings([ordinary, bse, fresh, correction], date);
  assert.deepEqual(merged.filter(r => !r.revised), [fresh]);
  assert.deepEqual(merged.filter(r => r.revised), [correction]);
  const [r] = recentVerdicts([{ ...day, feed: { ...feed, filings: [fresh], revisions: [correction] } }], null, reviewedRevisions(null));
  assert.equal(r.quarter, 'Q3 FY27');
  assert.equal(r.tier, 'BLOCKBUSTER');
});
