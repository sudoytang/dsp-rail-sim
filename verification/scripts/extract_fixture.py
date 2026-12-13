"""Extract a compact regression fixture from one Harness planet folder."""
import csv
import json
from pathlib import Path
import subprocess
import sys

source = Path(sys.argv[1])
params = json.loads((source / "params.json").read_bytes())
prefix = Path(__file__).resolve().parents[1] / "fixtures" / sys.argv[2]
timeline = source / "timeline.csv"
subprocess.run([sys.executable, "-X", "utf8", Path(__file__).with_name("make_config.py"),
                source / "params.json", f"{prefix}-config.json", timeline], check=True)
meta = {k: params[k] for k in ("galaxySeed", "galaxyAlgo", "starCount", "setupTick")}
meta["planetId"] = params["planet"]["id"]
Path(f"{prefix}-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf8")
fields = ["tick", "ejector", "runtimeOrbitId", "targetState", "aimSin"]
with timeline.open(encoding="utf-8-sig") as src, open(f"{prefix}-timeline.csv", "w", newline="") as dst:
    writer = csv.DictWriter(dst, fields, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for row in csv.DictReader(src):
        writer.writerow(row)
