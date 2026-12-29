# Market Cockpit — HANDOVER (start here)

**Written 8 Dec 2026 (Claude, session after zzz1343).** Give this file to a new Claude session or project first.
When the owner says **"continue"**, the next session should:
1. Read this file.
2. Do the "Start of every session" steps (section 3).
3. Pick up section 8 ("Open work") from the top, unless the owner names something else.

Detailed history of every patch is in `CLAUDE.md`, starting at §24; one line per patch, newest at the bottom. This file is the summary.

---

## 1. Who and what

| | |
|---|---|
| Owner | Rishi (also "Radhev"). Independent investor in Kassel, Germany. India small/mid caps (Zerodha) + US thematic names (IBKR). |
| Product | **Market Cockpit**: his private research dashboard for India + US equities. It covers earnings grading, guidance, conviction lists, screeners, charts, catalysts, the market regime, and his book. |
| Live site | **https://market-cockpit-production.up.railway.app** (Railway). Login needed; only the owner uses it. |
| Code | **https://github.com/radhevrishi/market-cockpit**, branch **`main`**. Production = main. |
| Owner's Mac copy | `/Users/radhevrishi/Desktop/Python/Imp Marketcockpit/market-cockpit/` |
| Cloud workspace | `/home/claude/market-cockpit` (a clone; a new session clones again) |
| Health pages | `/api/healthz` (alive), `/api/v1/system-status` (build commit, memory, AI spend, jobs, fetch meter), `/system` page |

### How the owner wants to work (follow these)
- Plain, simple English. Short sentences. Ranked tables with clear verdicts. Explain investing terms simply.
- **Small and mid caps only** in rankings (no large caps).
- **Deploy yourself**: push to main, wait, confirm the live commit. Don't hand him patches or Mac commands.
- Do tasks **one after another**. Do not launch many parallel agents (that used up his usage limit twice).
  - One helper agent on the Sonnet model for low-level checking is fine.
  - Use Fable 5.2 for reviews of big or critical work when it is available.
- **Never raise an AI daily spending cap without asking.** No paid bulk AI reads without asking.
- Never enter passwords, tokens or secrets. Never put his e-mail in a shell command.
- Deliverable documents: Word or PDF, white background (no dark fills).

---

## 2. Folders and files

| What | Where |
|---|---|
| The app (Next.js 16.5, React 19.2, TypeScript, Node 22) | `frontend/` |
| Pages | `frontend/src/app/(dashboard)/<page>/page.tsx` |
| API routes | `frontend/src/app/api/...` |
| Logic (pure functions, tested) | `frontend/src/lib/` |
| UI parts | `frontend/src/components/` |
| Tests (~7,200, node:test) | `frontend/src/lib/__tests__/*.test.ts` |
| Navigation (7 hubs → tabs) | `frontend/src/lib/nav-hubs.ts` |
| Merged pages (old address → workspace tab) | `frontend/src/lib/page-merges.ts` |
| Scheduled jobs (run INSIDE the app) | `frontend/src/lib/app-scheduler.ts` (`APP_JOBS`). Read-only list: `GET /api/v1/cron/schedule` |
| Data collectors (GitHub Actions) | `.github/workflows/*.yml` + `.github/scripts/*.mjs` |
| Cloudflare workers (relay, movers, guardian) | `workers/` |
| Database | Railway Postgres (migrations in `frontend/src/lib/db-migrate.ts`). The key-value store also lives in Postgres (`lib/kv-pg.ts`); Upstash is no longer used. |
| Deploy config | `railway.json` (health check `/api/healthz`), `frontend/Dockerfile` (runs `npm run verify` = tests + type gate + build) |
| Patch history | `CLAUDE.md` (huge; §13 = hard rules; newest notes at the bottom) |
| Older handoff | `NEXT_SESSION.md` (7 Dec; replaced by this file) |

---

## 3. Start of every session (copy exactly)

1. **Get the repository.**
   - In a Claude cloud session, call the `add_repo` tool with owner `radhevrishi`, repo `market-cockpit`, access `push`.
   - Then: `git clone https://github.com/radhevrishi/market-cockpit /home/claude/market-cockpit`.
   - If it already exists: `cd /home/claude/market-cockpit && git fetch origin && git checkout -B main origin/main`.
2. **Install:** `cd frontend && npm ci` (Node 22).
3. **Read:**
   - this file;
   - `CLAUDE.md` §13 (hard rules);
   - the last ~60 lines of `CLAUDE.md`.
