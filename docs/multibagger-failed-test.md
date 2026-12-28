# Multibagger grades tested with failed companies (Dec 2026, zzz1473; India grades zzz1480)

Question: today's lists only know companies that survived. Do the grades still look good when bankrupt, bought and vanished companies are counted?

Code: `frontend/scripts/multibagger-proof/` (offline, never on the server). Result: `frontend/src/data/multibagger-proof.json`. Shown on both Multibagger tabs ("Tested with failed companies"). **The score itself was not changed.**

## USA: method
- Companies: every company in SEC's yearly "public float" and assets figures, 9,822 read, dead ones included. $20M to $10B, no banks, property trusts or blank-check companies. 5,597 graded, 519 of them went bankrupt, 2,463 are still listed. 32,846 grades.
- Grade: the LIVE rules (`usFigures` → `parseUSARow` → `scoreUSARow` → `applyUSARanking`), only with facts filed before the purchase. Purchase = middle of the fiscal year after the yearly report used, June 2011 to May 2025.
- Price: free share prices of dead companies do not exist. Each company states its market value once a year on the cover of its yearly report; divided by the change in the number of shares this is a price a year. Checked against real prices: middle error 2.9 points after one year (162 cases) and 4.1 after three (137), rank link 0.98.
- End of a company: bankruptcy (8-K item 1.03) = total loss unless the old shares lived on; bought = last value, no takeover gain; silent without a buyer = 55% below the last value.
- "Against the middle company" = points against the middle result of all graded companies bought in the same year. 98% range from drawing the companies again 600 times.

## USA: result after three years
| Grade | Cases | Bankrupt | Lost half | Tripled | Against the middle | Range |
|---|---|---|---|---|---|---|
| A+ / A | 254 | 1.6% | 19% | 5.1% | +6.2 | −6.2 to +15.5, no proof |
| B+ | 1,147 | 0.8% | 13% | 5.1% | +11.3 | +5.7 to +16.9 |
| B | 10,474 | 1.9% | 20% | 5.6% | +6.3 | +4.0 to +9.3 |
| C | 7,971 | 3.7% | 25% | 6.1% | −0.6 | −3.4 to 0.0 |
| D | 6,554 | 5.9% | 37% | 7.1% | −17.3 | −20.9 to −13.0 |

After five years: B+ +14.5, B +8.3, D −24.4, A +2.2 (no proof). After one year: B+ +6.2, B +3.0, D −8.2, A +2.2 (no proof).

- **The grade avoids losers. It does not find multibaggers:** the share that tripled is about the same in every grade.
- A+ / A is not better than B+. It is a small group; above $300M its middle was −5.1 (181 cases), under $300M +30.4 (73 cases): too few to use.
- Forensic score, same companies, three years: danger −27.3 (12.6% bankrupt), weak −12.4, 61 to 79 −2.8, 80 and more +11.1 (0.5% bankrupt).
- Together: a good grade (B+ or better) with a forensic score of 60 or less −2.2 (123 cases, no proof), above 60 +10.8. Grade D with 60 or less −34.7, above 60 −4.1. The two scores add to each other.
- Both halves (up to 2016, from 2017) give D clearly negative (−20.3 / −14.7), B+ and B positive.

### Other assumptions, three years
| | A | B+ | B | D | Danger |
|---|---|---|---|---|---|
| Used | +6.2 | +11.3 | +6.3 | −17.3 | −27.3 |
| Silent company loses 30% | +5.1 | +11.0 | +6.1 | −16.2 | −24.1 |
| Silent company loses all | +6.5 | +11.4 | +6.4 | −17.6 | −29.6 |
| Bought company 25% higher | +6.3 | +13.6 | +8.3 | −20.8 | −30.2 |

Better / worse / no proof is the same in all of them.

## India: prices only
From the exchange's own daily files (3,448 days), unadjusted prices joined over splits, bonuses, new names and new ISINs. Bought every 30 June, price at least ₹1. 3,767 companies, 517 no longer traded. Struck off, liquidated or relisted with new shares = 0; bought or merged = last price; silent = 55% below the last price.

| | Middle, with dead companies | Middle, only still listed | Lost half, with / without |
|---|---|---|---|
| 1 year | +5.1% | +7.7% | 7.4% / 4.7% |
| 3 years | +34.6% | +47.6% | 15.2% / 9.3% |
| 5 years | +52.1% | +81.6% | 19.1% / 10.3% |

