# Game verification

Tools and evidence for validating this simulator against the real game (Dyson Sphere Program).
The comparison runs the simulator itself against telemetry recorded inside the game, so model
changes can be checked against real behaviour instead of assumptions.

## Layout

| Path | Contents |
| --- | --- |
| `harness/` | BepInEx plugin (C#) that runs experiments inside the game: places ejectors, creates orbits, forces power/sails, records per-tick state and fired sails |
| `scripts/` | Calibration and comparison tooling (`make_config.py`, `compare.ts`, `solve.py`, ...) |
| `fixtures/` | One directory per recording used by `regression.test.ts` |
| `reports/model-review.md` | Model-vs-code review and the latest comparison results |
| `regression.test.ts` | Vitest gate: the simulator must keep matching the fixture telemetry |

## Prerequisites

- A local test copy of DSP with BepInEx 5.4.17 and the harness DLL installed. Keep the test copy
  separate from your normal game (see the README of the test copy).
- For calibration scripts: the game's managed assemblies in `verification/refs/` (copy
  `DSPGAME_Data/Managed/*.dll` and `BepInEx/core/*.dll` from the test copy — never commit them).
- .NET SDK 8 for building the harness (`verification/harness/EjectorHarness.csproj`).

## Unattended Windows runs

Install EjectorHarness 0.3.0 or later using the build steps below. Start Steam
and sign in. Keep the test copy at `../DSP-Test` relative to the repository or pass
`-GameRoot`. Set its `Configs/path.txt` to the absolute path of its own GameData
directory. Keep the test profile options.xml for display settings. No save is required.

From the repository root, run a short check in PowerShell 7:

```powershell
pwsh -NoProfile -File .\verification\run-experiment.ps1 -DurationSeconds 120
```

Omit `-DurationSeconds` to use the full scenario. The default input is
`GameData/harness-scenario.json`. Override with `-Scenario <file>`. Both
`enabled` and `quitWhenDone` must be true. The launcher waits up to three
minutes for Steam login and allows 1800 real seconds for the game by default
(`-TimeoutSeconds`). A timeout terminates only the process it launched.

Each run copies only options.xml to a new `GameData/automation/<id>/` profile,
enables background simulation and mute, and creates a fresh sandbox with the
current game generator. Scenario fields `galaxySeed` (0-99999999, default
12345678), `starCount` (32-64, default 64) and `allSolidPlanets` (default false)
control startup and placement. Override the seed and enable system coverage with
`-GalaxySeed 12345678 -AllSolidPlanets`. Manual launches still wait for a world.
Inspect player.log and results/<timestamp>/ in the run directory. System runs
put one set of files in each planet-<id>/ subdirectory. Ejector IDs are local
to a planet. Pass an individual planet directory to single-planet analysis tools.
All targets share the same swarm and orbit definitions. Gas giants are excluded.
Old runs are retained until manually removed.

Each ejector requires numeric `latitudeDeg` (-90 to 90, north positive) and
`longitudeDeg` (-180 to 180, east positive). DSP globe longitude 0 points to -Z,
90 east to +X. Use 0 longitude at the poles. The harness calls the game's
`Maths.GetPosByLatitudeAndLongitude` and places entities without terrain or grid
validation. params.json records both input degrees and actual localPos.

The separate Windows desktop isolates game windows and input. GPU, CPU,
Steam account and achievements remain shared. Do not start a second game
while a run is active.

## Running an experiment

1. Build the harness: `dotnet build -c Release` in `verification/harness/`, then copy
   `bin/Release/EjectorHarness.dll` and `Newtonsoft.Json.dll` into the test copy's `BepInEx/plugins/`.
2. Copy a scenario (see `harness/scenario.example.json`) to `<game>/GameData/harness-scenario.json`.
   The scenario lists Dyson Swarm orbits and ejector placements.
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

The short-window regression suite replays each observed planet independently. Each must
match at least 99.5% of availability samples. For each ejector with a valid
game aim, the mean absolute elevation error on comparable samples must be
at most 0.5 degrees. Ejectors without a target still count for availability.

- `asterion-excerpt` is a two-minute excerpt from the original Asterion run.
- `angelstern-short/planet-{101,103,104}` cover all solid bodies in the AngelStern birth
  system (seed 12345678, 64 stars, generator 20200403). Harness 0.3.0 ran the
  six example ejectors on each body for 120 game seconds, sampling every six
  ticks. Each CSV retains only the five fields used by the tests.

