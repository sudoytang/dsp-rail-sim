import { expect, test } from "vitest";
import { createBlankConfig, createDefaultConfig, createDspConfig } from "./config";
import { adaptNative, createGalaxy, materialize, planFor, scope } from "./galaxy";
import { parseConfig, serializeConfig } from "./io";

test("a new import owns its own snapshot even for identical seeds and local IDs", () => {
  const config = createDspConfig();
  config.launchers[0].gameId = 1;
  const other = structuredClone(config);
  const systems = [{ index: 0, config }, { index: 1, config: other }, { index: 2, config: createBlankConfig() }];
  const meta = { generation: { seed: 21, algorithm: 20200403, starCount: 3 } };
  const first = createGalaxy("save", systems, meta);
  expect(first.stars[0].satellites).toBe(1);
  expect(first.stars[2].machines).toBe(0);
  expect(scope(first)).not.toEqual(scope(createGalaxy("save", systems, meta)));
  expect(scope(first)).not.toEqual(scope({ ...first, active: first.stars[1].id }));
  const edit = structuredClone(config);
  edit.launchers[0].targetOrbitSlot = 2;
  const result = materialize(config, planFor(config, edit));
  expect(result.bodies).toBe(config.bodies);
  expect(result.launchers[0].targetOrbitSlot).toBe(2);
  expect(config).toEqual(other);
  expect(() => createGalaxy("save", [systems[0], systems[0]])).toThrow();
});

test("blank systems and legacy coordinates round-trip", () => {
  for (const config of [createBlankConfig(), createDefaultConfig()])
    expect(parseConfig(serializeConfig(config, "AU"))).toEqual(config);
});

test("native adapter preserves links, spin, sites and target provenance", () => {
  const { star, bodies, clouds } = createDspConfig();
  const { config, native, warnings } = adaptNative({ star,
    bodies: bodies.map((b, i) => ({ ...b, planetId: 101+i, parentPlanetId: i === 2 ? 102 : null, rotationPeriodSeconds: -600 })),
    orbits: clouds.map(o => ({ ...o, enabled: o.slot === 1 })),
    machines: [103, 101].map(planetId => ({ planetId, localId: 1, site: { x: 200, y: 0, z: 0 },
      target: planetId === 103 ? 1 : 2, runtime: 0, auto: false })),
  }, 123);
  expect(config.bodies[2]).toMatchObject({ parentId: "body-102", retrogradeRotation: true, rotationPeriodSeconds: 600 });
  expect(config.launchers[0]).toMatchObject({ bodyId: "body-103", longitudeDeg: 90, targetOrbitSlot: 1 });
  expect(config.launchers[1].targetOrbitSlot).toBe(0);
  expect(native.machines[1]).toMatchObject({ target: 2, runtime: 0 });
  expect(warnings).toHaveLength(2);
});
