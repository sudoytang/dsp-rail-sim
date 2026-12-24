import { physics } from "./dependencies";
import { LaunchSimulation } from "./launchSimulation";
import type { SimulationConfig, VisibilityState } from "./types";

export class LiveFleet {
  private machines = new Map<string, { key: string; simulation: LaunchSimulation }>();

  reconcile(config: SimulationConfig) {
    const next: typeof this.machines = new Map();
    for (const { id } of config.launchers) {
      const key = physics(config, [id]);
      const existing = this.machines.get(id);
      next.set(id, existing?.key === key ? existing : { key, simulation: new LaunchSimulation(config, 0, [id]) });
    }
    this.machines = next;
  }

  snapshot(time: number) {
    const result: Record<string, VisibilityState> = {};
    for (const [id, machine] of this.machines) result[id] = machine.simulation.visibilityFor(id, time);
    return result;
  }
}

export type Replay = { revision: number; time: number; config?: SimulationConfig };
export type Snapshot = Replay & ({ result: Record<string, VisibilityState> } | { error: string });