To regenerate from the repository root on Windows, run the default example
with `-AllSolidPlanets -GalaxySeed 12345678 -DurationSeconds 120`. For each
planet directory in the returned result, run (substitute its ID and path):

```powershell
python verification/scripts/extract_fixture.py <planet-directory> verification/fixtures/<case>/planet-101
```

The extractor uses the full timeline to calibrate rotation before reducing
the CSV. Keep the original game files, saves and logs outside Git.

Current results and the remaining known approximations are documented in
`reports/model-review.md` and `docs/launch-behavior-model.md`.

## Direct DSP initial conditions

Run `python verification/scripts/native_config.py RESULT_DIRECTORY world.json` from the
repository root, then import world.json. Pass the folder containing planet-*/params.json
or one single-planet result. No timeline, fitted spin, or measured center is consumed.
The native fixture combines 18 launchers. Observed centers live in a separate test file.

Scenes with epochTick use raw DSP orbit longitude, signed inclination and obliquity,
orbit phase, rotation phase and east-positive globe coordinates. Simulation t=0
corresponds to epochTick/60 seconds in the game. The renderer uses the fixed proper
rotation (-Z,-X,Y). Moon orbit frames inherit the primary orbit frame. Cloud normals
are mapped from their exported planes. New systems use this mode. Old configs without
epochTick keep their fitted reference frame, including their old longitudes.

## Reusable placements (Harness 0.4)

Pass `-Scenario verification/harness/groups.example.json` to the launcher. Grouped
scenarios replace global ejectors and cannot use -AllSolidPlanets. The launcher
checks group references before starting the game. A planet can bind multiple
groups in list order. Missing and gaseous planets are logged and skipped.
A run with no eligible planets emits status.json with NoTargets.

For the browser, import a native world exported by native_config.py, select
the star, then choose Apply Harness groups. The current world supplies the epoch
and planets. Only the orbits and placements are replaced after confirmation.
The stable key is planet ID, group ID and zero-based group index. Runtime ejector
numbers are local to each factory.

## Native shot replays

Run `python verification/scripts/extract_shots.py RESULT_DIRECTORY NEW_FIXTURE_DIRECTORY`.
Only the initial world, recording metadata and observed event keys are retained.
The angelstern-groups fixture is the 60 s groups.example.json run (132 shots).
The comae-short fixture is the 120 s all-solid run for seed 31415926 (239 shots).
Both use the full-power Harness setup. Together with the 372-shot AngelStern
run, native.test.ts compares 743 events, the end state after rewinding and
the machine totals from CALC. More seeds are needed before generalizing.

## Full stellar years

The fixture root contains one directory per game recording. Short cases are
`asterion-excerpt`, `angelstern-short` (including its fitted per-planet views),
`angelstern-groups` and `comae-short`. Each long run starts from a fresh sandbox
with the same six placements on each of the three solid bodies. The requested
interval rounds up the longest orbit around the star to whole seconds. A moon
uses its primary's year. This does not imply the whole system repeats.

| Case | Seed | Requested seconds | Recorded ticks | Availability samples | Shots |
| --- | ---: | ---: | ---: | ---: | ---: |
| comae-orbit | 31415926 | 5840 | 350405 | 1051200 | 15052 |
| angelstern-orbit | 12345678 | 20795 | 1247706 | 3743118 | 54599 |
| asterion-orbit | 17662898 | 32076 | 1924567 | 5773698 | 79594 |

All 149245 shots matched by planet, machine, absolute tick and orbit in the
initial replay. Two of 10568016 availability observations differed (one on
AngelStern IV and one on Asterion II). These are measurements for the six
configured placements per planet, not bounds for other scenarios.

CI checks every machine separately. Shot counts and event keys must match
exactly. Sampled availability and runtime slot agreement must each reach
99.5%, and total available time must be within 0.5 percentage points.
At least 99.5% of valid aim observations must have comparable angles on
the same orbit, with mean absolute error at most 0.5 degrees.

Each long case has these portable files:

- `world.json` contains only initial conditions for the simulator.
- `meta.json` records seed, epoch, actual duration, sample counts and per-machine
  availability totals measured every game tick.
- `timeline.csv.gz` records the first sample and every change of active orbit
  or availability at the original 6-tick resolution. Each machine holds its
  previous values until its next event. Aim is stored at transitions and every
  600 ticks, with -2 for no aim. The extractor rejects incomplete timelines.
