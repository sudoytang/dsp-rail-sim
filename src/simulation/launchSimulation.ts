import { machineIds } from "./dependencies";
import { compileAim } from "./compiledAim";
import { systemState } from "./astronomy";
import { gameTick, GAME_TICKS_PER_SECOND, SEARCH_TICK_SECONDS } from "./constants";
import type {
  LauncherFiringState,
  LauncherParameters,
  SimulationConfig,
  SystemState,
  VisibilityState,
} from "./types";
import { cloudBySlot, orbitCandidate, visibilityForState } from "./visibility";

export interface SearchOptions {
  /** Duration of one simulation tick in seconds. Defaults to SEARCH_TICK_SECONDS (0.25 s). */
  tickSeconds?: number;
  /** Disable for one-way workers that never seek backwards. */
  checkpoints?: boolean;
  /** Candidate tests performed per tick. Defaults to 1. */
  searchesPerTick?: number;
}

export class LaunchSimulation {
  readonly config: SimulationConfig;
  readonly startSeconds: number;
  private readonly launchers = new Map<string, LauncherParameters>();
  private states = new Map<string, LauncherFiringState>();
  private readonly saveCheckpoints: boolean;
  private readonly checkpoints = new Map<number, Map<string, LauncherFiringState>>();
  private lastTickIndex: number;
  private lastSystem: SystemState;
  private lastSystemTime: number;
  readonly tickSeconds: number;
  readonly detailed: boolean;
  private readonly machines: {
    launcher: LauncherParameters;
    id: number;
    evaluate: ReturnType<typeof compileAim>;
  }[] = [];
  private readonly searchesPerTick: number;

  constructor(config: SimulationConfig, startSeconds = 0, launcherIds?: string[], options?: SearchOptions) {
    this.config = config;
    this.startSeconds = startSeconds;
    this.saveCheckpoints = options?.checkpoints ?? true;
    this.detailed = config.epochTick !== undefined && options?.tickSeconds === undefined;
    this.tickSeconds = options?.tickSeconds ?? (this.detailed ? 1 / GAME_TICKS_PER_SECOND : SEARCH_TICK_SECONDS);
    this.searchesPerTick = Math.max(1, Math.round(options?.searchesPerTick ?? 1));
    gameTick(startSeconds);
    if (!Number.isFinite(this.tickSeconds) || this.tickSeconds <= 0 || !Number.isFinite(this.searchesPerTick)) {
      throw new Error("Invalid search options");
    }
    this.lastTickIndex = Math.ceil(startSeconds / this.tickSeconds) - 1;
    const system = systemState(config, startSeconds);
    this.lastSystem = system;
    this.lastSystemTime = startSeconds;
    const included = launcherIds ? new Set(launcherIds) : null;
    const ids = machineIds(config);
    for (const [index, launcher] of config.launchers.entries()) {
      const id = ids[index];
      if (included && !included.has(launcher.id)) continue;
      this.launchers.set(launcher.id, launcher);
      this.machines.push({ launcher, id, evaluate: compileAim(config, launcher) });
      this.states.set(launcher.id, initialFiringState(config, launcher, system));
    }
  }

  /** Detach an invalidated machine from this live batch, including rewind state. */
  detach(id: string) {
    this.launchers.delete(id);
    this.states.delete(id);
    for (const snapshot of this.checkpoints.values()) snapshot.delete(id);
    const index = this.machines.findIndex(m => m.launcher.id === id);
    if (index >= 0) this.machines.splice(index, 1);
  }

  advanceTo(timeSeconds: number): void {
    if (timeSeconds < this.startSeconds) throw new Error("Query precedes simulation epoch");
    const targetTick = Math.floor((gameTick(timeSeconds) / GAME_TICKS_PER_SECOND + 1e-9) / this.tickSeconds);
    if (targetTick < this.lastTickIndex) {
      const index = Math.max(-1, ...[...this.checkpoints.keys()].filter(i => i <= targetTick));
      if (index >= 0) {
        this.lastTickIndex = index;
        this.lastSystemTime = index * this.tickSeconds;
        this.lastSystem = systemState(this.config, this.lastSystemTime);
        this.states = structuredClone(this.checkpoints.get(index)!);
      } else {
        this.lastTickIndex = Math.ceil(this.startSeconds / this.tickSeconds) - 1;
        this.lastSystem = systemState(this.config, this.startSeconds);
        this.lastSystemTime = this.startSeconds;
        for (const launcher of this.launchers.values()) {
          this.states.set(launcher.id, initialFiringState(this.config, launcher, this.lastSystem));
        }
      }
    }
    while (this.lastTickIndex < targetTick) {
      this.lastTickIndex += 1;
      this.processTick(this.lastTickIndex * this.tickSeconds);
      if (this.saveCheckpoints && this.lastTickIndex % Math.max(1, Math.round(60 / this.tickSeconds)) === 0) {
        this.checkpoints.set(this.lastTickIndex, structuredClone(this.states));
        if (this.checkpoints.size > 61) this.checkpoints.delete(this.checkpoints.keys().next().value!);
      }
    }
  }

