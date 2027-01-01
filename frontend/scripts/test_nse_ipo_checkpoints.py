"""Run with python3 -B scripts/test_nse_ipo_checkpoints.py."""
from pathlib import Path
import runpy
import unittest

helpers = runpy.run_path(str(Path(__file__).with_name("nse-ipo-checkpoints.py")))
first_trade = helpers["first_trade"]
advance = helpers["advance"]


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        self.ticker = "ABC"
        self.isin = "INE123A01019"
        self.listed = "2026-08-17"
        self.days = {self.listed: set(), "2026-08-18": set(), "2026-08-19": {(self.ticker, self.isin)}}
        self.sessions = set(self.days)

    def first(self):
        return first_trade(self.ticker, self.isin, self.listed, self.days, self.sessions)

    def test_delayed_first_trade_needs_all_files(self):
        self.assertEqual(self.first(), "2026-08-19")
        self.sessions.remove("2026-08-18")
        self.assertIsNone(self.first())
        self.sessions.add("2026-08-18")
        del self.days["2026-08-18"]
        self.assertIsNone(self.first())

    def test_prior_name_or_recycled_ticker_is_not_a_zero_day(self):
        self.days[self.listed] = {("OLDNAME", self.isin)}
        self.assertIsNone(self.first())
        self.days[self.listed] = {(self.ticker, "INE123A01027")}
        self.assertIsNone(self.first())

    def test_competing_series_and_changed_share_basis_fail(self):
        row = (["", "90", "100", "110", "95", "101", "500"], range(7))
        p = advance([row], self.listed, self.listed, self.isin, None)
        self.assertEqual(p["pv"], (110 + 95 + 101) * 100 * 500)
        self.assertEqual(p["volume"], 500)
        with self.assertRaises(ValueError):
            advance([row, row], self.listed, self.listed, self.isin, None)
        split = (["", "101", "50", "55", "45", "51", "1000"], range(7))
        with self.assertRaises(ValueError):
            advance([split], "2026-08-18", self.listed, self.isin, p)


if __name__ == "__main__":
    unittest.main()
