# Editing a paused simulation

Run `node verification/scripts/benchmark-edits.mjs path/to/base .` from the project
root after building both Vite roots. The first root for this run was an archive
of f417c0d. The single-machine case uses the demo, and the 18-machine case uses
the AngelStern full-year fixture. Each edit is observed for 1.3 seconds after
an initial seek and settle. Chromium 1280 × 800, ANGLE SwiftShader, Windows.
These are single-run observations. Software WebGL and scheduling affect timing.

| Machines | Time (s) | Edit | Max frame gap (ms) before → after | Longest task (ms) before → after | WebGL buffer create/delete before |
| --- | --- | --- | --- | --- | --- |
| 1 | 0 | Color | 150 → 50 | 141 → — | 38/38 |
| 1 | 0 | Auto | 133 → 34 | 141 → — | 38/38 |
| 1 | 3600 | Color | 367 → 50 | 372 → — | 38/38 |
| 1 | 3600 | Auto | 400 → 50 | 397 → — | 38/38 |
| 18 | 0 | Color | 150 → 50 | 146 → — | 165/168 |
| 18 | 0 | Auto | 150 → 50 | 147 → — | 165/165 |
| 18 | 3600 | Color | 817 → 50 | 815 → — | 132/132 |
| 18 | 3600 | Auto | 800 → 33 | 804 → — | 132/132 |

No long task was observed after these edits (— means below the Long Tasks API
threshold, not zero elapsed time). All eight edits created and deleted zero WebGL
buffers after the change. Color sent zero worker requests. Auto sent one to the
existing replay worker. Worker latency is distinct from the main-thread frame gap.
These measurements do not count GPU bytes, other allocations or long-term leaks.
The live simulation tests check compilation counts and compare full firing state
across edits, rewind and deletion with a fresh simulation.
