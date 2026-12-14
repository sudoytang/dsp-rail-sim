import { LaunchSimulation } from "./launchSimulation";
import type { CalcJob, CalcReport, LaunchWindow, SimulationConfig } from "./types";
import { gameTick } from "./constants";

interface Accumulator {
  previous: boolean;
  windowStart: number | null;
  availableSeconds: number;
  windows: LaunchWindow[];
}

interface TickStatus {
  available: boolean;
  orbitSlot: number;
}

export function validateCalcJob(config: SimulationConfig, job: CalcJob): void {
  gameTick(job.startSeconds);
  gameTick(job.endSeconds);
  if (!(job.endSeconds > job.startSeconds)) throw new Error("The scan end time must be after the start time.");
  if (job.entries.length === 0) throw new Error("Select at least one Ejector.");
  if (new Set(job.entries.map((entry) => entry.launcherId)).size !== job.entries.length) {
    throw new Error("An Ejector can appear only once in a calculation.");
  }
  const launcherIds = new Set(config.launchers.map((launcher) => launcher.id));
  for (const entry of job.entries) {
    if (!launcherIds.has(entry.launcherId)) throw new Error(`Missing Ejector: ${entry.launcherId}`);
  }
}

export function* scanCalcJob(config: SimulationConfig, job: CalcJob): Generator<number, CalcReport, void> {
  validateCalcJob(config, job);
  const duration = job.endSeconds - job.startSeconds;
  const simulation = new LaunchSimulation(config, 0, job.entries.map((entry) => entry.launcherId), { checkpoints: false });
  // Intervals are slices of one continuous history. Yield during warm-up for cancellation.
  for (let t = 0; t < job.startSeconds; t += 30) {
    simulation.advanceTo(t);
    yield t / job.endSeconds;
  }
  let time = job.startSeconds;
  const sample = (at: number): TickStatus[] => {
    simulation.advanceTo(at);
    return job.entries.map(({ launcherId }) => {
      const orbitSlot = simulation.availableSlot(launcherId);
      return { available: orbitSlot !== 0, orbitSlot };
    });
  };
  let statuses = sample(time);
  const accumulators = statuses.map((status) => accumulator(status.available, time));
  let coverage = accumulator(statuses.some((status) => status.available), time);
  const orbitUsage = statuses.map((status) => {
    const usage: Record<number, number> = {};
    if (status.available && status.orbitSlot !== 0) usage[status.orbitSlot] = 0;
    return usage;
  });
  const baseline = job.entries.map(e => simulation.stateFor(e.launcherId).shots ?? 0);
  const interval = simulation.tickSeconds;
  let index = Math.floor(job.startSeconds / interval + 1e-9) + 1;
  let tick = index * interval;
  yield time / job.endSeconds;

  while (tick <= job.endSeconds + 1e-9) {
    const tickTime = Math.min(tick, job.endSeconds);
    statuses.forEach((status, index) => {
      if (status.available && status.orbitSlot !== 0) {
        orbitUsage[index][status.orbitSlot] = (orbitUsage[index][status.orbitSlot] ?? 0) + tickTime - time;
      }
    });
    time = tickTime;
    statuses = sample(time);
    statuses.forEach((status, index) => {
      if (status.available !== accumulators[index].previous) transition(accumulators[index], time, status.available);
    });
    const covered = statuses.some((status) => status.available);
    if (covered !== coverage.previous) transition(coverage, time, covered);
    yield time / job.endSeconds;
    if (time >= job.endSeconds) break;
    tick = ++index * interval;
  }

  if (job.endSeconds > time) {
    statuses.forEach((status, index) => {
      if (status.available && status.orbitSlot !== 0) {
        orbitUsage[index][status.orbitSlot] = (orbitUsage[index][status.orbitSlot] ?? 0) + job.endSeconds - time;
      }
    });
  }
  for (const state of accumulators) finish(state, job.endSeconds);
  finish(coverage, job.endSeconds);
  const availableMachineSeconds = accumulators.reduce((sum, state) => sum + state.availableSeconds, 0);
  return {
    world: structuredClone(config),
    engineVersion: "dsp-1",
    jobId: job.id,
    startSeconds: job.startSeconds,
    endSeconds: job.endSeconds,
    aggregateRatio: availableMachineSeconds / (job.entries.length * duration),
    systemCoverageRatio: coverage.availableSeconds / duration,
    availableMachineSeconds,
    coverageWindows: coverage.windows,
    launchers: job.entries.map((entry, index) => ({
      launcherId: entry.launcherId,
      shots: simulation.detailed ? (simulation.stateFor(entry.launcherId).shots ?? 0) - baseline[index] : undefined,
      availableSeconds: accumulators[index].availableSeconds,
      availableRatio: accumulators[index].availableSeconds / duration,
      windows: accumulators[index].windows,
      orbitUsageSeconds: orbitUsage[index],
    })),
    tickSeconds: interval,
  };
}

function accumulator(available: boolean, startSeconds: number): Accumulator {
  return { previous: available, windowStart: available ? startSeconds : null, availableSeconds: 0, windows: [] };
}

function transition(state: Accumulator, boundary: number, available: boolean): void {
  if (state.previous && state.windowStart !== null) {
    state.windows.push({ startSeconds: state.windowStart, endSeconds: boundary });
    state.availableSeconds += boundary - state.windowStart;
  }
  state.windowStart = available ? boundary : null;
  state.previous = available;
}

function finish(state: Accumulator, endSeconds: number): void {
  if (state.windowStart !== null) {
    state.windows.push({ startSeconds: state.windowStart, endSeconds });
    state.availableSeconds += endSeconds - state.windowStart;
  }
}
