"""Extract a compact regression fixture from one Harness planet folder."""
import csv
import json
from pathlib import Path
import subprocess
import sys

source = Path(sys.argv[1])
params = json.loads((source / "params.json").read_bytes())
dest = Path(sys.argv[2])
dest.mkdir(parents=True, exist_ok=False)
timeline = source / "timeline.csv"
subprocess.run([sys.executable, "-X", "utf8", Path(__file__).with_name("make_config.py"),
                source / "params.json", dest / "config.json", timeline], check=True)
meta = {k: params[k] for k in ("galaxySeed", "galaxyAlgo", "starCount", "setupTick")}
meta["planetId"] = params["planet"]["id"]
(dest / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf8")
fields = ["tick", "ejector", "runtimeOrbitId", "targetState", "aimSin"]
with timeline.open(encoding="utf-8-sig") as src, open(dest / "timeline.csv", "w", newline="") as dst:
    writer = csv.DictWriter(dst, fields, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for row in csv.DictReader(src):
        writer.writerow(row)
