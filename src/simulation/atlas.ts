import { LaunchSimulation } from "./launchSimulation";
import type { SimulationConfig } from "./types";

export const gridSteps = [30, 15, 10, 5, 2, 1];

export function gridSites(spacing: number): Site[] {
  if (!gridSteps.includes(spacing)) throw new Error("Invalid grid spacing.");
  const sites: Site[] = [];
  for (let lat = 90; lat >= -90; lat -= spacing) {
    const pole = Math.abs(lat) === 90;
    for (let lon = pole ? 0 : -180; lon < 180; lon += pole ? 360 : spacing)
      sites.push({ lat, lon, ratio: 0, drift: 0 });
  }
  return sites;
}

export interface AtlasRequest {
  config: SimulationConfig;
  bodyId: string;
  slot: number;
  spacing: number;
  years: number;
  frequency: 1 | 4 | 60;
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
  if (![1, 2, 4].includes(years)) throw new Error("Invalid grid or duration.");
  if (!config.clouds.length || (slot !== 0 && !config.clouds.some(c => c.slot === slot)))
    throw new Error("Select a configured swarm orbit.");
  const duration = years * period;
  // Only the default DSP tick path uses CALC's detailed machine state.
  const { frequency } = request;
  if (![1, 4, 60].includes(frequency) || (frequency === 60 && config.epochTick === undefined))
    throw new Error("Unsupported surface scan frequency.");
  const options = { checkpoints: false, tickSeconds: frequency === 60 ? undefined : 1 / frequency };
  // Keep the working set small even for a 64,442-site map.
  const grid = gridSites(spacing);
  const batchSize = 512;
  for (let offset = 0; offset < grid.length; offset += batchSize) {
    const sites = grid.slice(offset, offset + batchSize);
    const launchers = sites.map(({ lat, lon }, i) => ({
      // Each cell is an independent placement of the first machine, with identical search phase.
      gameId: 1, id: "sample-" + i, name: "Sample " + i, bodyId,
      latitudeDeg: lat, longitudeDeg: lon, targetOrbitSlot: slot, autoOrbit: slot === 0,
    }));
    const simulation = new LaunchSimulation({ ...config, launchers }, 0, undefined, options);
    const interval = simulation.tickSeconds;
    const steps = Math.ceil(duration / interval);
    if (!Number.isSafeInteger(steps)) throw new Error("Observation interval is too long.");
    const halves = new Float64Array(sites.length);
    for (let step = 0; step < steps; step++) {
      const t = step * interval;
      const end = Math.min(duration, t + interval);
      const dt = end - t;
      const first = Math.max(0, Math.min(end, duration / 2) - t);
      simulation.advanceTo(t);
      for (let i = 0; i < launchers.length; i++) {
        if (!simulation.availableSlot(launchers[i].id)) continue;
        sites[i].ratio += dt;
        halves[i] += 2 * first - dt;
      }
      if (step % Math.max(1, Math.ceil(steps * grid.length / (100 * sites.length))) === 0) yield (offset + sites.length * step / steps) / grid.length;
    }
    for (const [i, site] of sites.entries()) {
      site.ratio /= duration;
      site.drift = Math.abs(halves[i]) * 2 / duration;
    }
  }
  return grid;
}
