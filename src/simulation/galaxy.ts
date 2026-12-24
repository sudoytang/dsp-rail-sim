import { validateConfig } from "./config";
import type { SimulationConfig, Vec3 } from "./types";

export interface Galaxy {
  version: 1;
  id: string;
  source: "manual" | "demo" | "seed" | "save" | "json";
  generation?: { seed: number; starCount: number; algorithm: number };
  build?: string;
  epochTick?: number;
  active: string;
  stars: StarSummary[];
}

export interface StarSummary {
  id: string;
  index: number;
  name: string;
  planets: number;
  satellites: number;
  orbits: number;
  machines: number;
}

export function summarize(index: number, config: SimulationConfig): StarSummary {
  const satellites = config.bodies.filter(b => b.parentId !== null).length;
  return { id: "system-" + index, index, name: config.star.name, satellites,
    planets: config.bodies.length - satellites, orbits: config.clouds.length, machines: config.launchers.length };
}

// Ordered key components, never a seed or an unscoped local machine ID.
export function scope(galaxy: Galaxy) {
  return [galaxy.id, galaxy.active];
}

export function createGalaxy(source: Galaxy["source"], systems: { index: number; config: SimulationConfig }[],
  metadata: Pick<Galaxy, "generation" | "build"> = {}): Galaxy {
  if (!systems.length) throw new Error("Choose at least one system.");
  const epochTick = systems[0].config.epochTick;
  const ids = new Set<number>();
  const stars = systems.map(({ index, config }) => {
    if (!Number.isSafeInteger(index) || index < 0 || ids.has(index)) throw new Error("Invalid star index.");
    ids.add(index);
    if (epochTick !== config.epochTick) throw new Error("Inconsistent galaxy epoch.");
    const errors = validateConfig(config);
    if (errors.length) throw new Error(errors.join(" "));
    return summarize(index, config);
  });
  return { version: 1, id: crypto.randomUUID(), source, stars, active: stars[0].id, epochTick, ...metadata };
}

// The baseline is stored once. Only changed sections belong to the plan.
// Arrays remain ordered because factory search timing depends on machine order.
export type Plan = Partial<Omit<SimulationConfig, "version">>;
export function planFor(base: SimulationConfig, current: SimulationConfig): Plan {
  const changes: Plan = {};
  for (const key of ["star", "bodies", "clouds", "launchers", "epochTick"] as const) {
    if (base[key] !== current[key] && JSON.stringify(base[key]) !== JSON.stringify(current[key]))
      Object.assign(changes, { [key]: current[key] });
  }
  return changes;
}

export function materialize(base: SimulationConfig, plan: Plan): SimulationConfig {
  const result = { ...base, ...plan };
  const errors = validateConfig(result);
  if (errors.length) throw new Error(errors.join(" "));
  return result;
}

// Coordinates use the v3 convention (metres, degrees, seconds). Native sites
// stay in game space for independent comparison, never overwrite the configured target.
export interface NativeSystem {
  star: SimulationConfig["star"];
  bodies: (Omit<SimulationConfig["bodies"][number], "id" | "parentId" | "retrogradeRotation"> &
    { planetId: number; parentPlanetId: number | null })[];
  orbits: (Omit<SimulationConfig["clouds"][number], "id"> & { enabled: boolean })[];
  machines: { planetId: number; localId: number; site: Vec3; target: number; runtime: number; auto: boolean }[];
}

export function adaptNative(input: NativeSystem, epochTick: number) {
  const disabled = new Set(input.orbits.filter(o => !o.enabled).map(o => o.slot));
  const warnings = [...disabled].map(slot => "Disabled orbit excluded: " + slot);
  const config: SimulationConfig = {
    version: 3, epochTick, star: { ...input.star },
    bodies: input.bodies.map(({ planetId, parentPlanetId, rotationPeriodSeconds, ...body }) => ({
      ...body, id: "body-" + planetId, parentId: parentPlanetId === null ? null : "body-" + parentPlanetId,
      rotationPeriodSeconds: Math.abs(rotationPeriodSeconds), retrogradeRotation: rotationPeriodSeconds < 0,
    })),
    clouds: input.orbits.filter(o => o.enabled).map(({ enabled, ...o }) => ({ ...o, id: "cloud-" + o.slot })),
    launchers: input.machines.map(({ planetId, localId, site, target, auto }) => {
      const id = "launcher-" + planetId + "-" + localId;
      if (!Number.isFinite(Math.hypot(site.x, site.y, site.z)) || !Math.hypot(site.x, site.y, site.z))
        throw new Error("Invalid site: " + id);
      if (disabled.has(target)) warnings.push(id + " targets a disabled orbit. Simulating with no fixed target.");
      return { id, name: planetId + " / " + localId, gameId: localId, bodyId: "body-" + planetId,
        latitudeDeg: Math.atan2(site.y, Math.hypot(site.x, site.z)) * 180 / Math.PI,
        longitudeDeg: Math.atan2(site.x, -site.z) * 180 / Math.PI,
        targetOrbitSlot: disabled.has(target) ? 0 : target, autoOrbit: auto };
    }),
  };
  return { config: materialize(config, {}), native: structuredClone(input), warnings };
}
