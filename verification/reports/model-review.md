# Behavior Model vs Game Code Review

Compared against: `docs/launch-behavior-model.md` (simulator) vs the decompiled DSP game code
(version as shipped in the test copy).
Evidence files: `decompiled/EjectorComponent.cs`, `FactorySystem.cs`, `DysonSwarm.cs`,
`GameMain.cs`, `EjectorDesc.cs`.

## Rules that match

| Model rule | Game code evidence | Verdict |
|---|---|---|
| Elevation range [5°, 60°], inclusive | `EjectorComponent.cs:401,443`: `vector2.y >= 0.08715574 && <= 0.8660254` (sin 5°/sin 60°, `>=`/`<=`) | Match, including bounds |
| Tangential insertion point (projection + 90° clockwise) | `EjectorComponent.cs:436`: `starPos + Cross(orbit.up, starPos-muzzle).normalized * radius`, equivalent to the model formula | Match |
| Sail travel direction (clockwise viewed from +N) | `EjectorComponent.cs:533`: `uEndVel = Cross(radialOut, up).normalized * sqrt(gravity/radius)` | Match |
| Slot 0 = none, 1..20, smallest free slot, >20 rejected | `DysonSwarm.cs:948-986` `NewOrbit` (`num > 20 -> -1`, smallest free slot) | Match |
| Unconfigured slots are skipped | `EjectorComponent.cs:378-389` while loop skips disabled/missing slots | Match |
| Target slot 0 tests only the incrementing sequence | `EjectorComponent.cs:367`: target tested only when `orbitId != 0` | Match |
| The launcher's own body does not occlude | `EjectorComponent.cs:406,453`: skipped via `i == planetId` | Match |
| Charge rate at full power | `FactorySystem.cs:721`: `chargeSpend = ejectorChargeFrame * 10000`; each tick `time += power*10000*(1+acc)` | Mechanism confirmed |

## Differences (ordered by impact on the verification metrics)

### D1. Firing cadence: charge + cooldown, first shot delayed after recovery
Game: a `direction` state machine charges for `chargeSpend` ticks, fires, cools for `coldSpend`
ticks, then charges again (`EjectorComponent.cs:511-567`).
`EjectorDesc` defaults to chargeFrame=60/coldFrame=60 (1 s + 1 s = 2 s per shot -> 30/min); the
actual prefab values are read at runtime (if 90+90, then 3 s per shot -> 20/min).
**After the target becomes available again, the ejector must finish cooldown + charge before the
first shot** — the model's "fire as soon as available" has no such delay.
Impact: shots per hour are systematically low (about one cadence lost per re-acquisition). The
comparison should record both "available time" (timeline) and "shots fired", mapping to the
model's availability and the cadence-adjusted expectation respectively.

### D2. Search timing: per-ejector phase, two tests per 0.5 s
Model: a global 0.5 s grid, one candidate test per tick (target/cursor alternating).
Game: `tick % 30 == id % 30` tests the target, `(tick % 30 + 15) % 30 == id % 30` tests the
cursor (`EjectorComponent.cs:364-392`).
In other words, phases are staggered by ejector id (not a global grid), and the target and cursor
are each tested once per 0.5 s (0.25 s apart) — the game searches at twice the model's rate.
Impact: up to ~0.5 s boundary error per launcher; <0.1% on aggregate metrics (3600 s average).

### D3. Occlusion: radius +120, ray not segment, star excluded, range limited to planetId+2
Game (`EjectorComponent.cs:404-433, 451-477`):
- Occluder radius `uRadius + 120.0` (120-unit margin)
- Requires only that the occluder center is in front of the muzzle (`num12 > 0`) plus a
  perpendicular-distance test — an **infinite ray**, with no check that the intersection lies
  before the insertion point
- The loop starts at `num4+1` (star index + 1) — **the star is never an occluder**
- The loop ends at `planetId + 2` — covering all bodies up to the launcher planet plus its own
  satellites; farther planets do not occlude
Model: finite segment, real radii, star occludes, all bodies.
Impact: grazing lines of sight are blocked more often in-game (+120); lines through the star are
not blocked in-game (blocked by the model). Test cases should avoid deliberately aiming through
the star, or record them separately.

### D4. Geometry origin: muzzle position instead of the surface point
Game: muzzle height = `localAlt + pivotY + (muzzleY-pivotY)/max(0.1, sqrt(1-localDir.y^2))`
(`EjectorComponent.cs:356-358`), depending on the current aim direction; `localDir` eases 10%
toward the target per tick (~0.5 s to settle).
Model: surface point.
Impact: insertion point offsets of meters; negligible for availability.

### D5. Initialization and target switching
Model: with autoOrbit and a valid target, the orbit becomes current immediately at init.
Game: acquisition always goes through the search ticks (up to 0.5 s delay); a manual SetOrbit
takes effect immediately (`EjectorComponent.cs:238-248`).
Impact: at most 0.5 s at the experiment start; the protocol lets the game run 60 s before
counting, which removes it.

### D6. Power and inventory (out of model scope; the harness controls them)
- `power < 0.1` stops firing and pauses the search; charge speed scales with power
  (`EjectorComponent.cs:308-351`).
- `bulletCount > 0` is required to fire (`EjectorComponent.cs:448`).
Harness controlled conditions: a Harmony prefix forces `power = 1f`; `bulletCount` is refilled
every tick.

## Key inputs for the harness design