4. **Check the live state:**
   - `/api/v1/system-status`:
     - `build.commit` should equal the top of `git log`;
     - check `memory`, `anthropicSpend` and the job heartbeats.
   - The owner's browser (Claude in Chrome) is usually signed in to the site. Use it for live checks, read-only unless asked.

## 4. How to change code and deploy (automatic)

1. Edit:
   - big logic in `lib/` (pure functions + a test);
   - UI in `components/` or the page.
   - **Never `export` anything except the default from a `page.tsx`.**
2. Run the three gates from `frontend/`. These are the same checks Railway runs, and a red gate = failed deploy.
   - `node scripts/tsc-gate.mjs` → must say `type errors: 0 (baseline 0)` / `type gate OK`.
   - `node scripts/run-tests.mjs` → all pass. It takes ~4–10 min; run it in the background if needed.
   - `npx next build` → exit 0.
   - One test: `node --import tsx --test src/lib/__tests__/<file>.test.ts`.
3. Commit and push straight to main:
   - Commit: `git add -A frontend/src && git commit -m "zzzNNNN: what changed"`.
   - Message trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
   - Push: `git push origin HEAD:main`.
4. **Railway deploys automatically** in ~7–9 min. Confirm:
   - `curl -s https://market-cockpit-production.up.railway.app/api/healthz` shows a small `up_s` (fresh start);
   - `/api/v1/system-status` `build.commit` = your commit.
5. Add one line for the patch to the bottom of `CLAUDE.md`, and update this file's sections 7–8.
   - **Patch numbering:** last used **zzz1382** → next is **zzz1383** (check `git log origin/main` — other threads number patches too).
   - A push of only `CLAUDE.md` / `HANDOVER.md` also redeploys (harmless).

### Hard rules that bite (tests enforce most)
- Guidance UI files must not contain "best", "BUY"/"SELL" or "/100" (test zzz848).
- `lib/thesis/*` must never read prices or market cap.
- New browser keys that should sync across devices go in BOTH `lib/user-vault-keys.ts` and `lib/user-state-store.ts`.
- Job secrets go in the `x-cron-secret` header, never `?secret=`.
- A route that sends pre-compressed text must use `sendText(..., compressKey)`. That adds `X-MC-Content-Encoding`. Never set `Content-Encoding` by hand.
- Long CPU loops inside jobs must `await yieldToServer()` (`lib/screener/yield.ts`), or the whole site freezes.
- India company matching: never take result #1 of a screener.in search (`lib/screener-slug-pick.ts`).
- India digit-leading tickers exist (`360ONE`, `5PAISA`). Ticker regexes must start with `[A-Z0-9]`.
- New pages must be added to a hub in `nav-hubs.ts` (test zzz1294) and get a `TAB_FEEDS` entry in the Intelligence engine (test zzz1310).
- Adding a page to a workspace = a tab in the host page + a `PAGE_MERGES` entry (test zzz1296).

### Environment variable NAMES (values are in Railway; never ask for or print values)
- **Core:** `DATABASE_URL`, `CRON_SECRET` (service key; GitHub has the same value), `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` (AI), `PROXY_URL` + `PROXY_SECRET` (Cloudflare relay for NSE).
- **Notifications:** `TELEGRAM_BOT_TOKEN*` / `TELEGRAM_CHAT_ID*`, `RESEND_API_KEY` / `NOTIFY_EMAIL_TO` or `SMTP_*`.
- **AI daily ceilings (do not raise without asking):**

  | Variable | Value |
  |---|---|
  | `GUIDANCE_EXTRACT_DAILY_USD` | 0.25 |
  | `US_AUTO_READ_DAILY_USD` | 0.30 |
  | `GU_AI_CHECK_DAILY_USD` | 0.20 |
  | `US_GUIDE_CHECK_DAILY_USD` | 0, so off |
  | `SEARCH_EMBED_DAILY_USD` | 0.10 |

---

## 5. Architecture in one page
- **One Railway web service** runs the Next.js app *and* the in-app scheduler (`app-scheduler.ts`, ~40 jobs with heartbeats).
  - Heavy jobs run inside the web process, so they must yield (see the rules above).
  - The memory guard defers jobs when the heap is high and restarts the process if it is stuck (`shouldSelfRestart`).
