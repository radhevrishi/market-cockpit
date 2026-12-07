import { test } from 'node:test';
import assert from 'node:assert/strict';
import { warrantSignal, warrantStage, parseConvertedShares, buildWarrantRegister, plausibleIssuePrice, plausibleAtFiling, closeOnOrBefore, type RegisterFiling } from '../warrant-register';

// Real NSE subject / detail lines seen in the live feed on 7 Dec 2026
test('signal: real warrant filings are kept, with the right stage', () => {
  assert.equal(warrantSignal('Issue of Securities', 'Balu Forge Industries Limited has informed the Exchange about issue of Securities by way of Preferential issue to convertible warrants')?.stage, 'PROPOSED');
  assert.equal(warrantSignal('Preferential issue', 'Imagicaaworld Entertainment Limited has informed the Exchange about Preferential issue of Convertible Warrants')?.evidence, 'SUBJECT');
  assert.equal(warrantSignal('Allotment of Securities', 'JHS Svendgaard Retail Ventures Limited has informed the Exchange regarding allotment of 660000 equity shares pursuant to conversion of Fully Convertible Warrants at its Committee Meeting held on November 22, 2026')?.stage, 'CONVERTED');
  assert.equal(warrantSignal('Allotment of Securities', 'Religare Enterprises Limited has informed the Exchange regarding allotment of 14524468 equity shares pursuant to Conversion of equal number of warrants')?.stage, 'CONVERTED');
  assert.equal(warrantSignal('Issue of Securities', 'KPI Green Energy Limited has informed the exchange that the Board of Directors of the Company at its meeting held today i.e., December 05, 2026, considered and approved raising of funds through issuance of warrants to the promoter')?.stage, 'PROPOSED');
  assert.equal(warrantSignal('Allotment of Securities', 'XYZ Ltd has informed the Exchange regarding allotment of 50,00,000 Convertible Warrants on preferential basis')?.stage, 'ALLOTTED');
  assert.equal(warrantSignal('Shareholders meeting', 'Results of postal ballot for issue of warrants on preferential basis')?.stage, 'APPROVED');
  assert.equal(warrantSignal('Updates', 'Receipt of in-principle approval from NSE for issue of 1,00,000 warrants')?.stage, 'IN_PRINCIPLE');
  assert.equal(warrantStage('Intimation of forfeiture of upfront amount on lapse of 2,00,000 warrants'), 'LAPSED');
});

test('signal: noise is dropped — board outcomes, ESOP allotments, NCDs, bonus', () => {
  assert.equal(warrantSignal('Outcome of Board Meeting', 'Steamhouse India Limited has informed the Exchange regarding Outcome of Board Meeting held on December 05, 2026.'), null);
  assert.equal(warrantSignal('Allotment of Securities', 'Bajaj Finance Limited has informed the Exchange regarding allotment of 12,345 equity shares under ESOP scheme'), null);
  assert.equal(warrantSignal('Issue of Securities', 'Allotment of non-convertible debentures on preferential basis'), null);
  assert.equal(warrantSignal('Bonus issue', 'Preferential treatment for bonus shares'), null);
});

test('signal: a board outcome is kept only when the PDF names warrants, and the stage is read near that word', () => {
  const pdf = 'Outcome of board meeting. 1. Approved unaudited results for the quarter. 2. Approved issue of up to 40,00,000 convertible warrants on a preferential basis to the promoter group at Rs 250 each, subject to shareholders approval.';
  const s = warrantSignal('Outcome of Board Meeting', 'XYZ has informed the Exchange regarding Outcome of Board Meeting', pdf);
  assert.equal(s?.evidence, 'PDF');
  assert.equal(s?.stage, 'PROPOSED');
  assert.equal(warrantSignal('Outcome of Board Meeting', '', 'Approved the quarterly results and a final dividend.'), null);
});

test('signal: preferential shares without warrants are kept and flagged shares-only', () => {
  const s = warrantSignal('Preferential issue', 'issue of 10,00,000 equity shares on preferential basis to Plutus Wealth');
  assert.equal(s?.sharesOnly, true);
});

test('parseConvertedShares handles Indian and plain digit groups', () => {
  assert.equal(parseConvertedShares('allotment of 660000 equity shares pursuant to conversion of warrants'), 660000);
  assert.equal(parseConvertedShares('allotment of 1,45,24,468 Equity Shares pursuant to Conversion of warrants'), 14524468);
  assert.equal(parseConvertedShares('allotment of shares under ESOP'), null);
});

const f = (o: Partial<RegisterFiling>): RegisterFiling => ({ symbol: 'ABC', company_name: 'ABC Ltd', subject: 'Allotment of Securities', filing_datetime: '2026-01-10T10:00:00Z', ...o });

