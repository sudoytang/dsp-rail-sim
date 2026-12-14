import { expect, it } from "vitest";
import { bindScenario } from "../src/simulation/bindings";
import { parseConfig } from "../src/simulation/io";
import native from "./fixtures/angelstern-short/world.json";
import groups from "./harness/groups.example.json";

const world = parseConfig(JSON.stringify(native));

it("resolves shared groups and skips unknown or gaseous targets", () => {
  const { config, warnings } = bindScenario(world, groups);
  expect(warnings).toEqual(["102 is a gas giant", "199 is absent"]);
  expect(config.launchers).toHaveLength(12);
  expect(new Set(config.launchers.map(l => l.id)).size).toBe(12);
  expect(world.launchers).toHaveLength(18);
  expect(config.launchers[3].id).toBe("group-101-auto-0");
});

it("checks group references even when the planet will be skipped", () => {
  expect(() => bindScenario(world, { ...groups, bindings: { "199": ["typo"] } })).toThrow("Unknown group");
  expect(() => bindScenario(world, { ...groups, bindings: { "102": ["auto", "auto"] } })).toThrow();
});
