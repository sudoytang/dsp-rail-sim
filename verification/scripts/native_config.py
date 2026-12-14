"""Convert Harness 0.3+ initial conditions, without reading timeline or fitting a pose."""
import json
import math
from pathlib import Path


def convert(records):
    primary = records[0]
    bodies = []
    parents = {b["number"]: b["id"] for b in primary["systemBodies"] if not b["orbitAround"]}
    for b in primary["systemBodies"]:
        bodies.append(dict(
            id=f"body-{b['id']}", name=b["name"],
            kind="giant" if b["realRadius"] >= 400 else "rocky",
            surfaceRadiusM=b["realRadius"],
            parentId=f"body-{parents[b['orbitAround']]}" if b["orbitAround"] else None,
            axialTiltDeg=b["obliquityDeg"], rotationPhaseDeg=b["rotationPhaseDeg"],
            rotationPeriodSeconds=abs(b["rotationPeriodSec"]), retrogradeRotation=b["rotationPeriodSec"] < 0,
            orbit=dict(radiusM=b["orbitRadiusAU"] * 40000, periodSeconds=b["orbitalPeriodSec"],
                       initialPhaseDeg=b["orbitPhaseDeg"], inclinationDeg=b["orbitInclinationDeg"],
                       ascendingNodeDeg=b["orbitLongitudeDeg"])))
    clouds = []
    for orbit in primary["orbits"]:
        u = orbit["upGame"]
        # Fixed game -> scene rotation (-Z, -X, Y), then plane normal -> ring angles.
        clouds.append(dict(id=f"cloud-{orbit['slot']}", slot=orbit["slot"], name=f"Swarm {orbit['slot']}",
                           radiusM=orbit["radius"], color="#60a5fa",
                           inclinationDeg=math.degrees(math.atan2(math.hypot(u["x"], u["z"]), u["y"])),
                           ascendingNodeDeg=math.degrees(math.atan2(-u["z"], u["x"]))))
    launchers = []
    for record in records:
        if any(record[k] != primary[k] for k in ("galaxySeed", "galaxyAlgo", "starCount", "starIndex", "setupTick", "orbits", "systemBodies")):
            raise ValueError("All input files must come from one experiment")
        planet = record["planet"]["id"]
        for e in record["ejectors"]:
            identity = f"launcher-{planet}-{e['ejectorId']}"
            if e.get("groupId"):
                identity = f"group-{planet}-{e['groupId']}-{e['groupIndex']}"
            launchers.append(dict(id=identity, gameId=e["ejectorId"], name=f"{planet} / {e['ejectorId']}",
                                  bodyId=f"body-{planet}", latitudeDeg=e["latitudeDeg"], longitudeDeg=e["longitudeDeg"],
                                  targetOrbitSlot=e["targetOrbitSlot"], autoOrbit=e["autoOrbit"]))
    return dict(version=3, epochTick=primary["setupTick"],
                star=dict(id="star", kind="star", name=primary["starName"], radiusScale=primary["starRadius"]),
                bodies=bodies, clouds=clouds, launchers=launchers)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("result", type=Path, help="Run directory containing params.json or planet-*/params.json")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    files = sorted(args.result.glob("planet-*/params.json")) or [args.result / "params.json"]
    data = convert([json.loads(path.read_bytes()) for path in files])
    args.output.write_text(json.dumps(data, indent=2) + "\n", encoding="utf8")
