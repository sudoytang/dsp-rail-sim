# Static orbital catalog

The browser uses the checked-in WebAssembly module. No server, game files or
runtime package downloads are needed. The worker fetches only the bundled
asset. Rebuild from the repository root with Rust, Git and Python 3 installed.

```sh
rustup target add wasm32-unknown-unknown
python generator/build.py
npm test -- generation.test
DSP_GENERATED=1 npm test -- native.test fullOrbit.test
```

On PowerShell set `$env:DSP_GENERATED="1"` before invoking the replay suite.
The build checks out [DSP-Seed-Finder](https://github.com/DoubleUTH/DSP-Seed-Finder/tree/c050ff02ac59923ae318e04c613c98ecf92ee9f8)
under target/ and stages only data and world generation modules. See
[notices](../public/third-party.txt) and build.py for licensing and modifications.
The custom export serializes only orbital parameters. It never requests
vein or terrain generation. A fresh single-use instance owns the output buffer.

| Input | Range |
| --- | --- |
| Seed | 0 through 99999999 |
| Star count | 32 through 64 |
| Algorithm | 20200403 |
| Defaults | Standard vanilla themes, resources and hive settings, Latin star names |
| Epoch | Nonnegative safe integer game tick, applied by dspStates only |

Positions use light years, local distances use metres, signed rotation becomes
a direction plus positive seconds. Star and planet IDs retain native numbering.
No construction is generated. Localized or custom names may differ.

Validation covers the starting system of four 64-star galaxies, including a
separate 24681357 test run. Samples at 0, 60, 3600 and 20000 simulation seconds
enforce position error below 1 m, axis vector error below 1e-5 and prime
meridian vector error below 0.001 relative to recorded initial conditions.
Three seeds additionally use recorded placements for native and full-year
replays. These checks do not establish accuracy for every remote star.
In a Node 22 smoke run on Windows, the 64-star WASM call plus JSON decoding
took about 2–6 ms, excluding worker startup and module compilation.
