import { physics } from "./dependencies";
import { LaunchSimulation } from "./launchSimulation";
import type { SimulationConfig, VisibilityState } from "./types";

export class LiveFleet {
  private machines = new Map<string, { key: string; simulation: LaunchSimulation }>();

  reconcile(config: SimulationConfig) {
    const keys = new Map(config.launchers.map(l => [l.id, physics(config, [l.id])]));
    for (const [id, machine] of this.machines) {
      if (machine.key === keys.get(id)) continue;
      machine.simulation.detach(id);
      this.machines.delete(id);
    }
    const changed = [...keys.keys()].filter(id => !this.machines.has(id));
    if (!changed.length) return;
    // Machines that start together share one systemState calculation per tick.
    const simulation = new LaunchSimulation(config, 0, changed);
    for (const id of changed) this.machines.set(id, { key: keys.get(id)!, simulation });
  }

  snapshot(time: number) {
    const result: Record<string, VisibilityState> = {};
    const batches = new Set([...this.machines.values()].map(m => m.simulation));
    for (const simulation of batches) Object.assign(result, simulation.visibilitySnapshot(time));
    return result;
  }
}

export type Replay = { revision: number; time: number; config?: SimulationConfig };
export type Snapshot = Replay & ({ result: Record<string, VisibilityState> } | { error: string });
