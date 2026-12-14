# Market Cockpit customer invitations

This is a separate customer application. The owner dashboard manages accounts under **Settings → Customers**. No customer session grants access to the owner dashboard. Customers can use their personal ticker list, a P/E calculator, or both. The portal does not include feeds, charts, broker accounts, order placement or outbound messaging.

## One-time setup on Railway

Use a staging environment and disposable accounts first. These steps require new hosting and PostgreSQL resources and may incur costs. Use a separate HTTPS origin for each app. Keep the existing owner domain private.

1. In the same Railway project and environment, add a dedicated PostgreSQL service called `CustomerDB`. Keep the original application database unchanged. Restrict access to the two services that need it.
2. Connect a new service to the repository revision containing this directory. Set its root directory to `/customer-portal`. Set its config file path to `/customer-portal/railway.json` so it uses the customer health check instead of the root project's settings. Use the Dockerfile inside the customer directory. The pre-deploy command is `npm run migrate`. The start command is `node server.mjs` and the health check is `/health`.
3. Generate an HTTPS domain for the customer service under Settings → Networking. The customer service listens on Railway’s PORT. Use a stable production domain before creating real links. Replace every sample address below with the actual origin, with no trailing path or query.
4. Configure the variables below. Set references to the customer database inside Railway. Do not copy database credentials into client settings, messages or Git.
5. Deploy the customer service first. Verify the health check passes and the public root displays **Customer sign-in**. Configure the owner service separately, retaining the existing build context, owner login and application database. The owner build must include the new settings panel and API route. The optional public link is compiled at build time.
6. Before accepting real customers, rotate any owner password previously shared, review owner access, configure backups and test each permission with two disposable customers. Check retention, hosting and any regulatory requirements for the data you collect. Do not use the test switch in a deployed service.

| Variable | Customer service | Owner service |
| --- | --- | --- |
| CUSTOMER_DATABASE_URL | `${{CustomerDB.DATABASE_URL}}` | `${{CustomerDB.DATABASE_URL}}` |
| CUSTOMER_ORIGIN | Actual customer HTTPS origin | Same customer origin |
| CUSTOMER_ADMIN_ORIGIN | Leave unset | Actual owner HTTPS origin used by the browser |
| NEXT_PUBLIC_CUSTOMER_URL | Leave unset | Optional customer origin for a public sign-in link on the owner page |
| DATABASE_URL | Leave unset | Existing owner database only |
| MC_SITE_PASSWORD | Leave unset | Owner service only |

The customer service does not need the owner's data, keys or provider tokens. Do not attach the customer domain to the owner service. If the owner panel says invitations are off, check both origins and the dedicated database reference. If a form says to use the owner dashboard, use the exact origin in CUSTOMER_ADMIN_ORIGIN.

## First invitation

1. Open **Settings → Customers** in the owner dashboard. Customers opens first. You can also use **Owner → Customers** on desktop or **Menu → Customers** on a phone. If you see **Set up customer access**, follow the setup steps above. Choose a username with 3 to 40 characters, starting with a letter or digit. Letters are lowercased. Digits, dots, underscores and hyphens are supported. Select one or both permissions.
2. Choose **Create invitation → Copy link**. Share that exact link privately with the intended person. The recipient needs the complete link including the part after the hash. Anyone with the link can claim it first. Each link works once for 48 hours. No message is sent automatically.
3. The customer opens the invitation, saves their username, creates a password of 12 to 128 characters and signs in. For subsequent visits, they use the customer site root and their own credentials. Use **Returning customers → Copy sign-in address** to copy that address. Never share the owner address or password.
4. Select **Refresh** in the owner panel. An accepted account shows **Active**. **New link** replaces an unused or expired invitation. **Remove** cancels an unclaimed invitation or permanently deletes an account and its watchlist from active storage. Prefer **Suspend** for temporary loss of access. **Resume** permits a fresh sign-in.

The owner cannot retrieve the original link after hiding it. Customer passwords are stored as salted scrypt hashes. Session and invitation tokens are stored as digests. Session lifetime is 12 hours. Suspension invalidates sessions on the server. An already open page can still show previously loaded data until its next request or refresh. No self-service password reset is included. Do not delete a customer's watchlist as a password recovery shortcut.

## Local verification

Use Node 22 or later. Run `npm ci` in this directory. For isolated tests set `PORTAL_TEST_DATABASE_URL` to a disposable PostgreSQL database on loopback with a name ending in `_test` or `_demo`. Run `npm test`. It creates the schema and tests an expired invitation, concurrent activation, password and origin checks, access control, suspension and deletion. It skips if the test database is not configured.

For manual testing, use a separate loopback customer database, set the two origins to different loopback hosts, and set `MC_LOCAL_PORTAL=1` on both local processes only. Run `npm run migrate` before `npm start`. Test sign-in, invitation replacement, the disabled-feature response and the 48-hour expiry rule with synthetic accounts before releasing.