  visibilityFor(launcherId: string, timeSeconds: number): VisibilityState {
    this.advanceTo(timeSeconds);
    const launcher = this.launchers.get(launcherId);
    const state = this.states.get(launcherId);
    if (!launcher || !state) throw new Error(`Missing launcher state: ${launcherId}`);
    return visibilityForState(this.config, this.lastSystem, launcher, timeSeconds, state);
  }

  visibilitySnapshot(timeSeconds: number): Record<string, VisibilityState> {
    this.advanceTo(timeSeconds);
    const system = this.lastSystem;
    const result: Record<string, VisibilityState> = {};
    for (const launcher of this.launchers.values()) {
      const state = this.states.get(launcher.id);
      if (state) result[launcher.id] = visibilityForState(this.config, system, launcher, timeSeconds, state);
    }
    return result;
  }

  /** Read after advanceTo. Batch analysis needs no geometry objects or state copies. */
  availableSlot(launcherId: string): number {
    const state = this.states.get(launcherId);
    if (!state) throw new Error("Unknown launcher " + launcherId);
    if (state.availableSlot !== undefined) return state.availableSlot;
    const cloud = cloudBySlot(this.config, state.currentOrbitSlot);
    return cloud && orbitCandidate(this.config, this.lastSystem, this.launchers.get(launcherId)!, cloud, state.outletHeight).available
      ? cloud.slot : 0;
  }

  stateFor(launcherId: string): LauncherFiringState {
    const state = this.states.get(launcherId);
    if (!state) throw new Error(`Missing launcher state: ${launcherId}`);
    return { ...state };
  }

  systemAt(timeSeconds: number): SystemState {
    return Math.abs(timeSeconds - this.lastSystemTime) < 1e-9 ? this.lastSystem : systemState(this.config, timeSeconds);
  }

  private processTick(timeSeconds: number): void {
    const system = systemState(this.config, timeSeconds);
    this.lastSystem = system;
    this.lastSystemTime = timeSeconds;
    for (const { launcher, id, evaluate } of this.machines) {
      const state = this.states.get(launcher.id)!;
      if (this.detailed) {
        const tick = this.lastTickIndex;
        updateMachine(this.config, system, launcher, state, id, tick, evaluate);
        continue;
      }
      let tested = 0;
      let available = false;
      for (let step = 0; step < this.searchesPerTick; step += 1) {
        stepFiringState(this.config, launcher, state, (slot) => {
          tested = slot;
          available = evaluate(system, slot, 0).available;
          return available;
        });
      }
      const current = state.currentOrbitSlot;
      if (current && tested !== current) available = evaluate(system, current, 0).available;
      state.availableSlot = available ? current : 0;
    }
  }
}

// Full power, unproliferated sails. Harness fills the magazine after the first update.
function updateMachine(config: SimulationConfig, system: SystemState, launcher: LauncherParameters,
  state: LauncherFiringState, id: number, tick: number, evaluate: ReturnType<typeof compileAim>) {
  const epoch = config.epochTick!;
  const aim = state.aimY ?? 0;
  state.outletHeight = 2.6 + 2.8 / Math.max(.1, Math.sqrt(1 - aim * aim));
  if (tick === 0) {
    state.currentOrbitSlot = state.nextCandidateSlot = launcher.targetOrbitSlot;
    state.searchingForOrbit = false;
    state.shots = 0;
    return;
  }
  if (launcher.autoOrbit && state.searchingForOrbit) {
    const phase = (epoch + tick - id % 30 + 30) % 30;
    // DSP replaces the inactive slot (0) with the preferred orbit before
    // testing the search cursor. An unavailable alternative cannot displace it.
    state.currentOrbitSlot = launcher.targetOrbitSlot;
    if (phase === 15) {
      state.nextCandidateSlot = nextConfiguredSlot(config, state.nextCandidateSlot);
      if (evaluate(system, state.nextCandidateSlot, state.outletHeight).available)
        state.currentOrbitSlot = state.nextCandidateSlot;
    }
  }
  const candidate = evaluate(system, state.currentOrbitSlot, state.outletHeight);
  state.availableSlot = candidate.available ? state.currentOrbitSlot : 0;
  state.searchingForOrbit = launcher.autoOrbit && !candidate.available;
  if (state.searchingForOrbit) state.currentOrbitSlot = 0;
  state.aimY = .9 * aim + .1 * (state.searchingForOrbit ? 0 : candidate.sine);

  // An interrupted charge drains proportionally at twice the charging speed.
  if (!candidate.available && state.charge) {
    state.cooldown = state.charge / 2;
    state.charge = 0;
  }
  if (state.cooldown) {
    state.cooldown = Math.max(0, state.cooldown - 1);
  } else if (candidate.available && tick > 1) {
    state.charge = (state.charge ?? 0) + 1;
    if (state.charge === 120) {
      state.shots = (state.shots ?? 0) + 1;
      state.lastShotTick = epoch + tick;
      state.charge = 0;
      state.cooldown = 60;
    }
  }
}

