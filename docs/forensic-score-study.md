# Forensic score: which checks would have warned of bankruptcies (Dec 2026, zzz1419)

Code: `frontend/src/lib/forensic-risk.ts`. Test: `frontend/src/lib/__tests__/zzz1419-forensic-risk.test.ts`.

## Data
| Set | Failed | Compared with |
|---|---|---|
| USA, SEC filings 2011–2024 (10-K figures, 8-K item 1.03 bankruptcies), revenue ≥ $10M, assets ≥ $20M | 233 within 12 months of the 10-K, 503 within 24 | 26,087 company-years |
| USA, public bankruptcy data set (3-year panels with market value) | 475 in the train and test parts | 5,482 companies that did not fail |
| India, screener.in yearly accounts | 81 companies with accounts before the event (insolvency or collapse, 2011–2024) | 268 of today's listed companies, 2,013 company-years |

## What warned, one year ahead (caught % / false alarm %)
India column: corrected on 28 December 2026 (failures dated by the first documented default, 57 cases; before that it showed the 81 cases with dates from general knowledge, which was too good).

| Check | USA 2018+ | India |
|---|---|---|
| Liabilities over 90% of assets | 50 / 12 | 14 / 7 |
| Equity down 25% in a year or gone | 50 / 13 | 17 / 9 |
| Debt over 40% of assets | – | 60 / 27 |
| Interest covered under 1.5 times | 91 / 47 | 68 / 32 |
| Debt over 8 years of EBITDA, or no EBITDA | 56 / 17 | 33 / 16 |
| Three loss years | 64 / 24 | 12 / 7 |
| Receivable days up 40 in two years | 3 / 3 | 20 / 7 |
| Accruals over 10% of assets | 6 / 5 | 9 / 7 |
| Market value under 0.3× liabilities (public set) | 58 / 7 | not tested |

In India only debt and thin interest cover warned clearly before the first default; most other signs came after it.

Accruals (the classic "earnings quality" check) did not warn in either market. Slow-paying customers warned in India only.

## The score, on years it was not built on
| | USA 2018–2024 (run again 28 Dec 2026) | India, first defaults 2011–2024 |
|---|---|---|
| Failures in DANGER (≤ 40) one year ahead | 78% | 39% (22 of 57) |
| Others in DANGER | 14% | 9% |
| Failures at 60 or less | 93% | 67% (38 of 57) |
| Others at 60 or less | 33% | 21% |
| Area under the curve | 0.89 | 0.80 before 2019, 0.87 from 2019 |

Bankrupt within two years, USA: DANGER 10.4%, WEAK 2.3%, OK 0.9%, LOW RISK 0.3%.

The India points were partly chosen on failures before 2019 (with the old dates), so those years are not a clean test; they still came out weaker than 2019–2024.

## Run again on 28 December 2026 (zzz1481)
Scripts: `frontend/scripts/forensic-proof/`. The points of the score did not change.

**USA.** The first test was run before the debt repair of 22 December (zzz1433). All SEC filers were read again and scored the way the site does it now: 39,301 company-years of 5,652 companies, among them filings of 2018–2024 with 206 bankruptcies within 12 months.
| Filings 2018–2024 | First test | Same data, before the debt repair | As the site scores now |
|---|---|---|---|
| Failures in DANGER | 71% | 75% | 78% (likely range 72–83%) |
| Others in DANGER | 12% | 13% | 14% |
| Failures / others at 60 or less | 90 / 30% | 91 / 32% | 93 / 33% |
| Area under the curve | 0.88 | 0.884 | 0.891 |

The repair finds a few more failures and raises a few more false alarms. Altman Z'' was not run again (0.84 in the first test).

**India before 2019.** Dates were looked for in rating notes, a debenture trustee's default list, auditors' reports, tribunal orders and news. Of the 57 failures with an event before 2019, 51 have a documented month (`india-dates.json`, with the source of each). Not found: JBF Industries, Unitech, Deccan Chronicle, Varun Shipping, Glodyne, MBL Infrastructures. Jet Airways, Punj Lloyd and LEEL collapsed in 2019 but first defaulted in 2014–2018, so they are counted here too. Five have no usable accounts from before the default (Alok, Orchid, Gammon India, IVRCL, Educomp).
| Last accounts at least 3 months before | Cases | DANGER | 60 or less | Area |
|---|---|---|---|---|
| First missed payment or default rating | 40 | 38% (15) | 58% (23) | 0.80 |
| The same plus debt restructurings | 49 | 39% (19) | 61% (30) | 0.81 |
| Others, 2011–2018 | 942 company-years | 9% | 21% | |

Together with the 17 from 2019–2024: 22 of 57 in DANGER, 38 of 57 at 60 or less. The earlier sentence "9 in 10 scored 60 or less" was too good; it is about 2 in 3. **One in three Indian defaults had a score above 60 beforehand, so a good score is no proof of safety.**

## India dates, checked against sources (22 Dec 2026)
The first India result (71% in DANGER, 93% at 60 or less, area 0.91, 28 companies) used event months from general knowledge. Checked against rating notes, tribunal orders and news, it was too good:
- **10 of the 28 were already in default years earlier**, so a low score was not an early warning. They are left out: HDIL (CARE D March 2013), CCCL (D by March 2016), Easun Reyrolle (D by March 2016), Rohit Ferro-Tech (debt restructuring before Nov 2014), ARSS Infra (bad loan from 2012), Gayatri Projects (D in Nov 2015, March 2018, Nov 2019), DQ Entertainment (loans unpaid from March 2016), McNally Bharat (preference shares D Sept 2016), GVK Power (group loans unpaid from 2017), Ballarpur (D April 2017).
- **Mercator** first missed payments in Feb 2019, so its last accounts before that are FY2018 (score 36), outside this test period.
- **Base year moved** for PC Jeweller (default rating Dec 2019, FY2021 to FY2019), Siti Networks (Oct 2019, FY2021 to FY2019), Future Consumer (Sept 2020, FY2021 to FY2020), Future Enterprises (Aug 2020, FY2021 to FY2020), Future Lifestyle (Sept 2020, FY2022 to FY2020).
- **Same base year** for Cox & Kings, CG Power, Future Retail, Future Supply Chain, Sintex Industries, Sintex Plastics, Coffee Day, BGR Energy, Gensol, McLeod Russel, Simplex, Eros Media.
- Not exact: CG Power and Coffee Day are dated by the disclosure, not a missed payment. For Future Supply Chain (D Aug 2022) an earlier unpaid bank loan was not found or ruled out.
- Stricter still, using the year before when the event fell in April–September (the March accounts may not have been out): 7 of 16 in DANGER, 10 of 16 at 60 or less, area 0.81.
- The failures before 2019 were checked on 28 December, see above.
- The points were not changed after this: 17 companies are too few to tune on.

## Limits
- The India comparison companies are survivors, so the India false-alarm rate can be a little low.
- 19 of the 57 Indian failures scored above 60. Several were frauds with clean-looking accounts (Manpasand 100, Geodesic 88, Core Education 72).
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
