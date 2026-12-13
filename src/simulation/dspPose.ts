import type { BodyParameters, BodyState, OrbitalBasis, SimulationConfig, Vec3 } from "./types";
import { bodyRadiusM } from "./config";
import { add, cross, scale, vec3 } from "./vectors";
import { degreesToRadians as rad } from "./units";
import { GAME_TICKS_PER_SECOND, TAU } from "./constants";

// DSP (X,Y,Z) -> scene (-Z,-X,Y). A fixed proper rotation, independent of the recording.
// p and q are the rotated game X and Z axes. normal is the game north axis.
const root: OrbitalBasis = { p: vec3(0,-1,0), q: vec3(-1,0,0), normal: vec3(0,0,1) };
function turn(a: Vec3, b: Vec3, angle: number) {
  return add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle)));
}

export function dspBasis(body: BodyParameters, parent = root): OrbitalBasis {
  const node = rad(body.orbit.ascendingNodeDeg);
  const tilt = rad(body.orbit.inclinationDeg);
  const radial = turn(parent.p, parent.q, -node);
  const p = turn(radial, parent.normal, tilt);
  const q = turn(parent.q, parent.p, node);
  return { p, q, normal: cross(q, p) };
}

export function bodyOrbitBasis(body: BodyParameters, config: SimulationConfig): OrbitalBasis {
  const parent = body.parentId && config.bodies.find(item => item.id === body.parentId);
  return dspBasis(body, parent ? dspBasis(parent) : root);
}

export function dspStates(config: SimulationConfig, seconds: number) {
  const time = seconds + (config.epochTick ?? 0) / GAME_TICKS_PER_SECOND;
  const states = new Map<string, BodyState>();
  for (const satellite of [false, true]) {
    for (const body of config.bodies) {
      if (Boolean(body.parentId) !== satellite) continue;
      const { p, q, normal } = bodyOrbitBasis(body, config);
      const phase = rad(body.orbit.initialPhaseDeg) + TAU * time / body.orbit.periodSeconds;
      const local = scale(turn(p, q, phase), body.orbit.radiusM);
      const center = body.parentId ? add(states.get(body.parentId)!.center, local) : local;
      const tilt = rad(body.axialTiltDeg);
      const axis = turn(normal, p, -tilt);
      const east = turn(p, normal, tilt);
      const prime = scale(q, -1);
      const spin = rad(body.rotationPhaseDeg ?? 0) + (body.retrogradeRotation ? -1 : 1) * TAU * time / body.rotationPeriodSeconds;
      states.set(body.id, {
        id: body.id, center, axis, radiusM: bodyRadiusM(body),
        equatorX: turn(prime, east, spin),
        equatorY: turn(east, prime, -spin),
      });
    }
  }
  return states;
}
