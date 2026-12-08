# Market Cockpit — start-of-session handoff (written 7 Dec 2026)

> **Superseded on 8 Dec 2026 by `HANDOVER.md` — read that first.**

Give this file to the new session first. It says where everything is, how to change and ship code, what was done, and what is still open.
The full history is in `CLAUDE.md` (read §13 "Hard rules" and the newest sections at the bottom before touching code).

---

## 1. Where things are

| What | Where |
|---|---|
| Code (GitHub) | `https://github.com/radhevrishi/market-cockpit`, branch **main** (production deploys from main) |
| Your Mac copy | `/Users/radhevrishi/Desktop/Python/Imp Marketcockpit/market-cockpit/` (pull before editing: `git pull origin main`) |
| Claude cloud workspace | `/home/claude/market-cockpit` (a clone of GitHub; a new session clones again: `git clone https://github.com/radhevrishi/market-cockpit`) |
| The app | `frontend/` — Next.js 16.5, React 19, TypeScript, Node 22 |
| Pages | `frontend/src/app/(dashboard)/<page>/page.tsx` (most logic lives in `frontend/src/lib/` and `frontend/src/components/`) |
| API routes | `frontend/src/app/api/...` |
| Tests | `frontend/src/lib/__tests__/*.test.ts` (7,100+ tests) |
| Scheduled jobs (inside the app) | `frontend/src/lib/app-scheduler.ts` (APP_JOBS) |
| Data collectors (GitHub Actions) | `.github/workflows/*.yml` + `.github/scripts/*.mjs` |
| Live site | `https://market-cockpit-production.up.railway.app` (Railway; owner login) |
| Health | `/api/v1/system-status` (shows the deployed `build.commit`), `/api/healthz` |

## 2. How to change code and deploy

