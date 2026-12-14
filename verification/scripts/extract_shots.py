"""Extract one replay without copying player files or using observed motion to fit input."""
import argparse
import csv
import json
from pathlib import Path

from native_config import convert


def extract(source, dest):
    files = sorted(source.glob("planet-*/params.json")) or [source / "params.json"]
    records = [json.loads(f.read_bytes()) for f in files]
    world = convert(records)
    events = []
    durations = set()
    for path, record in zip(files, records):
        summary = json.loads(path.with_name("summary.json").read_bytes())
        durations.add(summary["durationTicks"])
        with path.with_name("shots.csv").open(encoding="utf-8-sig", newline="") as f:
            shots = list(csv.DictReader(f))
        if len(shots) != summary["totalShots"]:
            raise ValueError(f"Incomplete recording at {path.parent.name}")
        for shot in shots:
            events.append((record["planet"]["id"], int(shot["ejectorId"]), int(shot["tick"]), int(shot["orbitId"])))
    if len(durations) != 1 or not events:
        raise ValueError("Expected a common time interval with recorded shots")
    dest.mkdir(exist_ok=False, parents=True)
    meta = {key: records[0][key] for key in ("galaxySeed", "galaxyAlgo", "starCount", "setupTick")}
    meta.update(durationTicks=durations.pop(), totalShots=len(events))
    for name, data in (("world", world), ("meta", meta)):
        (dest / (name + ".json")).write_text(json.dumps(data, indent=2) + "\n", encoding="utf8")
    with (dest / "shots.csv").open("w", encoding="utf8", newline="") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(["planet", "ejector", "tick", "orbit"])
        writer.writerows(sorted(events))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("result", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    extract(args.result, args.dest)