test('register: one row per company, latest stage, 18-month deadline, 25/75 money split', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  const rows = buildWarrantRegister([
    f({ subject: 'Preferential issue', detail: 'Board approved issue of 1,00,00,000 convertible warrants to promoter group', filing_datetime: '2025-11-01T10:00:00Z',
        details: { issue_price: 100, warrant_count: 10_000_000, is_promoter_subscribed: true, promoter_participation_pct: 80, capital_use: 'CAPEX' }, conviction: { premium_pct: 2 } }),
    f({ subject: 'Allotment of Securities', detail: 'allotment of 1,00,00,000 convertible warrants on preferential basis', filing_datetime: '2026-01-10T10:00:00Z', price: { cmp: 150 } }),
  ], now);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.stage, 'ALLOTTED');
  assert.equal(r.sizeCr, 100);
  assert.equal(r.upfrontCr, 25);
  assert.equal(r.balanceCr, 75);
  assert.equal(r.deadline, '2027-07-10T10:00:00.000Z');
  assert.equal(r.daysLeft, 216);
  assert.equal(Math.round(r.inTheMoneyPct!), 50);
  assert.equal(r.verdict, 'STRONG');
  assert.equal(r.timeline.length, 2);
});

test('register: under water near the deadline is a red flag; conversions reduce the money still to come', () => {
  const now = new Date('2027-05-01T00:00:00Z');
  const [r] = buildWarrantRegister([
    f({ detail: 'allotment of 1,00,00,000 convertible warrants', filing_datetime: '2026-01-10T10:00:00Z', details: { issue_price: 100, warrant_count: 10_000_000 }, price: { cmp: 80 } }),
  ], now);
  assert.equal(r.verdict, 'RISK');
  const [c] = buildWarrantRegister([
    f({ detail: 'allotment of 1,00,00,000 convertible warrants', filing_datetime: '2026-01-10T10:00:00Z', details: { issue_price: 100, warrant_count: 10_000_000 }, price: { cmp: 130 } }),
    f({ detail: 'allotment of 40,00,000 equity shares pursuant to conversion of warrants', filing_datetime: '2026-06-10T10:00:00Z' }),
  ], now);
  assert.equal(c.stage, 'CONVERTED');
  assert.equal(c.sharesConverted, 4_000_000);
  assert.equal(c.balanceCr, 45);   // 75 − 4,000,000 × 100 × 0.75 / 1e7
});

test('register: related filings merged upstream appear on the time line; lapsed → red flag', () => {
  const [r] = buildWarrantRegister([
    f({ detail: 'Forfeiture of upfront money on lapse of warrants', filing_datetime: '2026-09-01T00:00:00Z',
        related: [{ subject: 'Allotment of Securities', detail: 'allotment of 5,00,000 warrants', filing_datetime: '2025-03-01T00:00:00Z' }] }),
  ]);
  assert.equal(r.stage, 'LAPSED');
  assert.equal(r.verdict, 'RISK');
  assert.equal(r.timeline[0].stage, 'ALLOTTED');
});

test('signal: a notice of postal ballot / EGM is still a proposal; its result is an approval', () => {
  assert.equal(warrantStage('Notice of Postal Ballot for issue of convertible warrants on preferential basis'), 'PROPOSED');
  assert.equal(warrantStage('Notice of EGM — preferential issue of warrants'), 'PROPOSED');
  assert.equal(warrantStage('Scrutinizer report on postal ballot — preferential issue of warrants passed'), 'APPROVED');
});

test('signal: preferential SHARE allotment is ALLOTTED (paid in full), not a proposal', () => {
  const s = warrantSignal('Allotment of Securities', 'Raymond Limited has informed the Exchange regarding allotment of 3328686 securities pursuant to Preferential Issue');
  assert.equal(s?.stage, 'ALLOTTED'); assert.equal(s?.sharesOnly, true);
});

test('register: an issue whose terms were not read is WATCH with the reason, never WEAK', () => {
  const [r] = buildWarrantRegister([f({ subject: 'Issue of Securities', detail: 'issue of Securities by way of Preferential issue to convertible warrants' })]);
  assert.equal(r.incomplete, true);
  assert.equal(r.verdict, 'WATCH');
  assert.match(r.reasons[0], /not read/);
});

