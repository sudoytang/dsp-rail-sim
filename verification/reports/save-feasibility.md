# Vanilla save probe

**No-go for construction import.** This is a local read-only metadata test.
Run `python verification/scripts/save_probe.py path/to/test.dsv` and
`python -m unittest discover -s verification/scripts -p test_save_probe.py`.
Only use a trusted local test save. No Unity binaries or third-party parser code
are dependencies of the reader. Layout observations come from the installed
test build and were checked against local files.

| Section | Accepted or observed | Limit |
| --- | --- | --- |
| VFSAVE | v7, 0.10.35.29151, exact byte length | 1 GiB file, 16 MiB skipped screenshot |
| AccountData | v0, both instances skipped | 64 KiB per skipped string |
| GameData | 13, patch 23 | Header and payload ticks must agree |
| GameDesc | 10, algorithm 20200403 | Seed 0–99999999, 32–64 stars, ≤4096 themes |
| Combat settings | v0 | Skipped, no simulation claims |
| GameAchievementData | v0, first unparsed record | No construction data verified |

Eleven local files (one test profile and ten additional saves) reached
the achievement offset. One Windows run took 59.57 ms overall with 23,596
bytes peak Python traced allocations including enumeration. This measures
metadata only. It excludes the Python runtime, OS cache and any full traversal.
The reader does not authenticate files, detect all mods or validate the tail.

The achievement table dispatches by integer key to a variable-length runtime
record with no generic length prefix. A verified key-to-layout table is needed
before traversing preferences, history, galaxy runtime data, statistics, player,
transport, trash and individual factories. The sphere array follows factories.
Searching for apparent IDs or signatures there would accept false records.
No counts, settings, poses or timings for extraction are available yet.

The header gives no natural orbital model. Regenerate stellar positions, radii,
luminosities, native planet hierarchies, orbital and spin elements independently
for a validated algorithm, theme set and game version. Preserve language for
generated names. Apply the epoch once. Require tick-aligned reference comparison
for developed and empty systems before enabling any player-facing save import.
