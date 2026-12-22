# Forensic score: which checks would have warned of bankruptcies (Dec 2026, zzz1419)

Code: `frontend/src/lib/forensic-risk.ts`. Test: `frontend/src/lib/__tests__/zzz1419-forensic-risk.test.ts`.

## Data
| Set | Failed | Compared with |
|---|---|---|
| USA, SEC filings 2011–2024 (10-K figures, 8-K item 1.03 bankruptcies), revenue ≥ $10M, assets ≥ $20M | 233 within 12 months of the 10-K, 503 within 24 | 26,087 company-years |
| USA, public bankruptcy data set (3-year panels with market value) | 475 in the train and test parts | 5,482 companies that did not fail |
| India, screener.in yearly accounts | 81 companies with accounts before the event (insolvency or collapse, 2011–2024) | 268 of today's listed companies, 2,013 company-years |

## What warned, one year ahead (caught % / false alarm %)
| Check | USA 2018+ | India |
|---|---|---|
| Liabilities over 90% of assets | 50 / 12 | 49 / 8 |
| Equity down 25% in a year or gone | 50 / 13 | 56 / 7 |
| Debt over 40% of assets | – | 75 / 22 |
| Interest covered under 1.5 times | 91 / 47 | 85 / 28 |
| Debt over 8 years of EBITDA, or no EBITDA | 56 / 17 | 65 / 13 |
| Three loss years | 64 / 24 | 33 / 6 |
| Receivable days up 40 in two years | 3 / 3 | 31 / 5 |
| Accruals over 10% of assets | 6 / 5 | 4 / 8 |
| Market value under 0.3× liabilities (public set) | 58 / 7 | not tested |

Accruals (the classic "earnings quality" check) did not warn in either market. Slow-paying customers warned in India only.

## The score, on years it was not built on
| | USA 2018–2024 | India 2019–2024, first-time failures |
|---|---|---|
| Failures in DANGER (≤ 40) one year ahead | 71% | 41% (7 of 17) |
| Others in DANGER | 12% | 9% |
| Failures at 60 or less | 90% | 88% (15 of 17) |
| Others at 60 or less | 30% | 20% |
| Area under the curve | 0.88 (Altman Z'' 0.84) | 0.87 |

Bankrupt within two years, USA: DANGER 9.5%, WEAK 2.6%, OK 1.0%, STRONG 0.3%.

## India dates, checked against sources (22 Dec 2026)
The first India result (71% in DANGER, 93% at 60 or less, area 0.91, 28 companies) used event months from general knowledge. Checked against rating notes, tribunal orders and news, it was too good:
- **10 of the 28 were already in default years earlier**, so a low score was not an early warning. They are left out: HDIL (CARE D March 2013), CCCL (D by March 2016), Easun Reyrolle (D by March 2016), Rohit Ferro-Tech (debt restructuring before Nov 2014), ARSS Infra (bad loan from 2012), Gayatri Projects (D in Nov 2015, March 2018, Nov 2019), DQ Entertainment (loans unpaid from March 2016), McNally Bharat (preference shares D Sept 2016), GVK Power (group loans unpaid from 2017), Ballarpur (D April 2017).
- **Mercator** first missed payments in Feb 2019, so its last accounts before that are FY2018 (score 36), outside this test period.
- **Base year moved** for PC Jeweller (default rating Dec 2019, FY2021 to FY2019), Siti Networks (Oct 2019, FY2021 to FY2019), Future Consumer (Sept 2020, FY2021 to FY2020), Future Enterprises (Aug 2020, FY2021 to FY2020), Future Lifestyle (Sept 2020, FY2022 to FY2020).
- **Same base year** for Cox & Kings, CG Power, Future Retail, Future Supply Chain, Sintex Industries, Sintex Plastics, Coffee Day, BGR Energy, Gensol, McLeod Russel, Simplex, Eros Media.
- Not exact: CG Power and Coffee Day are dated by the disclosure, not a missed payment. For Future Supply Chain (D Aug 2022) an earlier unpaid bank loan was not found or ruled out.
- Stricter still, using the year before when the event fell in April–September (the March accounts may not have been out): 7 of 16 in DANGER, 10 of 16 at 60 or less, area 0.81.
- The dates of the 53 Indian failures before 2019 are not checked. The India column in the table of checks above uses all 81, so it is probably too good as well.
- The points were not changed after this: 17 companies are too few to tune on.

## Limits
- The India comparison companies are survivors, so the India false-alarm rate can be a little low.
- 12 of the 81 Indian failures scored above 60. Several were frauds with clean-looking accounts (Manpasand 100, Geodesic 88, Core Education 72).
- The market-value check was tested only on the public US set; the live score uses it in both markets.
- Banks, NBFCs, insurers and REITs are not scored.
- Yearly accounts only: a rescue or a collapse since the last year-end is not in the score.

## Check of 22 Dec 2026 (zzz1426), after "RATNAVEER 90: are you sure?"
- **RATNAVEER was too high.** 90 rested on 10 of 12 checks; the three-year checks stayed unread because the page's 2024 year is the parent company's own accounts ("Mar 2024 (S)", before group accounts existed). Read with that year, a second warning fires (borrowed more while three years burned cash) and the score is about 82. Such years now count as earlier years. Known weakness: the step from parent-only to group accounts can itself add some debt.
- **USA, 58 companies against their own SEC filing:** where all 12 checks were known the score was the same every time. Differences came only from unread checks or a newer year.
- **Unread checks are named** in the tooltip and in the opened row, because with them the score could be lower.
- **Accounts older than 20 months are not scored** (some were from 2018); the chip says so.
- **80+ is called "Low risk", not "Strong"**: the score says how little a company looks like one that goes bankrupt, not how good it is.
- **Cash notes, no points:** profit that did not arrive as cash, three years of negative free cash flow, equity from new shares. They were not part of the back-test, so they do not change the score.
- **Second source for the USA:** the yearly accounts from the company's own SEC file, for foreign companies (IFRS, other currencies), partnerships and companies with a new SEC number (Exxon, Sysco). Nothing is estimated: a line that is not filed stays unknown.

## Second check of the US debt figures (22 December 2026, zzz1433)

- **"No debt line found" was read as "no debt"** when SEC's market-wide data also had no interest line. Ford passed its debt checks that way. Such companies are now read from their own SEC file. If that shows an interest bill but no usable debt total, the debt checks stay unread and are named.
- **Debt filed only as an instrument** (convertible notes, senior notes, bank loans, credit lines) is now counted, each kind once. Before, it was unknown, so many technology companies with convertible notes looked better than their accounts.
- For the same year the company's own file wins, unless the market-wide data answers more checks and does not rest on an assumed zero.
- The points of the score did not change.
