import { readFileSync } from "node:fs";
import { LaunchSimulation } from "../src/simulation/launchSimulation";
import { expect, it } from "vitest";
import { systemState, surfaceDirection } from "../src/simulation/astronomy";
import { parseConfig } from "../src/simulation/io";
import native from "./fixtures/angel-native-config.json";
import observed from "./fixtures/angel-centers.json";

it("predicts DSP world positions including the moon from raw initial conditions", () => {
  const state = systemState(parseConfig(JSON.stringify(native)), 0);
  for (const [id, pos] of Object.entries(observed)) {
    const { x, y, z } = state.bodies.get(id)!.center;
    expect(Math.hypot(x + pos.z, y + pos.x, z - pos.y), id).toBeLessThan(0.05);
  }
});

it("keeps game longitude independent of the initial spin phase", () => {
  const config = parseConfig(JSON.stringify(native));
  config.epochTick = 0;
  const body = config.bodies[0];
  body.orbit.inclinationDeg = body.orbit.ascendingNodeDeg = body.axialTiltDeg = 0;
  const direction = (longitude: number) => surfaceDirection(systemState(config, 0).bodies.get(body.id)!, 0, longitude);
  body.rotationPhaseDeg = 0;
  expect(direction(0).x).toBeCloseTo(1);
  expect(direction(90).y).toBeCloseTo(-1);
  body.rotationPhaseDeg = 90;
  expect(direction(0).y).toBeCloseTo(-1);
  expect(direction(-90).x).toBeCloseTo(1);
});

it("reproduces the 372 recorded shots by factory, machine, game tick and orbit", () => {
  const config = parseConfig(JSON.stringify(native));
  const sim = new LaunchSimulation(config);
  const expected = readFileSync(new URL("./fixtures/angel-shots.csv", import.meta.url), "utf8")
    .trim().split(/\r?\n/).slice(1);
  expect(expected.length).toBe(372);
  const events: string[] = [];
  for (let i = 1; i <= 7206; i++) {
    sim.advanceTo(i / 60);
    for (const launcher of config.launchers) {
      const state = sim.stateFor(launcher.id);
      const tick = native.epochTick + i;
      if (state.lastShotTick === tick)
        events.push([launcher.bodyId.slice(5), launcher.gameId, tick, state.currentOrbitSlot].join(","));
    }
  }
  expect(events.sort()).toEqual(expected.sort());
});
