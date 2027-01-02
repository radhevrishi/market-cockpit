# Guidance evidence and data delivery

The Guidance maintainer owns the comparisons and source links. Use the 120-day board before filters to reconcile issuers. Count a company once, even when it has multiple reports. CSV export and the disclosure drawer preserve review status. Focus is a separate investment screen with size, price and growth filters.

## Evidence and bounds

* A previous target must match issuer, fiscal period, metric, scope, units and basis. Keep first guidance, repetitions, open-ended statements, acquisitions, conflicts and strategic plans visible separately. Reviewed examples have dated links in india-reviewed-history.ts, annual-sources.json, us-filing-checks.json and us-prior-filings.json. No score threshold was reduced.
* The existing build retains quoted Indian targets for the comparison horizon and reads at most 20 old transcript bodies per run. At hourly cadence that is at most 480 stored reads daily, dropping as the backlog clears. The scan limits elapsed time, retries missing material later and checks changed sources. New indexed documents use the parser at ingestion. The old source text stays intact. Only attributed statements can qualify. Coverage counts measure processing, not a guarantee of extraction.
* The US refresh uses one bounded cached SEC frame query per eligible build, up to 250 disclosures and 12 distinct quarters, with the shared CIK directory. Reconcile current earnings to the screener by issuer, fiscal range and prior-year revenue before using it. Never apply current evidence to historical returns.
* No additional paid model, email, scheduled job or database table. Stores reuse existing time-limited board namespaces. The previous release can read its prior stores. Observe coverage, retry counts and memory during the first refresh.

## Operating controls

The operations maintainer owns the schedules in SCHEDULING.md and resource counters under System Health. Those counters cover the web process since restart, after compression, without request arguments, saved keys or account data. They exclude response headers, failed transfers and worker RAM. Never infer CPU from elapsed time. No persistent log writes. Shared response caches retain bounded compressed data. Full snapshot views revalidate privately. Market data, owner sync and saved filters remain separate. Conditional requests still run authorization and existing data checks. Export compression retains the original decrypted JSON length validation before encryption.

Validate via the guidance, screener parity, vault, quotes, scheduler and server tests, plus browser checks for searches, sources, saved lists and market switches. Compare repeat responses, newly changed data, issued and withheld scores, and the next completed exchange session. Revert the release and its workflow files together if needed, redeploy the last healthy revision and confirm both boards, vault and scheduler. No restore, destructive migration or paid backfill is required.

## Growth refresh and US comparisons

The growth and events paths now consume one extracted document set under the existing 20-second document deadline. A second full read and its six-second cutoff made the two paths diverge during cold starts. Incomplete news scans still cannot overwrite the complete saved ledger. An unavailable event history remains a fallback condition. Review the build time and source status before comparing membership.

BSEM and SLG were independently checked against earlier SEC releases. A prior range needs the correct release, period, metric, currency and endpoints. Dollar-denominated net income per share must stay distinct from funds from operations. These comparisons support consistency only. The 50-point evidence minimum stays in force. Revert this follow-up and rebuild the US board to roll back. No additional job, paid call, table or polling was added.
