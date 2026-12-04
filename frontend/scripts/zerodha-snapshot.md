# Local read-only Zerodha holdings snapshot

This is a manual broker-to-CSV bridge, not an unattended sync or trading integration. It uses official Kite Connect v3 GET /user/profile and GET /portfolio/holdings. Obtain a valid access token through your own registered Kite Connect app and official login flow (https://kite.trade/docs/connect/v3/user/). Keep credentials on your local machine, never in the browser, repository, chat or Railway. The session normally expires the next morning at 6 AM per Kite documentation.

From the frontend directory, after installing the project's dependencies, set the following environment variables privately in your shell:
- KITE_API_KEY
- KITE_ACCESS_TOKEN
- KITE_EXPECTED_USER_ID (your actual Kite account ID, verified against the profile response)

Run: node --import tsx scripts/zerodha-snapshot.mjs /path/to/new-private-holdings.csv

The output file must not already exist. It contains sensitive portfolio data, not API credentials. Import using Portfolio → Broker snapshot with the same account alias used for previous imports, review the quantity/cost changes and manually confirm. Keep the CSV private. No automatic application, sale, removal, or orders.

The bridge refuses an empty account, non-NSE, unsettled or sold-during-session holdings, price discrepancies, MTF and collateral ambiguity, invalid quantity/cost, or account mismatch. Resolve these manually rather than treating a partial export as a full account. Currently only settled NSE CNC equity is supported. No live broker test is performed in CI; tests use synthetic responses. Official holdings docs: https://kite.trade/docs/connect/v3/portfolio/.