- `shots.csv.gz` contains all observed shot keys (planet, machine, absolute tick, orbit).

CI uses Node's built-in gzip support. Run `npm test -- verification/fullOrbit.test.ts`
or select a case with `-t comae-orbit`. Set `DSP_REPLAY_STATS=1` for diagnostics.

To collect another case from the repo root using PowerShell 7 and Python 3.10+:

```powershell
$case = Get-Content verification/harness/scenario.example.json -Raw | ConvertFrom-Json
$case.speed = 60
New-Item verification/data -ItemType Directory -Force | Out-Null
$case | ConvertTo-Json -Depth 32 | Set-Content verification/data/orbit-scenario.json
$result = ./verification/run-experiment.ps1 -Scenario verification/data/orbit-scenario.json `
  -AllSolidPlanets -GalaxySeed 31415926 -DurationSeconds 5840 -TimeoutSeconds 10800
python verification/scripts/extract_orbit.py $result verification/data/new-comae-orbit
```

The speed is a target. The actual number of ticks may exceed the requested
duration by a fraction of a frame. The extractor uses the recorded values and
refuses to overwrite an existing case. Check the new data before committing it.

## Surface atlas checks

Run `node verification/scripts/benchmark-atlas.mjs` from the repository root.
This compares the 4 Hz preview with 60 Hz CALC on 62 independent positions
(30° grid, one stellar year, automatic orbit, no preferred slot, factory ID 1).
The difference measures preview error relative to this model, not ground truth.
Mean is per grid point, not weighted by surface area. Local Node 22 example:

| Body | Preview ms | Detailed ms | Mean abs. diff (pp) | Max abs. diff (pp) |
| --- | ---: | ---: | ---: | ---: |
| AngelStern I | 106 | 1187 | 0.221 | 0.400 |
| AngelStern III | 340 | 4940 | 0.063 | 0.104 |
| AngelStern IV | 1293 | 19658 | 0.045 | 0.083 |
| ι Comae Berenices I | 83 | 1191 | 0.204 | 0.366 |
| ι Comae Berenices III | 347 | 4902 | 0.125 | 0.236 |
| ι Comae Berenices IV | 349 | 5064 | 0.132 | 0.219 |

Timings depend on hardware. Longer years, finer grids and multiple revolutions
can take minutes. The two-half comparison describes variation across the
observation window. An exact recurring configuration would also require
commensurate rotation, satellite and occluder periods and matching machine state.

## Read-only save reference (#34)

Launch the isolated test copy with `-dspReference` and load a vanilla test save.
This option takes precedence over experiment arguments. Only the GameData.Import
observer is installed. It records the saved tick. The first running frame writes
one anonymous reference under GameData/harness-out per loaded game. Generated
star and body IDs replace names. There is no automatic load, save or exit.
Keep output local and inspect any proposed fixtures for identifying information.

Normalize candidates to the same ordered projection (star index, native body
order, slot, host and pool order). Run
`python verification/scripts/reference_diff.py expected.json candidate.json --static`
first, then omit `--static` with a candidate sampled at the capture tick. Saved tick,
IDs, counts, order and flags must agree exactly. Dynamic fields are planet positions,
spin quaternions and runtime slots. Absolute tolerances are 0.01 m in universe
coordinates and 1e-5 in other native units. Missing fields must be explicit nulls.
Compiling the plugin alone does not establish support for a build.

For unattended capture, install the rebuilt plugin in the isolated test copy,
then run `./verification/run-reference.ps1 -Save <trusted-test-save.dsv>`.
This stages a temporary copy in a unique profile, opens it with the game's
load API, disables the exit save and removes the temporary input in a finally
block. Keep the generated profile and logs out of source control. Use only
trusted vanilla test data. Never load an untrusted save in the game.

Run `node verification/scripts/compare_catalog.mjs <reference.json>` to compare
the WASM catalog independently of construction extraction. Two captures of
one local test save agreed on all static fields. There were 64 stars, 243
bodies, one orbit and ten Ejectors on one host. The generator matched all
IDs, counts, parents, spin directions, body radii and angles. Maximum
differences were 0.03815 m orbital radius, 0.01337 s orbital period,
0.00118 s spin period, 9.85e-7 stellar radius coefficient and 2.88e-6 raw
luminosity. These are observed errors on that file only. A multi-host,
multi-star construction comparison is still required for save support.
