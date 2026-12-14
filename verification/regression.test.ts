import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/simulation/io";
import { LaunchSimulation } from "../src/simulation/launchSimulation";

import { scanCalcJob } from "../src/simulation/windows";

// Path relative to this recording. Native and fitted views share the very same observations.
const cases = [
  { recording: "asterion-excerpt", planet: "", native: false },
  ...[101, 103, 104].flatMap(id => [false, true].map(native => ({
    recording: "angelstern-short", planet: "planet-" + id, native,
  }))),
];

describe.each(cases)("$recording $planet native=$native", ({ recording, planet, native }) => {
  const fixture = planet ? recording + "/" + planet : recording;
  const read = (file: string) => readFileSync(new URL("./fixtures/" + file, import.meta.url), "utf8");
  const meta = JSON.parse(read(fixture + "/meta.json")) as { setupTick: number; planetId: number };
  const planetId = meta.planetId;
  const config = parseConfig(read(native ? recording + "/world.json" : fixture + "/config.json"));
  const lines = read(fixture + "/timeline.csv").trim().split(/\r?\n/);
  if (native) {
    if (config.epochTick !== meta.setupTick) throw new Error("Wrong game epoch");
    config.launchers = config.launchers.filter(l => l.bodyId === "body-" + planetId);
  }
  const sim = new LaunchSimulation(config, 0);
  const stats = new Map<string, { total: number; match: number; validAim: number; elevSum: number; elevCount: number }>();
  for (const launcher of config.launchers) stats.set(launcher.id, { total: 0, match: 0, validAim: 0, elevSum: 0, elevCount: 0 });

  const header = lines[0].split(",");
  const columns = ["tick", "ejector", "runtimeOrbitId", "targetState", "aimSin"].map(name => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error("Missing column " + name);
    return index;
  });

  const samples: { launcherId: string; t: number; available: boolean }[] = [];
  for (const line of lines.slice(1)) {
    const fields = line.split(",");
    const [tick, ejector, runtime, state, aimSin] = columns.map(index => fields[index]);
    const t = (Number(tick) - meta.setupTick) / 60;
    if (t < 0) continue;
    const launcherId = native ? `launcher-${planetId}-${ejector}` : `launcher-${ejector}`;
    const entry = stats.get(launcherId);
    if (!entry) throw new Error("Unknown launcher " + launcherId);
    const visibility = sim.visibilityFor(launcherId, t);
    const gameAvailable = runtime !== "0" && state === "OK";
    samples.push({ launcherId, t, available: gameAvailable });
    entry.total += 1;
    if (visibility.available === gameAvailable) entry.match += 1;
    if (aimSin !== "" && Math.abs(Number(aimSin)) <= 1) {
      entry.validAim += 1;
      if (visibility.candidate?.elevationDeg == null) continue;
      const gameElevation = (Math.asin(Number(aimSin)) * 180) / Math.PI;
      entry.elevSum += Math.abs(visibility.candidate.elevationDeg - gameElevation);
      entry.elevCount += 1;
    }
  }


  it("replays the recorded interval through CALC with at least 99.5% agreement", () => {
    const scan = scanCalcJob(config, {
      id: fixture, name: fixture, startSeconds: samples[0].t, endSeconds: samples.at(-1)!.t + 0.1,
      entries: config.launchers.map(l => ({ launcherId: l.id })),
    });
    let step = scan.next();
    while (!step.done) step = scan.next();
    const windows = new Map(step.value.launchers.map(l => [l.launcherId, l.windows]));
    const hits = samples.filter(({ launcherId, t, available }) =>
      windows.get(launcherId)!.some(w => w.startSeconds <= t && t < w.endSeconds) === available);
    expect(hits.length / samples.length).toBeGreaterThanOrEqual(0.995);
  });

  it("matches real in-game availability at least 99.5% of the time", () => {
    let total = 0;
    let match = 0;
    for (const entry of stats.values()) {
      expect(entry.total).toBeGreaterThan(0);
      total += entry.total;
      match += entry.match;
    }
    expect(match / total).toBeGreaterThanOrEqual(0.995);
  });

  it("tracks the game's elevation test value within 0.5 degrees on average", () => {
    expect([...stats.values()].some(entry => entry.validAim > 0)).toBe(true);
    for (const [launcherId, entry] of stats) {
      // Automatic launchers may spend the entire recording without a target.
      if (entry.validAim === 0) continue;
      expect(entry.elevCount, launcherId).toBeGreaterThan(0);
      const meanDeviation = entry.elevSum / entry.elevCount;
      expect(meanDeviation, `${launcherId} mean elevation deviation`).toBeLessThanOrEqual(0.5);
    }
  });
});