An India test over today's companies is therefore about 13 points too good after three years and 30 after five.

Corrected with zzz1480: a share that left this exchange for a while and came back (Goodyear, Kovai Medical) is valued at the price of its return, not 55% lower, and a later split no longer looks like new shares (Best Agrolife). The first version said +33.9% and +51.3%.

## India: the grades (zzz1480)
- Companies: a random sample of 1,495 of the 2,944 companies that traded on any 30 September from 2018 to 2025 (drawn before reading anything, only 8 of the 2,944 have no public page). Accounts from the company pages of screener.in, read once, one page every 3 seconds.
- 1,103 of them were graded at least once (5,175 grades), 64 are no longer traded. Value ₹100 to ₹30,000 crore, lenders left out. Of the 143 vanished companies in the sample 55 were graded; the others were worth under ₹100 crore, were lenders or had no price on those days. Missing accounts removed only 2. (64 also counts shares that left this exchange and came back later.)
- Purchase on 30 September with the accounts up to June of that year, prices, shareholding and market value of that day. Grade: the LIVE rules (`screenerInColumns` → `scoreExcelRow` → `applyForcedRanking`), ranked inside that year's sample.
- Quarterly results of past years do not exist on the pages. The sales growth of the last full year stands in for the quarter. Checked on 30 September 2025, the one date with real quarters (789 companies): 73% the same grade, 89% the same or one step away, score link 0.75. This was chosen before looking at any later price.

| After three years | Cases | Struck off | Lost half | Tripled | Against the middle | Range |
|---|---|---|---|---|---|---|
| A+ / A | 130 | 0% | 2% | 18.5% | +16.2 | −14.6 to +56.7, no proof |
| B+ | 232 | 0.9% | 7% | 12.9% | +6.0 | −22.4 to +26.7, no proof |
| B | 384 | 0.3% | 4% | 15.9% | +0.8 | −14.3 to +13.7, no proof |
| C | 280 | 0% | 5% | 15.0% | −8.7 | −17.1 to +10.4, no proof |
| D | 2,369 | 0.6% | 10% | 20.5% | −0.6 | −9.6 to +8.0, no proof |

- **No India grade proved better or worse results.** The clear American warning of grade D (−17.3 points) is outside the likely Indian range, so it does not carry over.
- What did hold: **B and better lost half or more about half as often as D**: 5.0% against 10.1% after three years (difference −7.6 to −2.5 points), 3.0% against 7.2% after one, 5.2% against 11.5% after five.
- D held the most companies that tripled (20.5%, all companies 18.9%). The grade does not find multibaggers.
- After five years B is worse than the middle company (−34.0, range −58.5 to −8.3; 197 cases). With the full last year as stand-in this is no longer proven (−14.4), so do not use it.
- Forensic danger (40 or less): after one year −9.2 (−12.4 to −3.5, proven); after three −16.7 without proof, but 19% lost half against 5% of the companies with 80 and more.
- Other stand-ins (no quarter at all, or sales and profit of the full year) and other values for shares that went silent (total loss, or 30% down) gave the same after three years: no proof for any grade, and the same gap in large losses.
- Three-quarters of all cases are grade D, today as well: the India rules are strict, so D is no selection.

## Limits
- USA prices are one figure a year, without insiders' shares, dividends and costs. Two years between cover figures = no value, left out.
- Past analyst ratings, short price moves and the exact sector label were not known, so past grades are close to the live ones, not identical. The rules were written in 2026 and may already fit the past.
- Bought companies end at exactly 0% when no later value exists, so the middle result of all companies is 0.0. Do not read it as the market's return; use the comparison between grades.
- A handful of companies that kept filing after a takeover and failed later count as bankrupt (3 of 897 cases checked).
- India: eight purchase dates in a mostly rising market (2018 to 2025). Pledged shares, expense details, special announcements and past quarters are not known. The pages show figures as restated later, not as first printed. Prices without dividends and costs.

## Run again
`fetch.py` (SEC, about 45 minutes in 4 parts), `replay.mts <folder> <part> <parts>`, `judge.py <folder> <out.json> <date> [silent factor] [bought factor]`; India: `prices_in.py`, `panel_in.py`, `outcome_in.py`; India grades: `pages_in.py`, `at_in.py`, `replay_in.mts <folder> check`, then `replay_in.mts <folder> half`, `judge_in.py`. Run again after a change of the grade rules.
