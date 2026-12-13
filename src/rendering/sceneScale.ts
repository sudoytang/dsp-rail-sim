import * as THREE from "three";
import { bodyRadiusM, starRadiusM } from "../simulation/config";
import { METERS_PER_AU } from "../simulation/constants";
import type { BodyParameters, SimulationConfig, Vec3 } from "../simulation/types";

export function displayOrbitRadius(radiusM: number, physical = false): number {
  if (physical) return radiusM / 4000;
  return 10 * Math.pow(Math.max(radiusM, 1) / METERS_PER_AU, 0.55);
}

export function displayMoonOrbitRadius(radiusM: number, physical = false): number {
  if (physical) return radiusM / 4000;
  return 2.4 * Math.pow(Math.max(radiusM, 1) / 10_000, 0.55);
}

export function displayBodyRadius(body: BodyParameters, physical = false): number {
  if (physical) return bodyRadiusM(body) / 4000;
  return body.kind === "rocky" ? 0.38 : 0.9;
}

export function displayStarRadius(config: SimulationConfig, physical = false): number {
  if (physical) return starRadiusM(config) / 4000;
  return 1.45 * Math.sqrt(config.star.radiusScale);
}

export function displayCloudPoint(point: Vec3, radiusM: number, physical = false): THREE.Vector3 {
  return new THREE.Vector3(point.x, point.y, point.z).normalize().multiplyScalar(displayOrbitRadius(radiusM, physical));
}

export function toThree(vector: Vec3): THREE.Vector3 {
  return new THREE.Vector3(vector.x, vector.y, vector.z);
}
