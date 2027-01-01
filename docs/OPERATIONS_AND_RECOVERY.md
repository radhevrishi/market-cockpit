# Operations and recovery

## First minute

Open System → Health as the signed-in owner. Compare the deployment revision, working data dates, outstanding checks, jobs, budget counters and backup export time. An export time is weaker evidence than an encrypted restore. Check provider billing separately. Application counters cannot see the whole bill.

The four workload switches use an owner session, origin and request-header checks, explicit confirmation, a revision check and a 50-entry change history in Postgres. Allow five seconds for application processes to recheck the state. Already running work may finish. Resume one switch at a time after the relevant failure clears.

| Control | What it stops | What still works or requires separate action |
| --- | --- | --- |
| AI | New metered model requests, including fallback calls | Cached research, deterministic calculations and provider activity outside this gate |
| Jobs | New heavy scheduler jobs, worker dispatch and cron API requests | Minute-level light work, direct external collectors and independent GitHub schedules |
| External | Metered AI, bulk force/refresh parameters, selected diagnostics and document parsing, Hidden Strength recovery | Other quotes, normal read-through feeds, already running calls and other platforms |
| Read-only | New application API mutation methods and scheduler launches | Login, logout, control recovery, reads and incidental cache writes. This is an application freeze. Revoke database write grants separately for a forensic freeze. |

If the control store is unavailable, the guarded operations return unavailable. Restore Postgres before resuming writes. Owner sessions also require Postgres. No anonymous or secret-in-URL override exists for these switches. Keep an authorized Railway and GitHub recovery owner independent of web login. Never place platform tokens in the browser.

## Dependency and failure map

| Dependency and impact | Prevention, detection and limits | Containment and recovery |
| --- | --- | --- |
| Railway web process, private network, generated DNS and TLS | One replica, health check, overlap and bounded restart policy. Check deployment and certificate status before a move. Regional failure stops the site. | Freeze automation on the old host before starting a replacement. Restore the last healthy image or use another Node 22 container host. Update service URLs and callbacks only after smoke tests. |
| PostgreSQL with durable key-value data, owner sessions, historical evidence and screening snapshots | Record database size, free volume capacity, blocked queries and connection counts. Growth includes indexes and WAL. Storage exhaustion blocks writes and session checks. | Stop optional jobs, preserve exports, investigate growth. Reclaim expired disposable data only after identifying ownership. For corruption or migration failure restore separately and reconcile before promotion. |
| GitHub Actions and private repository | Existing scheduled collectors, CI, backup artifacts and watchdog. Runner minutes and artifact storage may be billed. A failed or delayed workflow leaves stale data. | Check latest successful run, use approved manual workflow only after identifying failure. Keep an authorized independent source clone and recovery key offline. Use another CI runner or cron with the same scripts. |
| NSE cash prices, corporate actions, Nifty Smallcap 250, India filing feeds, Screener tables | Dated NSE files and matching index, completed-session checks, turnover and conflict exclusions. Missing historical dates suppress affected signals. | Preserve source identity and revalidate the session, adjustments and symbol mapping. Substitute licensed exchange history with matching corporate actions. Never substitute an ETF for the index. |
| BSE, SEC EDGAR, earnings calls and presentations | Validate metric, period, bounds, management wording and basis. Missing disclosures restrict comparisons. | Reconcile against issuer filing pages. Keep conflicts in review. Use authorized issuer-hosted copies if licensed. |
| Worker relays, quotes, news, estimates and Yahoo data | Respect limits, caches, request deadlines, retry rules and visible timestamps. Unavailable third-party data may leave research incomplete. | Isolate the failing adapter and use a licensed price or news provider. Disable force refreshes if traffic spikes. |
| Model APIs and optional search | Daily and monthly accounting on the metered path, reservation before dispatch, priced model list and failure-closed accounting. Other vendor accounts may have their own charges. | Pause AI for tariff changes or a lost credential. Recheck tariffs, test a supported model on known evidence, then resume. Summaries require original sources. |
| Resend, SMTP, Telegram and push | Check receipt status and unique keys. Provider acceptance does not prove delivery. Mail, push and Telegram have independent routing. | Pause the relevant job. Reconcile provider receipts before controlled retries. Switch only to an authorized configured channel. Never replay a queue blindly. |

