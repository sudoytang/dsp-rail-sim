import { cloudInsertionPoint, elevationDeg, launcherState } from "./astronomy";
import { MAX_ELEVATION_DEG, MIN_ELEVATION_DEG, OCCLUSION_MARGIN_M } from "./constants";
import type {
  CloudOrbitCandidate,
  DysonCloudOrbit,
  LauncherFiringState,
  LauncherParameters,
  SimulationConfig,
  SystemState,
  UnavailableReason,
  VisibilityState,
  Vec3,
} from "./types";
import { add, scale, dot, normalize, subtract } from "./vectors";

/**
 * Game occlusion semantics: a body blocks when its center is in front of the
 * launcher along the aim direction (dot > 0) and the perpendicular distance from
 * the center to the infinite ray is below radius + OCCLUSION_MARGIN_M. The game
 * tests a ray, not the finite segment to the insertion point, and inflates every
 * occluder by a 120 m margin.
 */
export function rayBlocksPoint(start: Vec3, aim: Vec3, center: Vec3, radiusM: number): boolean {
  const offset = subtract(center, start);
  const along = dot(offset, aim);
  if (along <= 0) return false;
  const perpendicularSquared = dot(offset, offset) - along * along;
  const effective = radiusM + OCCLUSION_MARGIN_M;
  return perpendicularSquared < effective * effective;
}

export function canOcclude(config: SimulationConfig, hostId: string, otherId: string): boolean {
  if (hostId === otherId) return false;
  if (config.epochTick === undefined || !/^body-\d+$/.test(hostId) || !/^body-\d+$/.test(otherId)) return true;
  return Number(otherId.slice(5)) <= Number(hostId.slice(5)) + 2;
}

export function blockersAtPoint(
  config: SimulationConfig,
  state: SystemState,
  launcherPosition: Vec3,
  launcherBodyId: string,
  target: Vec3,
): string[] {
  const blockers: string[] = [];
  const aim = normalize(subtract(target, launcherPosition));
  for (const body of config.bodies) {
    if (!canOcclude(config, launcherBodyId, body.id)) continue;
    const bodyState = state.bodies.get(body.id);
    if (!bodyState) continue;
    if (rayBlocksPoint(launcherPosition, aim, bodyState.center, bodyState.radiusM)) {
      blockers.push(body.id);
    }
  }
  return blockers;
}

export function cloudBySlot(config: SimulationConfig, slot: number): DysonCloudOrbit | null {
  return config.clouds.find((cloud) => cloud.slot === slot) ?? null;
}

export function orbitCandidate(
  config: SimulationConfig,
  system: SystemState,
  launcher: LauncherParameters,
  cloud: DysonCloudOrbit,
  outletHeight = 0,
): CloudOrbitCandidate {
  const launcherStateValue = launcherState(launcher, system);
  if (outletHeight) launcherStateValue.position = add(launcherStateValue.position, scale(launcherStateValue.up, outletHeight));
  const insertionPoint = cloudInsertionPoint(cloud, launcherStateValue.position);
  if (!insertionPoint) {
    return { cloudId: cloud.id, slot: cloud.slot, insertionPoint: null, elevationDeg: null, blockedBy: [], available: false };
  }
  const elevation = elevationDeg(launcherStateValue.position, launcherStateValue.up, insertionPoint);
  const elevationValid = elevation >= MIN_ELEVATION_DEG && elevation <= MAX_ELEVATION_DEG;
  const blockedBy = elevationValid
    ? blockersAtPoint(config, system, launcherStateValue.position, launcher.bodyId, insertionPoint)
    : [];
  return {
    cloudId: cloud.id,
    slot: cloud.slot,
    insertionPoint,
    elevationDeg: elevation,
    blockedBy,
    available: elevationValid && blockedBy.length === 0,
  };
}

export function currentCandidate(
  config: SimulationConfig,
  system: SystemState,
  launcher: LauncherParameters,
  state: LauncherFiringState,
): CloudOrbitCandidate | null {
  if (state.currentOrbitSlot === 0) return null;
  const cloud = cloudBySlot(config, state.currentOrbitSlot);
  return cloud ? orbitCandidate(config, system, launcher, cloud, state.outletHeight) : null;
}

export function visibilityForState(
  config: SimulationConfig,
  system: SystemState,
  launcher: LauncherParameters,
  timeSeconds: number,
  state: LauncherFiringState,
): VisibilityState {
  const candidate = currentCandidate(config, system, launcher, state);
  const available = Boolean(candidate?.available);
  const reason: UnavailableReason = available
    ? "available"
    : candidate?.insertionPoint === null
      ? "no-intersection"
      : candidate && candidate.elevationDeg !== null && (candidate.elevationDeg < MIN_ELEVATION_DEG || candidate.elevationDeg > MAX_ELEVATION_DEG)
        ? "elevation"
        : candidate && candidate.blockedBy.length > 0
          ? "occluded"
          : state.searchingForOrbit
            ? "searching"
            : "no-target";
  return {
    timeSeconds,
    available,
    reason,
    currentOrbitSlot: state.currentOrbitSlot,
    currentCloudId: candidate?.cloudId ?? null,
    candidate,
    state: { ...state },
  };
}

export function currentOrbitValid(
  config: SimulationConfig,
  system: SystemState,
  launcher: LauncherParameters,
  state: LauncherFiringState,
): boolean {
  return Boolean(currentCandidate(config, system, launcher, state)?.available);
}
