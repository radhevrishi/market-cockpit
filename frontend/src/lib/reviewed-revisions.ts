import type { BookAnswer } from './results-book';
import type { RecentVerdict } from './recent-verdicts';

// Page 11, note 8. Both 1 January exchange uploads have the same digest.
// This is an event on an existing result. Never append a grade or restart
// post-result returns, and never attach an adjacent quarter's verdict.
const corrections = [{
  ticker: 'HEGAM', company: 'HEG Advanced Materials Ltd', quarter: 'Q2 FY27',
  grade_date: '2026-11-03', filing_date: '2027-01-01', filing_iso: '2027-01-01T12:40:49+05:30',
  filing_url: 'https://nsearchives.nseindia.in/corporate/HEGAM_01012027124037_BM_outcome01012027.pdf#page=11',
  sha256: '6878fc8064942183e5a33e77ca9a88ab24bca2be52bf09d4e6045fecab7b6165',
  reason: 'Presentation and classification corrected. Profit and EPS unchanged.',
}];

export function reviewedRevisions(book: BookAnswer | null): RecentVerdict[] {
  return corrections.map(({ticker,company,quarter,filing_date,filing_iso,filing_url,reason,grade_date}) => {
    const row = book?.market === 'IN' ? book.rows.find(r => r.t === ticker && r.fd === grade_date && r.q === quarter) : undefined;
    return {
      ticker, company, quarter, filing_date, filing_iso, filing_url, grade_date, revised: true,
      reason: row ? reason + ' Grade from 3 Nov 2026.' : reason,
      tier: row?.tier ?? null, composite_score: null, conviction: null, turn: row?.turn ?? null,
      sales_yoy_pct: row?.sg ?? null, net_profit_yoy_pct: row?.pg ?? null, eps_yoy_pct: row?.eg ?? null,
    };
  });
}
