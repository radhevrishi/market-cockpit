# zzz1331 — Valuation Calculators v2 + Warrants hub (spec)

Owner ask (6 Dec): "Valuation Calculators not advanced enough, add subtabs" and "bring Warrants to ⭐ Main hubs and make it the best; this tab does not look final".

## Facts found (7 Dec)
- Valuation → Calculators tab (`app/(dashboard)/valuation-calc`) is 8 flat tabs: Fair Value (Excel), P/E, P/S, EV/EBITDA, Reverse-DCF, More Methods (DCF, PEG, P/B, FCF yield, SOTP, DDM stacked on one page), Analytics, Learn. No scenario probabilities, no sensitivity grid, no entry-price-for-target-return, no football field across methods.
- Warrants live only inside Concall Intelligence → Live Feeds (`WarrantMomentumFeed`). Live feed (30 d): 959 "relevant" filings, 956 typed OTHER_WARRANT, 864 of them plain "Outcome of Board Meeting", 7 with an issue price, 0 pass the gate. Cause: `classifyWarrantFiling(f.subject)` ignores NSE's `detail` text and umbrella regexes accept every board outcome / allotment (incl. ESOP allotments). The 40-PDF budget is spent on noise. NSE `detail` text alone names ~7–16 real warrant / preferential events in 30 d.

## Part A — Valuation Calculators v2
Five groups, each with sub-tabs, URL-synced (`?view=calc&group=…&sub=…`), old `mc:load-valuation` jump kept:
1. 🎯 Multiples — P/E · P/S · EV/EBITDA · PEG · P/B (existing components, PEG/P/B moved out of "More").
2. 🧠 Intrinsic — DCF · Reverse DCF · Fair Value (Excel) · SOTP · Dividend model · FCF yield (existing).
3. ⚖️ Decide (NEW) — (a) Scenarios & expected value: bear/base/bull price + probability → probability-weighted value, expected return & CAGR, downside, reward:risk, verdict (Attractive / Fair / Stretched / Avoid on numbers; no BUY/SELL words); (b) Entry price for a target return: target price in N years + hurdle CAGR (+ optional dividends) → max price to pay, margin of safety vs CMP; (c) Sensitivity grid: driver (PAT/revenue/EBITDA) growth × exit multiple → price and CAGR heat-table with CMP marked.
4. 🏁 Football field (NEW) — every saved valuation of one ticker (all methods) as bear–base–bull bars against CMP; blended fair value (median of bases, method weights editable), spread between methods as a confidence flag.
5. 📊 My valuations — Saved list + Analytics (existing) ; 📚 Learn — Learn + sector map (existing).
Math in a new pure `lib/valuation-decision.ts` with tests.

## Part B — Warrants hub
1. Nav: new page `/warrants`, sub-tab "Warrants" in 🔍 Discover hub (primary), so it shows on the home ⭐ Main hubs tile. Concall Intelligence keeps a link.
2. Classifier fix (`lib/warrant-momentum.ts`): classify on subject + NSE detail; umbrella subjects (board outcome, allotment, EGM, issue of securities) count only when subject/detail/PDF mentions warrant / preferential / convertible; ESOP / ESPS / bonus / rights / NCD / CP allotments excluded. Stage tagged: PROPOSED (board) → APPROVED (EGM/postal ballot) → IN_PRINCIPLE → ALLOTTED (25 % paid) → CONVERTED (75 % paid) → LAPSED.
3. Pure `lib/warrant-register.ts`: group a company's filings into one issue; economics per issue: issue price, CMP, in-the-money % (CMP vs issue), warrants count, size ₹Cr, upfront 25 % received / 75 % balance to come ₹Cr, dilution % (if shares known), conversion deadline (allotment + 18 months, SEBI ICDR), days left, promoter share; verdict ★ Strong (promoter, at/above market, in the money, business momentum) · Good · Watch · Weak (third party only, deep discount, under water near deadline) · Red flag.
4. Page: ranked table (one row per company issue) with verdict, filters (stage, promoter only, in the money, days to deadline), an expandable timeline of filings with links, plus the existing analytics strip; warrants-conversion events listed as "money coming in".
No new paid AI. Tests for every pure function. Gates: tsc 0, tests, build.
