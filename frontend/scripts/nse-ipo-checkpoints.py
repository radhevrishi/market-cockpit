"""Reproduce the IPO checkpoint sums from locally archived daily NSE files.

python3 scripts/nse-ipo-checkpoints.py /path/to/dated-input --verify

Use that snapshot's EQUITY_L.csv as equity.csv. Save confirmed trading days to
old/YYYY-MM-DD.zip (through March 2024) or nse/YYYY-MM-DD.csv. Source URL
templates and exact session dates are in the output. The digest covers the
dated source files, in chronological order, following the listing file.
To refresh use --targets PATH with {"checkpoints":{"TICKER":{"through":"YYYY-MM-DD"}},
"joins":{...}} and --output PATH. Use a completed exchange date before the
signal window, or for joins the first common trading date with the vendor.
A join still requires independent H/L/C/volume confirmation in ipo-nse.ts.
Save ISIN-bearing UDiFF files for listing, through date and any sessions
before a delayed first trade as isin/YYYYMMDD.zip (from 8 July 2024). Never assume that a missing price is a
zero-turnover session. No fetching or web-server work is involved.
"""
import argparse
import csv
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import zipfile

BASE = "https://nsearchives.nseindia.com/"
DEFAULT = Path(__file__).resolve().parents[1] / "src/lib/screener/ipo-nse-archive.json"


def prices(path, day):
    if path.suffix == ".zip":
        with zipfile.ZipFile(path) as z:
            data = z.read(z.namelist()[0])
        cols = (10, 7, 2, 3, 4, 5, 8)
    else:
        data = path.read_bytes()
        cols = (2, 3, 4, 5, 6, 8, 10)
    dates = {day.strftime("%d-%b-%Y").upper(), day.strftime("%d-%b-%Y").lstrip("0").upper()}
    rows = csv.reader(data.decode("latin1").splitlines(), skipinitialspace=True)
    if next(rows)[0].strip() != "SYMBOL":
        raise ValueError(f"{path}: invalid header")
    count = 0
    for row in rows:
        if not row:
            continue
        if row[cols[0]].strip().upper() not in dates:
            raise ValueError(f"{path}: stale or mixed date")
        count += 1
        if row[1].strip() in {"EQ", "BE"}:
            yield row[0].strip(), row, cols
    if count < 100:
        raise ValueError(f"{path}: short file")


def identity_rows(path, date):
    with zipfile.ZipFile(path) as z:
        records = list(csv.DictReader(z.read(z.namelist()[0]).decode("latin1").splitlines()))
    if len(records) < 2000 or any(r["TradDt"] != date or r["Src"] != "NSE" for r in records):
        raise ValueError(f"{path}: incomplete or stale identity file")
    return {(r["TckrSymb"], r["ISIN"]) for r in records}


def first_trade(ticker, isin, listing, identities, sessions):
    # Only a complete, all-series, independently dated ISIN file can prove
    # no earlier print. Reject any rename, recycled symbol or missing weekday.
    date = dt.date.fromisoformat(listing)
    for _ in range(7):
        d = date.isoformat()
        if date.weekday() < 5 or d in sessions:
            if d not in identities or d not in sessions:
                return None
            matches = [(s, i) for s, i in identities[d] if s == ticker or i == isin]
            if matches:
                return d if matches == [(ticker, isin)] else None
        date += dt.timedelta(days=1)
    return None


