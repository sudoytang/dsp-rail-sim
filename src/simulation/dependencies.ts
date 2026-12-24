import type { SimulationConfig } from "./types";

// Use the same factory-local numbering as LaunchSimulation, including IDs
// allocated to machines outside a selected job.
export function machineIds(config: SimulationConfig) {
  const next = new Map<string, number>();
  for (const l of config.launchers) {
    if (l.gameId) next.set(l.bodyId, Math.max(next.get(l.bodyId) ?? 0, l.gameId));
  }
  return config.launchers.map(l => {
    if (l.gameId) return l.gameId;
    const id = (next.get(l.bodyId) ?? 0) + 1;
    next.set(l.bodyId, id);
    return id;
  });
}

export function physics(config: SimulationConfig, selected?: string[]) {
  const ids = machineIds(config);
  const launchers = config.launchers.map((l, i) => ({ ...l, gameId: ids[i] }))
    .filter(l => !selected || selected.includes(l.id));
  const clouds = config.clouds.filter(c => !selected || launchers.some(l => l.autoOrbit || l.targetOrbitSlot === c.slot));
  return JSON.stringify({ epochTick: config.epochTick, bodies: config.bodies, clouds, launchers },
    (key, value) => key === "color" || key === "name" ? undefined : value);
}

export function mapBasis(config: SimulationConfig, slot: number) {
  return physics({ ...config, launchers: [], clouds: config.clouds.filter(c => !slot || c.slot === slot) });
}
