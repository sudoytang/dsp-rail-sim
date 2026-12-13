import { readFileSync } from "node:fs";
import { scanCalcJob } from "../src/simulation/windows";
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

const replays = [
  { name: "angel", file: "angel-shots.csv", world: native, duration: 7206, count: 372 },
  ...["grouped", "pi"].map(name => {
    const load = (file: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}/${file}.json`, import.meta.url), "utf8"));
    const meta = load("meta");
    return { name, file: name + "/shots.csv", world: load("world"), duration: meta.durationTicks, count: meta.totalShots };
  }),
];

it.each(replays)("matches every $name shot and per-machine CALC total after rewind", ({ world, duration, file, count }) => {
  const config = parseConfig(JSON.stringify(world));
  const sim = new LaunchSimulation(config);
  const expected = readFileSync(new URL("./fixtures/" + file, import.meta.url), "utf8")
    .trim().split(/\r?\n/).slice(1);
  expect(expected).toHaveLength(count);
  const events: string[] = [];
  const counts = new Map<string, number>();
  for (let i = 1; i <= duration; i++) {
    sim.advanceTo(i / 60);
    for (const launcher of config.launchers) {
      const state = sim.stateFor(launcher.id);
      const tick = config.epochTick! + i;
      if (state.lastShotTick !== tick) continue;
      events.push([launcher.bodyId.slice(5), launcher.gameId, tick, state.currentOrbitSlot].join(","));
      counts.set(launcher.id, (counts.get(launcher.id) ?? 0) + 1);
    }
  }
  expect(events.sort()).toEqual(expected.sort());
  const final = sim.visibilitySnapshot(duration / 60);
  sim.advanceTo(60);
  expect(sim.visibilitySnapshot(duration / 60)).toEqual(final);

  const job = scanCalcJob(config, {
    name: file, id: file, startSeconds: 0, endSeconds: duration / 60,
    entries: config.launchers.map(l => ({ launcherId: l.id })),
  });
  let step = job.next();
  while (!step.done) step = job.next();
  for (const result of step.value.launchers) {
    expect(result.shots, result.launcherId).toBe(counts.get(result.launcherId) ?? 0);
  }
});
