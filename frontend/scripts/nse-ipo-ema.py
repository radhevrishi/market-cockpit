"""Reproduce the EMA companion from the same local files as nse-ipo-checkpoints.py.

python3 scripts/nse-ipo-ema.py /path/to/dated-input --verify
Only seed 2026 listings with a continuous traded tape from the verified first
trade. Recheck the ISIN, opening and closing files, and every accumulated bar.
Supply NSE's symbolchange.csv and the UDiFF identity files (isin/YYYYMMDD.zip)
on the listing and through dates of each fresh record. The original source
templates and session calendar, including Muhurat, are in ipo-nse-archive.json.
No remote lookups.
"""
import argparse
import csv
import datetime as dt
import json
from pathlib import Path
import runpy

source = runpy.run_path(str(Path(__file__).with_name("nse-ipo-checkpoints.py")))
archive = source["DEFAULT"]
output = archive.with_name("ipo-nse-ema.json")


def generate(root, verify):
    recipe = json.loads(archive.read_text())
    sessions = [d for d in recipe["sources"]["sessions"] if d.startswith("2026-")]
    result = {"checkpoints": {}, "joins": {}}
    goals = {(k, t): p for k in result for t, p in recipe[k].items() if p["anchor"] in sessions}
    # Recently listed companies do not ordinarily need a vendor join. Seed
    # their full NSE prefix only when both ISIN files are available.
    through = max(p["through"] for p in recipe["checkpoints"].values())
    identities = {d for d in sessions if (root / "isin" / (d.replace("-", "") + ".zip")).exists()}
    if verify:
        identities = {p["anchor"] for p in json.loads(output.read_text())["fresh"].values()}
    changes = {}
    for row in csv.DictReader((root / "symbolchange.csv").open(encoding="utf-8-sig"), skipinitialspace=True):
        if row["EFFECTIVE DATE"].endswith("-2026"):
            changed = dt.datetime.strptime(row["EFFECTIVE DATE"], "%d-%b-%Y").date().isoformat()
            changes[row["NEW SYMBOL"].strip()] = changed, row["OLD SYMBOL"].strip()

    def symbol(t, day):
        return changes[t][1] if t in changes and day < changes[t][0] else t

    for row in csv.DictReader((root / "equity.csv").open(encoding="utf-8-sig"), skipinitialspace=True):
        t = row["SYMBOL"]
        anchor = dt.datetime.strptime(row["DATE OF LISTING"], "%d-%b-%Y").date().isoformat()
        if (anchor in sessions and anchor in identities and anchor < through and
                row["SERIES"] in {"EQ", "BE"} and t not in recipe["checkpoints"]):
            goals["fresh", t] = dict(anchor=anchor, through=through, isin=row["ISIN NUMBER"].strip())
    result["fresh"] = {}
    earlier = json.loads(archive.with_name("ipo-nse-prior.json").read_text())
    goals = {k: v for k, v in goals.items() if not (k[1] in earlier and earlier[k[1]][0] == v["anchor"])}
    needed = {x for p in goals.values() for x in (p.get("firstTrade", p["anchor"]), p["through"])}
    ids = {d: source["identity_rows"](root / "isin" / (d.replace("-", "") + ".zip"), d) for d in needed}
    # A renamed security can already trade under its current symbol before
    # the nominal change date. Prefer its actual ISIN-bearing listing tape.
    for (_, t), p in goals.items():
        first = ids[p.get("firstTrade", p["anchor"])]
        if (t, p["isin"]) in first:
            changes.pop(t, None)
    tapes = {}
    for d in sessions:
        active = {symbol(t, d) for (_, t), p in goals.items() if p.get("firstTrade", p["anchor"]) <= d <= p["through"]}
        if not active:
            continue
        tape = tapes[d] = {}
        for t, row, cols in source["prices"](root / "nse" / (d + ".csv"), dt.date.fromisoformat(d)):
            if t in active:
                tape.setdefault(t, []).append((row, cols))
    for (group, t), expected in goals.items():
        anchor, isin, through = (expected[k] for k in ("anchor", "isin", "through"))
        start = expected.get("firstTrade", anchor)
        if any([i for name, i in ids[day] if name == symbol(t, day)] != [isin] for day in (start, through)):
            continue
        prev, closes = None, []
        for d in sessions:
            if start <= d <= through:
                rows = tapes[d].get(symbol(t, d))
                if not rows:
                    break  # no assumption about missing sessions
                try:
                    prev = source["advance"](rows, d, anchor, isin, prev)
                except ValueError:
                    if group != "fresh":
                        raise
                    break
                closes.append(prev["c"] / 100)
        if not prev or prev["through"] != through:
            continue
        bar = {**prev, "pv": prev["pv"] / 300, **{k: prev[k] / 100 for k in ("h", "l", "c")}}
        if group != "fresh" and any(expected[k] != value for k, value in bar.items()):
            raise ValueError(f"{group} {t} archive mismatch")
        e = sum(closes[:50]) / min(len(closes), 50)
        alpha = 2 / 51
        for c in closes[50:]:
            e = c * alpha + e * (1 - alpha)
        if group == "fresh":
            result[group][t] = dict(**bar, observed=len(closes), ema50=e)
        else:
            result[group][t] = [anchor, through, isin, bar["c"], bar["volume"], len(closes), e]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    data = generate(args.input, args.verify)
    print({k: len(v) for k, v in data.items()})
    if args.verify:
        if data != json.loads(output.read_text()):
            raise SystemExit("EMA checkpoint mismatch")
    else:
        output.write_text(json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n")