- **Railway Postgres** holds the important data:
  - `user_state` (the owner's lists, synced from the browser);
  - `intel_event`, `ai_extraction`, `transformational_event`, `capex_event`, `filing_archive`, `screener_snapshot` / `screener_store`, `price_alert*`, `tradebook_*`, `fii_*`;
  - `kv_store` (key-value).
- **GitHub Actions collectors** cover what the server cannot reach:
  - NSE/BSE filings, guidance documents, FII/DII, news;
  - nightly encrypted backup with a restore test.
  - They post to the app with `CRON_SECRET`.
- **Data sources:**
  - NSE (no-cookie calls, relay fallback), BSE (often refuses the server), screener.in company pages (stored, re-read ~weekly);
  - Yahoo (daily bars), SEC EDGAR (US filings, company facts), Nasdaq (US calendar / list), FRED (macro).
- **AI:** OpenAI gpt-5-mini / Claude Haiku via `lib/anthropic-meter` (every call metered; spend in `system-status → anthropicSpend`). December to the 8th: **$3.94 in total**.
- **Browser state:** localStorage keys `mc:*` / `mb_*`, synced to Postgres by `lib/user-vault-client.ts`.

---

## 6. Every tab and what it does

Navigation = **7 hubs** (top bar) → sub-tabs. A US twin is reached with the IN / US switch on the same tab.

### 🛩️ Today — what needs doing now
| Tab | Address | What it does |
|---|---|---|
| Action Cockpit | `/cockpit` | Today's actions: held + bench names near 21/50/200-day entries (India + USA), signal stacks, conflicts, FYI. |
| Daily Ideas | `/ideas` (+ `?view=ranking`, `?view=picks`) | Intelligence ranking across all tabs' signals (families: earnings, guidance, events, radar, setups, momentum…); Best Picks daily email (job 13:40 UTC weekdays) with its full scoring. |
| Home Dashboard | `/` | Hub tiles, movers with "why", earnings today, in-play news, pipeline health. |
| Signals | `/orders` (`/signals`) | Filing-based signals (orders, deals, governance) after precision filters; trading desks and same-day round trips removed. |
| Alerts | `/alerts-center` | Rule alerts + price alerts (minute checks, phone push, exchange calendar). |
| Weekly Review | `/weekly-review` | Sunday ritual: book snapshot, decay changes, stale bench, conflicts to resolve. |
| Calendar | `/calendars` | Results / board-meeting calendar (India + US). |

### 📅 Earnings — results, guidance and the moves they cause
| Tab | Address | What it does |
|---|---|---|
| Earnings Ops | `/earnings-opportunities` · US `/us-earnings-opportunities` | Per-day graded results (BLOCKBUSTER / STRONG / MIXED / AVOID); `?d=YYYY-MM-DD`. India figures from screener.in or results PDFs; US from SEC. |
| Conviction Beats | `/watchlists?tab=conviction` · US `/us-conviction-beats` | His bench: BLOCKBUSTER/STRONG names that pass his Quality Preset (CFO/PAT ≥ 0.5, Rule of 40 ≥ 20, D/E ≤ 0.5, Stage 2, liquidity, ≤ ₹30,000 Cr / $10B). Has a Conviction Analytics tab. |
| Guidance | `/guidance` | Guidance upgrades universe + focus list with one decision per company (Top setup … Weak), Sky Gold score, fair value, delivery vs guide, track record, AI check. |
| AI Daily Gainers | `/ai-gainers` | Each day's gainers researched for the catalyst (filings + AI read), ranked queue, turnaround filter. |
| Transformational Gainers | `/transformational-gainers` | 60-day board of events that can change future earnings; multibagger chance, Next PGEL, **Next Cupid** score + whole-market Cupid scan, since-added return, forensic (bankruptcy) score, Watch/Reject marks. |
| Transformation Radar | `/concall-intel?tab=radar` | Concall / presentation documents read for real business change (mix shift, new segment, capacity step); confirmed vs research watch. |
| Concall Intelligence | `/concall-intel` | Live NSE/BSE filing feed classified (orders, ratings, capex, buybacks…), analytics, warrant module, company library. |
| Research | `/research` | Document search (embeddings) + AI Research Desk. |
| Earnings Hub | `/earnings-hub` | Scan, calendar, PEAD, Concall AI upload with inline valuation. |

### 💼 My Book — what he owns and why
| Tab | Address | What it does |
|---|---|---|
| Portfolio Book | `/portfolio` · US `/us-portfolio-book` | Holdings, P&L, freshness. |
| Tradebook | `/portfolio?tab=tradebook` | Zerodha tradebook files → returns by year, XIRR, splits/bonus handling, stock analytics, performance vs index. |
| Portfolio Catalysts | `/portfolio-catalysts` · US `/us-portfolio-catalysts` | Thesis ledger per holding checked against each quarter's filings (no prices used); bench / watchlist views; US filings auto-read daily ($0.30 cap). |
| Exit Radar | `/exit-radar` | Fundamental exit reviews (never price-based). |
| Exit Rule (EMA) | `/exit-rules` | His EMA-based exit rule tracker. |
| Portfolio Fundamentals | `/fundamentals?scope=portfolio` | Fundamentals tables for book / watchlist / universe, sessions under 50/200-day. |
| Watchlist | `/watchlists` | Watchlist with quotes, % from averages, review changes. |
| Price Alerts | `/alerts-center?view=price` | Price alerts. |
| Journal | `/journal` | Decision logbook (BUY/WATCH/REJECTED with bull/bear/change-mind) + activity. |
| Risk & Book Tools | `/book-tools` | Risk, position sizing, coffee can, tax planner, book watch. |

### 🔍 Discover — find new names
| Tab | Address | What it does |
|---|---|---|
| Screeners | `/screeners` | Stock Screener (his 40 TradingView screens rebuilt on our data, India + US), Pine pattern screens, screener.in screens. |
| Company Lab | `/company-lab` (+ `/stock-sheet`) | Per-company deep card: score, red flags, forensic score, FCF vs price, layouts, reject list. |
| Multibagger | `/multibagger` (+ screens, `/rerating`) | India + USA multibagger scoring from our snapshot, analytics buckets, Technicals tab. |
| Capex Tracker | `/capex-tracker` | Capex news (automatic) + scoring of every company building capacity; Best ranked tab. |
| Future 100-baggers | `/hundred-baggers` | 100-bagger framework screen. |
| Inflection Radar | `/inflection-radar` | Industry inflection signals from news → supply-chain map, India + USA tabs. |
| Choke-Point Themes | `/news?choke=1` | Weekly bottleneck themes and their first-stage names. |
| Warrants | `/warrants` | Warrant / preferential issues register: price vs issue, in the money, deadlines, verdict. |
| Special Situations | `/special-situations` | Event-driven deals (M&A, demergers, open offers) with playbooks and merger-arb maths. |
| Event Trackers | `/event-trackers` | Strategic hires, marquee capital, pharma approvals. |

### 📈 Charts — price action
| Tab | Address | What it does |
|---|---|---|
| Command Center | `/command-center` | His TradingView-style workspace: screens + 1/2/4 charts + buy score + forensic (bankruptcy) score + trade plan + events panel + drawings. Full screen. |
| Charts + Watchlist | `/charts` (+ `/charts/grid`) | Single chart with overlays (lines, patterns, stage, VWAPs) and chart lists; multi-chart grid. |
| Technicals | `/multibagger?tab=technicals-ind` / `-usa` | Technical rows (stage, RS, VCP score, patterns) for the universes. |
| RS Scanner | `/rs-scanner` | Relative strength, RS line new highs, top groups. |
| Movers | `/market-snapshot?tab=movers` | India + US movers with "why". |
| Options Ideas | `/options-ideas` | Back-tested option setups (grades A+…C), market panel, chains, sizer. |
| Entry Desk | `/cheat-entry` | Support entries, oversold bounces, breakouts & retests (VCP, multi-year) with size and stop. |

### 🌐 Markets & News — regime, flows, themes
| Tab | Address | What it does |
|---|---|---|
| Rotation & Leadership | `/market-leadership` | One screen: market state bar → rotation map and matrix (themes + industries) → leaders with a 0–100 score; daily feed, automatic lists, exports. Tabs: theme evidence, theme cycle, large leaders + holdings, risk & breadth, performance, past cycles, USA vs India, daily brief. |
| Macro Cycle | `/macro` | FRED + Yahoo macro cycle, risk tilt, playbook. |
| Market Cycles | `/market-cycles` | Static handbook of past cycles. |
| Flows | `/flows` | FII / DII flows, smart money (bulk/block deals), IPOs. |
| Market Snapshot | `/market-snapshot` | Breadth, RRG, in-play, movers. |
| News Feed | `/news` | Classified news with lifecycle, saved views, triage. |
| Bottlenecks | `/bottlenecks` | Bottleneck themes + workbench. |
| Budget Intel | `/budget-intel` | Budget/policy beneficiaries. |

### 🧮 Tools & Learn
| Tab | Address | What it does |
|---|---|---|
| Valuation | `/valuation` | Calculators (multiples, intrinsic, decide: scenarios / entry price / sensitivity, football field), Auto-Valuation from uploads, Learn. |
| Simulators | `/simulators` | Return simulator etc. |
| My System | `/my-system` | Playbook, stress, investing OS, journey. |
| Library | `/library` | Learning pages (earnings mastery, masterclass, Baid, volume rules, bottom picking…). |
| Earnings Trigger | `/earnings-trigger` | Upload analyzer for a results/concall document. |

### System (small group)
`/system` (status · health · pipelines · AI runs · screens), `/settings`, `/guidance-diagnostics`.

---

## 7. What was done in the last sessions (newest first)
- **29 Dec 2026, zzz1485:** week, month and year review that fills itself, open market first on Home, closed days and old data announced, list keys on every page, same spot after going back, kept filters, files dropped anywhere, pages that refresh and repair themselves. Details: bottom of CLAUDE.md.
- **29 Dec 2026, zzz1483 / 1484:** price alerts that set themselves for every holding, trades noted by themselves, one morning and one evening message with a choice per topic, page for all automatic jobs (System → Automatic jobs). Details: bottom of CLAUDE.md.
- **29 Dec 2026, zzz1482:** commands in the search box, quick card on every company link, second tries for jobs, fault messages by e-mail in plain words, NSE holidays 2027. Plan of 109 points for 29 to 31 Dec: Claude Doc “Portal automation plan, 29 to 31 December”. Details: bottom of CLAUDE.md.

| Patch | Date | What | State |
|---|---|---|---|
| zzz1490 | 29 Dec | **New tab Multibagger Bets** (`/bets`): his ten questions for every small and mid cap, with entry plan and an honest test of the chart rules. Details: bottom of CLAUDE.md. | Live |
| zzz1492 | 29 Dec | **Multibagger Bets, second round**: catalyst in every row, measured chance of an entry signal, closest names first, five rules repaired. Details: bottom of CLAUDE.md. | Look at the first live lists |
| zzz1493 | 29 Dec | **Multibagger Bets**: orders and new plants told in calls and presentations are read, weak sentences removed. Details: bottom of CLAUDE.md. | Live check in the thread |
| zzz1494 | 29 Dec | **Multibagger Bets, every line checked**: order sizes per year, totals of a period marked, failed breakouts and usual chance corrected. Details: bottom of CLAUDE.md. |
| zzz1474 | 28 Dec | **One daily action list** on Home and the Action Cockpit: buy, add, trim, sell or wait for every holding and a few new names, with reasons and amounts. Details: bottom of CLAUDE.md. | Live |
| zzz1481 | 28 Dec | **Forensic (bankruptcy) score tested again**, points unchanged: USA 78% of bankruptcies caught a year ahead, India 39% (60 or less: 67%) of 57 first defaults with sourced dates. |
| zzz1462 | 25 Dec | **Why I own it** (Journal): a reason and rules for every holding, checked against results, guidance, debt and forensic score; warnings on Home, Cockpit, phone, morning mail. | Live |
| zzz1429 | 22 Dec | **Guidance Upgrades: Raise board**. Every raise, cut and repeat of 120 days, one explained score, test of what the shares did afterwards; misread figures (ratios, years, page numbers) thrown out at the source. | Live |
| zzz1430 | 22 Dec | **Guidance scores rebuilt**. Sky Gold, Multibagger, Opportunity, price against peers, Decision and an overall score on the Raise board and in Focus from one calculation; missing USA figures filled; tested on 5 years and 118 raises. | Live |
| zzz1433 | 22 Dec | Forensic score, US debt: "no debt line found" is no longer read as "no debt" (Ford), and debt filed only as convertible notes, bank loans or credit lines is counted. Points unchanged. | Live |
| zzz1431 | 22 Dec | **Command Center control panel**. Second view with eight cards in one form: holdings, spread, risk, correlation, style, alerts, Multibagger, position size. Two Multibagger restore bugs fixed. | Live |
| zzz1432 | 22 Dec | **Every price list tested**. 77 lists of RS Scanner, Chart Patterns and Command Center run again on 36 past dates in India and the USA; result under each list. Almost none has a proven edge. RS Scanner readable on the phone. | Live |
| zzz1434 | 22 Dec | **Existing Command Center rebuilt in place**: phone list and chart usable, one screen button, buy score v2 (small link in India, none proven in the USA). Details: bottom of CLAUDE.md. |
| zzz1435 | 22 Dec | **Links to a company open that company** (Command Center, Charts, Earnings, News, Screener, Guidance, US Conviction); Home shows the first 3 actions at once. |
| zzz1424 | 22 Dec | **Rotation & Leadership**: Theme Rotation and Market Leadership in one page for India + USA; leadership score with parts, daily feed, automatic lists, own track record; India themes against the Nifty 500. | Live |
| zzz1419 / 1419b / 1423 | 22 Dec | Forensic (bankruptcy) score, 0–100, for every company in the stock data; Command Center + Transformational Gainers. Study and limits: `docs/forensic-score-study.md`. An empty score says why. New row field = raise `SCREENER_ROWS_V`, the USA then refills within the hour. | Live |
| zzz1426 | 22 Dec | Forensic score checked: parent-only years counted, accounts older than 20 months not scored, "Low risk" instead of "Strong", unread checks and weak-cash notes shown, foreign US-listed companies read from their own SEC file. | Live |
| zzz1418 | 22 Dec | IBD-style 50 was empty for India while the market was open; it now ranks on the last completed close. | Live |
| zzz1416 | 22 Dec | Open items of the Home audit: signal scorecard, sell-rule record with the euro range of waiting, habits from the tradebook, test a buy, check of the bad-day number, India gain at buy-date euro rates, independent evidence count, one ideas list, Zerodha cash on Home, calm / stormy model (tested, not used unless it passes), companies tied by a document. | Live |
| zzz1415 | 22 Dec | "Why is this name missing?" on Home strong closes, Transformational Gainers, Command Center, AI Screeners and Conviction Beats India: every rule with the company's own figure. The other lists already explained it. | Live |
| zzz1414–1414e | 22 Dec | Two-year test of the strong-close rule, J-curve margin +1 point, entry status, "Top grade + Stage 2 + not extended", records after costs, India pledged shares; a session Yahoo skips is filled from the NSE file. | Live |
| zzz1411 | 22 Dec | Portfolio Catalysts India: only names that pass the Conviction Beats criteria are shown again (454 were); a single small order is no longer read as an order book. | Live |
| zzz1410 | 22 Dec | Audit of Conviction Beats, Transformational Gainers, Earnings Opportunities (India + USA) and the screens. India earnings track record rebuilt (results before 8 Dec had been measured from 8 Dec), USA record added, Transformational Gainers track record added (India lags the index), screener.in OPM compared like with like. | Live |
| zzz1409–1409d | 22 Dec | Home "🔥 Strong closes in Stage 2 / 2A" (India + USA, every session), Command Center screen 11, US prices no longer one day behind, Transformation screen reads every company's documents, India breadth card, score record against the middle company of the day. | Live |
| zzz1407–1408 | 21 Dec | Home in euros with book risk, live prices, honest gaps; ladder and transformations need proof in the text; AI Screeners behind login. | Live |
| zzz1398–1400 | 16 Dec | Home "💤 Flat holdings" tab (breakout / base / sinking — never a sell signal; replaced the withdrawn zzz1397 dead-money sell rule). Request storm from the owner's own tabs fixed (us-book ~2,100 calls a minute → HTTP 429 on Transformation Radar): Command Center review hook, India industry look-up cache writes, US book read once per 30 s. Command Center / multi-chart ticker box suggests by ticker or company name. | Live (us-book 7 calls on 21 Dec — storm gone) |
| zzz1373 | 14 Dec | Hourly 2–3.5 s pause in the :00–:20 windows profiled: the sell-rule check (`lib/exit-rule.ts` typicalLine — slice + sort per bar) not guidance. Sliding sorted window (same output on 200 random series, 26× faster) + pause between companies in `/api/v1/exit-rule`. | Live (re-check samples) |
| zzz1378 | 14 Dec | Hourly 4–7 s pause (windows ending ~:16) profiled 14:08 UTC: `/api/v1/guidance-pipeline` (called each hour by the guidance-docs collector) re-marked extracted documents with `extracted.some()` per document per window (docs × results × 12). `allWindows` marks them once with a Set; same output (test). | Live — :16 windows 4.3–7.2 s → 2.6–3.3 s (14 Dec 15:16–18:15) |
| zzz1366 | 8 Dec | Guidance AI check daily cap $0.20 → **$0.40** (owner approved; a Railway `GU_AI_CHECK_DAILY_USD` value still wins). Screener build: stored company pages and price figures read 300 rows a page with pauses (`lib/screener/store-paged.ts`), row loop 25 a slice. | Live (check samples) |
| zzz1356–1361 | 8 Dec | **Tab audit, hub by hub.** Today: cockpit bench ideas follow the Quality Preset (toggle), US results in 14 days, stale upload scores no longer raise conflicts, calendar past rows 'Not graded' + ★ My names. Earnings: EO saved day expires after 6 h, guidance US large = $10B, CB preset bar reads INDIA_PRESET, gainers small/mid ₹30,000 Cr. My Book: index bar NSE + Yahoo in parallel, real SENSEX, return = gain ÷ cost per currency (no fake alpha), hero % by cost. Discover/Charts: Company Lab 3 batches at once, one chart URL (chartApiUrl), Warrants 'Small + mid only'. Markets: Theme Rotation panels open, Signals bias counts negatives. Tools: Risk desk values India holdings at last close. Open: slimmer-menu decision card unanswered. | Live |
| zzz1353 | 8 Dec | Freezes round 3: screener price figures stored one row per company (the single huge row's read + write stalled the server 1–3 s every 20 min); AI-verify India filing match per date window; shared KV reads not re-serialised. | Live (check samples) |
| zzz1354 | 8 Dec | Strategic Hires reads our NSE filing archive (appointment filings + their PDFs, 15 a visit, 60 a run at 11:43 / 15:43 UTC weekdays; no AI). Page shows tier-1-employer hires by default, switch for all senior appointments. | Live |
| zzz1355 | 8 Dec | Portfolio Catalysts page load: each ledger sent without run_log, duplicate summary events and repeated listed-only documents (~25% smaller; stored ledgers unchanged, prior-quarter plan unchanged). | Live |
| zzz1351/1352 | 8 Dec | US Next Cupid reads SEC 8-K press releases (items 2.02 / 7.01 / 8.01). Transformational Gainers "🇺🇸 US quality" chip, default on: cap $300M–$10B, price ≥ $5, ≥ $5M traded a day, NYSE / Nasdaq / AMEX, sales growth ≥ 15% or profitable, no pre-revenue biotech; missing data is shown, never silently dropped. | Live |
| zzz1347 | 8 Dec | Transformational Gainers: 114 rows from 1 Dec carried Larsen & Toubro's order filing as their own event (the old NSE fault fixed in zzz1330f). A row or catalyst whose filing subject names another company ("X Limited has informed the Exchange…") is now dropped, also for stored rows when the board is read (`namesOtherCompany` in `lib/transformational/core.ts`). "Next Cupid ≥ 65 · 0" is correct: the top score is 64. | Live |
| zzz1344–1346 | 8 Dec | **Server freezes.** Profiled each slot live and fixed the cause: radar (:07) re-classified every concall filing 4–5× through ~25 long regexes (now remembered + yields; 5.5 s → 0.76 s); guidance (:10) one `[^.]{0,80}` regex backtracking over whole documents + company names re-normalised per pair (4.2 s → ~1.5 s); special-situations refresh (:11, ~3.3 s) and its page build, and the news RSS build (~3.6 s) now yield; large KV values gzip off the main thread. | Live |
| zzz1343 | 8 Dec | **Speed + cost pass over all 106 tabs.** Stock screener compressed (13 MB → 2.5 MB a visit; Command Center the same). Server freezes of 3–6 s every ~10 min fixed: the screener builds' per-company figure reads now yield. NSE's 12 MB latest-filings list reused 3 min instead of re-downloaded per date window. Entry Desk chart reads 98 → ~30 calls. Conviction tab reads the bench once (was 3×). Technicals refresh checks at most every 10 min. Multi-chart grid fits the window (volume pane was cut off). Weekly Review readable. Portfolio Catalysts explanation folds away. | Live (commit 598b62d75) |
| zzz1342 | 8 Dec | Next Cupid v2: evidence read sentence by sentence; board labels are not evidence; a US company's home market is not export; "double wall lines", industry / national capacity, "capacity to" are not a capacity step. | Live |
| zzz1338–1341 | 8 Dec | India charts adjusted for unadjusted corporate actions (HEGAM fix). Results table fills standalone years/quarters (CUPID). VCP score at new highs uses the base it broke out of. Drawings + auto-fit on Command Center and multi-chart. **Next Cupid score** (12 traits from Cupid's 36x run) + whole-market scan jobs `next-cupid-in/us`; score history per quarter for Cupid and PGEL. Next PGEL v5. | Live |
| zzz1331–1333 | 7 Dec | Valuation calculators v2 + Warrants page; US guidance delivery year-to-date; guidance track record; filing archive fix; screener.in login no longer used. | Live |
| zzz1329–1330 | 7 Dec | Next 16.5 double-compression fix; Command Center Events; guidance decision per company; NSE per-company filter fix. | Live |

Earlier work (Oct–Nov) is listed in `CLAUDE.md` §24–§33.

---

## 8. Open work (do in this order when the owner says "continue")

1. **Server freezes:** zzz1344–1346 and zzz1353 (screener price figures one row per company, AI-verify per date window, shared KV reads). zzz1366 paged the screener store reads. Re-check `system-status → memory.samples[].loop.maxMs` around :05 / :25 / :45; 14 Dec: windows ending :10 / :20 showed 2–3.5 s every hour; profile at :10 found the exit rule (fixed zzz1373) plus ~0.7 s garbage collection. After zzz1373 the window ending ~:16 still showed 4–7 s; profile 14:08 found `/api/v1/guidance-pipeline` allWindows (7.2 s), fixed zzz1378: the :16 windows fell to 2.6–3.3 s (15:16–18:15 UTC). Profile 19:05–19:13 UTC found no single long task (news RSS classify ~0.8 s spread over yields, GC ~0.8 s a minute); the 19:05 window was 1.4 s. Left: ~2–3 s once an hour, not urgent. Next step if wanted: profile across :12–:16 on a day without deploys.
2. **Next Cupid evidence:** US now reads 8-K press releases (zzz1351). India stays thin until the filing archive (fills forward from 7 Dec) and guidance docs grow — nothing more to build.
3. **Strategic Hires:** done (zzz1354) — reads NSE appointment filings + PDFs from filing_archive. Prior employer is found in few PDFs (`priorEmployerOf` phrase list); widen it if the owner wants more "from X" lines.
4. **Portfolio evidence payload:** done (zzz1355), ~25% smaller. Further cuts need the card to stop reading older periods' documents / variables.
5. Earlier open items still standing (from NEXT_SESSION.md):
   - Command Center Events NSE depth (filing_archive fill);
   - guidance AI-check budget raised to $0.40/day (zzz1366, owner-approved) — do not raise further without asking;
   - the 10-page learning document is done (`docs/MarketCockpit_Learning_Guide.docx`).
   - **Command Center score re-weighting: not before mid-March 2027** (needs ~60 sessions of records). It is the only audit roadmap item left.
   - **Records to re-read in 2–3 months before changing any score:** Command Center buy score (first 13 days: grades A–D equal), Transformational Gainers (India behind the index), Earnings Opportunities (India + USA, both sort the right way in one season).
6. **Owner actions (cannot be done from code):**
   - Railway "Wait for CI";
   - Telegram bot token returns 401 (Best Picks / alerts by Telegram fail; e-mail works);
   - disable the old "Keep Render Alive" workflow in mc-pulse-bots;
   - suspend the old Render service `market-cockpit-api`;
   - optionally delete the unused Upstash database and Railway Redis.

## 9. How to measure (re-usable)
- **All tabs:** one Sonnet helper agent navigates every path in `nav-hubs.ts` in the owner's Chrome (read-only). It records load, the slowest / biggest `/api` calls, console errors and visual notes to a JSONL file. This took 22 min for 106 tabs on 8 Dec.
- **Server:**
  - `/api/v1/system-status`: `memory` (heap, loop delay, heavy jobs), `fetchMeter` (big response bodies by code site, traffic by caller), `anthropicSpend`, `kvStore`;
  - `/api/v1/ops/heap` (live-memory profile, `?cpu=60` processor profile).
- **Compression check (in the browser):** `fetch(url).then(r => r.headers.get('content-encoding'))` + `performance.getEntriesByType('resource')` → `encodedBodySize`.
