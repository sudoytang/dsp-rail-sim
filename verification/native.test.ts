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
