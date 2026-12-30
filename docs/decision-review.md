# Command Center and Multibagger Bets review

Paths below are relative to frontend/src. The audit followed both screens, their API handlers, background readers, market data and shared utilities. It did not certify every transitive dependency or every financial calculation elsewhere in the portal.

## Before and after

| Area and file | Finding and change |
| --- | --- |
| components/bets/BetsBoard.tsx, CheckedCompanies.tsx, lib/bets-server.ts | Summary counts were static and excluded companies were discarded. Buttons now select and clear the corresponding set, including zero matches. The checked-company list searches names and reasons. A pre-update scan only contains listed tickers until the next successful job. |
| lib/bets.ts, decision-review.ts | Old probability could promote failed or expired breakouts. Separate Reset, Signal only, Core + chart and company failures. Show the four core and three chart gates explicitly. A historical frequency is not a forecast. |
| components/bets/EvidenceBoard.tsx, BetsBoard.tsx | Display catalyst status, source, chart, next check, cash, EPS and valuation stress. Compare three companies, filter gaps, and save manual checks separately. Preserve the original table. |
| lib/bets-server.ts, bets-docs.ts | First project hid later investments. Keep all projects and distinguish ramping from planning. Summary text displaced filing titles. Restore both, examine relevant earnings and guidance lines and more than one sentence. Search the archive's actual OTHER and REPORT categories for event terms. Failed or empty document visits and skipped PDFs overstated coverage. Retain pending links for the next run and require recent usable material. |
| lib/bets-catalyst.ts, bets-filings.ts, app/api/v1/bets/route.ts | Missed signed contracts and platform selections, nonfinite impact and future dates. Expand rules with negation guards. Six linked disclosures for five issuers fill historical gaps for 200 days without a size pass. Update response validators for previously cached scans. |
| lib/bets-chart.ts, review-tools.ts, bets-server.ts | Empty prior candles could return infinity and missing benchmark bars could stop processing after expensive work. Return unknown, check chronology, OHLC, volume, finite growth and compound hurdle inputs. |
| components/command-center/CommandCenter.tsx, ScreenFinder.tsx, ReviewDesk.tsx, lib/use-review-pins.ts | Long flat selector, confusing scan navigation and repeated pending lookups. Add numbered search, recent and favourite screens, keyboard selection, risk and business filters, shared market pins, scores, trend and business views with reversible sorts. Reuse rankings and index pending symbols. |
| app/api/v1/chart-quotes/route.ts, components/command-center/CommandCenter.tsx | One alias could overwrite another. Fan out each upstream symbol, preserve exchange selection, validate positive finite prices, coalesce reordered batches, bound cache, cancel obsolete polls and avoid overlap. |
| components/command-center/ResultsTable.tsx, CompanyBrief.tsx | Unbounded stale results, late responses and cached failures. Use 100 successful entries per widget, five-minute expiry, abort guards and retry buttons. |
| lib/review-fetch.ts, components/ReviewBoundary.tsx, components/bets/BetsBoard.tsx | Bounded retries for transient GET failures with exponential delay and Retry-After handling. Validate board and screener data, preserve prior snapshots, pause hidden work and isolate individual chart, company, AI, results and study errors. Lazy load proof and AI. |
| components/bets/AIReview.tsx, app/api/v1/bets/review/route.ts, lib/bet-review.ts, site-auth.ts | Owner-only explicit POST, existing provider and spend meter. Per-scan seven-day result cache and 90-second lock. At most 24 stored public excerpts. No portfolio, notes, automatic paid retry, live web search or automatic score change. Check source numbers and exact excerpt text. Human review of inference is still required. |

## Checks

* Local export replay with simplified chart fixtures covered 101 visible rows. Six linked disclosures increased companies with evidence from 49 to 54. Two full passes remain. The 38 collapsed rows were unavailable. See lib/bets-filings.ts for the source PDFs. No private export was committed.
* Local component harness toggled all four cards including zero matches and selected screen 06 via Enter. It does not measure browser layout or production load speed.
* Node microbenchmark on 101 fixtures, median of nine runs of 2,000 groupings. Filtering once per each of the seven new lanes took 26.21 ms versus 6.55 ms for one partition with identical membership. The previous five-group implementation also filtered once per group. These are isolated grouping measurements.
* lib/__tests__/decision-review.test.ts covers state priority, missing values, project coverage, dates, rate limits, aborts, source validation and corrections. lib/__tests__/zzz1490-bets.test.ts checks the known nonempty stop window. See the pull request checks for the exact build revision. No live paid model invocation.
