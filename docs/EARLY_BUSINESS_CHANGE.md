# Early Business Change

Command Center → India → Find screen → Discovery → Early Business Change. Direct link `/command-center?market=IN&screen=early-business-change`. The user can star it and see Signals in scanner watchlists. The open screen supplies its filtered signal rows. Watch leads can be copied directly. Clearing filters restores all signals. A fresh price breakout is never required.

## Reading the list

- Start with a recent window or a ₹500 crore ceiling. Use 2+ distinct changes to find combinations, such as a plant becoming operational alongside a new order. This counts categories, not independent sources. A second mention is insufficient.
- Signals are issuer disclosures with evidence of a material change. Read the dated text, its risk flags and the next check before acting. A proposed deal, management appointment, better outlook, launch without deliveries or unquantified order can at most reach Watch. A majority purchase of another company does not make the buyer a takeover target.
- The limit is ₹5,000 crore at the displayed observation date. Today's scan uses a recent observation, not an estimate of size on the announcement day. Observations from the future or older than 30 calendar days, size conflicts and missing values are excluded. Event data spans the last 180 IST dates. Filters use the date of the leading change. A repeated announcement in different words can refresh the observed date.
- Capital needs explicit receipts reaching 5% of market cap. An award needs 10% of annual sales or, without those accounts, 10% of market cap. The current snapshot adapter uses market cap. These are screening thresholds, not forecasts of earnings or realised cash. Thin trading below ₹25 lakh per session, debt/equity above 2 or negative equity, pledges of at least 20%, forensic scores of 40 or below and serious governance warnings restrict the issuer to Watch. Missing checks never certify safety.
- Review product demand through paid shipments, repeat business and margins. Check working capital for large order wins and dilution for funded equity. The tool does not determine why a price rose.

## Coverage and cost

The protected read path combines existing NSE snapshots, recent exchange updates, the filing archive, Business Change, Guidance and the verified India Special Situations projection. Only verified exchange URLs can support signals. The screener does not retrieve full documents on user requests. A bounded cache lookup can replace up to 24 recent generic order descriptions with already stored passages. It checks issuer identity, exact URL, currency, conflicting amounts and conditions. A cache miss leaves the initial description unchanged. Concurrent scans share work. Completed results expire in five minutes or on a different snapshot or trading date. The visible panel requests updates every ten minutes. No new scheduled job, AI usage, trading or email delivery.

The regular accounts refresh can supply observation dates for BSE-only issuers with an exact code. BSE-only coverage is limited to additional accounts already tracked by the portal. The persistent filing archive is primarily NSE. The coverage panel lists gaps. An empty screen may reflect limited filings. The Special Situations projection is populated by the next routine refresh. Missing archives never cause a silent fallback to signals from older days.

## Replay and regression checks

The replay fixture contains public disclosure excerpts and prior market caps. Forward outcomes and manually calculated capital-raising amounts are excluded from inputs. It cannot prove the live data pipeline had the full text in prior years. The Marsons BSE dates are from signed records corroborated by the document index. Exact exchange timestamps could not be established.

From frontend run `node --import tsx --test src/lib/__tests__/early-change*.test.ts` and `node tests/e2e/command-early-change.cjs` with Chromium and esbuild. Recheck a negative example and a missing-data example after changing a rule. Validate signed-in live response dates, distinct issuers, primary sources, caps and panel totals before publishing counts. The Command Center and research data maintainers own these checks. If a release fails, redeploy the previous build. All added cache and account fields are optional and there is no migration.