- **Shot-count hook**: `DysonSwarm.AddBullet(SailBullet, int orbitId)` (`DysonSwarm.cs:871`) —
  every fired sail passes through it, tagged with its orbit.
- **Per-tick state**: `ejectorPool[i]` fields `orbitId / runtimeOrbitId / findingOrbitId /
  targetState / direction / time / bulletCount`.
- **Time**: `GameMain.gameTick` (60 ticks/s), `gameTime = timei/60`.
- **Orbit creation**: `DysonSwarm.NewOrbitAtIndex / NewOrbit / SetOrbitEnable / RemoveOrbit`.
- **Ejector creation**: `FactorySystem.NewEjectorComponent(entityId, PrefabDesc)`; placing the
  entity goes through PlanetFactory entity creation.
- **Search phase**: `id % 30` — the ejector id determines its search phase; experiment records ids.

## D7 (measured): rotation direction missing

The simulator's `bodyState` spins at a fixed +ω (equatorX toward equatorY, i.e. positive about
the axis), and no config field can express the opposite direction.
Measured (smoke run 5, fitted from 63 real sails' muzzle world positions): the game's moon spins
at **−0.9618°/s** (period 374.3 s), while the simulator outputs **+0.9597°/s** from
`rotationPeriodSeconds=375.12`. Directions are opposite; magnitudes match.
DSP has Reverse Rotation planets (explicitly listed on the wiki), so this is a real model gap:
BodyParameters needs a rotation-direction field.

Verification method: `shots.csv` `uBegin` is the muzzle world position; subtracting the planet
center recovers the surface-point trajectory.

## Formal experiment (1 hour, 6 ejectors, 2 orbits) results

- 216,000 samples (3600 s × 0.1 s × 6), per-sample agreement **98.68%** (213,144/216,000)
- Per-ejector agreement: 99.94 / 99.93 / 99.82 / 97.35 / 99.49 / 95.54 %
- Availability error: <0.1pp for 4 of 6 ejectors; +2.66pp / +4.27pp for the two affected by giant
  occlusion
- Elevation error (mean|Δ|): 0.05°–0.14° (1.09° for one auto-orbit ejector, search-switch effects)
- Shot cross-check: 3,078 measured vs ≈3,058 availability-implied ceiling -> +0.7% (cadence
  semantics consistent: charge 2 s + cool 1 s)
- Window boundaries: launcher-11/12 exact (0.0/0.1 s, 100% within 0.5 s); launcher-13 at
  0.2–0.3 s (89% within 0.5 s)

### Error breakdown (2,856 mismatched samples)
| Cause | Samples | Share |
|---|---|---|
| Occlusion difference (game Blocked, sim OK) — the D3 +120 margin | 1,846 | 65% |
| Elevation boundary quantization (±5°/60° sample boundary) | 856 | 30% |
| Search timing (gameOK/sim:searching, i.e. D2) | 104 | 4% |
| State-combination transient (runtime=0 but targetState=OK) | 50 | 2% |

Conclusion: apart from the known occlusion margin difference, the simulator matches the game
quantitatively over a one-hour horizon. Star-occlusion differences did not occur in this scenario
(0 cases of gameOK/sim:occluded).

## Re-test after the fix (same hour of data)

After aligning occlusion with the game (+120 radius, ray semantics, star excluded):

- Total agreement **98.68% -> 99.81%** (215,589/216,000; mismatches 2,856 -> 411)
- Occlusion mismatches 1,846 -> 18
- Availability error **< 0.25pp for all six ejectors** (previously +2.66pp / +4.27pp on the two
  giant-occluded ones)
- Remaining mismatches: elevation boundary quantization ~190 (46%), search timing ~172 (42%),
  state-combination 31 (8%), occlusion 18 (4%)

## Search-granularity comparison and adoption

Measured on the same hour of data:
| Mode | Agreement | vs 0.5x1 |
|---|---|---|
| 0.5x1 (original) | 99.810% | — |
| 0.5x2 | 99.828% | +39 samples |
| 1x4 | 99.804% | −12 samples |
| **0.25x1 (adopted)** | **99.838%** | **+60 samples** |

Conclusion: 0.25x1 aligns the search throughput with the game (two tests per 0.5 s) while also
refining orbit-validity sampling. SEARCH_TICK_SECONDS was changed to 0.25, with windows.test.ts
and the docs updated accordingly.

## Generalization run (new galaxy Alshain, new hardware flow) and new fixes

New save (different seed: the Alshain system; Alshain IV is a satellite of the giant Alshain III,
axial tilt −7°, 670 s retrograde rotation).

First comparison: 97.49%, meanΔelev 1–4°. Two model gaps were identified:

### D8 (new): tilt azimuth missing
The game's axial tilt direction does not necessarily lie in the (n, Q) plane the simulator
assumes — this moon's axis has a 3° component along P.
Fix: add `tiltAzimuthDeg` (default 0) to BodyParameters; bodyState axis = cos(tilt)·n +
sin(tilt)·(cos(az)·Q + sin(az)·P).

### D9 (new): equator frame not orthonormal
With an azimuthal tilt, P is no longer perpendicular to the axis, and the original
`equatorX = P` distorts the surface coordinate system.
Fix: equatorX = normalize(P − axis·(P·axis)), equatorY = axis × equatorX. Identical to the old
behavior when azimuth = 0.

Re-test after the fix (same new-galaxy data): **99.945%** (215,882/216,000), meanΔelev
0.006–0.009°; old-galaxy regression unchanged at 99.838%. 36/36 tests passing.