def advance(rows, day, listing, isin, prev):
    if not rows:
        # A day with no print in the complete file contributes no turnover.
        if day == listing or prev is None:
            raise ValueError("no listing trade")
        return prev
    if len(rows) != 1:
        raise ValueError("ambiguous series")
    row, cols = rows[0]
    if cols[0] == 10 and len(row) > 12 and row[12] and row[12][:9] != isin[:9]:
        raise ValueError("different issuer or security type")
    prior, op, h, low, c = [round(float(row[i]) * 100) for i in cols[1:-1]]
    v = int(row[cols[-1]])
    if not (0 < low <= c <= h and v > 0 and low <= op <= h):
        raise ValueError("invalid bar")
    if prev and (prev["c"] != prior or abs(op / prior - 1) >= 0.30):
        raise ValueError("basis or prior close changed")
    return dict(anchor=listing, isin=isin, through=day, h=h, l=low, c=c, v=v,
                volume=v + (prev["volume"] if prev else 0),
                pv=(h + low + c) * v + (prev["pv"] if prev else 0))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--targets", type=Path, default=DEFAULT)
    parser.add_argument("--output", type=Path, default=DEFAULT)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    recipe = json.loads(args.targets.read_text())
    eq = args.input / "equity.csv"
    listings = {r["SYMBOL"]: (dt.datetime.strptime(r["DATE OF LISTING"], "%d-%b-%Y").date().isoformat(),
                              r["ISIN NUMBER"].strip())
                for r in csv.DictReader(eq.open(encoding="utf-8-sig"), skipinitialspace=True)
                if r["SERIES"] in {"EQ", "BE"} and re.fullmatch("IN[A-Z0-9]{10}", r["ISIN NUMBER"])}
    result = {"checkpoints": {}, "joins": {}}
    goals = {(k, t): (listings[t][0], v["through"]) for k in result for t, v in recipe[k].items() if t in listings}
    files = {f.stem: f for folder, ext in (("old", "zip"), ("nse", "csv"))
             for f in (args.input / folder).glob(f"*.{ext}")}
    sessions = sorted(recipe["sources"]["sessions"] if args.verify else files)
    paths = {dt.datetime.strptime(f.stem, "%Y%m%d").date().isoformat(): f
             for f in (args.input / "isin").glob("*.zip")}
    identity_dates = sorted(recipe["sources"]["identities"] if args.verify else paths)
    identities = {d: identity_rows(paths[d], d) for d in identity_dates}
    delayed = {}
    previous = {}
    failed = {}
    session_set = set(sessions)
    last = ""
    used_ids = {}
    for d in sessions:
        previous_day, last = last, d
        active = {t for key, (start, end) in goals.items() if start <= d <= end and (t := key[1]) not in failed}
        if not active:
            continue
        rows = {}
        for t, row, cols in prices(files[d], dt.date.fromisoformat(d)):
            if t in active:
                rows.setdefault(t, []).append((row, cols))
        for t in sorted(active):
            start, isin = listings[t]
            try:
                if start not in session_set or start < "1995-09-07":
                    raise ValueError("listing file or September 1995 session unavailable")
                if d != start and (dt.date.fromisoformat(d) - dt.date.fromisoformat(previous_day)).days > 5:
                    raise ValueError("unaccounted interval")
                if d == start and not rows.get(t):
                    first = first_trade(t, isin, start, identities, session_set)
                    if first and first > start:
                        delayed[t] = first
                if t in delayed and d < delayed[t]:
                    if rows.get(t):
                        raise ValueError("conflicting turnover")
                    continue
                if d >= "2024-07-08" and (d == delayed.get(t, start) or any(
                        goals.get((k, t)) == (start, d) for k in result)):
                    matches = [i for symbol, i in identities.get(d, set()) if symbol == t]
                    # Last two issue digits and check digit can change on a split
                    # after a join date, but the issuer and security type must agree.
                    if len(matches) != 1 or matches[0][:9] != isin[:9] or used_ids.setdefault(t, matches[0]) != matches[0]:
                        raise ValueError("missing or changed issue")
                p = previous[t] = advance(rows.get(t), d, start, isin, previous.get(t))
                if t in delayed:
                    p["firstTrade"] = delayed[t]
            except ValueError as exc:
                failed[t] = (d, str(exc))
                continue
            for k in result:
                if goals.get((k, t)) == (start, d) and p["through"] == d and p["anchor"] < d:
                    result[k][t] = {**p, "h": p["h"]/100, "l": p["l"]/100, "c": p["c"]/100, "pv": p["pv"]/300}
    periods = [goals[k, t] for k in result for t in result[k]]
    used = [d for d in sessions if any(start <= d <= end for start, end in periods)]
    digest = hashlib.sha256(eq.read_bytes())
    for d in used:
        digest.update(d.encode())
        digest.update(files[d].read_bytes())
    id_used = [d for d in identity_dates if any(
        p["anchor"] <= d <= p.get("firstTrade", p["anchor"]) or p["through"] == d
        for group in result.values() for p in group.values())]
    for d in id_used:
        digest.update(d.encode())
        digest.update(paths[d].read_bytes())
    result["sources"] = dict(identities=id_used, isin=BASE+"content/cm/BhavCopy_NSE_CM_0_0_0_YYYYMMDD_F_0000.csv.zip",
                             listings=BASE+"content/equities/EQUITY_L.csv",
                             old=BASE+"content/historical/EQUITIES/YYYY/MON/cmDDMONYYYYbhav.csv.zip",
                             nse=BASE+"products/content/sec_bhavdata_full_DDMMYYYY.csv",
                             sessions=used, sha256=digest.hexdigest())
    for k in ("checkpoints", "joins"):
        print(k, len(result[k]), "of", len(recipe[k]))
        for t in sorted(set(recipe[k]) - set(result[k])):
            print("excluded", k, t, *failed.get(t, ("missing overlap or metadata",)))
    if args.verify:
        if recipe != result:
            raise SystemExit("Checkpoint or source mismatch")
    else:
        args.output.write_text(json.dumps(result, sort_keys=True, separators=(",", ":"))+"\n")


if __name__ == "__main__":
    main()
