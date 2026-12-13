# Planner handoff

Resume on **codex/planner-integration** in sudoytang/dsp-rail-sim, based on main after #4. This branch already contains #10 through #15 and the integration changes. Review the integrated branch together. Avoid merging individual stacked PRs again if landing this branch. No new PR has been authorized for automatic merge.

## Reproduce without Windows

- Node 22, npm ci, npm test, npm run build. For E2E install Chromium with npx playwright install --with-deps chromium, then run npm run test:e2e with PLAYWRIGHT_PRODUCTION=1.
- Import verification/fixtures/angel-native-config.json to inspect all 18 machines. CALC > Surface availability map offers preview (4 Hz) and optional native detail (60 Hz). Compare the halves of 1, 2 or 4 stellar years. The default is two. Each sample represents the same first machine. The half difference is a sensitivity check, not a convergence guarantee.
- #5/#10 clock and validation. #6/#11 starfield. #7/#12 map. #8/#13 native poses and #14 groups. #9/#15 timing and shot events. Integration adds checkpoints, true scale, report input snapshots and map precision controls.
- The native regression checks 372 recorded shots. The second Windows run used verification/harness/groups.example.json, seed 12345678, epoch 60, 3604 ticks, Harness 0.4.0. verification/fixtures/grouped/world.json and shots.csv preserve all 132 observed shots (52/60/20 on 101/103/104). Match by bodyId and gameId, not UI id. 102 and 199 were skipped. This second comparison was performed manually, not yet in CI.

## Next work

1. Check integrated PR CI and review differences. Add grouped replay to the automated suite and benchmark detailed atlas throughput. Benchmark the 4 Hz approximation against detail before assigning error bounds.
2. Test more seeds and high tilt / near synchronous worlds when Windows is available. Avoid claims of general accuracy from one seed. The stock power and sail supply assumptions remain.
3. Further work includes persistent multi-run comparison (a rerun currently replaces its own report), performance at very high playback speeds and scaling beyond the current browser grid. The sky and sail streaks are illustrative.

Only collecting new game telemetry and testing the BepInEx plugin require the local Windows DSP-Test sibling, Steam and game libraries. See verification/README.md. Do not commit game assemblies, profiles or raw logs.
