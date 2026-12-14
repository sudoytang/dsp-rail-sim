import { expect, it } from "vitest";
import { orbitCandidate } from "../src/simulation/visibility";
import { systemState } from "../src/simulation/astronomy";
import { compileAim } from "../src/simulation/compiledAim";
import { parseConfig } from "../src/simulation/io";
import angel from "./fixtures/angelstern-short/world.json";
import pi from "./fixtures/comae-short/world.json";

it.each([angel, pi])("batch geometry agrees with the scene on $star.name", raw => {
  const config = parseConfig(JSON.stringify(raw));
  const prepared = config.launchers.map(l => ({ l, evaluate: compileAim(config, l) }));
  let maxError = 0;
  let disagreements = 0;
  for (let i = 0; i < 257; i++) {
    const state = systemState(config, i * 13.73);
    for (const { l, evaluate } of prepared) {
      for (const cloud of config.clouds) {
        const height = i % 2 ? 5.7 : 0;
        const reference = orbitCandidate(config, state, l, cloud, height);
        const actual = evaluate(state, cloud.slot, height);
        if (reference.available !== actual.available) disagreements++;
        const sin = Math.sin((reference.elevationDeg ?? 0) * Math.PI / 180);
        maxError = Math.max(maxError, Math.abs(sin - actual.sine));
      }
    }
  }
  expect(disagreements).toBe(0);
  expect(maxError).toBeLessThan(1e-10);
});
