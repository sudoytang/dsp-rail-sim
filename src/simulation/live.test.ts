import { expect, test, vi } from "vitest";
import { createDspConfig } from "./config";
import { LaunchSimulation } from "./launchSimulation";
import { LiveFleet } from "./live";
import { mapBasis, physics } from "./dependencies";
import * as aim from "./compiledAim";

test("only changed machines replay, including on rewind and deletion", () => {
  const spy = vi.spyOn(aim, "compileAim");
  const fleet = new LiveFleet();
  const config = createDspConfig();
  config.launchers.push({ ...config.launchers[0], id: "other", autoOrbit: true });
  const reconcile = () => fleet.reconcile(structuredClone(config));
  reconcile();
  fleet.snapshot(88);
  expect(spy).toHaveBeenCalledTimes(2);
  config.clouds[0].color = "#123456";
  config.star.radiusScale = 2;
  config.bodies[0].name = "Renamed";
  reconcile();
  expect(spy).toHaveBeenCalledTimes(2);
  const key = physics(config, ["other"]);
  config.launchers[0].autoOrbit = true;
  reconcile();
  expect(spy).toHaveBeenCalledTimes(3);
  expect(physics(config, ["other"])).toBe(key);
  spy.mockRestore();
  for (const t of [88, 63, 0, 20]) {
    expect(fleet.snapshot(t)).toEqual(new LaunchSimulation(config).visibilitySnapshot(t));
  }
  config.launchers.shift();
  reconcile();
  expect(fleet.snapshot(20)).toEqual(new LaunchSimulation(config).visibilitySnapshot(20));
});

test("only Auto Orbit and affected fixed maps observe a changed belt", () => {
  const config = createDspConfig();
  const changed = structuredClone(config);
  changed.clouds[1].radiusM += 100;
  expect(mapBasis(config, 0)).not.toBe(mapBasis(changed, 0));
  expect(mapBasis(config, 1)).toBe(mapBasis(changed, 1));
  expect(mapBasis(config, 2)).not.toBe(mapBasis(changed, 2));
});

test("visual and no-op edits preserve references and unrelated calculation jobs", async () => {
  const { hydrate, useAppStore } = await import("../state/store");
  const { createGalaxy } = await import("./galaxy");
  const config = createDspConfig();
  config.launchers.push({ ...config.launchers[0], id: "other" });
  const jobs = config.launchers.map(({ id }) => ({
    id, name: id, entries: [{ launcherId: id }], startSeconds: 0, endSeconds: 10,
  }));
  hydrate({ config, baseline: config, galaxy: createGalaxy("demo", [{ index: 0, config }]),
    jobs, maps: [], reports: {} });
  const state = useAppStore.getState;
  state().queueCalcJob("other");
  const before = state();
  before.updateConfig(d => { d.star.name = config.star.name; });
  expect(state()).toBe(before);
  before.updateConfig(d => { d.clouds[0].color = "#ffaa00"; });
  expect(state().config.launchers).toBe(config.launchers);
  expect(state().calcRuns).toBe(before.calcRuns);
  before.updateConfig(d => { d.launchers[0].autoOrbit = true; });
  expect(state().calcRuns.other).toBe(before.calcRuns.other);
  expect(state().config.launchers[1]).toBe(config.launchers[1]);
  expect(config.launchers[0].autoOrbit).toBe(false);
});
