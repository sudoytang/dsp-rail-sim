import { LaunchSimulation } from "./launchSimulation";
import { SEARCH_TICK_SECONDS } from "./constants";
import type { SimulationConfig } from "./types";

export interface AtlasRequest {
  config: SimulationConfig;
  bodyId: string;
  slot: number;
  spacing: number;
  years: number;
}

export interface Site {
  lat: number;
  lon: number;
  ratio: number;
  drift: number;
}
export type AtlasMessage = { progress: number } | { sites: Site[] } | { error: string };

export function stellarYear(config: SimulationConfig, bodyId: string) {
  const body = config.bodies.find(b => b.id === bodyId);
  if (!body || body.kind !== "rocky") throw new Error("Select a terrestrial body.");
  const primary = body.parentId ? config.bodies.find(b => b.id === body.parentId) : body;
  if (!primary || !(primary.orbit.periodSeconds > 0) || !Number.isFinite(primary.orbit.periodSeconds))
    throw new Error("Invalid stellar orbital period.");
  return primary.orbit.periodSeconds;
}

// One shared ephemeris per sample. A pole is one physical site at any longitude.
export function* scanAtlas(request: AtlasRequest): Generator<number, Site[]> {
  const { config, bodyId, slot, spacing, years } = request;
  const period = stellarYear(config, bodyId);
  if (![1, 2, 4].includes(years) || ![10, 15, 30].includes(spacing)) throw new Error("Invalid grid or duration.");
  if (!config.clouds.length || (slot !== 0 && !config.clouds.some(c => c.slot === slot)))
    throw new Error("Select a configured swarm orbit.");
  const sites: Site[] = [];
  for (let lat = 90; lat >= -90; lat -= spacing) {
    const pole = Math.abs(lat) === 90;
    for (let lon = pole ? 0 : -180; lon < 180; lon += pole ? 360 : spacing)
      sites.push({ lat, lon, ratio: 0, drift: 0 });
  }
  const launchers = sites.map(({ lat, lon }, i) => ({
    id: "sample-" + i, name: "Sample " + i, bodyId,
    latitudeDeg: lat, longitudeDeg: lon, targetOrbitSlot: slot, autoOrbit: slot === 0,
  }));
  const duration = years * period;
  const steps = Math.ceil(duration / SEARCH_TICK_SECONDS);
  if (!Number.isSafeInteger(steps)) throw new Error("Observation interval is too long.");
  const simulation = new LaunchSimulation({ ...config, launchers });
  const halves = new Float64Array(sites.length);
  for (let step = 0; step < steps; step++) {
    const t = step * SEARCH_TICK_SECONDS;
    const end = Math.min(duration, t + SEARCH_TICK_SECONDS);
    const dt = end - t;
    const first = Math.max(0, Math.min(end, duration / 2) - t);
    for (let i = 0; i < launchers.length; i++) {
      if (!simulation.visibilityFor(launchers[i].id, t).available) continue;
      sites[i].ratio += dt;
      halves[i] += 2 * first - dt;
    }
    if (step % Math.max(1, Math.ceil(steps / 100)) === 0) yield step / steps;
  }
  for (const [i, site] of sites.entries()) {
    site.ratio /= duration;
    site.drift = Math.abs(halves[i]) * 2 / duration;
  }
  return sites;
}
