# DSP Terminology

This simulator follows the terminology used by the game's localization strings and the community-maintained DSP Wiki. Internal identifiers may use shorter engineering names, but user-facing text must use the terminology below.

## Core terms

| Simulator concept | Official-style English | UI usage |
| --- | --- | --- |
| EM-Rail Ejector | EM-Rail Ejector | EM-Rail Ejector (primary) / Ejector (compact) |
| Solar Sail | Solar Sail | Solar Sail |
| Dyson Swarm | Dyson Swarm | Dyson Swarm |
| Dyson Swarm orbit | Dyson Swarm Orbit | Dyson Swarm Orbit |
| Auto Orbit | Auto Orbit | Auto Orbit |
| Orbit | Orbit | Orbit |
| Satellite | Satellite | Satellite |
| Gas Giant | Gas Giant | Giant Planet |
| Ice Giant | Ice Giant | Giant Planet |
| Orbit radius | Orbit Radius | Orbit radius |
| Orbit inclination | Inclination | Inclination |
| Longitude of ascending node | Longitude of AN | Longitude of AN |
| Orbital period | Orbital Period | Orbital period |
| Rotation period | Rotation Period | Rotation period |
| Axial tilt | Axial Tilt | Axial tilt |

Use **EM-Rail Ejector** for page titles, editor headings, object names, and the first mention in prose. Use **Ejector** in compact actions, counts, list labels, and explanatory UI text.

"Giant Planet" is used as the simulator's generic category because the current data model does not distinguish gas giants from ice giants.

"Terrestrial planet" is used for the simulator's non-giant planet category. The game localization uses individual planet type names rather than a single item name for this category.

## Terms intentionally not used

- "Dyson Cloud" → use **Dyson Swarm**.
- "Dyson cloud orbit" → use **Dyson Swarm Orbit**.
- "Rail Ejector" as a standalone item name → use **EM-Rail Ejector**.
- "Ascending node" for the orbit angle → use **Longitude of AN**, matching the game's own localization term.
- "Moon" in user-facing text → use **Satellite**.
- "Rocky" in user-facing category labels → use **Terrestrial**.

## Simulator extensions

These fields do not exist in the game's UI; they are derived from visible game parameters or from
recorded telemetry:

- `retrogradeRotation` — corresponds to the game's Reverse Rotation planet state.
- `tiltAzimuthDeg` — direction of the axial tilt within the orbital plane. The game's axis follows
  from orbital inclination, longitude of AN, and axial tilt (plus any parent orbit chain); the
  import tooling derives this field automatically, and it defaults to 0.

## Sources

- DSP Wiki, EM-Rail Ejector: <https://dsp-wiki.com/EM-Rail_Ejector>
- DSP Wiki, Stars and planets: <https://dsp-wiki.com/Stars_and_planets>
- Mirrored game localization strings (Traditional Chinese target, simplified source keys):
  - <https://github.com/old-cookie/Dyson-Sphere-Program_zh-HK/blob/main/3076/dictionary.txt>
  - <https://github.com/old-cookie/Dyson-Sphere-Program_zh-HK/blob/main/3076/prototype.txt>
  - <https://github.com/old-cookie/Dyson-Sphere-Program_zh-HK/blob/main/3076/base.txt>

Relevant localization keys are the game's entries for Dyson Swarm, EM-Rail Ejector, Solar Sail,
Auto Orbit, longitude of ascending node, orbital period, rotation period, axial tilt, gas giant,
ice giant, and satellite.