test('QA: proposal wording with "allotment", and forfeiture boilerplate, are not misread', () => {
  assert.equal(warrantStage('Board approved issue and allotment of 5,00,000 warrants on preferential basis'), 'PROPOSED');
  assert.equal(warrantStage('Notice of EGM to approve allotment of convertible warrants'), 'PROPOSED');
  assert.equal(warrantStage('Receipt of in-principle approval for allotment of warrants'), 'IN_PRINCIPLE');
  assert.equal(warrantStage('Issue of 10,00,000 warrants on preferential basis; 25% upfront, the amount paid shall be forfeited if not exercised within 18 months'), 'PROPOSED');
  assert.equal(warrantStage('The 2,00,000 warrants have lapsed and the upfront amount stands forfeited'), 'LAPSED');
  assert.equal(parseConvertedShares('allotment of 1,50,000 (One Lakh Fifty Thousand) equity shares of Rs. 10/- each pursuant to conversion of warrants'), 150000);
});

test('QA: a PDF-confirmed warrant issue is not shares-only; deadline uses the first allotment', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  const [r] = buildWarrantRegister([
    f({ subject: 'Outcome of Board Meeting', detail: 'Outcome of board meeting', shares_only: false, stage: 'ALLOTTED', filing_datetime: '2026-02-01T00:00:00Z', details: { issue_price: 50, warrant_count: 1_000_000 } }),
    f({ subject: 'Allotment of Securities', detail: 'corrigendum: allotment of 10,00,000 warrants', filing_datetime: '2026-03-01T00:00:00Z' }),
  ], now);
  assert.equal(r.sharesOnly, false);
  assert.equal(r.deadline, '2027-08-01T00:00:00.000Z');
});

test('live misreads (7 Dec): face value and stray numbers are not warrant prices; real deep-discount issues stay', () => {
  assert.equal(plausibleIssuePrice(1851, 27.1), false);   // NECCLTD
  assert.equal(plausibleIssuePrice(10, 1524), false);     // RANEHOLDIN face value
  assert.equal(plausibleIssuePrice(2, 1826), false);      // PIRAMALFIN
  assert.equal(plausibleIssuePrice(73.5, 38.4), true);    // IMAGICAA, genuinely under water
  assert.equal(plausibleIssuePrice(45, null), true);
  const [r] = buildWarrantRegister([f({ detail: 'allotment of convertible warrants', details: { issue_price: 1851 }, price: { cmp: 27.1 } })]);
  assert.equal(r.issuePrice, null);
  assert.equal(r.inTheMoneyPct, null);
});

test('zzz1331c: close on the filing day; misreads judged against it; premium is at issue, not vs today', () => {
  const d = (s: string) => Date.parse(s) / 1000;
  const ts = [d('2026-07-27T03:45:00Z'), d('2026-07-28T03:45:00Z'), d('2026-07-30T03:45:00Z')];
  const cl = [1400, 1410, 1450];
  assert.equal(closeOnOrBefore(ts, cl, '2026-07-29T12:00:00Z'), 1410);   // a holiday: the day before
  assert.equal(closeOnOrBefore(ts, cl, '2026-07-30T13:00:00Z'), 1450);   // the filing day itself
  assert.equal(closeOnOrBefore(ts, cl, '2026-01-01T00:00:00Z'), null);   // before the series
  assert.equal(plausibleAtFiling(295.83, 1450), false);   // RANEHOLDIN live: a misread
  assert.equal(plausibleAtFiling(1500, 1450), true);
  assert.equal(plausibleAtFiling(1500, null), null);
  // a share that fell after a fair issue: priced AT market then, under water now — not "issued at a premium"
  const [r] = buildWarrantRegister([f({ detail: 'allotment of convertible warrants', details: { issue_price: 111.5 }, price: { cmp: 49.7, at_filing: 110 } })]);
  assert.equal(Math.round(r.premiumAtIssuePct!), 1);
  assert.ok(r.inTheMoneyPct! < -50);
  const [m] = buildWarrantRegister([f({ detail: 'allotment of convertible warrants', details: { issue_price: 295.83 }, price: { cmp: 1523.6, at_filing: 1450 } })]);
  assert.equal(m.issuePrice, null);
});

test('zzz1331e: the warrant price is judged against the close when the issue was PROPOSED, not at a later allotment', () => {
  const [r] = buildWarrantRegister([
    f({ subject: 'Preferential issue', detail: 'Board approved issue of convertible warrants', filing_datetime: '2026-07-01T10:00:00Z', price: { cmp: 49.7, at_filing: 108 } }),
    f({ detail: 'allotment of convertible warrants', filing_datetime: '2026-10-12T10:00:00Z', details: { issue_price: 111.51 }, price: { cmp: 49.7, at_filing: 40 } }),
  ]);
  assert.equal(r.issuePrice, 111.51);                 // 2.8× the allotment-day close, but ~1× the proposal-day close
  assert.equal(Math.round(r.premiumAtIssuePct!), 3);
});