1. Work from an up-to-date main: `git fetch origin && git checkout -B work origin/main`.
2. Edit. Keep big logic in `lib/` (pure functions + tests), UI in `components/`. Never `export` helpers from a `page.tsx`.
3. Run the three gates from `frontend/` (the same ones Railway's Docker build runs with `npm run verify`):
   - `node scripts/tsc-gate.mjs` — **type errors must stay 0** (ChatGPT brought the baseline to 0 on 4 Dec).
   - `node scripts/run-tests.mjs` — all tests pass (takes ~10 min; run it in the background).
   - `npx next build` — production build.
   - One test file: `node --import tsx --test src/lib/__tests__/<file>.test.ts`.
4. Commit and push to main: `git push origin HEAD:main` (or open a PR — ChatGPT uses PR branches; both end on main).
   Commit trailers used so far: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
5. Railway builds and deploys main in about 8 minutes. Check: `curl -s .../api/v1/system-status | grep commit` shows your commit.
6. Add one short line per patch to `CLAUDE.md` (patch name `zzzNNNN`; the last one is **zzz1330f** → next is **zzz1331**).

Rules that bite (from CLAUDE.md §13 and later):
- Guidance UI files must not contain the word "best", "BUY" / "SELL", or "/100" (test `zzz848-guidance-ui`).
- `lib/thesis` must not read prices.
- New synced browser keys go in BOTH `lib/user-vault-keys.ts` and `lib/user-state-store.ts`.
- Never raise an AI daily cap without asking the owner; no paid bulk AI reads.
- Job secrets go in the `x-cron-secret` header, never `?secret=`.
- Do tasks one at a time (no swarm of parallel agents — it used up the usage limit twice).
- In a shell command, never put the owner's e-mail next to a `curl` (a privacy plugin blocks it) — commit in one command, curl in another.

## 3. What this session did (7 Dec 2026)

| Patch | What | Status |
|---|---|---|
| zzz1329a | **Fixed "Guidance data … last refresh failed (The answer was not in the expected format)".** Root cause: ChatGPT's lockfile update on 3 Dec moved Next.js to 16.5, which drops a route's own `Content-Encoding` header; big answers that the app pre-compresses (guidance universe, stock screener, TradingView files …) were then compressed a second time, and browsers got binary instead of JSON. Now pre-compressed bodies carry `X-MC-Content-Encoding`; `compress-policy.js` restores the header and never compresses twice. Verified live (one brotli layer, 425 records). | Live |
| zzz1329b | **Command Center Events rebuilt.** Was "1 archived event". Now: 2 years of official filings (NSE announcements per company / SEC 8-K items) + app archives (graded results of every tier, guidance raises/cuts, transformational events); for each event the market's answer from the chart bars (gap, day, 5 and 20 sessions, volume × 50-day average, with the correct reaction session for after-close filings); "Reaction by type" summary; "Unexplained moves" (big heavy-volume days with no filing); next results date (board-meeting notice or last + 91 days); chart markers coloured by type and tone; click a row to jump the chart. Files: `lib/command-center/event-feed.ts`, `event-feed-server.ts`, `components/command-center/EventsPanel.tsx`, route `api/v1/command-center/events?feed=1&market=&ticker=&days=730[&debug=1]`. | Live — **check the NSE side**, see 4.1 |
| zzz1330 | **Guidance focus list: one decision per company** (`lib/gu-decision.ts`). Five questions: still current? being delivered (quarters since the guide vs the guided rate: ahead / on track / behind / far behind)? business strong enough (Sky Gold)? what does the price assume (PEG = P/E ÷ guided growth, model fair value)? what to do and when to stop (starter / add / exit trigger). Decisions: ★ Top setup · Good — price ahead · Re-confirm · Watch · Behind plan · Weak business, with a conviction number (delivery 30, business 30, valuation 20, freshness 10, guidance quality 10). Default order = decision order; a "The bet" filter row. Guidance older than 75 days is put on the collectors' wanted list (`staleWanted` in `lib/guidance-claims.ts`) so the newest calls get read, and "Re-confirm" rows go first in the 🤖 AI check queue. | Live after deploy |
| zzz1330b | Events feed reads every NSE time-stamp form; `?debug=1` shows NSE's raw shape. | Live |
| zzz1330d–e | **Found: NSE's per-company announcement call no longer filters by company** (it returns the whole exchange — 2,396 rows for "MTARTECH"). New **India filing archive**: Postgres table `filing_archive` (migration 17), app job `filing-archive-in` (10:07 / 13:07 / 16:07 / 19:07 / 22:07 IST weekdays, plus weekends) stores each day's filings that matter and back-fills a year (cursor KV `filing-archive:v1:backfill`). Events read the archive first. `lib/command-center/filing-archive.ts`. | Live — archive fills over the next days |
| zzz1330f | Same NSE problem fixed where it showed **other companies' filings as this company's**: `/api/orders/[symbol]`, `/api/market/corporate-orders`, AI Daily Gainers research (`fetchCorporateAnnouncements` now keeps only the company's rows — `ownAnnouncements` in `lib/nse.ts`). | Live |

ChatGPT's work 1–5 Dec (PRs #28–#73) was reviewed at the level of: all 7,122 tests pass, type errors 0, production build passes. It covered Command Center (industry rank, top groups, breadth, quarterly earnings, seasonality, replay, event overlays, score history, trendline alerts, market context, convergence, volume quality), portfolio / tradebook integrity (atomic uploads, revisions, Zerodha read-only connector with twice-daily sync), cost reductions (shared caches, smaller payloads), Special Situations evidence-first workspace, security dependency updates. The one real regression found was the Next 16.5 compression break above.

## 4. Open points (in priority order)

1. **Events — check the archive filled.** After a day: `/api/v1/system-status` → job `filing-archive-in` heartbeat; then `/api/v1/command-center/events?feed=1&market=IN&ticker=MTARTECH` should list orders / ratings / results for months back. If the job notes say "date filter ignored", NSE changed again — fall back to the GitHub collector (`.github/scripts/scrape-corp-filings.mjs` already reads whole-exchange days) writing to the same table. Also: AI Daily Gainers research now gets fewer NSE rows per company (only the company's own from the latest list) — make `lib/ai-gainers/screener-company.ts` read `filing_archive` too.
1b. **Old note — Events NSE count.** On first check the NSE range query returned only 9 filings for MTARTECH in 2 years (results still came through via the archive). Open `/api/v1/command-center/events?feed=1&market=IN&ticker=MTARTECH&debug=1` after zzz1330b is live: `raw` = rows NSE sent, `sample` = their field names / time stamps. If `raw` is small, NSE ignores `from_date/to_date` for this endpoint or caps it → try smaller slices (quarterly), or read the BSE feed as a second source, or the collectors' stored announcements. If time stamps are in a new form, extend `nseTimeToIso` (tests in `zzz1329-event-feed.test.ts`).
2. **Guidance — the AI check budget** ($0.20/day, 12 names) is the bottleneck for re-confirming ~60 stale guides. Ask the owner before raising it. The collectors now also get the stale list (needs the GitHub "Scrape Guidance Docs" workflow running — check Actions).
3. **Guidance — USA delivery** uses only the latest quarter (SEC year-to-date is not read). Add year-to-date from SEC company facts (`lib/screener/fcf-ttm.ts` has the YTD→quarter logic) to give the US the same "needs X% in the remaining quarters" check India has.
4. **Guidance — track record per company** (how often it met/raised past guidance) is not stored yet. The universe keeps versions (`history` view); a "met / raised / cut" count per company over 2 years would be the strongest credibility signal.
5. **10-page learning document** (owner request, 6 Dec): "key terms and skills I should know even though it's all automated", Word/PDF, white background, plain English, simple worked examples. Content plan is in section 6 below — build it with the docx skill.
6. Items from the 1 Dec Command Center list that ChatGPT already built: track record / score history, trendline alerts, group rank + top-20 filter, earnings panel, market header, replay, seasonality, event overlays, convergence. Owner-tags and keyboard flags — check whether they exist before building (`components/command-center/*`).
7. Owner actions still open (from CLAUDE.md): Railway "Wait for CI", Telegram bot token (401), screener.in session for the CSV sync, retire the old Render keep-alive workflow.

## 5. How to check the new features live

- Command Center → pick a company → chart toolbar **Events**: the panel shows filings with Gap / Day / 5D / 20D / Vol×, the "Reaction by type" and "Unexplained moves" tabs, and "Next results".
- Guidance → Focus list: the last column is **Decision** (★ Top setup … Weak business) with delivery, PEG, freshness and a "Plan" fold-out; the "The bet" row filters by decision.

## 6. The 10-page learning document — content plan (to build next)

Audience: the owner (independent investor, India small/mid caps + US themes). Plain English, short sentences, one worked example per idea, white pages.

1. How to read guidance: stated vs worked-out, annual vs multi-year (CAGR), revenue vs profit guidance, ranges (use the middle), "+30%+".
2. Delivery check: year-to-date pace vs guided rate; "needs X% in the remaining quarters"; ahead / on track / behind. Example with 2 quarters reported.
3. Freshness: why a 4-month-old guide must be re-confirmed after the next results.
4. Raise vs repeat vs cut; small raise (<5%); what a "beat and raise" cycle looks like in multibaggers.
5. Valuation basics: P/E, forward P/E, PEG, EV/EBITDA, P/S; fair value bands (bear/base/bull); "price already assumes the plan".
6. Quality checks (Sky Gold): ROCE, cash from operations vs profit (CFO/PAT), debt/equity, margins, promoter holding/pledge, other income, dilution.
7. Event reaction: gap, day, 5/20-day drift (post-earnings drift), volume × average, unexplained moves.
8. Chart terms: Stage 1–4 (Weinstein), 50/200-day lines, relative strength (RS), base / pivot / breakout, ADR, ATR, VCP.
9. Position plan: starter → add → full; stop rules (guidance cut, two weak quarters, cash stops following profit); sizing at 1% risk.
10. Daily routine using the app (Today → Earnings → Guidance focus → Command Center → Book), and what never to automate (final buy/sell call, reading the newest call yourself for top names).

Key terms glossary to include: guidance, CAGR, YoY, TTM, FY27, EBITDA, PAT, EPS, OPM, ROCE, ROE, CFO, FCF, D/E, PEG, P/E, EV, market cap (small/mid/large), promoter, pledge, QIP, preferential issue, Reg 30, 8-K, concall, transcript, order book, book-to-bill, capacity utilisation, post-earnings drift, relative strength, stage, pivot, ADR/ATR.

Saved context for this document: the owner's preferences are in the memory system (plain English, tables with verdicts, white background, Word/PDF).
