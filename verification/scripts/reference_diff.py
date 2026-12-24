"""Compare sanitized reference exports or normalized candidate projections."""
import argparse
import json
import math
from pathlib import Path

DYNAMIC = {"captureTick", "runtimeOrbitSlot", "spinRotX", "spinRotY", "spinRotZ", "spinRotW"}


def compare(expected, actual, static=False, path="root"):
    if isinstance(expected, dict) and isinstance(actual, dict):
        for field in sorted(expected.keys() | actual.keys()):
            if static and (field in DYNAMIC or field == "uPos" and ".bodies[" in path):
                continue
            name = f"{path}.{field}"
            if field not in expected or field not in actual:
                yield name + " missing or unexpected"
            else:
                yield from compare(expected[field], actual[field], static, name)
    elif isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            yield path + " count mismatch"
        for i, (a, b) in enumerate(zip(expected, actual)):
            yield from compare(a, b, static, f"{path}[{i}]")
    elif isinstance(expected, float) and type(actual) in (float, int):
        tolerance = 0.01 if ".uPos." in path else 1e-5
        if not math.isclose(expected, actual, abs_tol=tolerance, rel_tol=0):
            yield path + " outside tolerance"
    elif type(expected) is not type(actual) or expected != actual:
        yield path + " mismatch"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--static", action="store_true")
    args = parser.parse_args()
    errors = list(compare(json.loads(args.reference.read_bytes()),
                          json.loads(args.candidate.read_bytes()), args.static))
    for error in errors[:30]:
        print(error)
    print(len(errors), "differences")
    raise SystemExit(bool(errors))
