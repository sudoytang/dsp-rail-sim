import { describe, expect, it } from "vitest";
import { launcherState, systemState } from "./astronomy";
import { createDefaultConfig } from "./config";
import { vec3 } from "./vectors";
import { blockersAtPoint, orbitCandidate, rayBlocksPoint } from "./visibility";

describe("sphere occlusion (game semantics: ray with +120 margin)", () => {
  it("blocks a sphere straddling the ray", () => {
    expect(rayBlocksPoint(vec3(-10, 0, 0), vec3(1, 0, 0), vec3(), 1)).toBe(true);
  });

  it("ignores spheres behind the start point", () => {
    expect(rayBlocksPoint(vec3(-10, 0, 0), vec3(1, 0, 0), vec3(-20, 0, 0), 1)).toBe(false);
  });

  it("blocks spheres beyond the target point (ray, not segment)", () => {
    expect(rayBlocksPoint(vec3(-10, 0, 0), vec3(1, 0, 0), vec3(20, 0, 0), 1)).toBe(true);
  });

  it("applies the 120 m margin", () => {
    expect(rayBlocksPoint(vec3(0, 0, 0), vec3(1, 0, 0), vec3(10, 110, 0), 1)).toBe(true);
    expect(rayBlocksPoint(vec3(0, 0, 0), vec3(1, 0, 0), vec3(10, 130, 0), 1)).toBe(false);
  });

  it("never treats the star as an occluder", () => {
    const config = createDefaultConfig();
    const body = config.bodies[0];
    const launcher = config.launchers[0];
    body.orbit.inclinationDeg = 0;
    body.orbit.ascendingNodeDeg = 0;
    body.axialTiltDeg = 0;
    launcher.latitudeDeg = 0;
    launcher.longitudeDeg = 0;
    const system = systemState(config, 0);
    const state = launcherState(launcher, system);
    expect(blockersAtPoint(config, system, state.position, launcher.bodyId, vec3(-20_000, 0, 0))).not.toContain("star");
  });
});

describe("tangential orbit candidates", () => {
  it("evaluates only the insertion point", () => {
    const config = createDefaultConfig();
    const launcher = config.launchers[0];
    const system = systemState(config, 0);
    const candidate = orbitCandidate(config, system, launcher, config.clouds[0]);
    expect(candidate.insertionPoint).not.toBeNull();
    expect(candidate.elevationDeg).not.toBeNull();
    expect(typeof candidate.available).toBe("boolean");
  });
});
