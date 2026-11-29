import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/simulation/io";
import { LaunchSimulation } from "../src/simulation/launchSimulation";

// Regression gate against real game telemetry.
// Fixture: a 120 s excerpt of a 1-hour in-game run (see fixtures/README in reports/model-review.md).
// The harness records, every 0.1 s, each ejector's state plus the game's own elevation test value
// (aimSin). If a change to the simulation model degrades agreement, this test fails.

interface Meta {
  setupTick: number;
}

const meta = JSON.parse(readFileSync(new URL("./fixtures/hour-meta.json", import.meta.url), "utf8")) as Meta;
const config = parseConfig(readFileSync(new URL("./fixtures/hour-config.json", import.meta.url), "utf8"));
const lines = readFileSync(new URL("./fixtures/hour-timeline.csv", import.meta.url), "utf8").trim().split("\n");

const sim = new LaunchSimulation(config, 0);
const stats = new Map<string, { total: number; match: number; elevSum: number; elevCount: number }>();
for (const launcher of config.launchers) stats.set(launcher.id, { total: 0, match: 0, elevSum: 0, elevCount: 0 });

for (const line of lines.slice(1)) {
  const [tick, ejector, , runtime, , state, , , , , aimSin] = line.split(",");
  const t = (Number(tick) - meta.setupTick) / 60;
  if (t < 0) continue;
  const launcherId = `launcher-${ejector}`;
  const entry = stats.get(launcherId);
  if (!entry) continue;
  const visibility = sim.visibilityFor(launcherId, t);
  const gameAvailable = runtime !== "0" && state === "OK";
  entry.total += 1;
  if (visibility.available === gameAvailable) entry.match += 1;
  if (visibility.candidate?.elevationDeg != null && aimSin !== "" && Math.abs(Number(aimSin)) <= 1) {
    const gameElevation = (Math.asin(Number(aimSin)) * 180) / Math.PI;
    entry.elevSum += Math.abs(visibility.candidate.elevationDeg - gameElevation);
    entry.elevCount += 1;
  }
}

describe("game telemetry regression", () => {
  it("matches real in-game availability at least 99.5% of the time", () => {
    let total = 0;
    let match = 0;
    for (const entry of stats.values()) {
      total += entry.total;
      match += entry.match;
    }
    expect(match / total).toBeGreaterThanOrEqual(0.995);
  });

  it("tracks the game's elevation test value within 0.5 degrees on average", () => {
    for (const [launcherId, entry] of stats) {
      if (entry.elevCount === 0) continue;
      const meanDeviation = entry.elevSum / entry.elevCount;
      expect(meanDeviation, `${launcherId} mean elevation deviation`).toBeLessThanOrEqual(0.5);
    }
  });
});
