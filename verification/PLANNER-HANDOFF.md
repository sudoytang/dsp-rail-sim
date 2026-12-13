# Planner handoff

Resume on **codex/full-orbit-fixtures** in sudoytang/dsp-rail-sim, based on main after #4. This branch already contains #10 through #15 and the integration changes. Review the integrated branch together. Avoid merging individual stacked PRs again if landing this branch. No new PR has been authorized for automatic merge.

## Reproduce without Windows

- Node 22, npm ci, npm test, npm run build. For E2E install Chromium with npx playwright install --with-deps chromium, then run npm run test:e2e with PLAYWRIGHT_PRODUCTION=1.
- Import verification/fixtures/angelstern-short/world.json to inspect all 18 machines. CALC > Surface availability map offers preview (4 Hz) and optional native detail (60 Hz). Compare the halves of 1, 2 or 4 stellar years. The default is two. Each sample represents the same first machine. The half difference is a sensitivity check, not a convergence guarantee.
- #5/#10 clock and validation. #6/#11 starfield. #7/#12 map. #8/#13 native poses and #14 groups. #9/#15 timing and shot events. Integration adds checkpoints, true scale, report input snapshots and map precision controls.
- #16 is the integration base. #20 adds independent recordings, #21 optimizes geometry, and the comparison branch adds historical results and placement. The newest branch contains all changes. Use base-first merge order #16, #20, #21, then #22 and its full-orbit follow-up. For stacked PRs preserve commit ancestry and verify the next base before deleting a branch. No additional merge has been requested.
- Short native replay checks 743 observed shots across three runs on seeds 12345678 and 31415926. The 132-shot grouped run also skipped gas giant 102 and missing planet 199. Raw shots and timelines remain on the Windows machine. Portable data lives under verification/fixtures.
- Run node verification/scripts/benchmark-atlas.mjs to compare 4 Hz preview and full scans. Before the full-orbit search fix, the largest absolute site difference in the six tested one-year, 30° grids was 0.400 percentage points. This is not a general error bound.
- Select CALC and compute a map. Hover or focus to read coordinates, click to select, then place the ejector. A placed machine can have a different search phase from the independent first-machine samples. Compare runs lists up to four saved results per calculation. Storage is local to the browser and subject to quota.

- Issue #23 adds three full-orbit replays. Each case directory contains one world, metadata and compact observations. See verification/README.md for commands, exact run lengths and tolerances. Native auto search now retries a preferred orbit when the active slot is empty.

## Follow-up areas

Test more seeds, nearly synchronous worlds and very large fleets before generalizing the measurements. Supply assumptions are full power and plain sails. True scale uses physical distances, but markers, surface appearance and particle trails remain illustrative. The legacy fitted scenes retain their historical 4 Hz behavior.

Only collecting new game telemetry and testing the BepInEx plugin require the local Windows DSP-Test sibling, Steam and game libraries. See verification/README.md. Do not commit game assemblies, profiles or raw logs.