export function stepFiringState(
  config: SimulationConfig,
  launcher: LauncherParameters,
  state: LauncherFiringState,
  isValid: (slot: number) => boolean,
): void {
  if (!launcher.autoOrbit) {
    state.currentOrbitSlot = cloudBySlot(config, launcher.targetOrbitSlot)?.slot ?? 0;
    state.searchingForOrbit = false;
    return;
  }
  if (state.currentOrbitSlot !== 0 && isValid(state.currentOrbitSlot)) return;
  if (state.currentOrbitSlot !== 0) {
    state.searchAnchorSlot = state.currentOrbitSlot;
    state.currentOrbitSlot = 0;
    state.searchingForOrbit = true;
    state.nextCandidateSlot = nextConfiguredSlot(config, state.searchAnchorSlot);
    state.checkTargetNext = cloudBySlot(config, launcher.targetOrbitSlot) !== null;
  }
  if (!state.searchingForOrbit) {
    state.searchingForOrbit = true;
    state.searchAnchorSlot = 0;
    state.nextCandidateSlot = nextConfiguredSlot(config, 0);
    state.checkTargetNext = cloudBySlot(config, launcher.targetOrbitSlot) !== null;
  }
  let testSlot = 0;
  if (state.checkTargetNext && cloudBySlot(config, launcher.targetOrbitSlot)) {
    testSlot = launcher.targetOrbitSlot;
    state.checkTargetNext = false;
  } else {
    testSlot = state.nextCandidateSlot;
    if (testSlot !== 0) state.nextCandidateSlot = nextConfiguredSlot(config, testSlot);
    state.checkTargetNext = cloudBySlot(config, launcher.targetOrbitSlot) !== null;
  }
  if (testSlot !== 0 && isValid(testSlot)) {
    state.currentOrbitSlot = testSlot;
    state.searchingForOrbit = false;
  }
}

function initialFiringState(
  config: SimulationConfig,
  launcher: LauncherParameters,
  system: ReturnType<typeof systemState>,
): LauncherFiringState {
  const targetCloud = cloudBySlot(config, launcher.targetOrbitSlot);
  if (!launcher.autoOrbit) {
    return {
      currentOrbitSlot: targetCloud?.slot ?? 0,
      searchAnchorSlot: 0,
      nextCandidateSlot: 0,
      searchingForOrbit: false,
      checkTargetNext: false,
    };
  }
  if (targetCloud && orbitCandidate(config, system, launcher, targetCloud).available) {
    return {
      currentOrbitSlot: targetCloud.slot,
      searchAnchorSlot: 0,
      nextCandidateSlot: nextConfiguredSlot(config, targetCloud.slot),
      searchingForOrbit: false,
      checkTargetNext: false,
    };
  }
  return {
    currentOrbitSlot: 0,
    searchAnchorSlot: 0,
    nextCandidateSlot: nextConfiguredSlot(config, 0),
    searchingForOrbit: true,
    checkTargetNext: Boolean(targetCloud),
  };
}

export function nextConfiguredSlot(config: SimulationConfig, afterSlot: number): number {
  const slots = config.clouds.map((cloud) => cloud.slot).sort((a, b) => a - b);
  return slots.find((slot) => slot > afterSlot) ?? slots[0] ?? 0;
}

export function nextTick(timeSeconds: number): number {
  return Math.ceil((timeSeconds + 1e-9) / SEARCH_TICK_SECONDS) * SEARCH_TICK_SECONDS;
}