## Cost policy and incidents

The metered AI path respects the configured monthly USD ceiling. New default maximums are USD 3 per UTC day, USD 1.50 per feature per day, 500 daily and 8,000 monthly requests, 2 million daily and 30 million monthly estimated tokens. Configure AI_MONTHLY_CAP_USD, AI_DAILY_CAP_USD, AI_FEATURE_DAILY_CAP_USD, AI_DAILY_REQUESTS, AI_MONTHLY_REQUESTS, AI_DAILY_TOKENS and AI_MONTHLY_TOKENS. New counters begin on rollout. The dashboard shows 50, 75, 90 and 100 percent thresholds. Data Watch combines newly crossed AI spending bands using durable keys. Notifications depend on the scheduler, store and configured owner channels. Delayed or missing checks can miss a band. The estimates are distinct from provider invoices.

* A hundredfold traffic spike or automated reads can still incur transfer and compute charges. Check route counts, pause costly refreshes, verify rate-limit responses and use upstream traffic controls if available. Local limits are per process.
* For repeated jobs, retries, expired credentials or AI loops check the running slot, last successful output, reservations and provider response. One delayed jittered scheduler retry is permitted on eligible transient errors. Do not retry unknown paid outcomes or model requests with missing accounting. Fix credentials through the secret store. Review repeated failures before resuming.
* A tenfold price change can defeat application estimates. Pause the affected service. Use provider budgets and independent alerts. A Railway hard spending limit can also suspend the database. Choose it only with an explicit outage tolerance and budget. Never add a billing credential to the application for convenience.
* If monitoring or backups go quiet, verify dates and recovery independently. The single hosted region, repository, operator account and third-party data agreements are dependencies. Review them quarterly and after any provider change. Six months without review exceeds the rolling backup window.
* For simultaneous failures first isolate spend, preserve the latest trustworthy data and stop writes. Recover the database and login, verify dated snapshots and saved research, then enable in order the scheduled data feeds, alerts and optional AI. Check for duplicate machines and duplicate sends.

## Recovery, rollout and portability

For personal state target less than 24 hours of data loss and a four-hour recovery after infrastructure access. These are planning objectives, contingent on a successful nightly artifact and available key. See [encrypted recovery](BACKUP_RECOVERY.md) and [drill scope](BACKUP_DRILL_REPORT.md). Accumulated archive data outside the export needs a separate database copy. Without scheduled volume protection there is no assured recovery point for that data. For rebuildable snapshots aim to recover by the next complete market session. Treat unavailable third-party history as a gap.

Build from the repository root with `docker build -f frontend/Dockerfile -t market-cockpit:review .`. Keep the dependency lockfile, service account and secret store separate. Provision a private PostgreSQL instance compatible with production and a fresh database. Use an authorized logical dump of the original and restore into that isolated target. Verify database constraints, application migrations, personal records and external links with sends and paid keys disabled. Configure database connectivity, owner login, service credentials and the original key-value backend. Verify internal origins, secure cookies, worker bindings and API callbacks. Keep one scheduler leader. Never expose the database port to general traffic.

On failed release, keep the prior healthy deployment. If a fault appears after the health check, pause affected work and roll the application back to its last verified revision. Recheck schema compatibility first. The workload table is additive. Older applications do not enforce its pauses. The guidance board has separate versioned keys. Keep the updated backup reader for older and newer artifacts. Check login, holdings, latest data dates, one filing and one saved screen before resuming. Never revert user data to roll back a UI error.
