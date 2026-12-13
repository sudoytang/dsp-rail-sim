import type { LauncherParameters, SimulationConfig } from "./types";
import { validateConfig } from "./config";

type Placement = Pick<LauncherParameters, "latitudeDeg" | "longitudeDeg" | "targetOrbitSlot" | "autoOrbit">;
type GroupScenario = {
  ejectorGroups: Record<string, { ejectors: Placement[] }>;
  bindings: Record<string, string[]>;
  clouds: { slot: number; radiusM: number; inclinationDeg: number; ascendingNodeDeg: number }[];
  ejectors?: Placement[];
  allSolidPlanets?: boolean;
};

// Bindings are resolved before any scene mutation. Check group references even on skipped planets.
export function bindScenario(world: SimulationConfig, scenario: GroupScenario) {
  if (world.epochTick === undefined) throw new Error("Import a DSP world before applying a scenario.");
  const { bindings, ejectorGroups, clouds } = scenario;
  if (!bindings || !ejectorGroups || !Array.isArray(clouds) || scenario.allSolidPlanets || scenario.ejectors?.length)
    throw new Error("Expected a grouped Harness scenario with clouds and bindings.");
  for (const [key, group] of Object.entries(ejectorGroups)) {
    if (!key.trim() || !Array.isArray(group.ejectors) || !group.ejectors.length) throw new Error("Empty group: " + key);
    for (const e of group.ejectors) {
      if (!Number.isFinite(e.latitudeDeg) || !Number.isFinite(e.longitudeDeg) ||
          Math.abs(e.latitudeDeg) > 90 || Math.abs(e.longitudeDeg) > 180) throw new Error("Invalid coordinates in " + key);
    }
  }
  const warnings: string[] = [];
  const launchers: LauncherParameters[] = [];
  for (const [planet, keys] of Object.entries(bindings)) {
    if (!/^[1-9]\d*$/.test(planet) || !Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length)
      throw new Error("Invalid binding: " + planet);
    for (const key of keys)
      if (typeof key !== "string" || !Object.hasOwn(ejectorGroups, key)) throw new Error("Unknown group: " + key);
    const body = world.bodies.find(b => b.id === "body-" + planet);
    if (!body || body.kind === "giant") {
      warnings.push(planet + (body ? " is a gas giant" : " is absent"));
      continue;
    }
    for (const key of keys) ejectorGroups[key].ejectors.forEach((e, index) => {
      launchers.push({ latitudeDeg: e.latitudeDeg, longitudeDeg: e.longitudeDeg,
        targetOrbitSlot: e.targetOrbitSlot ?? 0, autoOrbit: e.autoOrbit ?? false,
        id: "group-" + planet + "-" + key + "-" + index, bodyId: body.id,
        name: planet + " / " + key + " / " + (index + 1) });
    });
  }
  const config: SimulationConfig = { ...world, launchers, clouds: clouds.map(c => ({
    id: "cloud-" + c.slot, slot: c.slot, name: "Swarm " + c.slot, radiusM: c.radiusM,
    // Harness writes (sin N sin i, cos i, -cos N sin i). Scene axes are (-Z,-X,Y).
    inclinationDeg: c.inclinationDeg, ascendingNodeDeg: 90 - c.ascendingNodeDeg,
    color: c.slot % 2 ? "#60a5fa" : "#c084fc",
  })) };
  const errors = validateConfig(config);
  if (errors.length) throw new Error(errors.join(" "));
  return { config, warnings };
}
