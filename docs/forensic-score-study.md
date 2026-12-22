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
| | USA 2018–2024 | India 2019–2024 |
|---|---|---|
| Failures in DANGER (≤ 40) one year ahead | 71% | 71% (28 companies) |
| Others in DANGER | 12% | 9% |
| Failures at 60 or less | 90% | 93% |
| Others at 60 or less | 30% | 20% |
| Area under the curve | 0.88 (Altman Z'' 0.84) | 0.91 |

Bankrupt within two years, USA: DANGER 9.5%, WEAK 2.6%, OK 1.0%, STRONG 0.3%.

## Limits
- India: the event months were set from general knowledge, not checked against a filing for each company. The comparison companies are survivors, so the India false-alarm rate can be a little low.
- 12 of the 81 Indian failures scored above 60. Several were frauds with clean-looking accounts (Manpasand 100, Geodesic 88, Core Education 72).
- The market-value check was tested only on the public US set; the live score uses it in both markets.
- Banks, NBFCs, insurers and REITs are not scored.
- Yearly accounts only: a rescue or a collapse since the last year-end is not in the score.
