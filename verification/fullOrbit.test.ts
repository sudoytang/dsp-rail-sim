import { generate } from "../src/simulation/generate";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { parseConfig } from "../src/simulation/io";
import { LaunchSimulation } from "../src/simulation/launchSimulation";
import { stellarYear } from "../src/simulation/atlas";
import { GAME_TICKS_PER_SECOND as hz } from "../src/simulation/constants";

interface Meta {
  galaxySeed: number;
  setupTick: number;
  durationTicks: number;
  sampleTicks: number;
  aimTicks: number;
  samples: number;
  totalShots: number;
  machines: { planet: number; ejector: number; availableTicks: number }[];
}

const cases = [
  ["comae-orbit", 31415926],
  ["angelstern-orbit", 12345678],
  ["asterion-orbit", 17662898],
] as const;

// Drive a single continuous simulation from initial conditions. Observations are
// only read for comparison and never fed back to correct the predicted state.
it.each(cases)("%s covers every solid planet for at least one stellar year", async (folder, seed) => {
  const read = (file: string) => readFileSync(new URL("./fixtures/" + folder + "/" + file, import.meta.url));
  const rows = (name: string) => gunzipSync(read(name + ".csv.gz")).toString("utf8")
    .trim().split(/\r?\n/).slice(1).map(line => line.split(",").map(Number));
  const meta: Meta = JSON.parse(read("meta.json").toString());
  const config = parseConfig(read("world.json").toString());
  if (process.env.DSP_GENERATED === "1") {
    const bytes = readFileSync(new URL("../src/simulation/catalog.wasm", import.meta.url));
    const [system] = await generate({ seed, starCount: 64, epochTick: config.epochTick!, algorithm: 20200403 },
      new Uint8Array(bytes).buffer);
    config.bodies = system.config.bodies;
    config.star = system.config.star;
  }
  expect(meta.galaxySeed).toBe(seed);
  expect(config.epochTick).toBe(meta.setupTick);
  expect(meta.sampleTicks).toBe(6);
  expect(meta.aimTicks).toBe(600);
  expect(meta.totalShots).toBeGreaterThan(0);
  const bodies = config.bodies.filter(b => b.kind === "rocky");
  expect(bodies).toHaveLength(3);
  for (const body of bodies) {
    expect(config.launchers.filter(l => l.bodyId === body.id)).toHaveLength(6);
    expect(meta.durationTicks / hz).toBeGreaterThanOrEqual(stellarYear(config, body.id));
  }
  const sim = new LaunchSimulation(config, 0, undefined, { checkpoints: false });
  const machines = meta.machines.map(({ planet, ejector, availableTicks }) => {
    const l = config.launchers.find(l => l.bodyId === "body-" + planet && l.gameId === ejector);
    if (!l) throw new Error("Unmapped machine " + planet + "/" + ejector);
    return { id: l.id, availableTicks, samples: 0, incorrect: 0, slotErrors: 0, expectedSlot: -1,
      available: false, activeTicks: 0, validAims: 0, aimCount: 0, errorSum: 0,
      expectedShots: 0, shotHits: 0 };
  });
  expect(new Set(machines.map(m => m.id)).size).toBe(config.launchers.length);
  const byId = new Map(meta.machines.map((m,i) => [m.planet + "/" + m.ejector, machines[i]]));
  const frames = rows("timeline");
  const shots = rows("shots").sort((a,b) => a[2] - b[2]);
  expect(shots).toHaveLength(meta.totalShots);
  expect(new Set(shots.map(row => row.slice(0, 3).join("/"))).size).toBe(shots.length);
  let observation = 0, shot = 0;
  for (let i = 1; i <= meta.durationTicks; i++) {
    const tick = meta.setupTick + i;
    sim.advanceTo(i / hz);
    while (shot < shots.length && shots[shot][2] === tick) {
      const [planet, ejector, , orbit] = shots[shot++];
      const m = byId.get(planet + "/" + ejector)!;
      const state = sim.stateFor(m.id);
      m.expectedShots++;
      if (state.lastShotTick === tick && state.currentOrbitSlot === orbit) m.shotHits++;
    }
    const sampled = tick % meta.sampleTicks === 0;
    // Each row is a change point or an elevation checkpoint. Hold the recorded
    // availability and slot until the next change on this machine.
    const firstObservation = observation;
    while (observation < frames.length && frames[observation][0] === tick) {
      const [, planet, ejector, slot, active, sine] = frames[observation++];
      const m = byId.get(planet + "/" + ejector)!;
      m.expectedSlot = slot;
      m.available = active === 1;
      if (Math.abs(sine) <= 1) {
        m.validAims++;
        const v = sim.visibilityFor(m.id, i / hz);
        if (v.currentOrbitSlot === slot && v.candidate?.elevationDeg != null) {
          m.aimCount++;
          m.errorSum += Math.abs(v.candidate.elevationDeg - Math.asin(sine) * 180 / Math.PI);
        }
      }
    }
    if (tick % meta.aimTicks === 0 && observation - firstObservation !== machines.length) {
      throw new Error("Incomplete aim checkpoint at tick " + tick);
    }
    for (const m of machines) {
      const active = sim.availableSlot(m.id) !== 0;
      if (active) m.activeTicks++;
      if (!sampled) continue;
      if (m.expectedSlot < 0) throw new Error("Missing first observation for " + m.id);
      m.samples++;
      if (active !== m.available) m.incorrect++;
      if (sim.stateFor(m.id).currentOrbitSlot !== m.expectedSlot) m.slotErrors++;
    }
  }
  expect(observation).toBe(frames.length);
  expect(shot).toBe(shots.length);
  expect(machines.reduce((n,m) => n + m.samples, 0)).toBe(meta.samples);
  const results = machines.map(m => ({
    id: m.id, errors: m.incorrect, slotErrors: m.slotErrors,
    ticksDelta: m.activeTicks - m.availableTicks,
    aimError: m.aimCount ? m.errorSum / m.aimCount : null,
    recorded: m.expectedShots, predicted: sim.stateFor(m.id).shots, hits: m.shotHits,
  }));
  if (process.env.DSP_REPLAY_STATS) console.log(JSON.stringify({ folder, results }));
  for (const m of machines) {
    expect(m.samples, m.id).toBeGreaterThan(0);
    expect(m.incorrect / m.samples, m.id).toBeLessThanOrEqual(.005);
    expect(m.slotErrors / m.samples, m.id).toBeLessThanOrEqual(.005);
    expect(Math.abs(m.activeTicks - m.availableTicks) / meta.durationTicks, m.id).toBeLessThanOrEqual(.005);
    if (m.validAims) {
      expect(m.aimCount / m.validAims, m.id).toBeGreaterThanOrEqual(.995);
      expect(m.errorSum / m.aimCount, m.id).toBeLessThanOrEqual(.5);
    }
    expect(sim.stateFor(m.id).shots, m.id).toBe(m.expectedShots);
    expect(m.shotHits, m.id).toBe(m.expectedShots);
  }
}, 180_000);
