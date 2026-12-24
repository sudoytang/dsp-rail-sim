import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generate, validateSeed } from "../src/simulation/generate";
import { parseConfig } from "../src/simulation/io";
import { systemState } from "../src/simulation/astronomy";
import type { Vec3 } from "../src/simulation/types";

const wasm = new Uint8Array(readFileSync(new URL("../src/simulation/catalog.wasm", import.meta.url))).buffer;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);

it.each(["comae-orbit", "angelstern-orbit", "asterion-orbit", "holdout"])("generates %s from seed", async folder => {
  const read = (file: string) => readFileSync(new URL("./fixtures/" + folder + "/" + file, import.meta.url), "utf8");
  const meta = JSON.parse(read("meta.json"));
  const original = parseConfig(read("world.json"));
  const systems = await generate({ seed: meta.galaxySeed, starCount: meta.starCount,
    algorithm: meta.galaxyAlgo, epochTick: meta.setupTick }, wasm);
  expect(systems).toHaveLength(meta.starCount);
  const config = systems[0].config;
  expect(config.launchers).toEqual([]);
  expect(config.clouds).toEqual([]);
  expect(config.star.radiusScale).toBeCloseTo(original.star.radiusScale, 5);
  const identity = (c: typeof config) => c.bodies.map(b => [b.id, b.kind, b.parentId, b.retrogradeRotation, b.surfaceRadiusM]);
  expect(identity(config)).toEqual(identity(original));
  for (const t of [0, 60, 3600, 20000]) {
    const actual = systemState(config, t);
    for (const [id, body] of systemState(original, t).bodies) {
      const predicted = actual.bodies.get(id)!;
      expect(distance(body.center, predicted.center)).toBeLessThan(1);
      expect(distance(body.axis, predicted.axis)).toBeLessThan(1e-5);
      expect(distance(body.equatorX, predicted.equatorX)).toBeLessThan(0.001);
    }
  }
});

it("rejects invalid parameters before compilation", () => {
  const valid = { seed: 0, starCount: 32, epochTick: 0, algorithm: 20200403 };
  for (const invalid of [{ seed: -1 }, { seed: 1.2 }, { starCount: 65 }, { algorithm: 0 }, { epochTick: -1 }])
    expect(() => validateSeed({ ...valid, ...invalid })).toThrow();
});
