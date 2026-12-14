# Owner access and release checks

The Market Cockpit deployment stays owner-only. Customer accounts belong on a separate site. No customer portal, account provisioning, delivery service or tracking service is created here.

## Customer link

Leave `NEXT_PUBLIC_CUSTOMER_URL` unset until a separate customer site exists. The sign-in page explains how to ask for the correct destination. When a customer URL exists, use a plain absolute HTTPS address on a separate origin, without credentials, query parameters or fragments. The value is public and included in the Next.js build. Rebuild after setting or removing it. The page never copies the owner’s password, current address or return path into that link.

## Login measurements

Settings → Data & Privacy → Measure owner sign-in speed on this device is off by default. When enabled, it records a start once an owner login form is ready. A successful login completes that start once, including after a retry. The timer measures navigation to readiness, so attempts that never reach an interactive form are outside coverage. Four speed bands store only counts in this browser. Download the CSV before turning the setting off. Turning it off deletes the counters.

Use a separate test account and browser for testing. Record a phone model, browser and connection separately if needed. Totals can be combined from independent CSVs. Overlapping exports from the same browser would double count starts. These figures do not represent customers using another site.

## Scan availability

System Health → Data Freshness shows recent server scans when there is activity. The view can lag by one minute. Counts cover the last 15 minute buckets on this process and reset on restart. A successful scan with no matching stocks is different from a failed request, partial coverage or missing financial data. Failures and no-data results emit a structured warning named `earnings_scan_unavailable` with the outcome and counts. Forwarding or paging a person requires separate setup. Failures that occur before an API request reaches the server are outside these counters.

## US filing excerpts

The US Conviction Beats list requests `/api/v1/bench-us?view=cards`. Rows keep grades, identifiers, guidance summaries and references. When a card opens, the detailed view reads its matching excerpts. References include the filing identity and quote content. Changed or missing references offer a retry. The existing full response and the ticker-only view are still available to their current readers.

Run the seven synthetic regression tests from the frontend folder with `node --import tsx --test src/lib/__tests__/audit-followup.test.ts`. Check a built instance with the test account and verify one failed scan, a retry, ticker switching, the last drawer link and a US filing expansion. Keep outbound delivery disabled.
