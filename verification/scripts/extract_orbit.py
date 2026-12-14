"""Reduce a complete Harness run to reproducible, portable full-orbit test data."""
import argparse
import csv
import gzip
import io
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

from extract_shots import extract

TICKS_PER_SECOND = 60
STEP = 6
AIM_STEP = 600


def observations(source, planet, ids, setup, end):
    # The game logs on absolute ticks. Workers can interleave machines within a tick.
    last = {machine: setup - setup % STEP for machine in ids}
    previous = {}
    count = 0
    with source.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader)
        columns = [header.index(k) for k in ("tick", "ejector", "runtimeOrbitId", "targetState", "aimSin")]
        for row in reader:
            tick, machine, runtime, state, aim = (row[i] for i in columns)
            tick, machine, runtime = int(tick), int(machine), int(runtime)
            if tick != last[machine] + STEP or tick > end:
                raise ValueError(f"Missing or duplicate tick for {planet}/{machine} at {tick}")
            last[machine] = tick
            count += 1
            available = int(runtime > 0 and state == "OK")
            # Between transitions the runtime slot and availability are unchanged.
            # Retain one aim every ten seconds and one at every transition.
            if previous.get(machine) != (runtime, available) or tick % AIM_STEP == 0:
                previous[machine] = runtime, available
                yield tick, planet, machine, runtime, available, aim
    if not count or set(last.values()) != {end - end % STEP}:
        raise ValueError(f"Truncated timeline for planet {planet}")


def reduce_orbit(result, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        raise FileExistsError(dest)
    with TemporaryDirectory(dir=dest.parent) as tmp:
        stage = Path(tmp) / "case"
        extract(result, stage)
        meta = json.loads((stage / "meta.json").read_bytes())
        world = json.loads((stage / "world.json").read_bytes())
        setup = meta["setupTick"]
        end = setup + meta["durationTicks"]
        bodies = {b["id"]: b for b in world["bodies"]}
        solid = [b for b in bodies.values() if b["kind"] == "rocky"]
        longest = max(bodies[b["parentId"] or b["id"]]["orbit"]["periodSeconds"] for b in solid)
        if meta["durationTicks"] < math.ceil(TICKS_PER_SECOND * longest):
            raise ValueError("Recording is shorter than one stellar orbit")
        controls = []
        meta.update(longestYearSeconds=longest, sampleTicks=STEP, aimTicks=AIM_STEP, machines=[])
        for body in solid:
            planet = int(body["id"].split("-")[1])
            folder = result / f"planet-{planet}"
            summary = json.loads((folder / "summary.json").read_bytes())
            ids = {l["gameId"] for l in world["launchers"] if l["bodyId"] == body["id"]}
            if not ids or ids != {e["ejectorId"] for e in summary["ejectors"]}:
                raise ValueError(f"Missing machine on planet {planet}")
            for machine in summary["ejectors"]:
                if machine["samples"] != meta["durationTicks"]:
                    raise ValueError(f"Incomplete machine coverage for planet {planet}")
                meta["machines"].append(dict(planet=planet, ejector=machine["ejectorId"],
                                             availableTicks=machine["okSamples"]))
            controls.extend(observations(folder / "timeline.csv", planet, ids, setup, end))
        meta["samples"] = (end // STEP - setup // STEP) * len(meta["machines"])
        (stage / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf8", newline="\n")
        text = io.StringIO()
        out = csv.writer(text, lineterminator="\n")
        out.writerow(["tick", "planet", "ejector", "runtime", "available", "aimSin"])
        out.writerows(sorted(controls))
        (stage / "timeline.csv.gz").write_bytes(gzip.compress(text.getvalue().encode(), mtime=0))
        shots = stage / "shots.csv"
        (stage / "shots.csv.gz").write_bytes(gzip.compress(shots.read_bytes(), mtime=0))
        shots.unlink()
        stage.rename(dest)
        print(dest, meta["galaxySeed"], meta["samples"], meta["totalShots"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("result", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    reduce_orbit(args.result, args.dest)
