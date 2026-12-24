// Usage: node verification/scripts/compare_catalog.mjs <anonymous reference>
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
const reference = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (reference.version !== 1 || reference.galaxyAlgo !== 20200403 ||
  !Number.isInteger(reference.starCount) || reference.starCount < 32 || reference.starCount > 64 ||
  !Number.isInteger(reference.galaxySeed) || reference.galaxySeed < 0 || reference.galaxySeed >= 100000000)
  throw new Error("Unsupported reference");
const bytes = readFileSync(new URL("../../src/simulation/catalog.wasm", import.meta.url));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const start = performance.now();
const output = wasm.generate(reference.galaxySeed, reference.starCount);
const catalog = JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer,
  Number(output & 0xffffffffn), Number(output >> 32n))));
const elapsed = performance.now() - start;
let mismatches = 0, planets = 0;
const maxError = {};
function measure(field, a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error("Missing numeric field " + field);
  maxError[field] = Math.max(maxError[field] ?? 0, Math.abs(a-b));
}
if (catalog.length !== reference.stars.length) throw new Error("Wrong star count");
for (const star of reference.stars) {
  const system = catalog[star.index];
  if (!system || system.index !== star.index || star.id !== star.index+1 ||
    system.planets.length !== star.bodies.length) { mismatches++; continue; }
  measure("stellarRadius", system.radius, star.radius);
  measure("luminosity", system.luminosity, star.luminosity);
  for (const [i, axis] of ["x","y","z"].entries())
    measure("positionLy", system.position[i], star.uPos[axis] / 2400000);
  for (const p of system.planets) {
    const b = star.bodies[p.index];
    planets++;
    const parent = b.orbitAround ? star.bodies.findIndex(q => q.number === b.orbitAround && !q.orbitAround) : null;
    if (b.id !== star.id * 100 + p.index + 1 || parent !== p.parent ||
      (b.rotationPeriodSec < 0) !== (p.spin < 0) || p.giant !== (b.realRadius >= 400)) mismatches++;
    measure("radiusM", p.radius, b.realRadius);
    measure("distanceM", p.distance*40000, b.orbitRadiusAU*40000);
    measure("periodSec", p.period, b.orbitalPeriodSec);
    measure("spinSec", p.spin, b.rotationPeriodSec);
    measure("angleDeg", p.node, b.orbitLongitudeDeg);
    measure("angleDeg", p.phase, b.orbitPhaseDeg);
    measure("angleDeg", p.inclination, b.orbitInclinationDeg);
    measure("angleDeg", p.rotation, b.rotationPhaseDeg);
    measure("angleDeg", p.tilt, b.obliquityDeg);
  }
}
console.log({ elapsed, stars: catalog.length, planets, mismatches, maxError });
const limits = { stellarRadius: 1e-5, luminosity: 1e-5, positionLy: 1e-10, radiusM: 0,
  distanceM: 0.05, periodSec: 0.02, spinSec: 0.002, angleDeg: 1e-5 };
if (mismatches || Object.entries(limits).some(([key, limit]) => !(maxError[key] <= limit)))
  process.exitCode = 1;
