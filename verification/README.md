# Game verification

Tools and evidence for validating this simulator against the real game (Dyson Sphere Program).
The comparison runs the simulator itself against telemetry recorded inside the game, so model
changes can be checked against real behaviour instead of assumptions.

## Layout

| Path | Contents |
| --- | --- |
| `harness/` | BepInEx plugin (C#) that runs experiments inside the game: places ejectors, creates orbits, forces power/sails, records per-tick state and fired sails |
| `scripts/` | Calibration and comparison tooling (`make_config.py`, `compare.ts`, `solve.py`, ...) |
| `fixtures/` | Small excerpts of real runs used by `regression.test.ts` |
| `reports/model-review.md` | Model-vs-code review and the latest comparison results |
| `regression.test.ts` | Vitest gate: the simulator must keep matching the fixture telemetry |

## Prerequisites

- A local test copy of DSP with BepInEx 5.4.17 and the harness DLL installed. Keep the test copy
  separate from your normal game (see the README of the test copy).
- For calibration scripts: the game's managed assemblies in `verification/refs/` (copy
  `DSPGAME_Data/Managed/*.dll` and `BepInEx/core/*.dll` from the test copy — never commit them).
- .NET SDK 8 for building the harness (`verification/harness/EjectorHarness.csproj`).

## Running an experiment

1. Build the harness: `dotnet build -c Release` in `verification/harness/`, then copy
   `bin/Release/EjectorHarness.dll` and `Newtonsoft.Json.dll` into the test copy's `BepInEx/plugins/`.
2. Copy a scenario (see `harness/scenario.example.json`) to `<game>/GameData/harness-scenario.json`.
   The scenario lists Dyson Swarm orbits and ejector placements (directions are in the game's
   planet-local frame; the calibration step derives the actual coordinates).
3. Start the test copy and load a save (or start a new sandbox game). The harness waits for the
   world to load, places the objects, runs at 10x for `durationSeconds` of game time, writes
   `params.json`, `timeline.csv`, `shots.csv`, `summary.json` to `<game>/GameData/harness-out/`,
   and quits. Each process runs one experiment; world switches abort stale runs and restart.
4. Calibrate and compare:

```bash
python3 scripts/make_config.py params.json config.json timeline.csv   # frame mapping, spin + tilt calibration
npx esbuild scripts/compare.ts --bundle --platform=node --format=cjs --outfile=/tmp/compare.cjs
node /tmp/compare.cjs config.json timeline.csv <setupTick>
```

`make_config.py` derives everything from the export: the coordinate frame mapping, orbital
phases, spin direction, and axial-tilt azimuth. `compare.ts` prints per-ejector agreement,
availability, and mean elevation deviation.

## Regression gate

`npm test` runs `regression.test.ts`, which replays a recorded 2-minute excerpt through the
simulator and requires:

- availability agreement with the game ≥ 99.5% overall,
- mean |elevation difference| ≤ 0.5° per ejector.

Current results and the remaining known approximations are documented in
`reports/model-review.md` and `docs/launch-behavior-model.md`.
