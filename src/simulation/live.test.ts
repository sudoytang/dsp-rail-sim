import { expect, test, vi } from "vitest";
import { createDspConfig } from "./config";
import { LaunchSimulation } from "./launchSimulation";
import { LiveFleet } from "./live";
import { physics } from "./dependencies";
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
